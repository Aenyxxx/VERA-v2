import { EventEmitter } from "node:events";

import { beforeEach, describe, expect, it, vi } from "vitest";

// An EventEmitter like a real pg client: an 'error' event with no listener throws.
const client = Object.assign(new EventEmitter(), { query: vi.fn(), release: vi.fn() });
vi.mock("../src/db/pool.js", () => ({ pool: { connect: vi.fn(async () => client) } }));

const { BEGIN_SQL, withTransaction } = await import("../src/db/tx.js");
const { logger } = await import("../src/lib/logger.js");
const { dbErrorInfo } = await import("../src/lib/dbErrorInfo.js");

const statements = () => client.query.mock.calls.map(([sql]) => sql);

describe("withTransaction", () => {
  beforeEach(() => {
    client.query.mockReset().mockResolvedValue({ rows: [] });
    client.release.mockReset();
    client.removeAllListeners("error");
  });

  it("sets vera.actor_id, runs fn, and commits", async () => {
    const result = await withTransaction("actor-1", async (c) => {
      await c.query("update x");
      return 42;
    });

    expect(result).toBe(42);
    // item 87: BEGIN and the transaction-local idle limit go as ONE query (changed from "BEGIN")
    expect(statements()).toEqual([
      "BEGIN; SET LOCAL idle_in_transaction_session_timeout = '60s'",
      "select set_config('vera.actor_id', $1, true)",
      "update x",
      "COMMIT",
    ]);
    expect(statements()[0]).toBe(BEGIN_SQL);
    expect(client.query.mock.calls[1][1]).toEqual(["actor-1"]);
    expect(client.release).toHaveBeenCalledOnce();
    expect(client.release).toHaveBeenCalledWith(undefined); // a healthy connection goes back to the pool
  });

  it("skips set_config for a system job (null actor)", async () => {
    await withTransaction(null, async () => {});
    expect(statements()).toEqual([BEGIN_SQL, "COMMIT"]); // item 87: was ["BEGIN", "COMMIT"]
  });

  it("a business error (e.g. a 409) rolls back, rethrows, and releases the healthy connection for reuse", async () => {
    const conflict = Object.assign(new Error("boom"), { status: 409 });
    await expect(
      withTransaction("actor-1", async () => {
        throw conflict;
      }),
    ).rejects.toThrow("boom");

    expect(statements().at(-1)).toBe("ROLLBACK");
    expect(statements()).not.toContain("COMMIT");
    expect(client.release).toHaveBeenCalledOnce();
    expect(client.release).toHaveBeenCalledWith(undefined); // the ROLLBACK worked: no reconnect to the pooler
  });

  it("a failed ROLLBACK marks the connection broken: it is closed (release with the error) and the first error is thrown", async () => {
    const lost = Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
    client.query.mockImplementation(async (sql) => {
      if (sql === "update x") throw lost;
      if (sql === "ROLLBACK") throw new Error("Client was closed and is not queryable");
      return { rows: [] };
    });

    await expect(withTransaction("actor-1", (c) => c.query("update x"))).rejects.toBe(lost);
    expect(client.release).toHaveBeenCalledWith(lost);
    // item 87 (added): a lost connection sends no ROLLBACK at all, and it happened before COMMIT: not commitUnknown
    expect(statements()).not.toContain("ROLLBACK");
    expect(lost.commitUnknown).toBeUndefined();
  });

  it("item 87: a server error whose ROLLBACK then fails still closes the connection (the old coverage of a failed ROLLBACK)", async () => {
    const refused = Object.assign(new Error("duplicate key"), { code: "23505" });
    client.query.mockImplementation(async (sql) => {
      if (sql === "update x") throw refused;
      if (sql === "ROLLBACK") throw new Error("Client was closed and is not queryable");
      return { rows: [] };
    });

    await expect(withTransaction("actor-1", (c) => c.query("update x"))).rejects.toBe(refused);
    expect(statements().at(-1)).toBe("ROLLBACK");
    expect(client.release).toHaveBeenCalledWith(refused);
    expect(refused.commitUnknown).toBeUndefined();
  });

  it("item 87: a COMMIT lost on the network → commitUnknown, no ROLLBACK, the client destroyed", async () => {
    const lost = Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
    client.query.mockImplementation(async (sql) => {
      if (sql === "COMMIT") throw lost;
      return { rows: [] };
    });

    await expect(withTransaction("actor-1", (c) => c.query("update x"))).rejects.toBe(lost);
    expect(lost.commitUnknown).toBe(true);
    expect(statements()).not.toContain("ROLLBACK");
    expect(client.release).toHaveBeenCalledWith(lost);
  });

  it("item 87: a COMMIT that times out → commitUnknown too", async () => {
    const slow = new Error("Query read timeout");
    client.query.mockImplementation(async (sql) => {
      if (sql === "COMMIT") throw slow;
      return { rows: [] };
    });
    await expect(withTransaction(null, async () => {})).rejects.toBe(slow);
    expect(slow.commitUnknown).toBe(true);
    expect(client.release).toHaveBeenCalledWith(slow);
  });

  it("item 87: a COMMIT the server refuses (a deferred check) is a known failure: not commitUnknown; ROLLBACK as before", async () => {
    const refused = Object.assign(new Error("check violation"), { code: "23514" });
    client.query.mockImplementation(async (sql) => {
      if (sql === "COMMIT") throw refused;
      return { rows: [] };
    });
    await expect(withTransaction(null, async () => {})).rejects.toBe(refused);
    expect(refused.commitUnknown).toBeUndefined();
    expect(statements().at(-1)).toBe("ROLLBACK");
    expect(client.release).toHaveBeenCalledWith(undefined); // the ROLLBACK worked: reused
  });

  it("item 87: a query timeout inside fn → no ROLLBACK (it would wait behind the stuck query), the client destroyed, not commitUnknown", async () => {
    const slow = new Error("Query read timeout");
    client.query.mockImplementation(async (sql) => {
      if (sql === "update x") throw slow;
      return { rows: [] };
    });
    await expect(withTransaction("actor-1", (c) => c.query("update x"))).rejects.toBe(slow);
    expect(statements()).not.toContain("ROLLBACK");
    expect(statements()).not.toContain("COMMIT");
    expect(slow.commitUnknown).toBeUndefined();
    expect(client.release).toHaveBeenCalledWith(slow);
  });

  it("item 87: the server ended the idle transaction (25P03) → treated as a dropped connection", async () => {
    const ended = Object.assign(new Error("terminating connection due to idle-in-transaction timeout"), { code: "25P03" });
    client.query.mockImplementation(async (sql) => {
      if (sql === "update x") throw ended;
      return { rows: [] };
    });
    await expect(withTransaction("actor-1", (c) => c.query("update x"))).rejects.toBe(ended);
    expect(statements()).not.toContain("ROLLBACK");
    expect(client.release).toHaveBeenCalledWith(ended);
  });

  it("a client 'error' event mid-transaction is logged and does not throw; the transaction rejects normally", async () => {
    const logError = vi.spyOn(logger, "error").mockImplementation(() => {});
    const lost = Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
    client.query.mockImplementation(async (sql) => {
      if (sql === "update x") throw lost; // the query that was running when the connection dropped
      if (sql === "ROLLBACK") throw new Error("Client was closed and is not queryable");
      return { rows: [] };
    });

    const run = withTransaction("actor-1", async (c) => {
      expect(() => c.emit("error", lost)).not.toThrow(); // pg emits 'error' on the checked-out client
      await c.query("update x");
    });

    await expect(run).rejects.toBe(lost); // the first error, not the failed ROLLBACK's
    expect(logError).toHaveBeenCalledWith(
      { code: "08006", message: "Connection terminated unexpectedly" },
      "database connection lost during a transaction",
    );
    expect(client.release).toHaveBeenCalledWith(lost); // broken: closed, not reused
    expect(client.listenerCount("error")).toBe(0); // removed before release: pg-pool's own listener takes over
    logError.mockRestore();
  });

  it("a client 'error' event alone (the transaction still committed) closes the connection", async () => {
    const logError = vi.spyOn(logger, "error").mockImplementation(() => {});
    const lost = Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
    await withTransaction(null, async (c) => {
      c.emit("error", lost);
    });
    expect(client.release).toHaveBeenCalledWith(expect.objectContaining({ message: "connection lost" }));
    logError.mockRestore();
  });
});

describe("dbErrorInfo", () => {
  it("keeps code and a short message, masks email addresses, never the detail", () => {
    const error = Object.assign(new Error("550 <ana@example.com>: rejected"), { code: "23505", detail: "Key (email)=(ana@example.com)" });
    const info = dbErrorInfo(error);
    expect(info).toEqual({ code: "23505", message: "550 <[email]>: rejected" });
    expect(JSON.stringify(info)).not.toMatch(/ana@example\.com|Key \(email\)/);
    expect(dbErrorInfo(new Error("x".repeat(500))).message).toHaveLength(200);
    expect(dbErrorInfo(undefined)).toEqual({ code: "DB_ERROR", message: "" });
  });
});
