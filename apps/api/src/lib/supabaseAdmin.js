// Server-only Supabase client (secret key). Used to verify access tokens and manage auth users.
import { createClient } from "@supabase/supabase-js";

import { env } from "../config/env.js";

// Item 87: every Supabase call has a limit, so a bad network gives a 503 instead of a hang. A request that runs out
// fails with a TimeoutError (auth-js: AuthRetryableFetchError; storage-js: StorageUnknownError).
export const AUTH_TIMEOUT_MS = 10_000; // the token check and the other Auth reads
// An admin write (create, update, ban, delete a user) cut off early may still be done by Supabase; the next try would
// then hear "email already used". So these wait longer.
export const AUTH_ADMIN_WRITE_TIMEOUT_MS = 30_000;
export const STORAGE_TIMEOUT_MS = 15_000; // copy, remove, signed links (small JSON requests)
export const FILE_TIMEOUT_MS = 60_000; // an upload or a download (a 10 MB file on slow Wi-Fi)

/**
 * The limit of one Supabase request: an Auth admin write, another Auth call, a file's bytes (a GET, or a body that is
 * not text) or another storage call.
 */
export function timeoutFor(input, init = {}) {
  const url = String(input?.url ?? input);
  const method = String(init.method ?? input?.method ?? "GET").toUpperCase();
  if (url.includes("/auth/v1/admin/") && method !== "GET") return AUTH_ADMIN_WRITE_TIMEOUT_MS;
  if (url.includes("/auth/v1/")) return AUTH_TIMEOUT_MS;
  const fileBytes = method === "GET" || (init.body != null && typeof init.body !== "string");
  return fileBytes ? FILE_TIMEOUT_MS : STORAGE_TIMEOUT_MS;
}

/** fetch with the limit above; a signal the caller passed still works (whichever ends first). */
export function timedFetch(input, init = {}) {
  const limit = AbortSignal.timeout(timeoutFor(input, init));
  return fetch(input, { ...init, signal: init.signal ? AbortSignal.any([init.signal, limit]) : limit });
}

export const supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: timedFetch },
});

/**
 * Items 93 + 94: a new Auth client for one password-reset step (send the code, check it). verifyOtp keeps the session
 * it gets inside the client that called it, so it never runs on supabaseAdmin (whose storage and database calls would
 * then carry that user's token). This client stores nothing, refreshes nothing and is dropped after the step.
 */
export function newAuthClient() {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit" },
    global: { fetch: timedFetch },
  });
}
