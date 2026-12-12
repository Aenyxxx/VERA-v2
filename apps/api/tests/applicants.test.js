// Applicant Management list (S18; PRD FR-ADM-02): search with LIKE escaping, the status filter from the dashboard
// tiles, paging with the server cap (50), the current-application selection (ongoing or hired first, then the latest),
// the total from its own count query, and roles. Decision 74: the page is gone; the list feeds the board's "Not
// applied to a job" list (notApplied) and "Other jobs" search (vacancyId, vacancyStatus).
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", async (importOriginal) => ({ ...(await importOriginal()), signedUrls: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { signedUrls } = await import("../src/lib/storage.js");
const { app } = await import("../src/app.js");

const ONGOING_AND_HIRED = [
  "waiting_pool", "shortlisted", "interview_scheduled", "interview_confirmed",
  "passed", "passed_awaiting_confirmation", "for_endorsement", "endorsed",
  "final_interview_scheduled", "for_hiring", "for_training", "for_requirements", "for_orientation", "hired",
];
const LISTED_VACANCIES = ["open", "closed", "endorsing", "filled"]; // BOARD_VACANCY_STATUSES (decision 74)
const ROW = {
  applicantId: "p1", applicantName: "Juan Dela Cruz", email: "juan@vera.test", applicationId: "a1", status: "endorsed",
  jobTitle: "Cashier", vacancyId: "v1", vacancyStatus: "endorsing", companyName: "Kabayan Mart",
  lastUpdate: "2030-10-10T06:00:00.000Z",
};

let role;
let total;

const pageCall = () => pool.query.mock.calls.find(([sql]) => sql.includes("limit $8 offset $9"));
const countCall = () => pool.query.mock.calls.find(([sql]) => sql.includes("count(*)::int as total"));
const list = (query = {}) => request(app).get("/api/admin/applicants").query(query).set("Authorization", "Bearer t");

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  total = 1;
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => {
    if (sql.includes("from public.user_account\n") && sql.includes("where user_account_id = $1")) return { rows: [account({ role })] };
    if (sql.includes("limit $8 offset $9")) return { rows: [ROW] };
    if (sql.includes("count(*)::int as total")) return { rows: [{ total }] };
    throw new Error(`unexpected query: ${sql}`);
  });
});

describe("GET /api/admin/applicants (FR-ADM-02)", () => {
  it("decision 48: selects p.photo_path and returns it only as a signed photoUrl (one storage call)", async () => {
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) =>
      sql.includes("limit $8 offset $9") ? { rows: [{ ...ROW, photoPath: "p1/x.jpg" }, { ...ROW, applicantId: "p2", photoPath: null }] } : base(sql, params),
    );
    signedUrls.mockResolvedValue(new Map([["p1/x.jpg", "https://storage.test/photos/p1/x.jpg"]]));
    const res = await list();

    expect(res.status).toBe(200);
    expect(pageCall()[0]).toContain('p.photo_path as "photoPath"');
    expect(signedUrls).toHaveBeenCalledWith("photos", ["p1/x.jpg"]);
    expect(res.body.data.map((row) => row.photoUrl)).toEqual(["https://storage.test/photos/p1/x.jpg", null]);
    expect(res.body.data.every((row) => !("photoPath" in row))).toBe(true);
  });

  it("returns the rows with exact keys and meta from the count query (defaults: page 1, 20 per page, no filter)", async () => {
    total = 37;
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [{ ...ROW, photoUrl: null }], meta: { page: 1, pageSize: 20, total: 37 } }); // decision 48: no photo → null
    // decision 50 Part B: $5 skill (none); decision 74: $6 the listed vacancy statuses, $7 Not applied (off)
    expect(pageCall()[1]).toEqual(["%%", ONGOING_AND_HIRED, null, false, null, LISTED_VACANCIES, false, 20, 0]);
    expect(countCall()[1]).toEqual(["%%", ONGOING_AND_HIRED, null, false, null, LISTED_VACANCIES, false]);
  });

  it("search escapes %, _ and \\ and matches name or email with ILIKE", async () => {
    await list({ search: "  50%_a\\b  " });
    expect(pageCall()[1][0]).toBe("%50\\%\\_a\\\\b%");
    expect(countCall()[1][0]).toBe("%50\\%\\_a\\\\b%");
    const [sql] = pageCall();
    expect(sql).toContain("concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.suffix) ilike $1 or u.email ilike $1");
  });

  it("paging: pageSize above 50 is clamped to 50; page 3 → offset 100", async () => {
    const res = await list({ page: 3, pageSize: 500 });
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 3, pageSize: 50, total: 1 });
    expect(pageCall()[1].slice(7)).toEqual([50, 100]);
  });

  it("the status filter uses the dashboard tile's statuses; applicantPool uses the pool-view condition", async () => {
    await list({ status: "forEndorsement" });
    expect(pageCall()[1].slice(2, 4)).toEqual([
      ["for_endorsement", "endorsed", "final_interview_scheduled", "for_hiring", "for_training", "for_requirements", "for_orientation"],
      false,
    ]);

    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    await list({ status: "applicantPool" });
    expect(pageCall()[1].slice(2, 4)).toEqual([null, true]);
    const [sql] = pageCall();
    expect(sql).toContain("tp.removed_at is null");
    expect(sql).toContain("b.applicant_id = tp.applicant_id and b.status = any($2::public.application_status[])");
  });

  it("current application: the ongoing or hired one first, then one on a listed vacancy (decision 74), then the latest by updated_at", async () => {
    await list();
    const [sql, params] = pageCall();
    expect(sql).toContain("select distinct on (a.applicant_id)");
    expect(sql).toContain(
      "order by a.applicant_id, (a.status = any($2::public.application_status[])) desc, (v.status = any($6::public.vacancy_status[])) desc, a.updated_at desc, a.application_id desc",
    );
    expect(params[1]).toEqual(ONGOING_AND_HIRED);
    expect(params[5]).toEqual(LISTED_VACANCIES);
    expect(sql).toContain('order by "lastUpdate" desc, p.applicant_id');
  });

  it("decision 39-4: every row carries the account status and HR's reason (null while active), from user_account", async () => {
    await list();
    const [sql] = pageCall();
    expect(sql).toContain('u.account_status as "accountStatus", u.deactivation_reason as "deactivationReason"');
    expect(sql).not.toContain("tp.remarks");
    const [countSql] = countCall();
    expect(countSql).not.toContain("deactivation_reason"); // the count query has no row columns
  });

  it("an unknown status filter or a bad page → 400", async () => {
    expect((await list({ status: "passed" })).status).toBe(400);
    expect((await list({ page: 0 })).status).toBe(400);
  });

  it("roles: an applicant gets 403; no token gets 401", async () => {
    role = "applicant";
    const forbidden = await list();
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe("FORBIDDEN");
    const anonymous = await request(app).get("/api/admin/applicants");
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("UNAUTHENTICATED");
  });
});

