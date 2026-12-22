// Decision 55 core: the email outbox worker. Each email is its own short transaction (begin → lock one pending row
// with "for update of n skip locked" → send → mark → commit); a database error rolls back only that row. Staff notices
// are never emailed (they are never 'pending'); the worker is off unless JOBS_ENABLED is true and SMTP is set.
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { NOTIFICATION_TYPE as N } from "@vera/shared";

import { notifyStaff } from "../src/domain/notify.js";
import {
  BATCH_SIZE,
  DETAILS_LOOKUP_FAILED,
  EMAIL_DETAILS_SQL,
  findDetailsFor,
  findInviteFor,
  INVITATION_KIND_OF,
  INVITE_SQL,
  MAX_ATTEMPTS,
  NEXT_PENDING_SQL,
  processOne,
  runEmailBatch,
  shortError,
  startEmailWorker,
  usesDetails,
} from "../src/jobs/emailWorker.js";
import { EMAIL_FOOTER_SETTING } from "../src/lib/mailer.js";

const NOW = new Date("2026-12-04T02:00:00.000Z");
const TEMPLATE = { subject: "{title}", body: "Hello {first_name},\n\n{message}\n\nSee it in VERA: {link}" };

const pendingRow = (over = {}) => ({
  notification_id: "n1",
  title: "Application received",
  message: "Your application for Cashier was received.",
  link_path: "/applicant",
  email_attempts: 0,
  created_at: "2026-12-04T01:59:00.000Z",
  email: "ana@example.com",
  first_name: "Ana",
  ...TEMPLATE,
  footer: null, // item 65: no saved footer (the default applies)
  ...over,
});

/**
 * A pool whose clients serve the queued pending rows one per transaction. `failOn` makes an update throw (a DB error).
 * Every client's queries are kept, so each test can check its own transaction. A client is an EventEmitter like a real
 * pg client: an 'error' event with no listener throws.
 */
function fakePool(queue, { failOn = null, failCode = "57P01" } = {}) {
  const clients = [];
  const pool = {
    connect: vi.fn(async () => {
      const queries = [];
      const client = Object.assign(new EventEmitter(), {
        queries,
        release: vi.fn(),
        query: vi.fn(async (sql, params) => {
          queries.push([sql.trim(), params]);
          if (sql === NEXT_PENDING_SQL) {
            const next = queue.findIndex((row) => !params[0].includes(row.notification_id));
            return { rows: next === -1 ? [] : queue.splice(next, 1) };
          }
          if (failOn && sql.startsWith("update") && failOn(sql, params)) throw Object.assign(new Error("db down"), { code: failCode });
          return { rows: [] };
        }),
      });
      clients.push(client);
      return client;
    }),
  };
  return { pool, clients };
}

const updatesOf = (client) => client.queries.filter(([sql]) => sql.startsWith("update public.notification"));
const sqlOf = (client) => client.queries.map(([sql]) => sql.split(/\s+/)[0]);

describe("NEXT_PENDING_SQL", () => {
  it("locks ONE oldest pending row per transaction and skips rows another worker holds", () => {
    expect(NEXT_PENDING_SQL).toMatch(/where n\.email_status = 'pending'/);
    expect(NEXT_PENDING_SQL).toMatch(/order by n\.created_at/);
    expect(NEXT_PENDING_SQL).toMatch(/limit 1\s+for update of n skip locked/);
    expect(NEXT_PENDING_SQL).toMatch(/left join public\.email_template t on t\.template_key = n\.notification_type and t\.is_active/);
    expect(NEXT_PENDING_SQL).toMatch(/not \(n\.notification_id = any\(\$1::uuid\[\]\)\)/); // a row is tried once per run
  });

  it("item 65: reads the saved footer (system_setting email_footer, as text) with every row; no cache", () => {
    expect(EMAIL_FOOTER_SETTING).toBe("email_footer");
    expect(NEXT_PENDING_SQL).toMatch(
      /\(select s\.setting_value #>> '\{\}' from public\.system_setting s where s\.setting_key = 'email_footer'\) as footer/,
    );
  });
});

// ---------------------------------------------------------------- item 65 (owner point 4): exactly what is sent

describe("the edited subject, body and footer are exactly what the worker sends", () => {
  const send = async (row) => {
    const { pool } = fakePool([pendingRow(row)]);
    const mailer = { send: vi.fn().mockResolvedValue({ messageId: "m1" }) };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW });
    expect(counts.sent).toBe(1);
    expect(mailer.send).toHaveBeenCalledOnce();
    return mailer.send.mock.calls[0][0];
  };

  it("an edited template and a saved footer", async () => {
    const email = await send({
      subject: "VERA update: {title}",
      body: "Good day {first_name},\n\n{message}\n\nOpen VERA: {link}\n\nThank you,\nThe recruitment team",
      footer: "Confiable Manpower Solutions Inc.\nPlease do not reply to this email.",
      link_path: "/applicant/documents",
    });
    expect(email).toEqual({
      to: "ana@example.com",
      subject: "VERA update: Application received",
      text:
        "Good day Ana,\n\nYour application for Cashier was received.\n\n" +
        "Open VERA: https://vera.example/applicant/documents\n\nThank you,\nThe recruitment team\n\n" +
        "--\nConfiable Manpower Solutions Inc.\nPlease do not reply to this email.\n",
    });
  });

  it.each([null, "", "  \n  "])("a footer of %j (none saved, or blank) → the default footer, exactly", async (footer) => {
    const email = await send({ footer });
    expect(email).toEqual({
      to: "ana@example.com",
      subject: "Application received",
      text:
        "Hello Ana,\n\nYour application for Cashier was received.\n\nSee it in VERA: https://vera.example/applicant\n\n" +
        "--\nThis is an automated message. Please do not reply to this email.\nConfiable Manpower Solutions Inc.\n",
    });
  });

  it("a stored footer naming {client_name} is never sent (renderEmail refuses it; counted as a failed attempt)", async () => {
    const { pool, clients } = fakePool([pendingRow({ footer: "For {client_name}" })]);
    const mailer = { send: vi.fn() };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW });
    expect(counts.retry).toBe(1);
    expect(mailer.send).not.toHaveBeenCalled();
    expect(updatesOf(clients[0])[0][1]).toEqual(["n1", "pending", 1, "SEND_FAILED"]);
  });
});

