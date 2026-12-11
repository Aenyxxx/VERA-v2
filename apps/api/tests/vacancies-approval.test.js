// Decision 59, HR side: Send for approval, the publish guard (409 "Waiting for client approval."), the take-backs
// (edited / archived: exactly one withdrawn event + not_sent; nothing for not_sent or changes_requested), the company
// lock-in once sent, the lock order company → job_vacancy, and the approval block on detail / list (never on /copy).
import { readFileSync } from "node:fs";
import path from "node:path";

import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/modules/invitations/invitations.service.js", async (importOriginal) => ({
  ...(await importOriginal()),
  startPoolMatching: vi.fn(() => null),
}));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { startPoolMatching } = await import("../src/modules/invitations/invitations.service.js");
const { app } = await import("../src/app.js");

const VACANCY_ID = "66666666-6666-4666-8666-666666666666";
const COMPANY_ID = "55555555-5555-4555-8555-555555555555";
const OTHER_COMPANY = "55555555-5555-4555-8555-555555555556";
const ROLE_ID = "44444444-4444-4444-8444-444444444441";
const SKILL = "88888888-8888-4888-8888-000000000001";
const DRAFT = {
  companyId: COMPANY_ID, jobRoleId: ROLE_ID, jobTitle: "Cashier", jobDescription: "Handles payments.",
  keyResponsibilities: "Process payments", skillIds: [SKILL], experienceRequirement: "Cashier", minAge: 18, maxAge: 35,
  genderRequirement: "any", minEducationLevel: "senior_high", minHeightCm: null,
  // decision 67: no deploymentLocation (written from the cities)
  employmentType: "Full-time", slotsNeeded: 2, applicationCap: 16, endorsementCount: 3, matchingThreshold: 40,
  passingScore: 75, sectionWeights: [{ sectionCode: "A", weight: 30 }, { sectionCode: "B", weight: 30 }, { sectionCode: "C", weight: 40 }],
};
const SNAPSHOT = { job_title: "Cashier", slots_needed: 2, cities: [] };

let locked; // lockVacancy row
let company; // lockCompanyShared row
let vacancyCompany; // findVacancyCompanyId (no lock)
let activeClients;
let snapshots; // approvalSnapshot results, in order (before, after)
let sentBefore; // hasApprovalEvents
let events; // listApprovalEvents rows (detail)
let txQueries;

beforeEach(() => {
  vi.clearAllMocks();
  locked = { status: "draft", slotsNeeded: 2, applicationCap: 16, applicationCount: 0, companyId: COMPANY_ID, jobTitle: "Cashier", clientApprovalStatus: "not_sent" };
  company = { companyName: "Kabayan Mart", requiresClientApproval: true };
  vacancyCompany = COMPANY_ID;
  activeClients = 1;
  snapshots = [SNAPSHOT, { ...SNAPSHOT, slots_needed: 3 }];
  sentBefore = false;
  events = [];
  txQueries = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role: "hr" })] };
    if (sql.includes("from public.vacancy_approval_event e")) return { rows: events };
    if (sql.includes('as "applicationCount"') && sql.includes("where v.job_vacancy_id = $1")) {
      return {
        rows: [{
          vacancyId: VACANCY_ID, ...DRAFT, status: locked.status, companyName: "Kabayan Mart", requiresClientApproval: company.requiresClientApproval,
          clientApprovalStatus: locked.clientApprovalStatus, clientApprovalRequestedAt: null, clientApprovalDecidedAt: null,
        }],
      };
    }
    if (sql.includes('as "jobRoleId", v.job_title as "jobTitle"')) return { rows: [{ jobRoleId: ROLE_ID, jobTitle: "Cashier" }] };
    return { rows: [] };
  });
  txClient.query.mockImplementation(async (sql, params) => {
    const s = sql.replace(/\s+/g, " ").trim();
    txQueries.push({ sql: s, params });
    if (s.startsWith('select company_id as "companyId" from public.job_vacancy')) return { rows: vacancyCompany ? [{ companyId: vacancyCompany }] : [] };
    if (s.includes("for share")) return { rows: company ? [company] : [] };
    if (s.includes('as "count" from public.company_user cu')) return { rows: [{ count: activeClients }] };
    if (s.includes('as "cities"')) return { rows: [snapshots.shift()] };
    if (s.includes('as "sent"')) return { rows: [{ sent: sentBefore }] };
    if (s.includes("where s.skill_id = any($1::uuid[])")) return { rows: [{ skillId: SKILL, name: "Cash handling", isActive: true, linked: true }] };
    if (s.includes("from public.job_role r")) return { rows: [{ isActive: true, linked: true }] };
    if (s.includes("left join public.company_reapply_rule r")) return { rows: [{ companyId: COMPANY_ID, companyName: "Kabayan Mart", hasRule: false }] };
    if (s.includes("setting_key = 'default_reapply_rule'")) {
      return { rows: [{ value: { waitValue: 1, waitUnit: "year", appliesTo: "any_failed", countsFrom: "result_date", allowEarly: false } }] };
    }
    if (s.includes('as "endorsed"')) return { rows: [{ endorsed: 0 }] };
    if (s.includes("coalesce(sum(weight), 0)")) return { rows: [{ total: 100, count: 3 }] };
    if (s.includes("for update")) return { rows: locked ? [locked] : [] };
    return { rowCount: 1, rows: [] };
  });
});

