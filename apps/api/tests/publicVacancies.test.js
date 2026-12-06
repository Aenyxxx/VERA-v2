// Applicant job list (FR-VAC-04, BR-16, CLAUDE.md rule 4; TC-26) and decision 47 (p5): location / job role / employment
// type filters (any-location vacancies match every location filter), sort, filter counts, the outside-your-city flag.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const VACANCY_ID = "66666666-6666-4666-8666-666666666666";
const JOB = {
  vacancyId: VACANCY_ID,
  jobTitle: "Cashier",
  jobDescription: "Handles payments at the counter.",
  keyResponsibilities: "Process payments\nIssue receipts",
  requiredSkills: "Cash handling\nPOS system operation",
  experienceRequirement: "Cashier\nBalance the cash drawer",
  minEducationLevel: "senior_high",
  minHeightCm: null,
  deploymentLocation: "Baliuag, Bulacan",
  employmentType: "Full-time",
  postedAt: "2026-10-07T01:00:00.000Z",
  anyLocation: false,
  outsideYourCity: true,
};
const BULACAN = "0301400000";
const BALIWAG = "0301402000";
const MALOLOS = "0301410000";
const ROLE_ID = "44444444-4444-4444-8444-444444444441";
const FACET_ROWS = {
  provinces: [{ code: BULACAN, name: "Bulacan", count: 3 }],
  cities: [
    { code: BALIWAG, name: "City of Baliwag", count: 2 },
    { code: MALOLOS, name: "City of Malolos", count: 1 },
  ],
  jobRoles: [{ jobRoleId: ROLE_ID, name: "Cashier", count: 2 }],
  employmentTypes: [{ value: "Full-time", count: 4 }],
};

let role;
let queries;
let detailRows;

beforeEach(() => {
  vi.clearAllMocks();
  role = "applicant";
  queries = [];
  detailRows = [JOB];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    queries.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("count(*)::int as total")) return { rows: [{ total: 1 }] };
    if (sql.includes("left(v.job_description, 200)")) {
      return {
        rows: [{
          vacancyId: VACANCY_ID, jobTitle: "Cashier", summary: "Handles payments", deploymentLocation: "Baliuag",
          employmentType: "Full-time", slotsNeeded: 2, anyLocation: false, postedAt: JOB.postedAt,
        }],
      };
    }
    // decision 47: the facet queries
    if (sql.includes('c.province_code as "code"')) return { rows: FACET_ROWS.provinces };
    if (sql.includes('c.city_code as "code"')) return { rows: FACET_ROWS.cities };
    if (sql.includes('count(*)::int as "total"')) return { rows: [{ total: 5, anyLocation: 2 }] };
    if (sql.includes('r.job_role_id as "jobRoleId"')) return { rows: FACET_ROWS.jobRoles };
    if (sql.includes('min(btrim(v.employment_type)) as "value"')) return { rows: FACET_ROWS.employmentTypes };
    if (sql.includes("where v.job_vacancy_id = $1")) return { rows: detailRows };
    return { rows: [] };
  });
});

const get = (path) => request(app).get(path).set("Authorization", "Bearer t");
const COMPANY_KEY = /company/i;
const PROHIBITED = ["minAge", "maxAge", "genderRequirement"];
// decision 52: the RANK-06 fragment takes the scope → statuses map (one jsonb parameter) instead of the failed list
const FAILED = JSON.stringify((await import("@vera/shared")).REAPPLY_SCOPE_STATUSES);

// Rule 4: the select list has no company column and the company table is never read. job_vacancy.company_id
// appears only inside the RANK-06 reapply filter (compared, never returned; decision 52 also compares the early
// reapply's company_id there).
function expectNoCompanyData(sql) {
  expect(sql.slice(0, sql.indexOf(" from "))).not.toMatch(/company/i);
  expect(sql).not.toMatch(/public\.company\b|company_name|contact_/i);
  expect(sql.replace(/(fv|re)\.company_id = v\.company_id/g, "")).not.toMatch(/company/i);
}

