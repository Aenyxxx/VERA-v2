// Item 87: which failures are a lost or slow network, and which SQL is a plain read that may run a second time.
import { describe, expect, it, vi } from "vitest";

import {
  CHECK_SAVED_MESSAGE,
  CONNECTION_MESSAGE,
  commitUnknown,
  isConnectionProblem,
  isDroppedConnection,
  isPlainRead,
  isPoolerFull,
  isTimeout,
  neverReachedServer,
} from "../src/lib/connectionErrors.js";

const err = (message, extra = {}) => Object.assign(new Error(message), extra);

describe("the messages", () => {
  it("are the owner's texts", () => {
    expect(CONNECTION_MESSAGE).toBe("Connection problem. Please try again.");
    expect(CHECK_SAVED_MESSAGE).toBe("Connection problem. Please check if it was saved before trying again.");
  });
});

describe("isDroppedConnection / isTimeout / isConnectionProblem", () => {
  it.each([
    ["pg: Connection terminated unexpectedly", err("Connection terminated unexpectedly")],
    ["pg: a client that already broke", err("Client has encountered a connection error and is not queryable")],
    ["SQLSTATE 08006 connection failure", err("server closed the connection", { code: "08006" })],
    ["SQLSTATE 08003", err("connection does not exist", { code: "08003" })],
    ["SQLSTATE 57P01 the server ended the connection", err("terminating connection due to administrator command", { code: "57P01" })],
    ["SQLSTATE 25P03 the idle transaction was ended", err("idle-in-transaction timeout", { code: "25P03" })],
    ["ECONNRESET", err("read ECONNRESET", { code: "ECONNRESET" })],
    ["ECONNREFUSED", err("connect ECONNREFUSED", { code: "ECONNREFUSED" })],
    ["ENOTFOUND (no DNS on a dead Wi-Fi)", err("getaddrinfo ENOTFOUND", { code: "ENOTFOUND" })],
    ["the pooler's EAUTHTIMEOUT", err("authentication timeout", { code: "EAUTHTIMEOUT" })],
    ["undici 'fetch failed' with the socket error in cause", err("fetch failed", { cause: err("other side closed", { code: "UND_ERR_SOCKET" }) })],
    ["storage-js: the network error in originalError", err("fetch failed", { name: "StorageUnknownError", originalError: err("y", { code: "ECONNRESET" }) })],
  ])("dropped: %s", (_label, error) => {
    expect(isDroppedConnection(error)).toBe(true);
    expect(isTimeout(error)).toBe(false);
    expect(isConnectionProblem(error)).toBe(true);
  });

  it.each([
    ["pg query_timeout", err("Query read timeout")],
    ["pg-pool connect timeout", err("timeout exceeded when trying to connect")],
    ["pg connect timeout", err("Connection terminated due to connection timeout")],
    ["an aborted fetch (AbortSignal.timeout)", Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" })],
    ["ETIMEDOUT", err("connect ETIMEDOUT", { code: "ETIMEDOUT" })],
    ["a timeout one level down", err("fetch failed", { cause: Object.assign(new Error("t"), { name: "TimeoutError" }) })],
  ])("timeout (a problem, never retried): %s", (_label, error) => {
    expect(isTimeout(error)).toBe(true);
    expect(isDroppedConnection(error)).toBe(false);
    expect(isConnectionProblem(error)).toBe(true);
  });

  it.each([
    ["a unique violation", err("duplicate key", { code: "23505" })],
    ["a business error", err("Upload your resume first.", { status: 422, code: "BUSINESS_RULE" })],
    ["a plain error", err("db down")],
    ["nothing", undefined],
  ])("not a connection problem: %s", (_label, error) => {
    expect(isConnectionProblem(error)).toBe(false);
    expect(isDroppedConnection(error)).toBe(false);
  });

  it("a browser that cancelled its own request (body-parser 'request aborted') keeps today's answer", () => {
    const aborted = err("request aborted", { code: "ECONNABORTED", type: "request.aborted" });
    expect(isConnectionProblem(aborted)).toBe(false);
  });

  it("neverReachedServer: a connect timeout, a refused connection or an unknown host; not a socket lost mid-query", () => {
    expect(neverReachedServer(err("timeout exceeded when trying to connect"))).toBe(true);
    expect(neverReachedServer(err("Connection terminated due to connection timeout"))).toBe(true);
    expect(neverReachedServer(err("x", { code: "ECONNREFUSED" }))).toBe(true);
    expect(neverReachedServer(err("x", { code: "ENOTFOUND" }))).toBe(true);
    expect(neverReachedServer(err("Connection terminated unexpectedly"))).toBe(false);
    expect(neverReachedServer(err("Query read timeout"))).toBe(false);
  });

  it.each([
    ["SQLSTATE 53300 (too many connections)", err("sorry, too many clients already", { code: "53300" })],
    ["the pooler's 'max clients reached'", err("FATAL: Max clients reached - in Session mode max clients are limited to pool_size")],
    ["the pooler's 'max client connections reached'", err("(EMAXCONN) max client connections reached, limit: 15")],
    ["one level down (cause)", err("connect failed", { cause: err("Max client connections reached") })],
  ])("the pooler is full: %s → a connection problem that never reached the server and is NOT retried at once", (_label, error) => {
    expect(isPoolerFull(error)).toBe(true);
    expect(isConnectionProblem(error)).toBe(true);
    expect(neverReachedServer(error)).toBe(true);
    expect(isDroppedConnection(error)).toBe(false);
    expect(isTimeout(error)).toBe(false);
  });

  it("commitUnknown reads the flag only", () => {
    expect(commitUnknown(err("x", { commitUnknown: true }))).toBe(true);
    expect(commitUnknown(err("Connection terminated unexpectedly"))).toBe(false);
    expect(commitUnknown(undefined)).toBe(false);
  });
});

// Every repository function below runs against this fake database; its SQL is what isPlainRead sees in production.
const fakeDb = () => ({ query: vi.fn(async () => ({ rows: [], rowCount: 1 })) });
async function sqlOf(run) {
  const db = fakeDb();
  await run(db).catch(() => {});
  return db.query.mock.calls[0][0];
}

describe("isPlainRead (whole words only, comments removed, leading space trimmed)", () => {
  it("plain reads from the repositories, including ones with updated_at / updated_by / photo_updated_at", async () => {
    const resumes = await import("../src/modules/resumes/resumes.repository.js");
    const profile = await import("../src/modules/applicant-profile/applicant-profile.repository.js");
    const footer = await import("../src/modules/email-templates/email-templates.repository.js");
    const companies = await import("../src/modules/companies/companies.repository.js");
    const photos = await import("../src/modules/photos/photos.repository.js");
    const reads = [
      await sqlOf((db) => resumes.findDraft("u1", db)),
      await sqlOf((db) => resumes.findCurrentResume("u1", db)),
      await sqlOf((db) => resumes.hasPendingOffer("a1", db)),
      await sqlOf((db) => resumes.resumePathSaved("a1/x.pdf", db)),
      await sqlOf((db) => profile.findProfile(db, "u1")),
      await sqlOf((db) => footer.readFooter(db)), // s.updated_at, s.updated_by
      await sqlOf((db) => companies.findCompany("c1", db)), // c.updated_at
      await sqlOf((db) => photos.findSavedPhoto("u1", "p", db)), // photo_updated_at
    ];
    for (const sql of reads) expect(isPlainRead(sql)).toBe(true);
  });

  it("the email worker's and the reports' long reads", async () => {
    const worker = await import("../src/jobs/emailWorker.js");
    const reports = await import("../src/modules/reports/reports.repository.js");
    expect(isPlainRead(worker.INVITE_SQL)).toBe(true);
    expect(isPlainRead(worker.EMAIL_DETAILS_SQL)).toBe(true);
    expect(isPlainRead(reports.deployedListQuery({ from: "2026-12-01", to: "2026-12-06" }).sql)).toBe(true);
  });

  it("writes and locking reads are never plain reads", async () => {
    const resumes = await import("../src/modules/resumes/resumes.repository.js");
    const footer = await import("../src/modules/email-templates/email-templates.repository.js");
    const photos = await import("../src/modules/photos/photos.repository.js");
    const logos = await import("../src/modules/company-logos/company-logos.repository.js");
    const worker = await import("../src/jobs/emailWorker.js");
    const writes = [
      await sqlOf((db) => resumes.upsertDraft({ userId: "u1", filePath: "p", originalFilename: "f", fileSizeBytes: 1, extraction: {} }, db)), // insert … on conflict do update
      await sqlOf((db) => resumes.deleteDraft(db, "u1", "p")),
      await sqlOf((db) => resumes.archiveCurrentResume(db, "a1")), // update
      await sqlOf((db) => photos.lockOwnPhoto(db, "u1")), // for update
      await sqlOf((db) => logos.lockCompanyLogo(db, "c1")), // for no key update
      await sqlOf((db) => footer.lockFooter(db)),
      worker.NEXT_PENDING_SQL, // for update of n skip locked
    ];
    for (const sql of writes) expect(isPlainRead(sql)).toBe(false);
  });

  it.each([
    ["select updated_at, locked_at, is_locked from t", true],
    ["select 1 from t where x for update", false],
    ["select 1 from t for share", false],
    ["select set_config('vera.actor_id', $1, true)", false],
    ["select nextval('s')", false],
    ["select pg_advisory_xact_lock(1)", false],
    ["with x as (insert into t values (1) returning id) select * from x", false],
    ["with x as (select 1) select * from x", true],
    ["-- update nothing\n  select 1", true],
    ["/* delete */ select 1", true],
    ["\n   SELECT 1", true],
    ["insert into t values (1)", false],
    ["update t set a = 1", false],
    ["BEGIN; SET LOCAL idle_in_transaction_session_timeout = '60s'", false],
    ["", false],
  ])("%j → %s", (sql, expected) => {
    expect(isPlainRead(sql)).toBe(expected);
  });

  it("a config object is read by its text", () => {
    expect(isPlainRead({ text: "select 1", values: [] })).toBe(true);
    expect(isPlainRead({ text: "update t set a = 1" })).toBe(false);
  });
});
