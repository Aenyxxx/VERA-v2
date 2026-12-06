// Decision 59: the company's "Requires client approval" flag (PATCH /api/admin/companies/:id/client-approval).
// One transaction, lock order company → job_vacancy: the company FOR NO KEY UPDATE first; turning it OFF then locks the
// company's drafts that are pending or approved (id order) and takes each back (exactly one withdrawn event, reason
// flag_off, actor = the HR user, the client's in-app notice). Turning it ON writes only the flag.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const COMPANY_ID = "55555555-5555-4555-8555-555555555555";
const V1 = "66666666-6666-4666-8666-666666666661";
const V2 = "66666666-6666-4666-8666-666666666662";

let role;
let company;
let drafts;
let withdrawRows; // rowCount of the take-back update, per call
let txQueries;
let poolQueries;

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  company = { companyName: "Kabayan Mart", requiresClientApproval: true };
  drafts = [
    { vacancyId: V1, companyId: COMPANY_ID, jobTitle: "Cashier", status: "draft", clientApprovalStatus: "pending" },
    { vacancyId: V2, companyId: COMPANY_ID, jobTitle: "Stock Clerk", status: "draft", clientApprovalStatus: "approved" },
  ];
  withdrawRows = [1, 1];
  txQueries = [];
  poolQueries = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    poolQueries.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("from public.company c where c.company_id = $1")) {
      return { rows: [{ companyId: COMPANY_ID, companyName: "Kabayan Mart", requiresClientApproval: true }] };
    }
    if (sql.includes('as "vacancies"')) return { rows: [{ vacancies: 2, openVacancies: 0, inAgencyInterview: 0, awaitingClient: 0, hired: 0, endorsed: 0 }] };
    if (sql.replace(/\s+/g, " ").includes('as "count" from public.company_user')) return { rows: [{ count: 2 }] };
    return { rows: [], rowCount: 1 };
  });
  txClient.query.mockImplementation(async (sql, params) => {
    const s = sql.replace(/\s+/g, " ").trim();
    txQueries.push({ sql: s, params });
    if (s.includes("for no key update")) return { rows: company ? [company] : [] };
    if (s.includes("order by job_vacancy_id for update")) return { rows: drafts };
    if (s.includes("client_approval_requested_at = null")) return { rowCount: withdrawRows.shift() ?? 0, rows: [] };
    return { rowCount: 1, rows: [] };
  });
});

const as = (method, url) => request(app)[method](url).set("Authorization", "Bearer t");
const flag = (body) => as("patch", `/api/admin/companies/${COMPANY_ID}/client-approval`).send(body);
const events = () => txQueries.filter((q) => q.sql.startsWith("insert into public.vacancy_approval_event"));
const flagUpdate = () => txQueries.filter((q) => q.sql.startsWith("update public.company set requires_client_approval"));

