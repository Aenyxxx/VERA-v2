// Decision 52: HR's early reapply (Applicant Management / Applicant Pool): the applicant's clients with the RANK-06
// date under each client's current rule, and the one-use exception with a reason, only when the rule allows it.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const APPLICANT = "a1a1a1a1-0000-4000-8000-000000000001";
const KABAYAN = "55555555-5555-4555-8555-555555555551";
const CLAYGO = "55555555-5555-4555-8555-555555555552";
const DEFAULT = { waitValue: 1, waitUnit: "year", appliesTo: "any_failed", countsFrom: "result_date", allowEarly: false };
const EARLY = { waitValue: 6, waitUnit: "month", appliesTo: "any_failed", countsFrom: "result_date", allowEarly: true };
const RECENT = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString(); // a month ago

let role;
let applicantFound;
let rules; // companyId → own rule
let clients; // listApplicantClients rows
let pending; // listPendingExceptions rows
let duplicate;
let calls;

async function answer(sql, params = []) {
  const q = sql.replace(/\s+/g, " ").trim();
  if (q.includes("from public.user_account")) return { rows: [account({ role })] };
  calls.push({ sql: q, params });
  if (q.startsWith("select 1 from public.applicant where applicant_id")) return { rows: applicantFound ? [{}] : [] };
  if (q.includes('as "applications"')) return { rows: clients };
  if (q.includes("from public.reapply_exception where applicant_id")) return { rows: pending };
  if (q.includes("setting_key = 'default_reapply_rule'")) return { rows: [{ value: DEFAULT }] };
  if (q.includes("left join public.company_reapply_rule r")) {
    const name = params[0] === KABAYAN ? "Kabayan Mart" : params[0] === CLAYGO ? "ClayGo" : null;
    return { rows: name ? [{ companyId: params[0], companyName: name, hasRule: Boolean(rules[params[0]]), ...(rules[params[0]] ?? {}) }] : [] };
  }
  if (q.includes("where a.applicant_id = $1::uuid and v.company_id = $2::uuid")) {
    return { rows: clients.some((c) => c.companyId === params[1]) ? [{}] : [] };
  }
  if (q.startsWith("insert into public.reapply_exception")) {
    if (duplicate) throw Object.assign(new Error("dup"), { code: "23505", constraint: "reapply_exception_open_key" });
    return { rows: [{ exceptionId: "e1", grantedAt: "2027-06-15T00:00:00.000Z" }] };
  }
  throw new Error(`unexpected query: ${q}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  applicantFound = true;
  rules = { [KABAYAN]: EARLY };
  clients = [
    { companyId: CLAYGO, companyName: "ClayGo", applications: [{ status: "not_selected", appliedAt: RECENT, statusChangedAt: RECENT }] },
    { companyId: KABAYAN, companyName: "Kabayan Mart", applications: [{ status: "not_hired", appliedAt: RECENT, statusChangedAt: RECENT }] },
  ];
  pending = [];
  duplicate = false;
  calls = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(answer);
  txClient.query.mockImplementation(answer);
});

const as = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const grant = (body) => as("post", `/api/admin/applicants/${APPLICANT}/reapply-exceptions`).send(body);

describe("GET /api/admin/applicants/:id/reapply", () => {
  it("lists the clients with a finished application, the client's early flag, the RANK-06 date and a pending exception", async () => {
    pending = [{ companyId: KABAYAN, reason: "Client asked to see her again", grantedAt: "2027-06-01T00:00:00.000Z" }];
    const res = await as("get", `/api/admin/applicants/${APPLICANT}/reapply`);
    expect(res.status).toBe(200);
    const [claygo, kabayan] = res.body.data.companies;
    // ClayGo: the default rule (any failed); not_selected never counts → free now, early off
    expect(claygo).toEqual({ companyId: CLAYGO, companyName: "ClayGo", allowEarly: false, opensOn: null, pending: null });
    // Kabayan Mart: its own 6-month rule → not hired a month ago → about 5 months to go
    expect(kabayan).toMatchObject({ companyId: KABAYAN, allowEarly: true, pending: { reason: "Client asked to see her again" } });
    const days = (new Date(kabayan.opensOn) - Date.now()) / (24 * 3600 * 1000);
    expect(days).toBeGreaterThan(140);
    expect(days).toBeLessThan(160);
    const list = calls.find((c) => c.sql.includes('as "applications"'));
    expect(list.params[1]).toEqual(expect.arrayContaining(["not_hired", "not_selected", "prescreen_failed"])); // every finished one
    expect(list.params[1]).not.toContain("hired");
  });

  it("unknown applicant → 404; applicant role → 403", async () => {
    applicantFound = false;
    expect((await as("get", `/api/admin/applicants/${APPLICANT}/reapply`)).status).toBe(404);
    role = "applicant";
    expect((await as("get", `/api/admin/applicants/${APPLICANT}/reapply`)).status).toBe(403);
  });
});

describe("POST /api/admin/applicants/:id/reapply-exceptions", () => {
  it("grants one early reapply with the reason (trimmed), by the signed-in HR user", async () => {
    const res = await grant({ companyId: KABAYAN, reason: "  Client asked to see her again  " });
    expect(res.status).toBe(201);
    const insert = calls.find((c) => c.sql.startsWith("insert into public.reapply_exception"));
    expect(insert.params).toEqual([APPLICANT, KABAYAN, "Client asked to see her again", USER_ID]);
  });

  it("422 when the client's rule does not allow early reapply (nothing written)", async () => {
    const res = await grant({ companyId: CLAYGO, reason: "Please let her try again" });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toBe("This client's reapply rule does not allow early reapply.");
    expect(calls.some((c) => c.sql.startsWith("insert"))).toBe(false);
  });

  it("422 when the applicant never applied at that client", async () => {
    clients = clients.filter((c) => c.companyId !== KABAYAN);
    const res = await grant({ companyId: KABAYAN, reason: "Please let her try again" });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toBe("This applicant has no earlier application at this client.");
  });

  it("409 when one is already waiting (one unused per applicant and client)", async () => {
    duplicate = true;
    const res = await grant({ companyId: KABAYAN, reason: "Please let her try again" });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("An early reapply for this client is already waiting to be used.");
  });

  it.each([
    ["a reason under 5 characters", { companyId: KABAYAN, reason: " ok " }, "reason"],
    ["a reason over 500 characters", { companyId: KABAYAN, reason: "x".repeat(501) }, "reason"],
    ["no client", { reason: "Please let her try again" }, "companyId"],
  ])("refuses %s (400)", async (_label, body, path) => {
    const res = await grant(body);
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toContain(path);
  });

  it("unknown applicant → 404", async () => {
    applicantFound = false;
    expect((await grant({ companyId: KABAYAN, reason: "Please let her try again" })).status).toBe(404);
  });
});