describe("decision 50 Part B: Applicant Management filtered by skill (Applicants with this skill → View all)", () => {
  const SKILL = "5c5c5c5c-0000-4000-8000-000000000001";
  it("skillId goes to SQL as $5 (applicant_skill) and the skill name comes back in meta", async () => {
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) =>
      sql.includes("where s.skill_id = $1::uuid") ? { rows: [{ skillId: SKILL, name: "Cash handling" }] } : base(sql, params),
    );
    const res = await list({ skillId: SKILL });
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ skillName: "Cash handling" });
    expect(pageCall()[1][4]).toBe(SKILL);
    expect(countCall()[1][4]).toBe(SKILL);
    expect(pageCall()[0].replace(/\s+/g, " ")).toContain("where x.applicant_id = p.applicant_id and x.skill_id = $5::uuid");
  });

  it("a malformed skill id → 400", async () => {
    expect((await list({ skillId: "nope" })).status).toBe(400);
  });
});

describe("decision 74: the board's Not applied to a job list and Other jobs search", () => {
  it("every row carries the current application's vacancyId and vacancyStatus (no other new key)", async () => {
    const res = await list({ search: "juan@vera.test" });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(
      ["applicantId", "applicantName", "applicationId", "companyName", "email", "jobTitle", "lastUpdate", "photoUrl", "status", "vacancyId", "vacancyStatus"].sort(),
    );
    expect(res.body.data[0]).toMatchObject({ vacancyId: "v1", vacancyStatus: "endorsing" });
    const [sql] = pageCall();
    expect(sql).toContain('cur.job_vacancy_id as "vacancyId", cur.vacancy_status as "vacancyStatus"');
    expect(sql).toContain("a.job_vacancy_id, v.status as vacancy_status");
    expect(countCall()[0]).not.toContain('"vacancyId"'); // the count query has no row columns
  });

  it("notApplied=true: no application on a vacancy the board lists ($7 on, with the listed statuses as $6), with the search", async () => {
    await list({ notApplied: "true", search: "ana" });
    const [sql, params] = pageCall();
    expect(params.slice(5, 7)).toEqual([LISTED_VACANCIES, true]);
    expect(params[0]).toBe("%ana%");
    expect(countCall()[1].slice(5, 7)).toEqual([LISTED_VACANCIES, true]);
    expect(sql.replace(/\s+/g, " ")).toContain(
      "and (not $7::boolean or not exists (select 1 from public.application n join public.job_vacancy nv on nv.job_vacancy_id = n.job_vacancy_id where n.applicant_id = p.applicant_id and nv.status = any($6::public.vacancy_status[])))",
    );
  });

  it("notApplied other than true → 400, nothing read", async () => {
    for (const value of ["false", "1", "yes"]) {
      const res = await list({ notApplied: value });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(pageCall()).toBeUndefined();
  });
});

