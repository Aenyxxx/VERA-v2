// The only way the web talks to VERA data: REST calls to apps/api with the Supabase access token.
// Responses are { data } (lists: { data, meta }); errors are { error: { code, message, details? } } (TRD §4).
import { isAuthRetryableFetchError } from "@supabase/supabase-js";

import { clearAllDrafts } from "./formDrafts";
import { supabase } from "./supabase";

const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:5000/api";

// Item 87: the browser always waits longer than the API's own worst case, so the API's answer (a 503 "Connection
// problem") arrives first and a button never stays busy. Nothing is ever sent again automatically.
export const REQUEST_TIMEOUT_MS = 60_000;
export const LONG_REQUEST_TIMEOUT_MS = 180_000;
// Requests that call the svc (60 s), Google, a 60 s report query or a file download (60 s), besides every upload.
const LONG_REQUESTS = [
  ["POST", /^\/applicant\/profile\/confirm$/], // storage copy + transaction + the check read
  ["POST", /^\/applicant\/resume\/replace$/], // svc /match + storage copy + transaction
  ["POST", /^\/applicant\/applications$/], // apply: svc /match
  // a profile edit / employment save builds a data version (prepareEdit → prepareVersion), which calls svc /match when
  // the rebuilt matching input differs from the stored one (by design never; not provable for an older version)
  ["PATCH", /^\/applicant\/profile$/],
  ["PUT", /^\/applicant\/employment$/],
  ["PATCH", /^\/admin\/endorsement-items\/[^/]+\/outcome$/], // Not hired: the automatic rematch (svc)
  ["POST", /^\/admin\/interviews$/], // Google Meet before the transaction
  ["PATCH", /^\/admin\/interviews\/[^/]+$/],
  ["POST", /^\/admin\/interviews\/[^/]+\/reschedule\/approve$/],
  ["GET", /^\/admin\/reports(\/deployed)?(\?|$)/], // the 60 s report queries
  ["GET", /^\/admin\/reports\/(export|deployed)\.csv(\?|$)/],
  // storage downloads: the score sheet PDF with the resume and the Word resume (item 92; the packet is removed)
  ["GET", /^\/admin\/applications\/[^/]+\/score-sheet(\.pdf|\/resume)$/],
  // an account create or change: a Supabase Auth admin write (30 s) plus the token check, the transaction and the
  // clean-up (create / edit / status of staff and client accounts; an applicant account's status bans or unbans)
  ["POST", /^\/admin\/users$/],
  ["PATCH", /^\/admin\/users\/[^/]+(\/status)?$/],
  ["POST", /^\/admin\/client-accounts$/],
  ["PATCH", /^\/admin\/client-accounts\/[^/]+(\/status)?$/],
  ["PATCH", /^\/admin\/applicants\/[^/]+\/account$/],
  ["POST", /^\/auth\/password-reset\/save$/], // items 93 + 94: the new password is an Auth admin write
];

/** Item 87: the browser's limit for one request (every upload, and LONG_REQUESTS, get the long one). */
export function requestTimeoutFor(method, path, body) {
  if (body instanceof FormData) return LONG_REQUEST_TIMEOUT_MS;
  return LONG_REQUESTS.some(([m, pattern]) => m === method && pattern.test(path)) ? LONG_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}

const networkError = () => new ApiError(0, "NETWORK", "Can't reach VERA right now. Check your connection and try again.");

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request(method, path, body, { raw = false } = {}) {
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  // Item 87: an expired token whose refresh failed on the network. Supabase keeps the session, so this is a connection
  // problem: the API is not called (it would answer 401 "Missing access token" and sign the user out).
  if (!session && sessionError && isAuthRetryableFetchError(sessionError)) throw networkError();

  const headers = {};
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined || isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(requestTimeoutFor(method, path, body)), // item 87
    });
  } catch {
    throw networkError(); // no answer, or the limit above ran out: never a sign-out
  }

  if (raw && response.ok) return response; // a file (download): the caller reads the body (api.download)
  // Item 87: the body is read under the same time limit and can be cut off (the limit, or Wi-Fi). An OK answer whose
  // body cannot be read is the NETWORK error, never a success without data; a 204 has no body. An error answer whose
  // body cannot be read keeps its status with the default message (as before).
  let payload = null;
  if (response.status !== 204) {
    try {
      payload = await response.json();
    } catch {
      if (response.ok) throw networkError();
    }
  }

  if (!response.ok) {
    const error = payload?.error ?? {};
    // Expired or unknown session: sign out so the guards send the user to /login. Item 72: the form drafts go first.
    // Item 87: only a 401 does this; the API answers a bad connection with 503, never 401.
    if (response.status === 401) {
      clearAllDrafts();
      await supabase.auth.signOut();
    }
    throw new ApiError(
      response.status,
      error.code ?? "INTERNAL",
      error.message ?? "Something went wrong. Please try again.",
      error.details,
    );
  }
  return payload;
}

export const api = {
  /** GET → data */
  get: async (path) => (await request("GET", path))?.data,
  /** GET a paginated list → { data, meta } */
  list: (path) => request("GET", path),
  post: async (path, body) => (await request("POST", path, body))?.data,
  put: async (path, body) => (await request("PUT", path, body))?.data,
  patch: async (path, body) => (await request("PATCH", path, body))?.data,
  delete: async (path) => (await request("DELETE", path))?.data,
  /**
   * GET a file → { blob, filename, headers } (filename from Content-Disposition; `headers` = the response's Headers,
   * e.g. the score sheet's X-Resume, item 92; errors like every other call).
   */
  download: async (path) => {
    const response = await request("GET", path, undefined, { raw: true });
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? "download";
    let blob;
    try {
      blob = await response.blob(); // item 87: cut off while reading → the NETWORK error, never a broken file
    } catch {
      throw networkError();
    }
    return { blob, filename, headers: response.headers };
  },
};

/** Saves a downloaded file through a temporary object URL (the browser's normal download). */
export function saveFile({ blob, filename }) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
