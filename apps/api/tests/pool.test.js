// Item 87: the pool's limits, the one retry of a plain read, commitUnknown on a write whose answer was lost, and a
// real socket that never answers (a local TCP server): the query fails in time and its socket is destroyed.
import net from "node:net";

import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LONG_QUERY, LONG_QUERY_TIMEOUT_MS, QUERY_TIMEOUT_MS } from "../src/db/limits.js";
import { pool, POOL_SETTINGS, useLongQueryLimit, VeraPool } from "../src/db/pool.js";
import { logger } from "../src/lib/logger.js";

const err = (message, extra = {}) => Object.assign(new Error(message), extra);
const dropped = () => err("Connection terminated unexpectedly", { code: "08006" });

afterEach(() => vi.restoreAllMocks());

describe("settings", () => {
  it("bounded waits: connect 10 s, idle 10 s, keep-alive after 10 s, 20 s per query; at most 7 clients (session mode: 7 dead + 7 new fit in 15)", () => {
    expect(POOL_SETTINGS).toEqual({
      max: 7,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 10_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      query_timeout: 20_000,
    });
    expect(QUERY_TIMEOUT_MS).toBe(20_000);
    expect(LONG_QUERY_TIMEOUT_MS).toBe(60_000);
    expect(LONG_QUERY).toEqual({ timeoutMs: 60_000 });
    expect(pool).toBeInstanceOf(VeraPool);
    expect(pool.options).toMatchObject(POOL_SETTINGS);
  });

  it("the seed scripts' useLongQueryLimit gives every new client 60 s", () => {
    const before = pool.options.query_timeout;
    useLongQueryLimit();
    expect(pool.options.query_timeout).toBe(60_000);
    pool.options.query_timeout = before;
  });

  it("an idle client's 'error' is logged with its code only and never throws (the API keeps running)", () => {
    const logError = vi.spyOn(logger, "error").mockImplementation(() => {});
    expect(() => pool.emit("error", err("Connection terminated unexpectedly", { code: "08006", detail: "secret" }))).not.toThrow();
    expect(logError).toHaveBeenCalledWith({ code: "08006" }, "database pool error");
  });
});

describe("VeraPool.query", () => {
  const fresh = () => new VeraPool({ max: 1 });
  const spyBase = () => vi.spyOn(pg.Pool.prototype, "query");

  it("a plain read that loses its connection runs once more; the second answer is returned; the code is logged", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const base = spyBase().mockRejectedValueOnce(dropped()).mockResolvedValueOnce({ rows: [{ ok: 1 }] });
    await expect(fresh().query("select 1 as ok from t where id = $1", [1])).resolves.toEqual({ rows: [{ ok: 1 }] });
    expect(base).toHaveBeenCalledTimes(2);
    expect(base.mock.calls[1]).toEqual(["select 1 as ok from t where id = $1", [1]]);
    expect(warn).toHaveBeenCalledWith({ code: "08006" }, "database read retried after a dropped connection");
  });

  it("only ONE retry: a second dropped connection is thrown (a read: never commitUnknown)", async () => {
    vi.spyOn(logger, "warn").mockImplementation(() => {});
    const second = err("read ECONNRESET", { code: "ECONNRESET" });
    const base = spyBase().mockRejectedValueOnce(dropped()).mockRejectedValueOnce(second);
    await expect(fresh().query("select 1")).rejects.toBe(second);
    expect(base).toHaveBeenCalledTimes(2);
    expect(second.commitUnknown).toBeUndefined();
  });

  it("a read that timed out is not retried (that would double the wait)", async () => {
    const slow = err("Query read timeout");
    const base = spyBase().mockRejectedValueOnce(slow);
    await expect(fresh().query("select 1")).rejects.toBe(slow);
    expect(base).toHaveBeenCalledTimes(1);
    expect(slow.commitUnknown).toBeUndefined();
  });

  it.each([
    ["an insert", "insert into public.resume_draft (user_account_id) values ($1)"],
    ["an update", "update public.applicant set first_name = $2 where applicant_id = $1"],
    ["a delete", "delete from public.resume_draft where user_account_id = $1"],
    ["a locking read", "select 1 from public.applicant where applicant_id = $1 for update"],
    ["set_config", "select set_config('vera.actor_id', $1, true)"],
    ["a CTE that inserts", "with x as (insert into t values (1) returning id) select * from x"],
  ])("%s that loses its connection is NEVER retried, and is marked commitUnknown (its answer was lost)", async (_label, sql) => {
    const lost = dropped();
    const base = spyBase().mockRejectedValueOnce(lost);
    await expect(fresh().query(sql, [1])).rejects.toBe(lost);
    expect(base).toHaveBeenCalledTimes(1);
    expect(lost.commitUnknown).toBe(true);
  });

  it("a write that timed out is commitUnknown too", async () => {
    const slow = err("Query read timeout");
    spyBase().mockRejectedValueOnce(slow);
    await expect(fresh().query("update t set a = 1")).rejects.toBe(slow);
    expect(slow.commitUnknown).toBe(true);
  });

  it("a write that never reached the server (connect timeout, refused) is a known failure: not commitUnknown", async () => {
    for (const error of [err("timeout exceeded when trying to connect"), err("connect ECONNREFUSED", { code: "ECONNREFUSED" })]) {
      spyBase().mockRejectedValueOnce(error);
      await expect(fresh().query("update t set a = 1")).rejects.toBe(error);
      expect(error.commitUnknown).toBeUndefined();
    }
  });

  it.each([
    ["SQLSTATE 53300", () => err("sorry, too many clients already", { code: "53300" })],
    ["the pooler's 'max client connections reached'", () => err("(EMAXCONN) max client connections reached, limit: 15")],
  ])("the pooler is full (%s): a write is NOT commitUnknown (nothing reached the server) and nothing is retried", async (_label, make) => {
    const write = make();
    const base = spyBase().mockRejectedValueOnce(write);
    await expect(fresh().query("update t set a = 1")).rejects.toBe(write);
    expect(write.commitUnknown).toBeUndefined();
    expect(base).toHaveBeenCalledTimes(1);

    const read = make();
    base.mockRejectedValueOnce(read);
    await expect(fresh().query("select 1")).rejects.toBe(read);
    expect(base).toHaveBeenCalledTimes(2); // the read was not run a second time
  });

  it("a server error on a write is thrown as it is (not commitUnknown, no retry)", async () => {
    const refused = err("duplicate key", { code: "23505" });
    const base = spyBase().mockRejectedValueOnce(refused);
    await expect(fresh().query("insert into t values (1)")).rejects.toBe(refused);
    expect(base).toHaveBeenCalledTimes(1);
    expect(refused.commitUnknown).toBeUndefined();
  });

  it("LONG_QUERY: the query goes as a config object with its own 60 s limit (and is still retried once as a read)", async () => {
    vi.spyOn(logger, "warn").mockImplementation(() => {});
    const base = spyBase().mockRejectedValueOnce(dropped()).mockResolvedValueOnce({ rows: [] });
    await fresh().query("select count(*) from public.application", [1], LONG_QUERY);
    expect(base.mock.calls).toEqual([
      [{ text: "select count(*) from public.application", values: [1], query_timeout: 60_000 }],
      [{ text: "select count(*) from public.application", values: [1], query_timeout: 60_000 }],
    ]);
  });

  it("the callback form is passed through unchanged", async () => {
    const base = spyBase().mockImplementation(() => undefined);
    const callback = () => {};
    fresh().query("select 1", [], callback);
    expect(base).toHaveBeenCalledWith("select 1", [], callback);
  });
});