describe("processOne / runEmailBatch", () => {
  it("pending → sent: one transaction (BEGIN, select, send, update, COMMIT), the rendered email with the footer", async () => {
    const { pool, clients } = fakePool([pendingRow()]);
    const mailer = { send: vi.fn().mockResolvedValue({ messageId: "m1" }) };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW });

    expect(counts).toMatchObject({ sent: 1, retry: 0, failed: 0, expired: 0, skipped: 0, error: 0 });
    expect(mailer.send).toHaveBeenCalledOnce();
    const email = mailer.send.mock.calls[0][0];
    expect(email.to).toBe("ana@example.com");
    expect(email.subject).toBe("Application received");
    expect(email.text).toContain("Hello Ana,");
    expect(email.text).toContain("See it in VERA: https://vera.example/applicant");
    expect(email.text).toContain("This is an automated message. Please do not reply to this email.");

    const [first] = clients;
    expect(sqlOf(first)).toEqual(["BEGIN", "select", "update", "COMMIT"]);
    expect(updatesOf(first)[0][1]).toEqual(["n1", "sent", NOW, 1, null]);
    expect(updatesOf(first)[0][0]).toMatch(/email_status = \$2, email_sent_at = \$3, email_attempts = \$4, email_error = \$5/);
    expect(first.release).toHaveBeenCalledOnce();
  });

  it("each email commits on its own: 3 rows → 3 transactions, each released", async () => {
    const { pool, clients } = fakePool([pendingRow(), pendingRow({ notification_id: "n2" }), pendingRow({ notification_id: "n3" })]);
    const mailer = { send: vi.fn().mockResolvedValue({}) };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW });
    expect(counts.sent).toBe(3);
    // 3 email transactions + the final one that finds nothing pending
    expect(clients).toHaveLength(4);
    for (const client of clients.slice(0, 3)) {
      expect(sqlOf(client)).toEqual(["BEGIN", "select", "update", "COMMIT"]);
      expect(client.release).toHaveBeenCalledOnce();
    }
    expect(sqlOf(clients[3])).toEqual(["BEGIN", "select", "COMMIT"]);
  });

  it("a send error retries: attempts 1 and 2 stay pending, attempt 3 is failed; the stored error is a short code, no address", async () => {
    const error = Object.assign(new Error("550 5.1.1 <ana@example.com>: Recipient address rejected"), { code: "EENVELOPE", responseCode: 550 });
    const mailer = { send: vi.fn().mockRejectedValue(error) };
    const results = [];
    for (const attempts of [0, 1, 2]) {
      const { pool, clients } = fakePool([pendingRow({ email_attempts: attempts })]);
      const outcome = await processOne({ pool, mailer, origin: "https://vera.example", now: NOW, tried: [] });
      results.push([outcome, updatesOf(clients[0])[0][1], sqlOf(clients[0]).at(-1)]);
    }
    expect(results).toEqual([
      ["retry", ["n1", "pending", 1, "EENVELOPE 550"], "COMMIT"],
      ["retry", ["n1", "pending", 2, "EENVELOPE 550"], "COMMIT"],
      ["failed", ["n1", "failed", 3, "EENVELOPE 550"], "COMMIT"],
    ]);
    expect(MAX_ATTEMPTS).toBe(3);
    expect(JSON.stringify(results)).not.toMatch(/ana@example\.com|Recipient/);
  });

  it("a row that failed this run is not retried in the same run (the next run tries it again)", async () => {
    const { pool } = fakePool([pendingRow()]);
    const mailer = { send: vi.fn().mockRejectedValue(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })) };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW });
    expect(counts).toMatchObject({ retry: 1, sent: 0 });
    expect(mailer.send).toHaveBeenCalledOnce();
  });

  it("owner rule: a pending row older than 24 h is failed 'expired before sending' and not sent", async () => {
    const { pool, clients } = fakePool([pendingRow({ created_at: "2026-12-03T01:59:00.000Z" })]);
    const mailer = { send: vi.fn() };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW });
    expect(counts.expired).toBe(1);
    expect(mailer.send).not.toHaveBeenCalled();
    expect(updatesOf(clients[0])[0][1]).toEqual(["n1", "failed", "expired before sending"]);
  });

  it("no active template (removed or switched off) → not_required, not sent", async () => {
    const { pool, clients } = fakePool([pendingRow({ subject: null, body: null })]);
    const mailer = { send: vi.fn() };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW });
    expect(counts.skipped).toBe(1);
    expect(mailer.send).not.toHaveBeenCalled();
    expect(updatesOf(clients[0])[0][1]).toEqual(["n1", "not_required"]);
  });

  it("a DB error rolls back only that row's transaction; emails already committed stay sent, and the run stops", async () => {
    // item 87: a server error (XX000), not 57P01: 57P01 means the server ended the connection (no ROLLBACK any more)
    const { pool, clients } = fakePool([pendingRow(), pendingRow({ notification_id: "n2" }), pendingRow({ notification_id: "n3" })], {
      failOn: (_sql, params) => params[0] === "n2",
      failCode: "XX000",
    });
    const mailer = { send: vi.fn().mockResolvedValue({}) };
    const logger = { error: vi.fn(), warn: vi.fn() };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW, logger });

    expect(counts).toMatchObject({ sent: 1, error: 1 });
    expect(sqlOf(clients[0])).toEqual(["BEGIN", "select", "update", "COMMIT"]); // n1: committed before the error
    expect(sqlOf(clients[1]).at(-1)).toBe("ROLLBACK"); // n2 only
    expect(sqlOf(clients[1])).not.toContain("COMMIT");
    expect(clients).toHaveLength(2); // n3 waits for the next run
    expect(clients.every((c) => c.release.mock.calls.length === 1)).toBe(true);
    expect(clients[0].release).toHaveBeenCalledWith(undefined); // healthy: back to the pool
    expect(clients[1].release).toHaveBeenCalledWith(undefined); // the DB error's ROLLBACK worked: reused, not closed
    expect(logger.error).toHaveBeenCalledWith({ code: "XX000", message: "db down" }, "email worker: database error"); // item 87: was 57P01
  });

  it("team-test bug: pool.connect rejects (pooler EAUTHTIMEOUT) → 'error' logged with code + message, nothing read, no throw", async () => {
    const pool = { connect: vi.fn().mockRejectedValue(Object.assign(new Error("authentication timeout"), { code: "EAUTHTIMEOUT" })) };
    const mailer = { send: vi.fn() };
    const logger = { error: vi.fn(), warn: vi.fn() };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW, logger });

    expect(counts).toMatchObject({ sent: 0, error: 1 });
    expect(pool.connect).toHaveBeenCalledOnce(); // the run stops at the first DB error
    expect(mailer.send).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith({ code: "EAUTHTIMEOUT", message: "authentication timeout" }, "email worker: database error");
  });

  it("the connection drops before the send (08006 on the select) → no ROLLBACK is sent, the connection is closed, no attempt counted", async () => {
    const { pool, clients } = fakePool([pendingRow()]);
    const lost = Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
    const connect = pool.connect;
    pool.connect = vi.fn(async () => {
      const client = await connect();
      client.query.mockImplementation(async (sql, params) => {
        client.queries.push([sql.trim(), params]);
        if (sql === NEXT_PENDING_SQL) throw lost;
        if (sql === "ROLLBACK") throw new Error("Client was closed and is not queryable");
        return { rows: [] };
      });
      return client;
    });
    const mailer = { send: vi.fn() };
    const outcome = await processOne({ pool, mailer, origin: "https://vera.example", now: NOW, tried: [], logger: { error: vi.fn() } });

    expect(outcome).toBe("error");
    expect(mailer.send).not.toHaveBeenCalled();
    expect(sqlOf(clients[0])).toEqual(["BEGIN", "select"]); // item 87: no ROLLBACK on a dead connection (was + "ROLLBACK")
    expect(updatesOf(clients[0])).toHaveLength(0); // email_attempts untouched, the row stays pending
    expect(clients[0].release).toHaveBeenCalledWith(lost); // broken, closed with the first error
  });

  it("item 87: a query timeout on the select → no ROLLBACK (it would wait behind the stuck query), the client destroyed", async () => {
    const { pool, clients } = fakePool([pendingRow()]);
    const slow = new Error("Query read timeout");
    const connect = pool.connect;
    pool.connect = vi.fn(async () => {
      const client = await connect();
      client.query.mockImplementation(async (sql, params) => {
        client.queries.push([sql.trim(), params]);
        if (sql === NEXT_PENDING_SQL) throw slow;
        return { rows: [] };
      });
      return client;
    });
    const mailer = { send: vi.fn() };
    const outcome = await processOne({ pool, mailer, origin: "https://vera.example", now: NOW, tried: [], logger: { error: vi.fn() } });

    expect(outcome).toBe("error");
    expect(sqlOf(clients[0])).toEqual(["BEGIN", "select"]);
    expect(clients[0].release).toHaveBeenCalledWith(slow);
  });

  it("SMTP fails and then the DB dies while marking the retry (57P01) → nothing committed: the attempt is not counted", async () => {
    const { pool, clients } = fakePool([pendingRow({ email_attempts: 1 })], { failOn: () => true });
    const mailer = { send: vi.fn().mockRejectedValue(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })) };
    const outcome = await processOne({ pool, mailer, origin: "https://vera.example", now: NOW, tried: [], logger: { error: vi.fn(), warn: vi.fn() } });

    expect(outcome).toBe("error");
    // item 87: the server ended the connection, so no ROLLBACK is sent (was: the last statement is "ROLLBACK")
    expect(sqlOf(clients[0])).not.toContain("ROLLBACK");
    expect(sqlOf(clients[0])).not.toContain("COMMIT"); // the update to attempts 2 never committed
    expect(clients[0].release).toHaveBeenCalledWith(expect.objectContaining({ code: "57P01" })); // closed, not reused
  });

  it("a client 'error' event while checked out (the connection drops during the SMTP send) is logged, never thrown; the listener is removed at release", async () => {
    const { pool, clients } = fakePool([pendingRow()]);
    const logger = { error: vi.fn(), warn: vi.fn() };
    const lost = Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
    let listenersDuringSend;
    let thrown = null;
    const mailer = {
      send: vi.fn(async () => {
        listenersDuringSend = clients[0].listenerCount("error");
        try {
          clients[0].emit("error", lost); // pg emits 'error' on the checked-out client
        } catch (error) {
          thrown = error; // kept here: the worker's SMTP catch would otherwise swallow it
        }
        return {};
      }),
    };
    await processOne({ pool, mailer, origin: "https://vera.example", now: NOW, tried: [], logger });

    expect(listenersDuringSend).toBe(1);
    expect(thrown).toBeNull();
    expect(logger.error).toHaveBeenCalledWith({ code: "08006", message: "Connection terminated unexpectedly" }, "email worker: connection lost");
    expect(clients[0].listenerCount("error")).toBe(0); // pg-pool's own listener takes over after release
    expect(clients[0].release).toHaveBeenCalledOnce();
    expect(clients[0].release).toHaveBeenCalledWith(expect.objectContaining({ message: "connection lost" })); // broken: closed
  });

  it(`stops after ${BATCH_SIZE} emails per run`, async () => {
    const rows = Array.from({ length: BATCH_SIZE + 5 }, (_, i) => pendingRow({ notification_id: `n${i}` }));
    const { pool } = fakePool(rows);
    const mailer = { send: vi.fn().mockResolvedValue({}) };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW });
    expect(counts.sent).toBe(BATCH_SIZE);
    expect(mailer.send).toHaveBeenCalledTimes(BATCH_SIZE);
  });
});

