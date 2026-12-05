// Decision 55 core: the email outbox worker. Each email is its own short transaction (begin → lock one pending row
// with "for update of n skip locked" → send → mark → commit); a database error rolls back only that row. Staff notices
// are never emailed (they are never 'pending'); the worker is off unless JOBS_ENABLED is true and SMTP is set.
import { describe, expect, it, vi } from "vitest";

import { NOTIFICATION_TYPE as N } from "@vera/shared";

import { notifyStaff } from "../src/domain/notify.js";
import {
  BATCH_SIZE,
  MAX_ATTEMPTS,
  NEXT_PENDING_SQL,
  processOne,
  runEmailBatch,
  shortError,
  startEmailWorker,
} from "../src/jobs/emailWorker.js";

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
  ...over,
});

/**
 * A pool whose clients serve the queued pending rows one per transaction. `failOn` makes an update throw (a DB error).
 * Every client's queries are kept, so each test can check its own transaction.
 */
function fakePool(queue, { failOn = null } = {}) {
  const clients = [];
  const pool = {
    connect: vi.fn(async () => {
      const queries = [];
      const client = {
        queries,
        release: vi.fn(),
        query: vi.fn(async (sql, params) => {
          queries.push([sql.trim(), params]);
          if (sql === NEXT_PENDING_SQL) {
            const next = queue.findIndex((row) => !params[0].includes(row.notification_id));
            return { rows: next === -1 ? [] : queue.splice(next, 1) };
          }
          if (failOn && sql.startsWith("update") && failOn(sql, params)) throw Object.assign(new Error("db down"), { code: "57P01" });
          return { rows: [] };
        }),
      };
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
    const { pool, clients } = fakePool([pendingRow(), pendingRow({ notification_id: "n2" }), pendingRow({ notification_id: "n3" })], {
      failOn: (_sql, params) => params[0] === "n2",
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
    expect(logger.error).toHaveBeenCalledWith({ code: "57P01" }, "email worker: database error");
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
});

describe("shortError", () => {
  it("keeps only the nodemailer code and SMTP reply code", () => {
    expect(shortError(Object.assign(new Error("535 Username and Password not accepted"), { code: "EAUTH", responseCode: 535 }))).toBe("EAUTH 535");
    expect(shortError(new Error("anything"))).toBe("SEND_FAILED");
  });
});
