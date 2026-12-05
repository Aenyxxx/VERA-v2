// Decision 53: the one agency Google Calendar (A5, consumer Gmail in Testing mode, A6). Only the admin connects,
// changes or disconnects it; HR and the admin edit the calendar settings and the interview defaults (A14).
// OAuth safety: the state is 32 random bytes kept (hashed) in memory for 10 minutes with the admin who started it and
// a PKCE verifier; it is used once. Google's redirect carries no bearer token, so the callback trusts only that state
// and re-reads the admin. The refresh token is stored AES-256-GCM encrypted; access tokens live only in memory.
// Nothing here logs or returns a token.
import { createHash, randomBytes, randomUUID } from "node:crypto";

import {
  agencyEventText,
  CALENDAR_DEFAULTS,
  DEFAULT_INTERVIEW_REMINDERS,
  ROLES,
  ACCOUNT_STATUS,
  TESTING_TOKEN_DAYS,
} from "@vera/shared";

import { env, missingCalendarKeys } from "../../config/env.js";
import {
  authUrl,
  buildEvent,
  CalendarError,
  exchangeCode,
  grantedCalendarScope,
  idTokenEmail,
  insertEvent,
  refreshAccessToken,
  revokeToken,
} from "../../lib/googleCalendar.js";
import { calendarUnavailable, conflict } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { smtpConfigured } from "../../lib/mailer.js";
import { decryptToken, encryptToken } from "../../lib/tokenCrypto.js";
import { withTransaction } from "../../db/tx.js";

import {
  deleteConnection,
  findAccount,
  findConnection,
  markCalendarError,
  markCalendarOk,
  mergeSetting,
  readSetting,
  replaceSetting,
  saveConnection,
} from "./calendar.repository.js";

export const CALENDAR_SETTINGS_KEY = "calendar_settings";
export const DEFAULT_REMINDERS_KEY = "interview_default_reminders";
const STATE_TTL_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** last_error values that need the admin to connect again. */
const RECONNECT_ERRORS = new Set(["invalid_grant", "token_unreadable"]);
/** The current access token (memory only), tied to the connection by its connected_at. */
let accessCache = { key: null, token: null, expiresAt: 0 };

export const CONNECTION_STATE = Object.freeze({
  CONNECTED: "connected",
  RECONNECT_NEEDED: "reconnect_needed",
  NOT_CONNECTED: "not_connected",
});

// ---------------------------------------------------------------- settings

export async function readCalendarSettings(db) {
  return { ...CALENDAR_DEFAULTS, ...((await readSetting(CALENDAR_SETTINGS_KEY, db)) ?? {}) };
}

export async function readDefaultReminders(db) {
  const value = await readSetting(DEFAULT_REMINDERS_KEY, db);
  return Array.isArray(value) ? value.map(Number) : [...DEFAULT_INTERVIEW_REMINDERS];
}

/** PUT /api/admin/integrations/google/settings (HR, admin). Only the given keys change. */
export async function saveCalendarSettings(userId, { autoMeet, inviteWithNotice, addInterviewerGuest }) {
  await mergeSetting(
    CALENDAR_SETTINGS_KEY,
    { autoMeet, inviteWithNotice, addInterviewerGuest },
    CALENDAR_DEFAULTS,
    "Decision 53: Google Calendar options and the default interview duration",
    userId,
  );
  return readCalendarSettings();
}

/** PUT /api/admin/interview-defaults (HR, admin): the default duration and the default reminders, together. */
export async function saveInterviewDefaults(userId, { defaultDurationMinutes, reminders }) {
  await withTransaction(userId, async (client) => {
    await mergeSetting(
      CALENDAR_SETTINGS_KEY,
      { defaultDurationMinutes },
      CALENDAR_DEFAULTS,
      "Decision 53: Google Calendar options and the default interview duration",
      userId,
      client,
    );
    await replaceSetting(
      DEFAULT_REMINDERS_KEY,
      reminders,
      "Decision 53: default interview reminders, minutes before",
      userId,
      client,
    );
  });
  return { defaultDurationMinutes, reminders };
}

// ---------------------------------------------------------------- status

export function connectionState(connection) {
  if (!connection) return CONNECTION_STATE.NOT_CONNECTED;
  return RECONNECT_ERRORS.has(connection.lastError) ? CONNECTION_STATE.RECONNECT_NEEDED : CONNECTION_STATE.CONNECTED;
}

