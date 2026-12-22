// Item 87: which failures are a lost or slow network (the API answers 503 "Connection problem") and which database
// reads may safely run a second time. Used by db/pool.js, db/tx.js, the error handler, storage and the services that
// undo a step outside the database after a failed save.

export const CONNECTION_MESSAGE = "Connection problem. Please try again.";
// A write whose answer was lost: it may or may not be saved (a lost COMMIT, or one statement through pool.query).
export const CHECK_SAVED_MESSAGE = "Connection problem. Please check if it was saved before trying again.";

// The socket broke or the host could not be reached. ETIMEDOUT is a timeout (below), never retried.
const DROPPED_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "EPIPE", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "ENETDOWN",
  "EAUTHTIMEOUT", "UND_ERR_SOCKET",
]);
// SQLSTATE: 08xxx connection exception; 57P01-57P03 server shutting down / starting; 25P03 the server ended an idle
// transaction (db/tx.js sets idle_in_transaction_session_timeout).
const DROPPED_SQLSTATE = /^(08\d{3}|57P0[123]|25P03)$/;
const DROPPED_MESSAGES = [
  /connection terminated unexpectedly/i,
  /client has encountered a connection error and is not queryable/i,
  /client was closed and is not queryable/i,
  /^fetch failed$/i,
];
const TIMEOUT_MESSAGES = [
  /query read timeout/i,
  /connection terminated due to connection timeout/i,
  /timeout exceeded when trying to connect/i,
];
// The pooler (or Postgres) is full: no slot for a new client. A connection problem (503), never retried at once (the
// slots free up only when the dead clients time out), and nothing reached the server.
const POOLER_FULL_MESSAGE = /max clients reached|max client connections reached/i;
const poolerFullAlone = (e) => e.code === "53300" || POOLER_FULL_MESSAGE.test(String(e.message ?? ""));
// Failures that happen before anything reached the database server, so a write surely did not run.
const NOT_SENT_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);
const NOT_SENT_MESSAGES = [/connection terminated due to connection timeout/i, /timeout exceeded when trying to connect/i];

// The error itself and, one level down, what it wraps (undici's "fetch failed" → cause; storage-js → originalError).
const layers = (error) => [error, error?.cause, error?.originalError].filter((e) => e && typeof e === "object");

function droppedAlone(e) {
  return DROPPED_CODES.has(e.code) || DROPPED_SQLSTATE.test(String(e.code ?? "")) || DROPPED_MESSAGES.some((re) => re.test(String(e.message ?? "")));
}

function timeoutAlone(e) {
  return e.name === "TimeoutError" || e.code === "ETIMEDOUT" || TIMEOUT_MESSAGES.some((re) => re.test(String(e.message ?? "")));
}

/** The connection was lost or never made (not a timeout, not a full pooler). Only these may retry a plain read once. */
export function isDroppedConnection(error) {
  const all = layers(error);
  return all.some(droppedAlone) && !all.some(timeoutAlone) && !all.some(poolerFullAlone);
}

/** The pooler has no free slot (SQLSTATE 53300 or the pooler's "max client connections reached"). */
export function isPoolerFull(error) {
  return layers(error).some(poolerFullAlone);
}

/** A limit ran out (query read timeout, connect timeout, an aborted fetch's TimeoutError, ETIMEDOUT). */
export function isTimeout(error) {
  return layers(error).some(timeoutAlone);
}

/**
 * A lost or slow network: the API answers 503. Not when the browser cancelled its own request (body-parser's
 * "request aborted", type request.aborted): that keeps today's answer.
 */
export function isConnectionProblem(error) {
  if (error?.type === "request.aborted") return false;
  return layers(error).some((e) => droppedAlone(e) || timeoutAlone(e) || poolerFullAlone(e));
}

/**
 * The failure happened before the request reached the database server (connect timeout, refused, unknown host, the
 * pooler full).
 */
export function neverReachedServer(error) {
  return layers(error).some(
    (e) => NOT_SENT_CODES.has(e.code) || NOT_SENT_MESSAGES.some((re) => re.test(String(e.message ?? ""))) || poolerFullAlone(e),
  );
}

/** db/tx.js (a lost COMMIT) and db/pool.js (one write whose answer was lost) set this: saved or not is unknown. */
export const commitUnknown = (error) => error?.commitUnknown === true;

// isPlainRead: whole words only (\b), after the SQL comments are removed and leading space trimmed, so updated_at,
// locked_at or "skip locked" never count. A false "not a read" only means "no retry", the safe direction.
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /--[^\n]*/g;
const READ_START = /^(select|with)\b/i;
const SIDE_EFFECT =
  /\b(insert|update|delete|merge|truncate|lock|set_config|nextval|setval|pg_notify)\b|\bpg_advisory_\w+|\bfor\s+(update|no\s+key\s+update|share|key\s+share)\b/i;

/** A select (or a with … select) that changes nothing and locks nothing: safe to run a second time. */
export function isPlainRead(text) {
  const sql = String(typeof text === "string" ? text : (text?.text ?? ""))
    .replace(BLOCK_COMMENT, " ")
    .replace(LINE_COMMENT, " ")
    .trim();
  return READ_START.test(sql) && !SIDE_EFFECT.test(sql);
}
