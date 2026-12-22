import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { ACCOUNT_STATUS } from "@vera/shared";

import { connectionProblem, forbidden, unauthenticated } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { supabaseAdmin } from "../lib/supabaseAdmin.js";
import { findAccountById } from "../modules/me/me.repository.js";

// Item 87: a check that failed this fast was refused at once (a dropped socket), so one more try costs little; a
// slower failure (up to the 10 s Auth timeout, supabaseAdmin.js) is not tried again.
export const FAST_FAILURE_MS = 3_000;

/**
 * Item 87: Supabase's own answer that the token is not valid: a missing session, or a 4xx except 408 (timeout) and
 * 429 (too many requests). Only this signs the user out (401); a network error, a timeout, a 5xx or an answer that is
 * not JSON (AuthUnknownError) is a connection problem (503).
 */
export function isBadToken(error) {
  if (isAuthSessionMissingError(error)) return true;
  const status = Number(error?.status);
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

async function checkToken(token) {
  const started = Date.now();
  const first = await supabaseAdmin.auth.getUser(token);
  if (!first.error || isBadToken(first.error) || Date.now() - started >= FAST_FAILURE_MS) return first;
  return supabaseAdmin.auth.getUser(token);
}

// Verifies the Supabase access token and loads the VERA account (FR-AUTH-08). Sets req.auth.
export async function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization ?? "").split(" ");
  if (scheme !== "Bearer" || !token) {
    throw unauthenticated("Missing access token");
  }

  const { data, error } = await checkToken(token);
  if (error && !isBadToken(error)) {
    logger.warn({ name: error.name, status: error.status }, "sign-in check: connection problem");
    throw connectionProblem();
  }
  if (error || !data?.user) {
    throw unauthenticated("Your session has expired. Please sign in again.");
  }

  // user_account exists only after the email is confirmed (DB trigger).
  const account = await findAccountById(data.user.id);
  if (!account) {
    throw unauthenticated("No VERA account for this sign-in. Confirm your email first.");
  }
  if (account.accountStatus !== ACCOUNT_STATUS.ACTIVE) {
    throw forbidden("Your account is deactivated. Contact the agency.");
  }

  req.auth = {
    userId: account.userId,
    email: account.email,
    role: account.role,
    fullName: account.fullName,
  };
  next();
}
