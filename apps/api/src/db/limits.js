// Item 87: how long the API waits for the database. Kept apart from pool.js so the repositories can import LONG_QUERY
// while a test replaces the pool.
export const QUERY_TIMEOUT_MS = 20_000; // client-side limit of one query; a timed-out client is destroyed, never reused
export const LONG_QUERY_TIMEOUT_MS = 60_000; // reports, pool matching's candidate list, the seed scripts

/** Third argument of pool.query for a long read: `pool.query(sql, values, LONG_QUERY)` (the pool only, not a client). */
export const LONG_QUERY = Object.freeze({ timeoutMs: LONG_QUERY_TIMEOUT_MS });