const as = (method, url) => request(app)[method](url).set("Authorization", "Bearer t");
const stmt = (prefix) => txQueries.filter((q) => q.sql.startsWith(prefix));
const withdrawn = () => stmt("insert into public.vacancy_approval_event").filter((q) => q.params[1] === "withdrawn");
const statusUpdates = () => txQueries.filter((q) => q.sql.startsWith("update public.job_vacancy set status"));
const notSentResets = () => txQueries.filter((q) => q.sql.includes("client_approval_requested_at = null"));
const indexOf = (pred) => txQueries.findIndex(pred);

describe("POST /api/admin/vacancies/:id/send-for-approval", () => {
  it("company FOR SHARE → vacancy FOR UPDATE → pending + one 'sent' event + the client notice (no company name)", async () => {
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/send-for-approval`);
    expect(res.status).toBe(200);
    const share = indexOf((q) => q.sql.includes("for share"));
    const lock = indexOf((q) => q.sql.includes("from public.job_vacancy v where v.job_vacancy_id = $1 for update"));
    expect(txQueries[0].sql).toMatch(/^select company_id as "companyId" from public\.job_vacancy/);
    expect(share).toBe(1);
    expect(lock).toBeGreaterThan(share);
    expect(txQueries[share].params).toEqual([COMPANY_ID]);
    const pending = stmt("update public.job_vacancy set client_approval_status = $2");
    expect(pending).toHaveLength(1);
    expect(pending[0].params).toEqual([VACANCY_ID, "pending"]);
    expect(pending[0].sql).toContain("client_approval_requested_at = now(), client_approval_decided_at = null, client_approval_decided_by = null");
    expect(stmt("insert into public.vacancy_approval_event").map((q) => q.params)).toEqual([[VACANCY_ID, "sent", null, null, USER_ID]]);
    const notice = stmt("insert into public.notification");
    expect(notice).toHaveLength(1);
    expect(notice[0].sql).toContain("from public.company_user cu join public.user_account u on u.user_account_id = cu.user_account_id");
    expect(notice[0].sql).toContain("where cu.company_id = $1 and u.role = $2::public.user_role and u.account_status = $3");
    expect(notice[0].params).toEqual([
      COMPANY_ID, "client", "active", "client_vacancy_sent", "Vacancy to approve: Cashier",
      "The agency prepared Cashier for you. Check it, then approve it or ask for changes.", `/client?vacancyId=${VACANCY_ID}`,
    ]);
    expect(notice[0].params[5]).not.toMatch(/Confiable|Kabayan/);
  });

  it("a draft sent back (changes_requested) may be sent again", async () => {
    locked.clientApprovalStatus = "changes_requested";
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/send-for-approval`)).status).toBe(200);
    expect(stmt("insert into public.vacancy_approval_event")[0].params[1]).toBe("sent");
  });

  it.each([
    ["not a draft", () => (locked.status = "open"), "Only a draft can be sent for approval."],
    ["the company does not require approval", () => (company.requiresClientApproval = false), "This client does not approve vacancies in VERA."],
    ["already pending", () => (locked.clientApprovalStatus = "pending"), "Already waiting for the client."],
    ["already approved", () => (locked.clientApprovalStatus = "approved"), "The client already approved this vacancy."],
    ["no active client account", () => (activeClients = 0), "Kabayan Mart has no active client account yet. Add one in User Management."],
    ["the company changed between the read and the lock", () => (vacancyCompany = OTHER_COMPANY), "This vacancy changed meanwhile. Reload and try again."],
  ])("%s → 409, nothing written", async (_why, arrange, message) => {
    arrange();
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/send-for-approval`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(message);
    expect(txQueries.some((q) => /^(update|insert)/.test(q.sql))).toBe(false);
  });

  it("an unknown vacancy → 404", async () => {
    vacancyCompany = null;
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/send-for-approval`)).status).toBe(404);
  });
});