describe("staff notices are not emailed", () => {
  it("notifyStaff never queues an email (no email_status, no template lookup)", async () => {
    const client = { query: vi.fn().mockResolvedValue({ rowCount: 2 }) };
    await notifyStaff(client, { type: N.HR_DOCUMENT_UPLOADED, vars: { applicantName: "Ana Cruz", documentLabel: "Diploma", jobTitle: "Cashier" } });
    const [sql] = client.query.mock.calls[0];
    expect(sql).not.toMatch(/email_status|email_template/);
  });
});

describe("startEmailWorker", () => {
  const env = {
    JOBS_ENABLED: true,
    WEB_ORIGIN: "https://vera.example",
    SMTP_HOST: "smtp.gmail.com",
    SMTP_PORT: 465,
    SMTP_USER: "agency@gmail.com",
    SMTP_PASS: "app-password",
    MAIL_FROM: "VERA <agency@gmail.com>",
  };
  const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

  it("is off unless JOBS_ENABLED is true", () => {
    const setIntervalFn = vi.fn();
    expect(startEmailWorker({ env: { ...env, JOBS_ENABLED: false }, pool: {}, logger: logger(), setIntervalFn })).toBeNull();
    expect(setIntervalFn).not.toHaveBeenCalled();
  });

  it("is off when SMTP keys are missing; the warning names them, never the values", () => {
    const log = logger();
    const setIntervalFn = vi.fn();
    expect(startEmailWorker({ env: { ...env, SMTP_PASS: "", MAIL_FROM: undefined }, pool: {}, logger: log, setIntervalFn })).toBeNull();
    expect(log.warn).toHaveBeenCalledWith({ missing: ["SMTP_PASS", "MAIL_FROM"] }, "email worker is off: SMTP settings are missing");
    expect(JSON.stringify(log.warn.mock.calls)).not.toMatch(/agency@gmail\.com|app-password/);
    expect(setIntervalFn).not.toHaveBeenCalled();
  });

  it("runs every 15 s when on; runs never overlap; only counts are logged", async () => {
    const setIntervalFn = vi.fn(() => ({ unref: vi.fn() }));
    const log = logger();
    // the worker runs on the real clock, so the row is created now (a fixed date expires after 24 h: owner rule)
    const { pool } = fakePool([pendingRow({ created_at: new Date().toISOString() })]);
    const mailer = { send: vi.fn().mockResolvedValue({}) };
    const worker = startEmailWorker({ env, pool, logger: log, mailer, setIntervalFn });
    expect(setIntervalFn).toHaveBeenCalledWith(expect.any(Function), 15_000);

    await Promise.all([worker.tick(), worker.tick()]); // the second call returns at once
    expect(mailer.send).toHaveBeenCalledOnce();
    expect(log.info).toHaveBeenCalledWith(expect.objectContaining({ sent: 1 }), "email worker run");
    expect(JSON.stringify(log.info.mock.calls)).not.toMatch(/ana@example\.com|Ana|Cashier/);
  });

  it("team-test bug: a rejected DB call in a tick is logged, the tick resolves, and the next tick still runs and sends", async () => {
    const setIntervalFn = vi.fn(() => ({ unref: vi.fn() }));
    const log = logger();
    const { pool } = fakePool([pendingRow({ created_at: new Date().toISOString() })]);
    const connect = pool.connect;
    pool.connect = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("Connection terminated due to connection timeout"), { code: "08006" }))
      .mockImplementation(connect);
    const mailer = { send: vi.fn().mockResolvedValue({}) };
    const worker = startEmailWorker({ env, pool, logger: log, mailer, setIntervalFn });

    await expect(worker.tick()).resolves.toBeUndefined(); // first tick: the pooler is down
    expect(log.error).toHaveBeenCalledWith({ code: "08006", message: "Connection terminated due to connection timeout" }, "email worker: database error");
    expect(mailer.send).not.toHaveBeenCalled();

    await worker.tick(); // next tick: the database is back
    expect(mailer.send).toHaveBeenCalledOnce();
    expect(log.info).toHaveBeenCalledWith(expect.objectContaining({ sent: 1 }), "email worker run");
    expect(JSON.stringify(log.error.mock.calls)).not.toMatch(/ana@example\.com|Ana|Cashier/);
  });

  it("last-resort guard: anything else that throws in a run (e.g. pg's double-release error) is logged and the next tick runs", async () => {
    const setIntervalFn = vi.fn(() => ({ unref: vi.fn() }));
    const log = logger();
    const { pool } = fakePool([pendingRow({ created_at: new Date().toISOString() })]);
    const connect = pool.connect;
    pool.connect = vi.fn(async () => {
      const client = await connect();
      client.release.mockImplementationOnce(() => {
        throw new Error("Release called on client which has already been released to the pool.");
      });
      return client;
    });
    const mailer = { send: vi.fn().mockResolvedValue({}) };
    const worker = startEmailWorker({ env, pool, logger: log, mailer, setIntervalFn });

    await expect(worker.tick()).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalledWith(
      { code: "DB_ERROR", message: "Release called on client which has already been released to the pool." },
      "email worker run failed; trying again on the next run",
    );
    const runsBefore = pool.connect.mock.calls.length;
    await worker.tick(); // `running` was reset: the next tick is not skipped
    expect(pool.connect.mock.calls.length).toBeGreaterThan(runsBefore);
  });
});