/** GET /api/admin/integrations/google (HR, admin). Never the token. */
export async function getCalendarStatus() {
  const missingKeys = missingCalendarKeys(env);
  const connection = await findConnection();
  const settings = await readCalendarSettings();
  return {
    configured: missingKeys.length === 0,
    missingKeys,
    state: connectionState(connection),
    accountEmail: connection?.accountEmail ?? null,
    calendarId: connection?.calendarId ?? null,
    connectedAt: connection?.connectedAt ?? null,
    connectedByName: connection?.connectedByName ?? null,
    expiresAround: connection ? new Date(new Date(connection.connectedAt).getTime() + TESTING_TOKEN_DAYS * DAY_MS).toISOString() : null,
    lastOkAt: connection?.lastOkAt ?? null,
    lastError: connection?.lastError ?? null,
    settings: {
      autoMeet: settings.autoMeet,
      inviteWithNotice: settings.inviteWithNotice,
      addInterviewerGuest: settings.addInterviewerGuest,
    },
    defaultDurationMinutes: settings.defaultDurationMinutes,
    defaultReminders: await readDefaultReminders(),
    emailEnabled: env.JOBS_ENABLED && smtpConfigured(env),
  };
}

// ---------------------------------------------------------------- OAuth (admin only)

const pendingStates = new Map(); // sha256(state) → { adminId, verifier, expiresAt }
const sha256 = (text) => createHash("sha256").update(text).digest("base64url");

/** Tests only: forget every pending state (as an API restart would). */
export function _forgetPendingStates() {
  pendingStates.clear();
}

function assertConfigured() {
  const missing = missingCalendarKeys(env);
  if (missing.length > 0) {
    throw conflict(`Google Calendar is not set up on this server. Set ${missing.join(", ")} in apps/api/.env.`);
  }
}

/** POST /api/admin/integrations/google/connect (admin): the Google consent URL for this admin. */
export function startConnect(adminId, now = Date.now()) {
  assertConfigured();
  for (const [key, entry] of pendingStates) if (entry.expiresAt <= now) pendingStates.delete(key);
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  pendingStates.set(sha256(state), { adminId, verifier, expiresAt: now + STATE_TTL_MS });
  return {
    url: authUrl({
      clientId: env.GOOGLE_CLIENT_ID,
      redirectUri: env.GOOGLE_REDIRECT_URI,
      state,
      codeChallenge: sha256(verifier),
    }),
  };
}

const settingsUrl = (query) => `${env.WEB_ORIGIN}/admin/settings?tab=calendar&${query}`;
const failed = (reason) => settingsUrl(`calendar=error&reason=${reason}`);

/**
 * GET /api/admin/integrations/google/callback — Google's redirect. Always answers with the Settings URL to redirect
 * to (`calendar=connected`, or `calendar=error&reason=<short code>`); never a token.
 */
export async function finishConnect({ code, state, error }, now = Date.now()) {
  const key = state ? sha256(state) : null;
  const entry = key ? pendingStates.get(key) : null;
  if (key) pendingStates.delete(key); // one use only
  if (!entry || entry.expiresAt <= now) return failed("state_expired"); // unknown (e.g. an API restart) or too old
  if (error || !code) return failed("access_denied");

  const account = await findAccount(entry.adminId);
  if (account?.role !== ROLES.ADMIN || account.accountStatus !== ACCOUNT_STATUS.ACTIVE) return failed("not_admin");

  let tokens;
  try {
    tokens = await exchangeCode({
      code,
      codeVerifier: entry.verifier,
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: env.GOOGLE_REDIRECT_URI,
    });
  } catch (err) {
    logger.warn({ code: err.code, status: err.status }, "google calendar: code exchange failed");
    return failed("exchange_failed");
  }
  if (!tokens.refreshToken) return failed("no_refresh_token");
  if (!grantedCalendarScope(tokens.scope)) return failed("calendar_permission_missing");
  const identity = idTokenEmail(tokens.idToken);
  if (!identity?.email || !identity.emailVerified) return failed("email_missing");

  const previous = await findConnection();
  await saveConnection({
    accountEmail: identity.email,
    refreshTokenEncrypted: encryptToken(tokens.refreshToken, env.TOKEN_ENCRYPTION_KEY),
    scopes: tokens.scope,
    connectedBy: entry.adminId,
  });
  accessCache = { key: null, token: null, expiresAt: 0 };
  if (previous) await revokeStored(previous); // Change account: the old token stops working
  return settingsUrl("calendar=connected");
}

async function revokeStored(connection) {
  try {
    await revokeToken(decryptToken(connection.refreshTokenEncrypted, env.TOKEN_ENCRYPTION_KEY));
  } catch {
    // unreadable with the current key: nothing to revoke from here
  }
}

