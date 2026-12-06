// Decision 59: the client's "Approve job vacancies" page (/api/client/vacancies). The company comes only from the
// client's company_user row; every query is scoped to it; another company's vacancy, a not_sent (never sent / taken
// back) or an archived one → 404; the response is a whitelist (no applicants, scores or pipeline settings). Approve /
// request changes: pending drafts only, one event, the staff notice (active admin + HR, application_id null).
// Comment lengths count code points like SQL char_length (owner review fix 5).
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const CLIENT_USER = "11111111-1111-4111-8111-111111111111";
const COMPANY_ID = "55555555-5555-4555-8555-555555555555";
const OTHER_COMPANY = "55555555-5555-4555-8555-555555555556";
const VACANCY_ID = "66666666-6666-4666-8666-666666666666";
const OTHER_VACANCY = "66666666-6666-4666-8666-666666666667";
const SENT_AT = "2026-12-06T02:00:00.000Z";
const DETAIL_ROW = {
  vacancyId: VACANCY_ID, jobTitle: "Cashier", employmentType: "Full-time", deploymentLocation: "Baliuag, Bulacan",
  slotsNeeded: 3, jobDescription: "Handles customer payments.", keyResponsibilities: "Process payments\n Greet customers \n",
  requiredSkills: "Cash handling\nPOS operation", experienceRequirement: "Previous work as a cashier.",
  minAge: 18, maxAge: 35, genderRequirement: "any", minEducationLevel: "senior_high", minHeightCm: null,
  approvalStatus: "pending", sentAt: SENT_AT, decidedAt: null, latestComment: null,
};
const EMOJI = "😀"; // one character for SQL char_length, two UTF-16 units

const flat = (sql) => sql.replace(/\s+/g, " ").trim();
let role;
let accountStatus;
let company; // the client's company_user row (null = not linked)
let queries;
let txQueries;
let locked; // lockClientVacancy row for (VACANCY_ID, COMPANY_ID)
let decided; // setClientDecision rowCount

beforeEach(() => {
  vi.clearAllMocks();
  role = "client";
  accountStatus = "active";
  company = { companyId: COMPANY_ID, companyName: "Kabayan Mart" };
  queries = [];
  txQueries = [];
  locked = { jobTitle: "Cashier", status: "draft", clientApprovalStatus: "pending" };
  decided = 1;
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: CLIENT_USER } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    const s = flat(sql);
    if (s.includes("from public.user_account where user_account_id = $1")) {
      return { rows: [account({ role, userId: CLIENT_USER, accountStatus })] };
    }
    queries.push({ sql: s, params });
    if (s.includes("from public.company_user cu")) return { rows: company && params[0] === CLIENT_USER && params[1] === "client" ? [company] : [] };
    if (s.includes('as "latestComment"')) {
      return { rows: params[0] === COMPANY_ID && params[3] === VACANCY_ID ? [{ ...DETAIL_ROW, approvalStatus: locked.clientApprovalStatus }] : [] };
    }
    if (s.includes("group by v.client_approval_status")) {
      return { rows: params[0] === COMPANY_ID ? [{ status: "pending", count: 2 }, { status: "approved", count: 3 }] : [] };
    }
    if (s.includes("order by v.client_approval_requested_at desc")) {
      return {
        rows: [{ vacancyId: VACANCY_ID, jobTitle: "Cashier", deploymentLocation: "Baliuag, Bulacan", slotsNeeded: 3,
          approvalStatus: "pending", sentAt: SENT_AT, decidedAt: null, companyId: COMPANY_ID, applicationCap: 24 }],
      };
    }
    return { rows: [] };
  });
  txClient.query.mockImplementation(async (sql, params) => {
    const s = flat(sql);
    txQueries.push({ sql: s, params });
    if (s.includes("for update")) return { rows: params[0] === VACANCY_ID && params[1] === COMPANY_ID && locked ? [locked] : [] };
    if (s.startsWith("update public.job_vacancy")) return { rowCount: decided, rows: [] };
    return { rowCount: 1, rows: [] };
  });
});

const as = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const approve = (body) => as("post", `/api/client/vacancies/${VACANCY_ID}/approve`).send(body);
const changes = (body) => as("post", `/api/client/vacancies/${VACANCY_ID}/request-changes`).send(body);
const eventInsert = () => txQueries.find((q) => q.sql.startsWith("insert into public.vacancy_approval_event"));
const staffNotice = () => txQueries.find((q) => q.sql.startsWith("insert into public.notification"));

