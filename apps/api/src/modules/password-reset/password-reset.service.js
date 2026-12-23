// Items 93 + 94 (owner, Dec 24, 2026): Forgot password, for admin and applicant accounts only (HR and client passwords
// are managed by the admin, decisions 22 / 59). The API decides who may reset, at each of the three steps, and the
// browser never holds a Supabase session for it: the code is checked here, the recovery session it gives is ended at
// once, and the browser gets only a one-time reset ticket. Logs carry user ids, error names, codes and statuses only
// (never the email, the code, the ticket or a password).
import { createHash, randomBytes } from "node:crypto";

import { ACCOUNT_STATUS, ROLES } from "@vera/shared";

import { AppError, connectionProblem, notFound, validationError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { newAuthClient, supabaseAdmin } from "../../lib/supabaseAdmin.js";
import { isBadToken } from "../../middleware/authenticate.js";
import { findAccountById } from "../me/me.repository.js";

import { authUserExists, findAccountByEmail } from "./password-reset.repository.js";

export const TICKET_TTL_MS = 10 * 60 * 1000; // from a correct code to Save password

export const NO_ACCOUNT = "No account uses this email.";
export const ADMIN_MANAGED = "Your password is managed by the admin. Please contact the admin.";
export const CONTACT_ADMIN = "Please contact the admin.";
export const WRONG_CODE = "The code is wrong or has expired. Check it, or send a new code."; // the sign-up text
export const RESET_EXPIRED = "This reset has expired. Please start again.";
export const TOO_MANY = "Too many tries. Wait a few minutes and try again.";

const RESETTABLE_ROLES = [ROLES.ADMIN, ROLES.APPLICANT];

const adminManaged = () => new AppError(403, "ADMIN_MANAGED", ADMIN_MANAGED);
const contactAdmin = () => new AppError(403, "CONTACT_ADMIN", CONTACT_ADMIN);
const resetExpired = () => new AppError(400, "RESET_EXPIRED", RESET_EXPIRED);

/** The role first (a deactivated HR account still hears that the admin manages its password), then the status. */
function assertResettable(account) {
  if (!RESETTABLE_ROLES.includes(account.role)) throw adminManaged();
  if (account.accountStatus !== ACCOUNT_STATUS.ACTIVE) throw contactAdmin();
}

/** The account of this email, if it may reset its password; otherwise the owner's message for it. */
async function resettableAccount(email) {
  const account = await findAccountByEmail(email);
  if (!account) {
    // No VERA account: an applicant who never entered the sign-up code, or nobody at all.
    if (await authUserExists(email)) throw contactAdmin();
    throw notFound(NO_ACCOUNT);
  }
  assertResettable(account);
  return account;
}

/**
 * What a Supabase failure becomes: too many tries (429); a lost or slow network, a 5xx or a 408 (503 CONNECTION,
 * item 87: Supabase's own 4xx answers are the only refusals); otherwise `refusal`.
 */
function supabaseFailure(error, refusal) {
  if (Number(error?.status) === 429) return new AppError(429, "BUSINESS_RULE", TOO_MANY);
  if (!isBadToken(error)) return connectionProblem();
  return refusal;
}

const logFields = (userId, error) => ({ userId, name: error.name, code: error.code, status: error.status });

// ---------------------------------------------------------------- reset tickets (memory only, like calendar states)

const tickets = new Map(); // sha256(ticket) → { userId, expiresAt }
const sha256 = (text) => createHash("sha256").update(text).digest("base64url");

/** Tests only: forget every ticket (as an API restart would). */
export function _forgetTickets() {
  tickets.clear();
}

/** Tests only: how many tickets this account holds. */
export function _ticketsOf(userId) {
  return [...tickets.values()].filter((entry) => entry.userId === userId).length;
}

function dropTicketsOf(userId) {
  for (const [key, entry] of tickets) if (entry.userId === userId) tickets.delete(key);
}

/** One live ticket per account: a new one replaces any older ticket of the same user. */
function issueTicket(userId, now) {
  for (const [key, entry] of tickets) if (entry.expiresAt <= now) tickets.delete(key);
  dropTicketsOf(userId);
  const ticket = randomBytes(32).toString("base64url");
  tickets.set(sha256(ticket), { userId, expiresAt: now + TICKET_TTL_MS });
  return ticket;
}

// ---------------------------------------------------------------- the three steps

/** POST /api/auth/password-reset/request: Supabase emails the 6-digit code (Reset Password template, {{ .Token }}). */
export async function requestCode(email) {
  const account = await resettableAccount(email);
  const { error } = await newAuthClient().auth.resetPasswordForEmail(email);
  if (error) {
    logger.warn(logFields(account.userId, error), "password reset: code not sent");
    throw supabaseFailure(error, new AppError(502, "AUTH_PROVIDER", "We couldn't send the code. Please try again."));
  }
  return { sent: true };
}

/** POST /api/auth/password-reset/verify: checks the code here (never in the browser) → a reset ticket. */
export async function verifyCode(email, code, now = Date.now()) {
  const account = await resettableAccount(email);
  // A throwaway client: verifyOtp keeps the session it gets inside the client that called it (lib/supabaseAdmin.js).
  const { data, error } = await newAuthClient().auth.verifyOtp({ email, token: code, type: "recovery" });
  if (error) {
    logger.warn(logFields(account.userId, error), "password reset: code refused");
    throw supabaseFailure(error, new AppError(400, "WRONG_CODE", WRONG_CODE));
  }

  // The recovery session never leaves the API and is ended at once (this session only; the save ends every one). A
  // failed end is only logged: nobody holds its tokens, and the save deletes every session of the account anyway.
  const accessToken = data?.session?.access_token;
  if (accessToken) {
    const { error: endError } = await supabaseAdmin.auth.admin.signOut(accessToken, "local");
    if (endError) logger.warn(logFields(account.userId, endError), "password reset: recovery session not ended");
  }
  if (data?.user?.id !== account.userId) {
    logger.error({ userId: account.userId }, "password reset: the code is not this account's");
    throw contactAdmin();
  }
  return { ticket: issueTicket(account.userId, now) };
}

/**
 * POST /api/auth/password-reset/save: the account is read and checked again, then Supabase sets the password. Setting
 * it through the admin API deletes every session of the account in the same step (Supabase Auth: UpdatePassword →
 * Logout), so every device is signed out and nobody is signed in, this browser included.
 */
export async function savePassword(ticket, password, now = Date.now()) {
  const key = sha256(ticket);
  const entry = tickets.get(key);
  if (!entry || entry.expiresAt <= now) {
    tickets.delete(key);
    throw resetExpired();
  }

  const account = await findAccountById(entry.userId);
  try {
    if (!account) throw contactAdmin();
    assertResettable(account);
  } catch (refused) {
    dropTicketsOf(entry.userId);
    throw refused;
  }

  const { error } = await supabaseAdmin.auth.admin.updateUserById(account.userId, { password });
  if (error) {
    // The ticket stays: another password, or the same one after a lost connection, can still be saved with it.
    logger.warn(logFields(account.userId, error), "password reset: password not saved");
    if (error.code === "weak_password") throw validationError("This password is too weak. Choose another one.");
    throw supabaseFailure(error, new AppError(502, "AUTH_PROVIDER", "We couldn't change the password. Please try again."));
  }
  dropTicketsOf(account.userId); // used: every ticket of this account ends
  return { passwordChanged: true };
}