/** DELETE /api/admin/integrations/google (admin): revoke at Google (best effort) and forget the account. */
export async function disconnect() {
  const connection = await findConnection();
  if (!connection) return { disconnected: false };
  await deleteConnection();
  accessCache = { key: null, token: null, expiresAt: 0 };
  await revokeStored(connection);
  return { disconnected: true };
}

// ---------------------------------------------------------------- calls with an access token


/**
 * Runs fn({ accessToken, calendarId }) with a fresh access token. Records last_ok_at, or a short last_error; an
 * expired / revoked refresh token marks "invalid_grant" (status: Reconnect needed). Throws CalendarError.
 */
export async function withCalendar(fn) {
  if (missingCalendarKeys(env).length > 0) throw new CalendarError("not_connected");
  const connection = await findConnection();
  if (!connection) throw new CalendarError("not_connected");
  if (RECONNECT_ERRORS.has(connection.lastError)) throw new CalendarError("reconnect_needed");

  const cacheKey = new Date(connection.connectedAt).toISOString();
  try {
    if (accessCache.key !== cacheKey || accessCache.expiresAt - 60_000 <= Date.now()) {
      let refreshToken;
      try {
        refreshToken = decryptToken(connection.refreshTokenEncrypted, env.TOKEN_ENCRYPTION_KEY);
      } catch {
        await markCalendarError("token_unreadable"); // TOKEN_ENCRYPTION_KEY changed: connect again
        throw Object.assign(new CalendarError("reconnect_needed"), { recorded: true });
      }
      const { accessToken, expiresIn } = await refreshAccessToken({
        refreshToken,
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      });
      accessCache = { key: cacheKey, token: accessToken, expiresAt: Date.now() + expiresIn * 1000 };
    }
    const result = await fn({ accessToken: accessCache.token, calendarId: connection.calendarId });
    await markCalendarOk();
    return result;
  } catch (error) {
    if (!(error instanceof CalendarError)) throw error;
    if (error.code === "reconnect_needed") accessCache = { key: null, token: null, expiresAt: 0 };
    if (!error.recorded) {
      const code = error.code === "reconnect_needed" ? "invalid_grant" : [error.code, error.status].filter(Boolean).join(" ");
      await markCalendarError(code).catch(() => {});
    }
    logger.warn({ code: error.code, status: error.status }, "google calendar call failed");
    throw error;
  }
}

/** The message HR sees for a CalendarError (502). `ownLinkHint` adds the own-link fallback (scheduling). */
export function calendarErrorMessage(error, { ownLinkHint = false } = {}) {
  const hint = ownLinkHint ? " Use your own meeting link for now." : "";
  if (error.code === "not_connected") return `Google Calendar is not connected. The admin connects it in System Settings → Google Calendar.${hint}`;
  if (error.code === "reconnect_needed") {
    return `Google Calendar must be reconnected by the admin (System Settings → Google Calendar).${hint}`;
  }
  return ownLinkHint
    ? "Google Calendar is not reachable. Use your own meeting link or try again."
    : "Google Calendar is not reachable. Try again.";
}

export const toHttpError = (error, options) =>
  error instanceof CalendarError ? calendarUnavailable(calendarErrorMessage(error, options)) : error;

/** Tomorrow 9:00 in Philippine time as an ISO instant. */
export function tomorrowNineManila(now = new Date()) {
  const manilaToday = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const day = new Date(`${manilaToday}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return new Date(`${day.toISOString().slice(0, 10)}T09:00:00+08:00`).toISOString();
}

/**
 * POST /api/admin/integrations/google/test-invite (HR, admin; owner choice 5): a 15-minute event tomorrow 9:00 PH in
 * the connected calendar with the signed-in staff member as the guest (Google emails them), a Meet link when autoMeet
 * is on. The event stays in the calendar.
 */
export async function sendTestInvite(staffEmail) {
  const settings = await readCalendarSettings();
  const reminders = await readDefaultReminders();
  const text = agencyEventText({ applicantName: "Sample Applicant", jobTitle: "Test invite" });
  try {
    const result = await withCalendar(({ accessToken, calendarId }) =>
      insertEvent({
        accessToken,
        calendarId,
        sendUpdates: "all",
        event: buildEvent({
          summary: "VERA test invite",
          description: `${text.description} A test from VERA's System Settings; you can delete this event.`,
          start: tomorrowNineManila(),
          durationMinutes: 15,
          reminders,
          guestEmail: staffEmail,
          meetRequestId: settings.autoMeet ? randomUUID() : null,
        }),
      }),
    );
    return { eventLink: result.htmlLink, meetLink: result.meetLink, sentTo: staffEmail };
  } catch (error) {
    throw toHttpError(error);
  }
}