describe("shortError", () => {
  it("keeps only the nodemailer code and SMTP reply code", () => {
    expect(shortError(Object.assign(new Error("535 Username and Password not accepted"), { code: "EAUTH", responseCode: 535 }))).toBe("EAUTH 535");
    expect(shortError(new Error("anything"))).toBe("SEND_FAILED");
  });
});

describe("decision 53: the calendar invite (.ics) on interview emails (Q30)", () => {
  const APP_ID = "77777777-7777-4777-8777-777777777777";
  const ORGANIZER = "agency@gmail.com";
  const interviewRow = (over = {}) =>
    pendingRow({
      notification_id: "11111111-1111-4111-8111-111111111111",
      notification_type: "interview_scheduled",
      application_id: APP_ID,
      title: "Interview scheduled: Cashier",
      message: "Your online interview for Cashier is on … Join here: https://meet.google.com/abc-defg-hij …",
      ...over,
    });
  const attempt = (over = {}) => ({
    status: "confirmed",
    scheduledAt: "2026-12-12T02:00:00.000Z",
    durationMinutes: 30,
    meetingLink: "https://meet.google.com/abc-defg-hij",
    reminders: [1440, 30],
    jobTitle: "Cashier",
    before: 0,
    after: 0,
    inviteSent: false,
    inviteWithNotice: true,
    ...over,
  });
  /** A pool whose single client serves one pending row and the invite lookup. */
  function invitePool(row, found) {
    const { pool, clients } = fakePool([row]);
    const connect = pool.connect;
    pool.connect = vi.fn(async () => {
      const client = await connect();
      const base = client.query.getMockImplementation();
      client.query.mockImplementation(async (sql, params) => {
        if (sql !== INVITE_SQL) return base(sql, params);
        client.queries.push([sql.trim(), params]);
        return { rows: found ? [found] : [] };
      });
      return client;
    });
    return { pool, clients };
  }
  async function send(row, found) {
    const { pool, clients } = invitePool(row, found);
    const mailer = { send: vi.fn().mockResolvedValue({ messageId: "m" }) };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW, organizer: ORGANIZER });
    return { counts, email: mailer.send.mock.calls[0]?.[0], clients };
  }

  it("the newest interview notice of a live attempt → METHOD:REQUEST, UID per application, SEQUENCE = notices before it", async () => {
    const { counts, email, clients } = await send(interviewRow(), attempt({ before: 1 }));
    expect(counts.sent).toBe(1);
    expect(email.icalEvent.method).toBe("REQUEST");
    const ics = email.icalEvent.content.replace(/\r\n /g, "");
    expect(ics).toContain("METHOD:REQUEST");
    expect(ics).toContain(`UID:interview-${APP_ID}@vera`);
    expect(ics).toContain("SEQUENCE:1");
    expect(ics).toContain("DTSTART:20261212T020000Z"); // 10:00 Philippine time
    expect(ics).toContain("ORGANIZER;CN=Confiable Manpower Solutions Inc.:mailto:agency@gmail.com");
    expect(ics).toContain("ATTENDEE;ROLE=REQ-PARTICIPANT;RSVP=FALSE:mailto:ana@example.com");
    expect(ics).toContain("TRIGGER:-PT1440M");
    expect(email.text).toContain("This is an automated message."); // the body and footer are unchanged
    // the lookup is by application id + type, in the same short transaction, read-only
    const lookup = clients[0].queries.find(([sql]) => sql === INVITE_SQL.trim());
    expect(lookup[1]).toEqual([APP_ID, ["interview_scheduled", "interview_rescheduled"], "2026-12-04T01:59:00.000Z", "11111111-1111-4111-8111-111111111111"]);
  });

  it("interview_rescheduled is a REQUEST too (the same UID moves to the new time)", async () => {
    const { email } = await send(interviewRow({ notification_type: "interview_rescheduled" }), attempt({ before: 2, scheduledAt: "2026-12-13T06:30:00.000Z" }));
    expect(email.icalEvent.content).toContain("SEQUENCE:2");
    expect(email.icalEvent.content).toContain("DTSTART:20261213T063000Z");
  });

  it("a newer interview notice exists → no attachment (the newer email carries the current invite); the email still goes", async () => {
    const { counts, email } = await send(interviewRow(), attempt({ after: 1 }));
    expect(counts.sent).toBe(1);
    expect(email).not.toHaveProperty("icalEvent");
  });

  it.each([["cancelled"], ["no_show"], ["completed"], ["rescheduled"]])("the attempt is %s by now → no attachment", async (status) => {
    const { email } = await send(interviewRow(), attempt({ status }));
    expect(email).not.toHaveProperty("icalEvent");
  });

  it("a waiting reschedule request is still live → REQUEST", async () => {
    const { email } = await send(interviewRow(), attempt({ status: "reschedule_requested" }));
    expect(email.icalEvent.method).toBe("REQUEST");
  });

  it("inviteWithNotice off → no attachment", async () => {
    const { email } = await send(interviewRow(), attempt({ inviteWithNotice: false }));
    expect(email).not.toHaveProperty("icalEvent");
  });

  it("not_selected after an earlier interview email was SENT, attempt cancelled → METHOD:CANCEL, SEQUENCE one above the last REQUEST", async () => {
    const row = interviewRow({ notification_type: "not_selected", title: "Job closed: Cashier", message: "The Cashier job is no longer open…" });
    const { email } = await send(row, attempt({ status: "cancelled", before: 2, inviteSent: true }));
    expect(email.icalEvent.method).toBe("CANCEL");
    expect(email.icalEvent.content).toContain("METHOD:CANCEL");
    expect(email.icalEvent.content).toContain("STATUS:CANCELLED");
    expect(email.icalEvent.content).toContain("SEQUENCE:2");
  });

  it("not_selected without an earlier SENT interview email (or no cancelled attempt) → no CANCEL", async () => {
    const row = interviewRow({ notification_type: "not_selected" });
    expect((await send(row, attempt({ status: "cancelled", inviteSent: false }))).email).not.toHaveProperty("icalEvent");
    expect((await send(row, attempt({ status: "confirmed", inviteSent: true }))).email).not.toHaveProperty("icalEvent");
    expect((await send(row, null)).email).not.toHaveProperty("icalEvent"); // never interviewed
  });

  it("other types and staff-free rows never look anything up (no extra query)", async () => {
    const { clients, email } = await send(pendingRow({ notification_type: "application_submitted", application_id: APP_ID }), attempt());
    expect(email).not.toHaveProperty("icalEvent");
    expect(sqlOf(clients[0])).toEqual(["BEGIN", "select", "update", "COMMIT"]);
  });

  it("the invite never names the client company (rule 4): the lookup selects the job title only", async () => {
    expect(INVITE_SQL).not.toMatch(/company/i);
    const { email } = await send(interviewRow(), attempt());
    expect(email.icalEvent.content).not.toMatch(/Kabayan|ClayGo/);
    expect(email.icalEvent.content.replace(/\r\n /g, "")).toContain("SUMMARY:Online interview: Cashier");
  });

  it("owner: a failed invite lookup (e.g. 42703) never blocks the queue: savepoint rolled back, email sent without the invite, next row sent", async () => {
    const second = pendingRow({ notification_id: "22222222-2222-4222-8222-222222222222", title: "Application received" });
    const { pool, clients } = fakePool([interviewRow(), second]);
    const connect = pool.connect;
    pool.connect = vi.fn(async () => {
      const client = await connect();
      const base = client.query.getMockImplementation();
      client.query.mockImplementation(async (sql, params) => {
        if (sql !== INVITE_SQL) return base(sql, params);
        client.queries.push([sql.trim(), params]);
        throw Object.assign(new Error('column "reminders_minutes" does not exist'), { code: "42703" });
      });
      return client;
    });
    const warn = vi.fn();
    const mailer = { send: vi.fn().mockResolvedValue({ messageId: "m" }) };
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW, organizer: ORGANIZER, logger: { warn, info: vi.fn(), error: vi.fn() } });

    expect(counts).toMatchObject({ sent: 2, error: 0 }); // the batch went on to the next row
    expect(mailer.send).toHaveBeenCalledTimes(2);
    expect(mailer.send.mock.calls[0][0]).not.toHaveProperty("icalEvent"); // the invite is optional, the email is not
    const first = clients[0].queries.map(([sql]) => sql);
    expect(first).toContain("savepoint invite_lookup");
    expect(first).toContain("rollback to savepoint invite_lookup");
    expect(first).not.toContain("release savepoint invite_lookup");
    expect(first.at(-1)).toBe("COMMIT");
    expect(first.indexOf("rollback to savepoint invite_lookup")).toBeLessThan(first.findIndex((sql) => sql.startsWith("update public.notification")));
    expect(updatesOf(clients[0])[0][1].slice(0, 2)).toEqual(["11111111-1111-4111-8111-111111111111", "sent"]);
    // the log holds the notification id and the code only (no address, no text)
    expect(warn).toHaveBeenCalledWith({ notificationId: "11111111-1111-4111-8111-111111111111", code: "42703" }, "email sent without the calendar invite");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/ana@example.com|Cashier|reminders_minutes/);
  });

  it("a successful lookup releases its savepoint", async () => {
    const { clients } = await send(interviewRow(), attempt());
    const sqls = clients[0].queries.map(([sql]) => sql);
    expect(sqls).toContain("savepoint invite_lookup");
    expect(sqls).toContain("release savepoint invite_lookup");
    expect(sqls).not.toContain("rollback to savepoint invite_lookup");
  });

  it("findInviteFor without an organizer (MAIL_FROM unset) → null, no query", async () => {
    const client = { query: vi.fn() };
    expect(await findInviteFor(client, interviewRow(), { organizer: null, now: NOW })).toBeNull();
    expect(client.query).not.toHaveBeenCalled();
  });

  it("NEXT_PENDING_SQL reads the type and the application id for the lookup", () => {
    expect(NEXT_PENDING_SQL).toContain("n.notification_type, n.application_id");
  });
});