describe("the publish guard", () => {
  it.each(["not_sent", "pending", "changes_requested"])("requires approval + %s → 409 'Waiting for client approval.', not published, no pool matching", async (state) => {
    locked.clientApprovalStatus = state;
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/publish`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("Waiting for client approval.");
    expect(statusUpdates()).toEqual([]);
    expect(startPoolMatching).not.toHaveBeenCalled();
  });

  it("requires approval + approved → published (company locked first), pool matching starts", async () => {
    locked.clientApprovalStatus = "approved";
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/publish`);
    expect(res.status).toBe(200);
    const share = indexOf((q) => q.sql.includes("for share"));
    const lock = indexOf((q) => q.sql.includes("from public.job_vacancy v where v.job_vacancy_id = $1 for update"));
    expect(share).toBeGreaterThan(-1);
    expect(lock).toBeGreaterThan(share);
    expect(statusUpdates().map((q) => q.params.slice(0, 3))).toEqual([[VACANCY_ID, "open", true]]);
    expect(startPoolMatching).toHaveBeenCalledWith(USER_ID, VACANCY_ID);
  });

  it("a company that does not require approval publishes as before (not_sent is fine)", async () => {
    company.requiresClientApproval = false;
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/publish`)).status).toBe(200);
    expect(statusUpdates()).toHaveLength(1);
  });

  it("the company changed between the read and the lock → 409, not published", async () => {
    locked.clientApprovalStatus = "approved";
    vacancyCompany = OTHER_COMPANY;
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/publish`)).status).toBe(409);
    expect(statusUpdates()).toEqual([]);
  });

  it("Reopen of a closed vacancy is NOT guarded and locks no company (it was published before)", async () => {
    locked = { ...locked, status: "closed", applicationCount: 3 };
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/reopen`).send({});
    expect(res.status).toBe(200);
    expect(txQueries.some((q) => q.sql.includes("for share"))).toBe(false);
    expect(statusUpdates().map((q) => q.params[1])).toEqual(["open"]);
  });
});

describe("take-back 'edited' (draft save)", () => {
  it.each(["pending", "approved"])("%s + a change the client sees → not_sent + exactly one withdrawn event (edited) + the client notice", async (state) => {
    locked.clientApprovalStatus = state;
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...DRAFT, slotsNeeded: 3 });
    expect(res.status).toBe(200);
    expect(notSentResets()).toHaveLength(1);
    expect(notSentResets()[0].params).toEqual([VACANCY_ID, "not_sent", "draft", ["pending", "approved"]]);
    expect(withdrawn().map((q) => q.params)).toEqual([[VACANCY_ID, "withdrawn", "edited", null, USER_ID]]);
    const notice = stmt("insert into public.notification");
    expect(notice.map((q) => [q.params[3], q.params[4], q.params[6]])).toEqual([["client_vacancy_withdrawn", "Vacancy taken back: Cashier", "/client"]]);
    // the snapshot is read before the rewrite and after it
    const reads = txQueries.map((q, i) => (q.sql.includes('as "cities"') ? i : -1)).filter((i) => i >= 0);
    const rewrite = indexOf((q) => q.sql.startsWith("update public.job_vacancy set company_id"));
    expect(reads).toHaveLength(2);
    expect(reads[0]).toBeLessThan(rewrite);
    expect(reads[1]).toBeGreaterThan(rewrite);
  });

  it("a save that changes only internal settings (same snapshot) keeps the approval: no event, no reset", async () => {
    locked.clientApprovalStatus = "approved";
    snapshots = [SNAPSHOT, { ...SNAPSHOT }];
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...DRAFT, passingScore: 80 })).status).toBe(200);
    expect(withdrawn()).toEqual([]);
    expect(notSentResets()).toEqual([]);
  });

  it.each(["not_sent", "changes_requested"])("%s writes no event (the snapshot is not even read)", async (state) => {
    locked.clientApprovalStatus = state;
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...DRAFT, slotsNeeded: 3 })).status).toBe(200);
    expect(withdrawn()).toEqual([]);
    expect(txQueries.some((q) => q.sql.includes('as "cities"'))).toBe(false);
  });

  it("a vacancy ever sent cannot move to another company (422 at companyId, nothing written); never sent may", async () => {
    sentBefore = true;
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...DRAFT, companyId: OTHER_COMPANY });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "companyId", message: "Sent to this client already" }]);
    expect(txQueries.some((q) => q.sql.startsWith("update"))).toBe(false);
    sentBefore = false;
    txQueries = [];
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...DRAFT, companyId: OTHER_COMPANY })).status).toBe(200);
  });
});

describe("take-back 'archived'", () => {
  it.each(["pending", "approved"])("archiving a %s draft → exactly one withdrawn event (archived) before the status change", async (state) => {
    locked.clientApprovalStatus = state;
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/archive`)).status).toBe(200);
    expect(withdrawn().map((q) => q.params)).toEqual([[VACANCY_ID, "withdrawn", "archived", null, USER_ID]]);
    expect(indexOf((q) => q.sql.includes("client_approval_requested_at = null"))).toBeLessThan(
      indexOf((q) => q.sql.startsWith("update public.job_vacancy set status")),
    );
    expect(statusUpdates().map((q) => q.params[1])).toEqual(["archived"]);
  });

  it.each([
    ["a not_sent draft", { clientApprovalStatus: "not_sent" }],
    ["a changes_requested draft", { clientApprovalStatus: "changes_requested" }],
    ["a closed vacancy approved before publishing", { status: "closed", clientApprovalStatus: "approved" }],
  ])("%s writes no event", async (_why, state) => {
    Object.assign(locked, state);
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/archive`)).status).toBe(200);
    expect(withdrawn()).toEqual([]);
    expect(notSentResets()).toEqual([]);
  });
});

describe("approval fields on HR reads", () => {
  it("detail: one clientApproval block (state, publish reason, history), no raw approval keys", async () => {
    events = [{ action: "sent", withdrawReason: null, comment: null, createdAt: "2026-12-06T02:00:00.000Z", actorName: "HR One", actorRole: "hr" }];
    locked.clientApprovalStatus = "pending";
    const res = await as("get", `/api/admin/vacancies/${VACANCY_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.data.clientApproval).toEqual({
      required: true, status: "pending", requestedAt: null, decidedAt: null,
      publishBlockedReason: "Waiting for client approval.", sent: true, history: events,
    });
    for (const key of ["requiresClientApproval", "clientApprovalStatus", "clientApprovalRequestedAt", "clientApprovalDecidedAt"]) {
      expect(res.body.data).not.toHaveProperty(key);
    }
  });

  it("/copy (past postings) never carries approval state", async () => {
    const res = await as("get", `/api/admin/vacancies/${VACANCY_ID}/copy`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(Object.keys(res.body.data))).not.toMatch(/approval|clientApproval|requiresClient/i);
    const copySql = pool.query.mock.calls.map(([sql]) => sql).find((sql) => sql.includes('as "jobRoleId", v.job_title as "jobTitle"'));
    expect(copySql).not.toMatch(/client_approval|requires_client_approval/);
  });
});

describe("owner review point 4: VACANCY_COLUMNS (with c.requires_client_approval)", () => {
  it("is used by findVacancy only, whose query joins public.company as c (admin detail only)", () => {
    const repo = readFileSync(path.join(import.meta.dirname, "../src/modules/vacancies/vacancies.repository.js"), "utf8");
    const uses = [...repo.matchAll(/\$\{VACANCY_COLUMNS\}/g)];
    expect(uses).toHaveLength(1);
    const findVacancy = repo.match(/export async function findVacancy\([\s\S]*?\n}/)[0];
    expect(findVacancy).toContain("${VACANCY_COLUMNS}");
    expect(findVacancy).toContain("join public.company c on c.company_id = v.company_id");
    expect(repo.match(/const VACANCY_COLUMNS = `[\s\S]*?`;/)[0]).toContain('c.requires_client_approval as "requiresClientApproval"');
  });
});