// A local TCP server. "silent": accepts and never answers. "handshake": answers the startup (AuthenticationOk +
// ReadyForQuery) and then never answers a query. It counts the sockets the pool opened and closed.
async function fakeServer(mode) {
  const stats = { opened: 0, closed: 0 };
  const server = net.createServer((socket) => {
    stats.opened += 1;
    let started = false;
    socket.on("data", () => {
      if (mode !== "handshake" || started) return; // never answer a query
      started = true;
      const authOk = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0]);
      const ready = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]);
      socket.write(Buffer.concat([authOk, ready]));
    });
    socket.on("error", () => {});
    socket.on("close", () => {
      stats.closed += 1;
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const stop = () => new Promise((resolve) => server.close(resolve));
  return { port, stats, stop };
}
const waitFor = async (check, ms = 2_000) => {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
};

describe("a socket that never answers (local TCP server)", () => {
  it("a query on a connection that never answers fails at the query limit; its socket is destroyed, not reused, not retried", async () => {
    const server = await fakeServer("handshake");
    const test = new VeraPool({ host: "127.0.0.1", port: server.port, user: "t", database: "t", ssl: false, max: 1, query_timeout: 300, connectionTimeoutMillis: 2_000 });
    const started = Date.now();
    await expect(test.query("select 1")).rejects.toThrow("Query read timeout");
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(250);
    expect(elapsed).toBeLessThan(1_500);
    await waitFor(() => server.stats.closed === 1);
    expect(server.stats).toEqual({ opened: 1, closed: 1 }); // destroyed, and a timeout is not retried
    expect(test.totalCount).toBe(0); // nothing went back to the pool
    await test.end();
    await server.stop();
  });

  it("a server that accepts the connection and never answers fails at the connect limit (not retried)", async () => {
    const server = await fakeServer("silent");
    const test = new VeraPool({ host: "127.0.0.1", port: server.port, user: "t", database: "t", ssl: false, max: 1, connectionTimeoutMillis: 300 });
    const started = Date.now();
    await expect(test.query("select 1")).rejects.toThrow(/timeout/i);
    expect(Date.now() - started).toBeLessThan(1_500);
    await waitFor(() => server.stats.closed === 1);
    expect(server.stats).toEqual({ opened: 1, closed: 1 });
    expect(test.totalCount).toBe(0);
    await test.end();
    await server.stop();
  });
});
