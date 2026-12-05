// Decision 53: Google OAuth 2.0 + Calendar REST API with plain fetch (no SDK; V2 §3). HTTP only: the database side
// (the encrypted refresh token, last_ok_at / last_error) is in modules/calendar. Every call has a 10 s timeout.
// Scopes (minimal): calendar.events (create / change / delete events and their Meet link) + openid email (the account
// address from the id_token). Tokens are never logged, returned to the browser, or put in an error message.
import { CALENDAR_TIME_ZONE } from "@vera/shared";

export const CALENDAR_EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const OAUTH_SCOPES = Object.freeze(["openid", "email", CALENDAR_EVENTS_SCOPE]);

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";
const TIMEOUT_MS = 10_000;

/**
 * code: "reconnect_needed" (refresh token expired or revoked: Testing mode, 7 days), "unreachable" (network, timeout,
 * 5xx, 429), "not_found" (event deleted in Google), "rejected" (other 4xx), "no_meet" (Meet link never came).
 */
export class CalendarError extends Error {
  constructor(code, status = null) {
    super(`Google Calendar: ${code}${status ? ` (${status})` : ""}`);
    this.code = code;
    this.status = status;
  }
}

async function call(url, init = {}) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new CalendarError("unreachable");
  }
  return response;
}

async function json(response) {
  return response.json().catch(() => ({}));
}

function failure(response, body) {
  const { status } = response;
  if (status === 400 && body?.error === "invalid_grant") return new CalendarError("reconnect_needed", status);
  if (status === 401) return new CalendarError("reconnect_needed", status);
  if (status === 404 || status === 410) return new CalendarError("not_found", status);
  if (status === 429 || status >= 500) return new CalendarError("unreachable", status);
  return new CalendarError("rejected", status);
}

// ---------------------------------------------------------------- OAuth

/** The consent URL: offline access + consent prompt (so a refresh token is returned), state, PKCE (S256). */
export function authUrl({ clientId, redirectUri, state, codeChallenge }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: OAUTH_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${params}`;
}

/** Code → tokens. Returns { refreshToken, accessToken, expiresIn, scope, idToken }. */
export async function exchangeCode({ code, codeVerifier, clientId, clientSecret, redirectUri }) {
  const response = await call(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      code_verifier: codeVerifier,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const body = await json(response);
  if (!response.ok) throw failure(response, body);
  return {
    refreshToken: body.refresh_token ?? null,
    accessToken: body.access_token,
    expiresIn: Number(body.expires_in ?? 3600),
    scope: body.scope ?? "",
    idToken: body.id_token ?? null,
  };
}

/** Refresh token → { accessToken, expiresIn }. invalid_grant → CalendarError("reconnect_needed"). */
export async function refreshAccessToken({ refreshToken, clientId, clientSecret }) {
  const response = await call(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
    }),
  });
  const body = await json(response);
  if (!response.ok) throw failure(response, body);
  return { accessToken: body.access_token, expiresIn: Number(body.expires_in ?? 3600) };
}

/** Revokes a token at Google; best effort (never throws). */
export async function revokeToken(token) {
  try {
    await call(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
    });
  } catch {
    // ignored: the stored row is deleted anyway
  }
}

/**
 * The email in the id_token received straight from Google's token endpoint over TLS (OpenID Connect allows reading it
 * without a signature check in that case). Returns { email, emailVerified } or null.
 */
export function idTokenEmail(idToken) {
  try {
    const payload = JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8"));
    return payload.email ? { email: String(payload.email), emailVerified: payload.email_verified === true } : null;
  } catch {
    return null;
  }
}

export const grantedCalendarScope = (scope) => String(scope).split(/\s+/).includes(CALENDAR_EVENTS_SCOPE);

// ---------------------------------------------------------------- events

/**
 * The event body. start = ISO instant; the event is shown in Philippine time. `meetRequestId` asks Google for a new
 * Meet link (conferenceDataVersion=1 on the call); `link` (own link) goes into the location. reminders = minutes.
 */
export function buildEvent({ summary, description, start, durationMinutes, link = null, reminders = [], guestEmail = null, meetRequestId = null }) {
  const startAt = new Date(start);
  const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
  const event = {
    summary,
    description,
    start: { dateTime: startAt.toISOString(), timeZone: CALENDAR_TIME_ZONE },
    end: { dateTime: endAt.toISOString(), timeZone: CALENDAR_TIME_ZONE },
    reminders: { useDefault: false, overrides: reminders.map((minutes) => ({ method: "popup", minutes })) },
    attendees: guestEmail ? [{ email: guestEmail }] : [],
  };
  if (link) event.location = link;
  if (meetRequestId) {
    event.conferenceData = { createRequest: { requestId: meetRequestId, conferenceSolutionKey: { type: "hangoutsMeet" } } };
  }
  return event;
}

/** The Meet link of an event, or null (still pending, or none asked). */
export function meetLinkOf(event) {
  return event?.hangoutLink ?? event?.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null;
}

const eventsUrl = (calendarId, eventId = null) =>
  `${API}/calendars/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ""}`;

/** sendUpdates: "all" only when the interviewer is a guest (owner choice 3); the applicant is never an attendee. */
const query = (sendUpdates) => `?conferenceDataVersion=1&sendUpdates=${sendUpdates}`;

async function eventCall(accessToken, url, method, body) {
  const response = await call(url, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = response.status === 204 ? {} : await json(response);
  if (!response.ok) throw failure(response, data);
  return data;
}

export async function getEvent({ accessToken, calendarId, eventId }) {
  return eventCall(accessToken, eventsUrl(calendarId, eventId), "GET");
}

/**
 * Inserts an event; with a Meet request it waits for the link (up to 3 reads 1 s apart when Google answers
 * "pending"). No link after that → the event is deleted and CalendarError("no_meet") is thrown.
 * Returns { eventId, meetLink, htmlLink }.
 */
export async function insertEvent({ accessToken, calendarId, event, sendUpdates = "none", sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let created = await eventCall(accessToken, `${eventsUrl(calendarId)}${query(sendUpdates)}`, "POST", event);
  if (event.conferenceData) {
    for (let i = 0; i < 3 && !meetLinkOf(created); i += 1) {
      await sleep(1000);
      created = await getEvent({ accessToken, calendarId, eventId: created.id });
    }
    if (!meetLinkOf(created)) {
      await deleteEvent({ accessToken, calendarId, eventId: created.id }).catch(() => {});
      throw new CalendarError("no_meet");
    }
  }
  return { eventId: created.id, meetLink: meetLinkOf(created), htmlLink: created.htmlLink ?? null };
}

/** Patches an event (time, reminders, guest, text, or a new Meet request). 404 / 410 → CalendarError("not_found"). */
export async function patchEvent({ accessToken, calendarId, eventId, event, sendUpdates = "none" }) {
  const updated = await eventCall(accessToken, `${eventsUrl(calendarId, eventId)}${query(sendUpdates)}`, "PATCH", event);
  return { eventId: updated.id, meetLink: meetLinkOf(updated), htmlLink: updated.htmlLink ?? null };
}

/** Deletes an event; an event already gone (404 / 410) counts as deleted. */
export async function deleteEvent({ accessToken, calendarId, eventId, sendUpdates = "none" }) {
  try {
    await eventCall(accessToken, `${eventsUrl(calendarId, eventId)}?sendUpdates=${sendUpdates}`, "DELETE");
  } catch (error) {
    if (error.code !== "not_found") throw error;
  }
}