describe("turning client approval OFF", () => {
  it("company → drafts → flag → one withdrawn event (flag_off) per pending / approved draft, in ONE transaction", async () => {
    const res = await flag({ requiresClientApproval: false });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ companyId: COMPANY_ID, requiresClientApproval: false, withdrawn: 2 });
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(withTransaction.mock.calls[0][0]).toBe(USER_ID);
    expect(txQueries[0].sql).toContain("from public.company where company_id = $1 for no key update");
    expect(txQueries[0].params).toEqual([COMPANY_ID]);
    expect(txQueries[1].sql).toContain("order by job_vacancy_id for update");
    expect(txQueries[1].sql).toContain("where company_id = $1 and status = $2::public.vacancy_status");
    expect(txQueries[1].params).toEqual([COMPANY_ID, "draft", ["pending", "approved"]]);
    expect(flagUpdate().map((q) => q.params)).toEqual([[COMPANY_ID, false]]);
    expect(txQueries.indexOf(flagUpdate()[0])).toBe(2);
    expect(events().map((q) => q.params)).toEqual([
      [V1, "withdrawn", "flag_off", null, USER_ID],
      [V2, "withdrawn", "flag_off", null, USER_ID],
    ]);
    const resets = txQueries.filter((q) => q.sql.includes("client_approval_requested_at = null"));
    expect(resets.map((q) => q.params)).toEqual([
      [V1, "not_sent", "draft", ["pending", "approved"]],
      [V2, "not_sent", "draft", ["pending", "approved"]],
    ]);
    const notices = txQueries.filter((q) => q.sql.startsWith("insert into public.notification"));
    expect(notices.map((q) => [q.params[0], q.params[3], q.params[4]])).toEqual([
      [COMPANY_ID, "client_vacancy_withdrawn", "Vacancy taken back: Cashier"],
      [COMPANY_ID, "client_vacancy_withdrawn", "Vacancy taken back: Stock Clerk"],
    ]);
  });

  it("no pending or approved draft (published and changes_requested are never selected) → no event", async () => {
    drafts = [];
    const res = await flag({ requiresClientApproval: false });
    expect(res.body.data.withdrawn).toBe(0);
    expect(events()).toEqual([]);
    expect(flagUpdate()).toHaveLength(1);
  });

  it("a draft whose state changed under the lock (the guarded update matches nothing) → no event for it", async () => {
    withdrawRows = [0, 1];
    const res = await flag({ requiresClientApproval: false });
    expect(res.body.data.withdrawn).toBe(1);
    expect(events().map((q) => q.params[0])).toEqual([V2]);
  });

  it("a draft not pending or approved, even if passed in, is never taken back", async () => {
    drafts = [{ vacancyId: V1, companyId: COMPANY_ID, jobTitle: "Cashier", status: "draft", clientApprovalStatus: "changes_requested" }];
    expect((await flag({ requiresClientApproval: false })).body.data.withdrawn).toBe(0);
    expect(txQueries.some((q) => q.sql.includes("client_approval_requested_at = null"))).toBe(false);
  });
});

describe("turning client approval ON", () => {
  it("writes the flag only: no draft is locked or changed, no event", async () => {
    company.requiresClientApproval = false;
    const res = await flag({ requiresClientApproval: true });
    expect(res.body.data).toEqual({ companyId: COMPANY_ID, requiresClientApproval: true, withdrawn: 0 });
    expect(txQueries.map((q) => q.sql.split(" ")[0])).toEqual(["select", "update"]);
    expect(flagUpdate().map((q) => q.params)).toEqual([[COMPANY_ID, true]]);
    expect(events()).toEqual([]);
  });
});

describe("validation and access", () => {
  it("an unknown company → 404, nothing written", async () => {
    company = null;
    expect((await flag({ requiresClientApproval: false })).status).toBe(404);
    expect(txQueries).toHaveLength(1);
  });

  it("the body is exactly { requiresClientApproval: boolean } (400 otherwise)", async () => {
    for (const body of [{}, { requiresClientApproval: "yes" }, { requiresClientApproval: true, companyName: "X" }]) {
      expect((await flag(body)).status).toBe(400);
    }
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each(["applicant", "client"])("%s → 403", async (r) => {
    role = r;
    expect((await flag({ requiresClientApproval: false })).status).toBe(403);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("the full company edit never changes the flag (its schema has no such key)", async () => {
    const res = await as("patch", `/api/admin/companies/${COMPANY_ID}`).send({
      companyName: "Kabayan Mart", industry: "Retail", contactPersonName: "HR Officer", contactEmail: "hr@kabayanmart.example",
      requiresClientApproval: false,
    });
    expect(res.status).toBe(200);
    const update = poolQueries.find((q) => q.sql.startsWith("update public.company"));
    expect(update.sql).not.toContain("requires_client_approval");
  });
});

describe("company reads", () => {
  it("detail: requiresClientApproval and the active client-account count", async () => {
    const res = await as("get", `/api/admin/companies/${COMPANY_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.data.requiresClientApproval).toBe(true);
    expect(res.body.data.activeClientAccounts).toBe(2);
    const count = poolQueries.find((q) => q.sql.includes('as "count" from public.company_user'));
    expect(count.params).toEqual([COMPANY_ID, "client", "active"]);
  });

  it("list rows carry requiresClientApproval", async () => {
    await as("get", "/api/admin/companies");
    const list = poolQueries.find((q) => q.sql.includes('as "vacancyCount"'));
    expect(list.sql).toContain('c.requires_client_approval as "requiresClientApproval"');
  });
});