// ---------------------------------------------------------------- decision 73: detail placeholders at send time

describe("decision 73: the detail placeholders are read when the email is sent", () => {
  const ID = "11111111-1111-4111-8111-111111111111";
  const DETAIL_TEMPLATE = {
    subject: "Interview: {job_title}",
    body: "Hi {first_name},\n{interview_time} with {interviewer}\nJoin: {meeting_link}\nVERA: {link}",
  };
  const interviewRow = (over = {}) =>
    pendingRow({ notification_id: ID, notification_type: "interview_scheduled", application_id: "app-1", ...DETAIL_TEMPLATE, ...over });
  const FOUND = {
    jobTitle: "Cashier",
    interviewAt: "2026-12-09T01:00:00.000Z",
    meetingLink: "https://meet.google.com/abc-defg-hij",
    interviewerName: "Maria Santos",
    finalInterviewAt: "2026-12-12T02:00:00.000Z",
    documentType: "diploma",
    dueAt: "2026-12-10T09:00:00.000Z",
  };
  const FOOTER = "\n\n--\nThis is an automated message. Please do not reply to this email.\nConfiable Manpower Solutions Inc.\n";

  /** A pool whose clients answer EMAIL_DETAILS_SQL with `found` (a row, null = no row, or an Error to throw). */
  function detailsPool(queue, found) {
    const { pool, clients } = fakePool(queue);
    const connect = pool.connect;
    pool.connect = vi.fn(async () => {
      const client = await connect();
      const base = client.query.getMockImplementation();
      client.query.mockImplementation(async (sql, params) => {
        if (sql !== EMAIL_DETAILS_SQL) return base(sql, params);
        client.queries.push([sql.trim(), params]);
        if (found instanceof Error) throw found;
        return { rows: found ? [found] : [] };
      });
      return client;
    });
    return { pool, clients };
  }
  async function run(queue, found) {
    const { pool, clients } = detailsPool(queue, found);
    const mailer = { send: vi.fn().mockResolvedValue({ messageId: "m" }) };
    const warn = vi.fn();
    const counts = await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW, logger: { warn, info: vi.fn(), error: vi.fn() } });
    return { counts, mailer, warn, clients };
  }
  const detailCalls = (client) => client.queries.filter(([sql]) => sql === EMAIL_DETAILS_SQL.trim());

  it("EMAIL_DETAILS_SQL: one notification; job title only (never a company column, rule 4); latest attempt; up to this notice", () => {
    expect(EMAIL_DETAILS_SQL).not.toMatch(/company/i);
    expect(EMAIL_DETAILS_SQL).toMatch(/where n\.notification_id = \$1::uuid/);
    expect(EMAIL_DETAILS_SQL).toMatch(/select coalesce\(v\.job_title, pv\.job_title\) as "jobTitle"/);
    expect([...EMAIL_DETAILS_SQL.matchAll(/\b(v|pv)\.(\w+)/g)].map(([, , column]) => column).sort()).toEqual([
      "job_title", "job_title", "job_vacancy_id", "job_vacancy_id",
    ]);
    expect(EMAIL_DETAILS_SQL).toMatch(/from public\.interview_schedule s\s+where s\.application_id = n\.application_id\s+order by s\.attempt_number desc limit 1\) s on true/);
    expect(EMAIL_DETAILS_SQL).toMatch(/left join public\.user_account iu on iu\.user_account_id = s\.interviewer_id/);
    expect(EMAIL_DETAILS_SQL).toMatch(/r\.application_id = n\.application_id and r\.created_at <= n\.created_at\s+order by r\.created_at desc limit 1\) r on true/);
    expect(EMAIL_DETAILS_SQL).toMatch(/where n\.application_id is null and pi\.kind = \$2::public\.invitation_kind/);
    expect(EMAIL_DETAILS_SQL).toMatch(/ap\.user_account_id = n\.user_account_id and pi\.invited_at <= n\.created_at\s+order by pi\.invited_at desc limit 1\) pi on true/);
    expect(EMAIL_DETAILS_SQL).not.toMatch(/for update/);
  });

  it("EMAIL_DETAILS_SQL: ONE endorsement item per application, picked with the board's exact order (the pending one first)", () => {
    expect(EMAIL_DETAILS_SQL).not.toMatch(/left join public\.endorsement_item ei on/);
    expect(EMAIL_DETAILS_SQL).toMatch(
      /left join lateral \(select ei\.client_interview_at from public\.endorsement_item ei\s+where ei\.application_id = n\.application_id\s+order by \(ei\.outcome = 'pending'\) desc, ei\.endorsement_item_id\s+limit 1\) ei on true/,
    );
    // The board's endorsement item (board.repository.js) still uses this order; the worker copies it with alias ei.
    const board = readFileSync(path.join(import.meta.dirname, "../src/modules/board/board.repository.js"), "utf8");
    expect(board).toMatch(
      /from public\.endorsement_item i\s+where i\.application_id = a\.application_id\s+order by \(i\.outcome = '\$\{ENDORSEMENT_OUTCOME\.PENDING\}'\) desc, i\.endorsement_item_id\s+limit 1\) i on true/,
    );
  });

  it("two endorsement items for one application: the pending one's client_interview_at is used, not the first or the latest row", async () => {
    // A mock cannot run SQL: this fake answers EMAIL_DETAILS_SQL by applying the order the SQL text pins above
    // ((outcome = 'pending') desc, endorsement_item_id) to the application's items, then limit 1.
    const items = [
      { endorsement_item_id: "1aaaaaaa-0000-4000-8000-000000000000", application_id: "app-1", outcome: "not_hired", client_interview_at: "2026-12-01T02:00:00.000Z" },
      { endorsement_item_id: "2bbbbbbb-0000-4000-8000-000000000000", application_id: "app-1", outcome: "pending", client_interview_at: "2026-12-12T02:00:00.000Z" },
      { endorsement_item_id: "3ccccccc-0000-4000-8000-000000000000", application_id: "app-1", outcome: "hired", client_interview_at: "2026-12-20T02:00:00.000Z" },
    ];
    const [picked] = items
      .filter((item) => item.application_id === "app-1")
      .sort((x, y) => (y.outcome === "pending") - (x.outcome === "pending") || x.endorsement_item_id.localeCompare(y.endorsement_item_id));
    const row = interviewRow({ notification_type: "final_interview_scheduled", subject: "{job_title}", body: "On {interview_time}." });
    const { mailer, clients } = await run([row], { jobTitle: "Cashier", finalInterviewAt: picked.client_interview_at });
    expect(picked.outcome).toBe("pending");
    expect(detailCalls(clients[0])).toHaveLength(1);
    expect(mailer.send.mock.calls[0][0].text).toBe(`On Dec 12, 2026, 10:00 AM (Philippine time).${FOOTER}`);
  });

  it("usesDetails: only a template with a detail placeholder; INVITATION_KIND_OF covers the 4 invitation notices", () => {
    expect(usesDetails(pendingRow())).toBe(false);
    expect(usesDetails(pendingRow({ subject: "{job_title}" }))).toBe(true);
    expect(usesDetails(pendingRow({ body: "{response_deadline}" }))).toBe(true);
    expect(usesDetails(pendingRow({ body: "{job} {company}" }))).toBe(false);
    expect(INVITATION_KIND_OF).toEqual({
      job_invitation: "job_invitation",
      job_invitation_expired: "job_invitation",
      rematch_offer: "rematch_offer",
      rematch_offer_expired: "rematch_offer",
    });
  });

  it("the default template never runs the lookup: the same queries and the same email as before", async () => {
    const { counts, mailer, clients } = await run([pendingRow({ notification_type: "interview_scheduled", application_id: "app-1" })], new Error("never"));
    expect(counts.sent).toBe(1);
    expect(sqlOf(clients[0])).toEqual(["BEGIN", "select", "update", "COMMIT"]);
    expect(detailCalls(clients[0])).toHaveLength(0);
    expect(mailer.send.mock.calls[0][0].text).toBe(
      `Hello Ana,\n\nYour application for Cashier was received.\n\nSee it in VERA: https://vera.example/applicant${FOOTER}`,
    );
  });

  it("an interview email: the values of the latest attempt, in Philippine time, inside a released savepoint", async () => {
    const { counts, mailer, clients } = await run([interviewRow()], FOUND);
    expect(counts.sent).toBe(1);
    expect(mailer.send.mock.calls[0][0]).toEqual({
      to: "ana@example.com",
      subject: "Interview: Cashier",
      text:
        "Hi Ana,\nDec 9, 2026, 9:00 AM (Philippine time) with Maria Santos\n" +
        `Join: https://meet.google.com/abc-defg-hij\nVERA: https://vera.example/applicant${FOOTER}`,
    });
    expect(detailCalls(clients[0])[0][1]).toEqual([ID, null]);
    const sqls = clients[0].queries.map(([sql]) => sql);
    expect(sqls).toContain("savepoint details_lookup");
    expect(sqls).toContain("release savepoint details_lookup");
    expect(sqls).not.toContain("rollback to savepoint details_lookup");
    expect(updatesOf(clients[0])[0][1]).toEqual([ID, "sent", NOW, 1, null]);
  });

  it("a final-interview email reads the client's final interview time; a document request its document and deadline", async () => {
    const final = await run([interviewRow({ notification_type: "final_interview_scheduled", subject: "{job_title}", body: "On {interview_time}." })], FOUND);
    expect(final.mailer.send.mock.calls[0][0].text).toBe(`On Dec 12, 2026, 10:00 AM (Philippine time).${FOOTER}`);
    const doc = await run(
      [interviewRow({ notification_type: "document_requested", subject: "{document_name}", body: "Upload it by {response_deadline}." })],
      FOUND,
    );
    expect(doc.mailer.send.mock.calls[0][0]).toMatchObject({
      subject: "Diploma",
      text: `Upload it by Dec 10, 2026, 5:00 PM (Philippine time).${FOOTER}`,
    });
  });

  it("an invitation (no application_id) looks up its own kind of pool_invitation", async () => {
    const row = interviewRow({ notification_type: "rematch_offer", application_id: null, subject: "{job_title}", body: "Answer by {response_deadline}." });
    const { mailer, clients } = await run([row], { jobTitle: "Store Crew", dueAt: FOUND.dueAt });
    expect(detailCalls(clients[0])[0][1]).toEqual([ID, "rematch_offer"]);
    expect(mailer.send.mock.calls[0][0]).toMatchObject({ subject: "Store Crew", text: `Answer by Dec 10, 2026, 5:00 PM (Philippine time).${FOOTER}` });
  });

  it("a value that is simply missing (no attempt row, no deadline) renders empty and the email is sent", async () => {
    for (const found of [null, { jobTitle: null, interviewAt: null, meetingLink: null, interviewerName: null }]) {
      const { counts, mailer } = await run([interviewRow()], found);
      expect(counts.sent).toBe(1);
      const { subject, text } = mailer.send.mock.calls[0][0];
      expect(subject).toBe("Interview: ");
      expect(text).toBe(`Hi Ana,\n with \nJoin: \nVERA: https://vera.example/applicant${FOOTER}`);
      expect(`${subject}${text}`).not.toMatch(/undefined|null/);
    }
  });

  it("owner: a lookup ERROR is a failed attempt: not sent, attempts + 1, still pending; savepoint rolled back; id + code logged", async () => {
    const lost = Object.assign(new Error('relation "public.endorsement_item" does not exist'), { code: "42P01" });
    const { counts, mailer, warn, clients } = await run([interviewRow()], lost);
    expect(counts).toMatchObject({ retry: 1, sent: 0, error: 0 });
    expect(mailer.send).not.toHaveBeenCalled();
    expect(updatesOf(clients[0])).toHaveLength(1);
    expect(updatesOf(clients[0])[0][1]).toEqual([ID, "pending", 1, DETAILS_LOOKUP_FAILED]);
    expect(DETAILS_LOOKUP_FAILED).toBe("DETAILS_LOOKUP_FAILED");
    const sqls = clients[0].queries.map(([sql]) => sql);
    expect(sqls.indexOf("rollback to savepoint details_lookup")).toBeGreaterThan(sqls.indexOf("savepoint details_lookup"));
    expect(sqls.indexOf("rollback to savepoint details_lookup")).toBeLessThan(sqls.findIndex((sql) => sql.startsWith("update public.notification")));
    expect(sqls).not.toContain("release savepoint details_lookup");
    expect(sqls.at(-1)).toBe("COMMIT");
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith({ notificationId: ID, code: "42P01" }, "email not sent: details lookup failed");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/ana@example|Cashier|endorsement_item/);
  });

  it("the 3rd failed lookup marks the email failed (the existing maximum; shown in the Email log); a code-less error still logs a code", async () => {
    const results = [];
    for (const attempts of [0, 1, 2]) {
      const { pool, clients } = detailsPool([interviewRow({ email_attempts: attempts })], new Error("boom"));
      const warn = vi.fn();
      const mailer = { send: vi.fn() };
      const outcome = await processOne({ pool, mailer, origin: "https://vera.example", now: NOW, tried: [], logger: { warn } });
      expect(mailer.send).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith({ notificationId: ID, code: DETAILS_LOOKUP_FAILED }, "email not sent: details lookup failed");
      results.push([outcome, updatesOf(clients[0])[0][1]]);
    }
    expect(results).toEqual([
      ["retry", [ID, "pending", 1, DETAILS_LOOKUP_FAILED]],
      ["retry", [ID, "pending", 2, DETAILS_LOOKUP_FAILED]],
      ["failed", [ID, "failed", 3, DETAILS_LOOKUP_FAILED]],
    ]);
  });

  it("a failed lookup is not retried in the same run, and the next row (default template) is still sent", async () => {
    const second = pendingRow({ notification_id: "22222222-2222-4222-8222-222222222222" });
    const { counts, mailer, clients } = await run([interviewRow(), second], new Error("boom"));
    expect(counts).toMatchObject({ retry: 1, sent: 1, error: 0 });
    expect(mailer.send).toHaveBeenCalledOnce();
    expect(detailCalls(clients[0])).toHaveLength(1);
    expect(detailCalls(clients[1])).toHaveLength(0);
  });

  it("a detail template still carries the calendar invite: the details are looked up first, then the invite", async () => {
    const { pool, clients } = detailsPool([interviewRow()], FOUND);
    const connect = pool.connect;
    pool.connect = vi.fn(async () => {
      const client = await connect();
      const base = client.query.getMockImplementation();
      client.query.mockImplementation(async (sql, params) => {
        if (sql !== INVITE_SQL) return base(sql, params);
        client.queries.push([sql.trim(), params]);
        return {
          rows: [{ status: "confirmed", scheduledAt: FOUND.interviewAt, durationMinutes: 30, meetingLink: FOUND.meetingLink, reminders: [], jobTitle: "Cashier", before: 0, after: 0, inviteSent: false, inviteWithNotice: true }],
        };
      });
      return client;
    });
    const mailer = { send: vi.fn().mockResolvedValue({ messageId: "m" }) };
    await runEmailBatch({ pool, mailer, origin: "https://vera.example", now: NOW, organizer: "agency@gmail.com" });
    expect(mailer.send.mock.calls[0][0].icalEvent.method).toBe("REQUEST");
    expect(mailer.send.mock.calls[0][0].subject).toBe("Interview: Cashier");
    const sqls = clients[0].queries.map(([sql]) => sql);
    expect(sqls.indexOf(EMAIL_DETAILS_SQL.trim())).toBeLessThan(sqls.indexOf(INVITE_SQL.trim()));
  });

  it("findDetailsFor keeps only the type's own placeholders (a 'hired' row gets job_title only)", async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [FOUND] }) };
    expect(await findDetailsFor(client, interviewRow({ notification_type: "hired" }))).toEqual({ job_title: "Cashier" });
    expect(client.query).toHaveBeenCalledWith(EMAIL_DETAILS_SQL, [ID, null]);
  });
});