describe("GET /api/applicant/vacancies", () => {
  it("lists only open vacancies, searching the title; no filter = nulls, newest first", async () => {
    const res = await get("/api/applicant/vacancies?search=cash");

    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 20, total: 1 });
    const list = queries.find((q) => q.sql.includes("left(v.job_description, 200)"));
    expect(list.sql).toContain("where v.status = $1 and");
    expect(list.sql).toContain("($2::text is null or v.job_title ilike $2::text)");
    expect(list.params.slice(0, 2)).toEqual(["open", "%cash%"]);
    expect(list.params.slice(4, 8)).toEqual([null, null, null, null]); // province, cities, job role, employment type
    expect(list.sql).toContain("order by v.posted_at desc nulls last, lower(v.job_title)");
    expect(res.body.data[0]).toMatchObject({ slotsNeeded: 2, anyLocation: false, postedAt: JOB.postedAt });
  });

  it("never exposes the company (TC-26)", async () => {
    const res = await get("/api/applicant/vacancies");
    for (const item of res.body.data) {
      expect(Object.keys(item).filter((key) => COMPANY_KEY.test(key))).toEqual([]);
    }
    for (const { sql } of queries) expectNoCompanyData(sql);
  });

  it("BR-19: leaves out vacancies of companies where this applicant failed (list and count)", async () => {
    await get("/api/applicant/vacancies");
    const list = queries.find((q) => q.sql.includes("left(v.job_description, 200)"));
    const count = queries.find((q) => q.sql.includes("count(*)::int as total"));
    expect(list.sql).toMatch(/not exists \( select 1 from public\.application fa .* fv\.company_id = v\.company_id/);
    expect(list.params.slice(2, 4)).toEqual([USER_ID, FAILED]);
    expect(count.params.slice(2, 4)).toEqual([USER_ID, FAILED]);
    // the counts too: never a vacancy the applicant may not see
    for (const q of queries.filter((x) => x.sql.includes("join public.job_vacancy_city c") || x.sql.includes('as "total"'))) {
      expect(q.sql).toMatch(/fv\.company_id = v\.company_id/);
      expect(q.params.slice(1, 3)).toEqual([USER_ID, FAILED]);
    }
  });
});

describe("decision 47: job list filters, sort and counts (p5)", () => {
  const list = () => queries.find((q) => q.sql.includes("left(v.job_description, 200)"));
  const count = () => queries.find((q) => q.sql.includes("count(*)::int as total"));

  it("province, cities, job role and employment type go to the list and the count as parameters", async () => {
    const res = await get(
      `/api/applicant/vacancies?provinceCode=${BULACAN}&cityCodes=${BALIWAG},${MALOLOS}&jobRoleId=${ROLE_ID}&employmentType=full-time`,
    );
    expect(res.status).toBe(200);
    for (const q of [list(), count()]) {
      expect(q.params.slice(4, 8)).toEqual([BULACAN, [BALIWAG, MALOLOS], ROLE_ID, "full-time"]);
    }
    expect(list().params.slice(8)).toEqual([20, 0]);
    const sql = list().sql;
    expect(sql).toContain("c.province_code = $5::text");
    expect(sql).toContain("c.city_code = any($6::text[])");
    expect(sql).toContain("v.job_role_id = $7::uuid");
    expect(sql).toContain("lower(btrim(v.employment_type)) = lower(btrim($8::text))");
  });

  it("a vacancy with no cities (any location) matches every location filter", async () => {
    await get(`/api/applicant/vacancies?provinceCode=${BULACAN}&cityCodes=${BALIWAG}`);
    const anyLocation = "not exists (select 1 from public.job_vacancy_city c where c.job_vacancy_id = v.job_vacancy_id)";
    expect(list().sql).toContain(`($5::text is null or ${anyLocation} or exists`);
    expect(list().sql).toContain(`($6::text[] is null or ${anyLocation} or exists`);
    expect(list().sql).toContain(`${anyLocation} as "anyLocation"`);
  });

  it("sorts by job title when asked; an unknown sort or a bad code is refused (400)", async () => {
    await get("/api/applicant/vacancies?sort=title");
    expect(list().sql).toContain("order by lower(v.job_title), v.posted_at desc nulls last");
    expect((await get("/api/applicant/vacancies?sort=salary")).status).toBe(400);
    expect((await get("/api/applicant/vacancies?cityCodes=12,34")).status).toBe(400);
    expect((await get("/api/applicant/vacancies?provinceCode=bulacan")).status).toBe(400);
  });

  it("meta.facets: province and city counts (cities of the chosen province only), any location, total, roles, types", async () => {
    const res = await get(`/api/applicant/vacancies?provinceCode=${BULACAN}`);
    expect(res.body.meta.facets).toEqual({ ...FACET_ROWS, anyLocation: 2, total: 5 });
    const cities = queries.find((q) => q.sql.includes('c.city_code as "code"'));
    expect(cities.params).toEqual(["open", USER_ID, FAILED, BULACAN]);
    expect(cities.sql).toContain("c.province_code = $4::text");

    queries = [];
    const all = await get("/api/applicant/vacancies");
    expect(all.body.meta.facets.cities).toEqual([]); // no province chosen: no city list, no query
    expect(queries.some((q) => q.sql.includes('c.city_code as "code"'))).toBe(false);
  });

  it("the counts ignore the other filters (they count every vacancy the applicant may see)", async () => {
    await get(`/api/applicant/vacancies?search=cash&jobRoleId=${ROLE_ID}&employmentType=Full-time`);
    const facetQueries = queries.filter((q) => !q.sql.includes("left(v.job_description, 200)") && !q.sql.includes("count(*)::int as total"));
    expect(facetQueries).toHaveLength(4); // provinces, totals, roles, types (no province → no cities)
    for (const q of facetQueries) expect(q.params).toEqual(["open", USER_ID, FAILED]);
  });

  it("never exposes the company in the rows, the counts or any query", async () => {
    const res = await get(`/api/applicant/vacancies?provinceCode=${BULACAN}`);
    expect(JSON.stringify(res.body)).not.toMatch(COMPANY_KEY);
    for (const { sql } of queries) expectNoCompanyData(sql);
  });
});

