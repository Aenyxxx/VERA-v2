import { isConnectionProblem } from "../lib/connectionErrors.js";
import { dbErrorInfo } from "../lib/dbErrorInfo.js";
import { logger } from "../lib/logger.js";
import { pool } from "./pool.js";

// Item 87: one query, so the limit is set before the first statement. SET LOCAL lasts for this transaction only and
// changes nothing in the database: if the network dies mid-transaction, the server ends the idle transaction after
// 60 s (SQLSTATE 25P03) and releases its row locks, so a retry is not blocked by a transaction nobody will finish.
export const BEGIN_SQL = "BEGIN; SET LOCAL idle_in_transaction_session_timeout = '60s'";

/**
 * Runs fn(client) in one transaction. Sets vera.actor_id (transaction-local) so the
 * status-history trigger records who made the change; null actor = system job.
 * Call the svc BEFORE this, never inside it.
 * pg-pool removes its own 'error' listener while a client is checked out, so a connection lost mid-transaction would
 * be an uncaught 'error' event and stop the whole API; the listener below only logs it. The failing query still
 * rejects, so the request's error goes to the error handler as before. Only a broken connection is closed; after a
 * business error (e.g. a 409 thrown inside fn) the ROLLBACK works and the connection is reused.
 * Item 87: after a lost or slow connection (connectionErrors.isConnectionProblem) no ROLLBACK is sent: the socket is
 * dead, or stuck behind the query that timed out, so a ROLLBACK would only wait again. The client is destroyed and
 * the server rolls back when the socket closes. If that happens to the COMMIT itself, the result is unknown: the
 * error gets commitUnknown = true (the caller checks by a read whether it was saved; see connectionErrors.commitUnknown).
 * @template T
 * @param {string|null} actorId user_account_id of the person acting
 * @param {(client: import("pg").PoolClient) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withTransaction(actorId, fn) {
  const client = await pool.connect();
  let failed;
  let broken = false; // the connection itself is lost: it is closed at release instead of going back to the pool
  let committing = false;
  const onClientError = (error) => {
    broken = true;
    logger.error(dbErrorInfo(error), "database connection lost during a transaction");
  };
  client.on("error", onClientError);
  try {
    await client.query(BEGIN_SQL);
    if (actorId) {
      await client.query("select set_config('vera.actor_id', $1, true)", [actorId]);
    }
    const result = await fn(client);
    committing = true;
    await client.query("COMMIT");
    return result;
  } catch (error) {
    failed = error;
    if (isConnectionProblem(error)) {
      broken = true;
      if (committing) error.commitUnknown = true;
    } else {
      // On a lost connection the ROLLBACK fails too: keep the first error, and mark the connection broken.
      await client.query("ROLLBACK").catch(() => {
        broken = true;
      });
    }
    throw error;
  } finally {
    client.removeListener("error", onClientError);
    client.release(broken ? (failed ?? new Error("connection lost")) : undefined);
  }
}