describe("who may use the client area", () => {
  it("a client account with no company_user row → 403 with the message (the async middleware answers, no hang)", async () => {
    company = null;
    const res = await as("get", "/api/client/vacancies");
    expect(res.status).toBe(403);
    expect(res.body.error).toEqual({ code: "FORBIDDEN", message: "This client account is not linked to a company. Contact the agency." });
    expect(queries.filter((q) => !q.sql.includes("from public.company_user cu"))).toEqual([]);
  });

  it("the company comes from company_user + role client (never from the request)", async () => {
    await as("get", `/api/client/vacancies?companyId=${OTHER_COMPANY}`);
    const link = queries.find((q) => q.sql.includes("from public.company_user cu"));
    expect(link.params).toEqual([CLIENT_USER, "client"]);
    expect(link.sql).toContain("where cu.user_account_id = $1 and u.role = $2::public.user_role");
    for (const q of queries.filter((x) => x.sql.includes("from public.job_vacancy v"))) expect(q.params[0]).toBe(COMPANY_ID);
  });

  it("a deactivated client's token is refused by authenticate before the client area runs (owner condition 8c)", async () => {
    accountStatus = "inactive";
    const res = await as("get", "/api/client/vacancies");
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe("Your account is deactivated. Contact the agency.");
    expect(queries).toEqual([]);
  });

  it.each(["applicant", "hr", "admin"])("a %s token → 403 on every client route", async (r) => {
    role = r;
    expect((await as("get", "/api/client/vacancies")).status).toBe(403);
    expect((await as("get", `/api/client/vacancies/${VACANCY_ID}`)).status).toBe(403);
    expect((await approve({})).status).toBe(403);
    expect((await changes({ comment: "Please change the age range." })).status).toBe(403);
    expect(queries).toEqual([]);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("GET /api/client/vacancies", () => {
  it("default tab Needs approval: own company, not not_sent, not archived, newest sent first; the three counts", async () => {
    const res = await as("get", "/api/client/vacancies");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: [{ vacancyId: VACANCY_ID, jobTitle: "Cashier", deploymentLocation: "Baliuag, Bulacan", slotsNeeded: 3,
        approvalStatus: "pending", sentAt: SENT_AT, decidedAt: null }],
      meta: { counts: { pending: 2, approved: 3, changesRequested: 0 } },
    });
    const list = queries.find((q) => q.sql.includes("order by v.client_approval_requested_at desc"));
    expect(list.params).toEqual([COMPANY_ID, "not_sent", "archived", "pending"]);
    const counts = queries.find((q) => q.sql.includes("group by v.client_approval_status"));
    expect(counts.params).toEqual([COMPANY_ID, "not_sent", "archived"]);
    for (const q of [list, counts]) {
      expect(q.sql).toContain(
        "where v.company_id = $1 and v.client_approval_status <> $2::public.client_approval_status and v.status <> $3::public.vacancy_status",
      );
      expect(q.sql).not.toMatch(/application|talent_pool|matching|final_evaluation|application_cap|passing_score/);
    }
  });

  it("owner condition 5: the Sent back tab leaves out archived vacancies (an archived changes_requested draft never shows)", async () => {
    await as("get", "/api/client/vacancies?tab=changes_requested");
    const list = queries.find((q) => q.sql.includes("order by v.client_approval_requested_at desc"));
    expect(list.params).toEqual([COMPANY_ID, "not_sent", "archived", "changes_requested"]);
    expect(list.sql).toContain("and v.status <> $3::public.vacancy_status and v.client_approval_status = $4::public.client_approval_status");
  });

  it("not_sent is never a tab; an unknown tab → 400", async () => {
    expect((await as("get", "/api/client/vacancies?tab=not_sent")).status).toBe(400);
    expect((await as("get", "/api/client/vacancies?tab=all")).status).toBe(400);
  });
});

describe("GET /api/client/vacancies/:id", () => {
  it("returns only the whitelisted client view (no company, pipeline, scores or applicants)", async () => {
    const res = await as("get", `/api/client/vacancies/${VACANCY_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      vacancyId: VACANCY_ID, jobTitle: "Cashier", employmentType: "Full-time", deploymentLocation: "Baliuag, Bulacan",
      slotsNeeded: 3, jobDescription: "Handles customer payments.", keyResponsibilities: ["Process payments", "Greet customers"],
      requiredSkills: ["Cash handling", "POS operation"], experienceRequirement: "Previous work as a cashier.",
      minAge: 18, maxAge: 35, genderRequirement: "any", minEducationLevel: "senior_high", minHeightCm: null,
      approvalStatus: "pending", sentAt: SENT_AT, decidedAt: null, latestComment: null,
    });
    const detail = queries.find((q) => q.sql.includes('as "latestComment"'));
    expect(detail.params).toEqual([COMPANY_ID, "not_sent", "archived", VACANCY_ID, ["approved", "changes_requested"]]);
    expect(detail.sql).toContain("and v.job_vacancy_id = $4");
    expect(detail.sql).not.toMatch(/application_cap|matching_threshold|passing_score|endorsement_count|reapply|section_weight|from public\.application\b/);
  });

  it("another company's vacancy, a not_sent / archived one (the SQL leaves them out) → 404, never 403", async () => {
    const res = await as("get", `/api/client/vacancies/${OTHER_VACANCY}`);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Vacancy not found.");
  });
});

describe("POST approve / request-changes", () => {
  it("approve: pending → approved (this company, draft + pending compare-and-set), one event, the staff notice", async () => {
    const res = await approve({});
    expect(res.status).toBe(200);
    expect(withTransaction.mock.calls[0][0]).toBe(CLIENT_USER);
    const lock = txQueries[0];
    expect(lock.params).toEqual([VACANCY_ID, COMPANY_ID]);
    expect(lock.sql).toContain("where v.job_vacancy_id = $1 and v.company_id = $2 for update");
    const update = txQueries.find((q) => q.sql.startsWith("update public.job_vacancy"));
    expect(update.params).toEqual([VACANCY_ID, COMPANY_ID, "approved", CLIENT_USER, "draft", "pending"]);
    expect(update.sql).toContain("and status = $5::public.vacancy_status and client_approval_status = $6::public.client_approval_status");
    expect(eventInsert().params).toEqual([VACANCY_ID, "approved", null, null, CLIENT_USER]);
    const notice = staffNotice();
    expect(notice.sql).toContain("where role = any($1::public.user_role[]) and account_status = $2");
    expect(notice.params).toEqual([
      ["admin", "hr"], "active", null, "hr_vacancy_approved", "Client approved: Cashier",
      "Kabayan Mart approved Cashier. You can publish it now.", `/admin/vacancies/${VACANCY_ID}`,
    ]);
  });

  it("approve: a blank comment (after trimming) is stored as null; a real one is trimmed and carried to HR", async () => {
    await approve({ comment: "   " });
    expect(eventInsert().params[3]).toBeNull();
    txQueries = [];
    await approve({ comment: "  Looks good.  " });
    expect(eventInsert().params[3]).toBe("Looks good.");
    expect(staffNotice().params[5]).toBe("Kabayan Mart approved Cashier. You can publish it now. Comment: Looks good.");
  });

  it("request changes: the comment (5–1000) on the event and in the staff notice, application_id null", async () => {
    const res = await changes({ comment: "  Please make it 2 slots.  " });
    expect(res.status).toBe(200);
    expect(txQueries.find((q) => q.sql.startsWith("update public.job_vacancy")).params[2]).toBe("changes_requested");
    expect(eventInsert().params).toEqual([VACANCY_ID, "changes_requested", null, "Please make it 2 slots.", CLIENT_USER]);
    expect(staffNotice().params).toEqual([
      ["admin", "hr"], "active", null, "hr_vacancy_changes_requested", "Changes requested: Cashier",
      "Kabayan Mart asked for changes to Cashier: Please make it 2 slots.", `/admin/vacancies/${VACANCY_ID}`,
    ]);
  });

  it("request changes needs a comment of 5–1000 characters (400, nothing written)", async () => {
    for (const body of [{}, { comment: "" }, { comment: "  abc " }, { comment: "a".repeat(1001) }]) {
      expect((await changes(body)).status).toBe(400);
    }
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("owner fix 5: lengths count code points like SQL char_length (3 emoji → 400, 1,000 → 200, 1,001 → 400)", async () => {
    const three = await changes({ comment: EMOJI.repeat(3) });
    expect(three.status).toBe(400);
    expect(three.body.error.code).toBe("VALIDATION_ERROR");
    const thousand = await changes({ comment: EMOJI.repeat(1000) });
    expect(thousand.status).toBe(200);
    const stored = eventInsert().params[3];
    expect([...stored]).toHaveLength(1000);
    expect(stored).toHaveLength(2000); // UTF-16 units: a .max(1000) on length would have refused it
    expect((await changes({ comment: EMOJI.repeat(1001) })).status).toBe(400);
    txQueries = [];
    expect((await approve({ comment: EMOJI.repeat(1000) })).status).toBe(200);
    expect([...eventInsert().params[3]]).toHaveLength(1000);
    expect((await approve({ comment: EMOJI.repeat(1001) })).status).toBe(400);
  });

  it("not pending, not a draft, or changed meanwhile → 409 and nothing written", async () => {
    for (const state of [
      { status: "draft", clientApprovalStatus: "approved" },
      { status: "draft", clientApprovalStatus: "not_sent" },
      { status: "archived", clientApprovalStatus: "pending" },
    ]) {
      locked = { jobTitle: "Cashier", ...state };
      const res = await approve({});
      expect(res.status).toBe(409);
      expect(res.body.error.message).toBe("This vacancy is no longer waiting for your approval.");
    }
    locked = { jobTitle: "Cashier", status: "draft", clientApprovalStatus: "pending" };
    decided = 0;
    expect((await changes({ comment: "Change the slots." })).status).toBe(409);
    expect(eventInsert()).toBeUndefined();
    expect(staffNotice()).toBeUndefined();
  });

  it("another company's vacancy → 404 (the lock is limited to the client's company), nothing written", async () => {
    const res = await as("post", `/api/client/vacancies/${OTHER_VACANCY}/approve`).send({});
    expect(res.status).toBe(404);
    expect(txQueries.map((q) => q.sql.split(" ")[0])).toEqual(["select"]);
    expect(txQueries[0].params).toEqual([OTHER_VACANCY, COMPANY_ID]);
  });

  it("a body key other than comment → 400", async () => {
    expect((await approve({ comment: "ok", status: "approved" })).status).toBe(400);
    expect((await changes({ comment: "Change the slots.", companyId: OTHER_COMPANY })).status).toBe(400);
  });
});