describe("GET /api/applicant/vacancies/:id", () => {
  it("returns the posting without company, age, or gender fields (TC-26, RA 10911)", async () => {
    const res = await get(`/api/applicant/vacancies/${VACANCY_ID}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(JOB);
    expect(Object.keys(res.body.data).filter((key) => COMPANY_KEY.test(key))).toEqual([]);
    for (const key of PROHIBITED) expect(res.body.data).not.toHaveProperty(key);

    const detail = queries.find((q) => q.sql.includes("where v.job_vacancy_id = $1"));
    expectNoCompanyData(detail.sql);
    expect(detail.sql).not.toMatch(/min_age|max_age|gender/i);
    expect(detail.sql).toContain("v.experience_requirement");
    expect(detail.sql).not.toMatch(/min_years/i); // decision 11: no minimum years
    expect(detail.params).toEqual([VACANCY_ID, "open", USER_ID, FAILED]);
  });

  it("decision 47: outsideYourCity = the job lists cities and the applicant's city is not one of them (a warning only)", async () => {
    const res = await get(`/api/applicant/vacancies/${VACANCY_ID}`);
    expect(res.body.data).toMatchObject({ anyLocation: false, outsideYourCity: true });
    const detail = queries.find((q) => q.sql.includes("where v.job_vacancy_id = $1"));
    expect(detail.sql).toContain(
      "(exists (select 1 from public.job_vacancy_city c where c.job_vacancy_id = v.job_vacancy_id) and not exists (select 1 from public.job_vacancy_city c join public.applicant ap on ap.city_code = c.city_code where c.job_vacancy_id = v.job_vacancy_id and ap.user_account_id = $3)) as \"outsideYourCity\"",
    );
  });

  it("BR-19 / TC-75: a vacancy at a failed company answers exactly like a closed job", async () => {
    detailRows = []; // the failed-company filter removes the row
    const res = await get(`/api/applicant/vacancies/${VACANCY_ID}`);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("This job is no longer open.");
    expect(JSON.stringify(res.body)).not.toMatch(/company|failed|not available/i);
  });

  it("is 404 when the vacancy is not open or does not exist", async () => {
    detailRows = [];
    const res = await get(`/api/applicant/vacancies/${VACANCY_ID}`);
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("This job is no longer open.");
  });

  it("is for applicants only", async () => {
    role = "hr";
    expect((await get("/api/applicant/vacancies")).status).toBe(403);
  });
});

// Decision 59 (owner review point 4): the applicant job list and detail carry no client-approval data, and their SQL
// never reads it (the approval columns, the company flag, company_user or the approval history).
describe("decision 59: no client-approval data for applicants", () => {
  const APPROVAL_KEY = /approval|requiresClient|companyId|clientApproval/i;
  const APPROVAL_SQL = /client_approval|requires_client_approval|company_user|vacancy_approval_event/;

  it("list rows, meta and detail have no approval keys; no applicant query names the approval columns", async () => {
    const list = await get("/api/applicant/vacancies");
    expect(list.status).toBe(200);
    expect(list.body.data.length).toBeGreaterThan(0);
    for (const row of list.body.data) for (const key of Object.keys(row)) expect(key).not.toMatch(APPROVAL_KEY);
    expect(JSON.stringify(list.body.meta)).not.toMatch(APPROVAL_KEY);
    const detail = await get(`/api/applicant/vacancies/${VACANCY_ID}`);
    expect(detail.status).toBe(200);
    for (const key of Object.keys(detail.body.data)) expect(key).not.toMatch(APPROVAL_KEY);
    expect(queries.length).toBeGreaterThan(3);
    for (const q of queries) expect(q.sql).not.toMatch(APPROVAL_SQL);
  });

  it("the applicant repository never names an approval column or table (its rows reach the response as selected)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../src/modules/public-vacancies/public-vacancies.repository.js", import.meta.url), "utf8");
    expect(source).toContain("from public.job_vacancy v");
    expect(source).not.toMatch(APPROVAL_SQL);
    expect(source).not.toContain("VACANCY_COLUMNS");
  });
});
