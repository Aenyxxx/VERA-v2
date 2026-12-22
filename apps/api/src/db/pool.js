import pg from "pg";

import { env } from "../config/env.js";
import { isConnectionProblem, isDroppedConnection, isPlainRead, neverReachedServer } from "../lib/connectionErrors.js";
import { logger } from "../lib/logger.js";
import { LONG_QUERY_TIMEOUT_MS, QUERY_TIMEOUT_MS } from "./limits.js";

// Item 87: every wait on the database is bounded, so a bad network gives a quick 503 instead of a hang.

export const POOL_SETTINGS = Object.freeze({
  // The pooler runs in session mode (port 5432; owner check Dec 23, 2026): each client holds a pooler slot. After a
  // Wi-Fi drop the dead clients can keep their slots for a while, so a full set of dead clients plus a full new set
  // (7 + 7 = 14) must fit in the pool size (usually 15).
  max: 7,
  connectionTimeoutMillis: 10_000, // connect (or wait for a free client): fail after 10 s instead of waiting forever
  idleTimeoutMillis: 10_000, // close idle clients before Wi-Fi or a router drops them silently
  keepAlive: true, // the OS probes idle sockets, so a dead one fails early instead of on the next query
  keepAliveInitialDelayMillis: 10_000,
  query_timeout: QUERY_TIMEOUT_MS,
});

/**
 * pg.Pool with one change to pool.query (never inside a transaction: tx.js and the email worker use pool.connect):
 * - a plain read (connectionErrors.isPlainRead) that fails on a dropped connection runs ONCE more (not after a
 *   timeout: that would double the wait);
 * - any other statement that fails on a lost or slow network, after it may have reached the server, is marked
 *   commitUnknown: it may be saved with its answer lost (the error handler then says "check if it was saved").
 * pg-pool already destroys the client after any error (client.release(err)), so a timed-out client never returns.
 * A third argument `{ timeoutMs }` (LONG_QUERY) gives this one query its own limit.
 */
export class VeraPool extends pg.Pool {
  async query(text, values, options) {
    if (typeof values === "function" || typeof options === "function") return super.query(text, values, options);
    const config = options?.timeoutMs ? { text: typeof text === "string" ? text : text.text, values, query_timeout: options.timeoutMs } : null;
    const run = () => (config ? super.query(config) : super.query(text, values));
    try {
      return await run();
    } catch (error) {
      if (!isPlainRead(text)) {
        if (isConnectionProblem(error) && !neverReachedServer(error)) error.commitUnknown = true;
        throw error;
      }
      if (!isDroppedConnection(error)) throw error;
      logger.warn({ code: error.code ?? "CONNECTION_LOST" }, "database read retried after a dropped connection");
      return run();
    }
  }
}

export const pool = new VeraPool({
  connectionString: env.DATABASE_URL,
  // The Supabase pooler's certificate chain is not in Node's default trust store, so ssl: true fails with "self-signed certificate in certificate chain".
  ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : false,
  ...POOL_SETTINGS,
});

// An idle client lost its connection; log without query data and let the pool replace it.
pool.on("error", (error) => {
  logger.error({ code: error.code }, "database pool error");
});

/** Scripts outside the server (seed-admin, seed-applicant, seed-demo): every query gets the long limit. Call first. */
export function useLongQueryLimit() {
  pool.options.query_timeout = LONG_QUERY_TIMEOUT_MS; // read by each new client pg-pool creates
}
