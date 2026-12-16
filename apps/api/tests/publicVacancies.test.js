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
  skillsYouHave: ["Cash handling"], // item 79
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
let listRows; // item 79
let recommendedCount;
let mySkillsRows;

beforeEach(() => {
  vi.clearAllMocks();
  role = "applicant";
  queries = [];
  detailRows = [JOB];
  listRows = [{
    vacancyId: VACANCY_ID, jobTitle: "Cashier", summary: "Handles payments", deploymentLocation: "Baliuag",
    employmentType: "Full-time", slotsNeeded: 2, anyLocation: false, postedAt: JOB.postedAt,
    matchedSkillCount: 1, requiredSkillCount: 2,
  }];
  recommendedCount = 1;
  mySkillsRows = [{ skills: ["Cash handling", "Customer service"], sectionSkills: "Cash handling\nCustomer service" }];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    queries.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("count(*)::int as total")) return { rows: [{ total: 1 }] };
    if (sql.includes("left(v.job_description, 200)")) return { rows: listRows };
    // item 79: the recommended count and the applicant's current skills
    if (sql.includes('count(*)::int as "recommended"')) return { rows: [{ recommended: recommendedCount }] };
    if (sql.includes("d.snapshot->'skills'")) return { rows: mySkillsRows };
    // decision 47: the facet queries
    if (sql.includes('c.province_code as "code"')) return { rows: FACET_ROWS.provinces };
    if (sql.includes('c.city_code as "code"')) return { rows: FACET_ROWS.cities };
    if (sql.includes('count(*)::int as "total"')) return { rows: [{ total: 5, anyLocation: 2 }] };
    if (sql.includes('r.job_role_id as "jobRoleId"')) return { rows: FACET_ROWS.jobRoles };
    if (sql.includes('v.employment_type as "value"')) return { rows: FACET_ROWS.employmentTypes };
    if (sql.includes("where v.job_vacancy_id = $1")) return { rows: detailRows };
    return { rows: [] };
  });
});

const get = (path) => request(app).get(path).set("Authorization", "Bearer t");
const COMPANY_KEY = /company/i;
const PROHIBITED = ["minAge", "maxAge", "genderRequirement"];
// decision 52: the RANK-06 fragment takes the scope → statuses map (one jsonb parameter) instead of the failed list
const FAILED = JSON.stringify((await import("@vera/shared")).REAPPLY_SCOPE_STATUSES);
const { EMPLOYMENT_TYPES } = await import("@vera/shared"); // decision 63

// Rule 4: the select list has no company column and the company table is never read. job_vacancy.company_id
// appears only inside the RANK-06 reapply filter (compared, never returned; decision 52 also compares the early
// reapply's company_id there).
function expectNoCompanyData(sql) {
  expect(sql.slice(0, sql.indexOf(" from "))).not.toMatch(/company/i);
  expect(sql).not.toMatch(/public\.company\b|company_name|contact_/i);
  expect(sql).not.toMatch(/logo/i); // item 82: the company logo is never read for an applicant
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
    // item 79: recommended first, then the chosen sort (newest) as before, then the id
    expect(list.sql).toContain(
      "order by m.matched desc, coalesce(m.matched::numeric / nullif(m.required, 0), 0) desc, v.posted_at desc nulls last, lower(v.job_title), v.job_vacancy_id limit $9 offset $10",
    );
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
    // the counts too (decision 63: the same filter, the same positions): never a vacancy the applicant may not see
    // item 79: + the recommended count (the same filter); the one other query is the applicant's own skills read
    const skillsRead = queries.find((x) => x.sql.includes("d.snapshot->'skills'"));
    expect(skillsRead.params).toEqual([USER_ID]);
    expect(queries).toHaveLength(8);
    const counts = queries.filter((x) => x !== list && x !== count && x !== skillsRead);
    expect(counts).toHaveLength(5); // provinces, totals, roles, types (no province → no cities), recommended
    for (const q of counts) {
      expect(q.sql).toMatch(/fv\.company_id = v\.company_id/);
      expect(q.params.slice(2, 4)).toEqual([USER_ID, FAILED]);
    }
  });
});

describe("decision 47: job list filters, sort and counts (p5)", () => {
  const list = () => queries.find((q) => q.sql.includes("left(v.job_description, 200)"));
  const count = () => queries.find((q) => q.sql.includes("count(*)::int as total"));

  it("province, cities, job role and employment type go to the list and the count as parameters", async () => {
    const res = await get(
      `/api/applicant/vacancies?provinceCode=${BULACAN}&cityCodes=${BALIWAG},${MALOLOS}&jobRoleId=${ROLE_ID}&employmentType=Full-time`,
    );
    expect(res.status).toBe(200);
    for (const q of [list(), count()]) {
      expect(q.params.slice(4, 8)).toEqual([BULACAN, [BALIWAG, MALOLOS], ROLE_ID, "Full-time"]);
    }
    expect(list().params.slice(8)).toEqual([20, 0]);
    const sql = list().sql;
    expect(sql).toContain("c.province_code = $5::text");
    expect(sql).toContain("c.city_code = any($6::text[])");
    expect(sql).toContain("v.job_role_id = $7::uuid");
    expect(sql).toContain("($8::text is null or v.employment_type = $8::text)"); // decision 63: exact
    expect(sql).not.toMatch(/lower\(btrim/);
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
    expect(list().sql).toContain(
      "order by m.matched desc, coalesce(m.matched::numeric / nullif(m.required, 0), 0) desc, lower(v.job_title), v.posted_at desc nulls last, v.job_vacancy_id limit $9 offset $10",
    ); // item 79: recommended first, then the title sort as before, then the id
    expect((await get("/api/applicant/vacancies?sort=salary")).status).toBe(400);
    expect((await get("/api/applicant/vacancies?cityCodes=12,34")).status).toBe(400);
    expect((await get("/api/applicant/vacancies?provinceCode=bulacan")).status).toBe(400);
  });

  it("meta.facets: province and city counts include any location (cities of the chosen province only), total, roles, types", async () => {
    const res = await get(`/api/applicant/vacancies?provinceCode=${BULACAN}`);
    // decision 63: a place's count = the vacancies listing it + those open to any location (2)
    expect(res.body.meta.facets).toEqual({
      provinces: [{ code: BULACAN, name: "Bulacan", count: 5 }],
      cities: [
        { code: BALIWAG, name: "City of Baliwag", count: 4 },
        { code: MALOLOS, name: "City of Malolos", count: 3 },
      ],
      anyLocation: 2,
      total: 5,
      jobRoles: FACET_ROWS.jobRoles,
      employmentTypes: FACET_ROWS.employmentTypes,
    });
    const cities = queries.find((q) => q.sql.includes('c.city_code as "code"'));
    expect(cities.params).toEqual(["open", null, USER_ID, FAILED, BULACAN, null, null, null]);
    expect(cities.sql).toContain("c.province_code = $5::text");

    queries = [];
    const all = await get("/api/applicant/vacancies");
    expect(all.body.meta.facets.cities).toEqual([]); // no province chosen: no city list, no query
    expect(queries.some((q) => q.sql.includes('c.city_code as "code"'))).toBe(false);
  });

  it("employment type: only the fixed list, exact (decision 63); anything else is refused; empty = no filter", async () => {
    for (const bad of ["full-time", "Full time", "Probationary"]) {
      const res = await get(`/api/applicant/vacancies?employmentType=${encodeURIComponent(bad)}`);
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain("Unknown employment type");
    }
    expect((await get("/api/applicant/vacancies?employmentType=")).status).toBe(200);
    expect(count().params[7]).toBeNull();
    for (const type of EMPLOYMENT_TYPES) expect((await get(`/api/applicant/vacancies?employmentType=${type}`)).status).toBe(200);
  });
});

// Decision 63: the list, its total and every count use ONE filter. Each count applies every other active filter and
// leaves its own out, so a count = the list total after that choice. The api tests have no database (pool.query is
// mocked), so "count = list total" is shown by construction: the same WHERE text, and the count's parameters are the
// parameters the list gets once that value is chosen.
describe("decision 63: faceted counts = the list total for that selection", () => {
  const PAMPANGA = "0305400000";
  const OTHER_ROLE = "44444444-4444-4444-8444-444444444442";
  const FULL = { search: "cash", provinceCode: BULACAN, cityCodes: [BALIWAG, MALOLOS], jobRoleId: ROLE_ID, employmentType: "Full-time" };
  const SQL = {
    list: "left(v.job_description, 200)",
    total: "count(*)::int as total",
    provinces: 'c.province_code as "code"',
    cities: 'c.city_code as "code"',
    totals: 'count(*)::int as "total"',
    jobRoles: 'r.job_role_id as "jobRoleId"',
    employmentTypes: 'v.employment_type as "value"',
  };
  const find = (name) => queries.find((q) => q.sql.includes(SQL[name]));
  const url = (filters) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (Array.isArray(value) ? value.length > 0 : value) query.set(key, Array.isArray(value) ? value.join(",") : value);
    }
    return `/api/applicant/vacancies?${query}`;
  };
  // the one filter = everything after "where" in the list total
  const filterText = () => find("total").sql.slice(find("total").sql.indexOf(" where ") + " where ".length);
  // the list parameters ($1–$8) for these filters, as the list and its total receive them
  async function listParamsFor(filters) {
    queries = [];
    expect((await get(url(filters))).status).toBe(200);
    const text = filterText();
    expect(find("list").sql).toContain(`where ${text} order by`);
    return { params: find("total").params, text };
  }

  it("the list, its total and all five counts share the same filter text, parameters $1–$8 in the same places", async () => {
    const { params, text } = await listParamsFor(FULL);
    expect(params).toEqual(["open", "%cash%", USER_ID, FAILED, BULACAN, [BALIWAG, MALOLOS], ROLE_ID, "Full-time"]);
    expect(text).toMatch(/^v\.status = \$1 and not exists \(/); // visibility first: open, not blocked (RANK-06)
    for (const name of ["provinces", "cities", "totals", "jobRoles", "employmentTypes"]) {
      const q = find(name);
      expect(q.sql).toContain(text);
      expect(q.params.slice(0, 4)).toEqual(["open", "%cash%", USER_ID, FAILED]);
    }
    expect(queries).toHaveLength(9); // item 79: + the recommended count and the applicant's skills read
  });

  it("province: leaves out province and cities (choosing a province clears the cities); = the list for that province", async () => {
    const { text } = await listParamsFor(FULL);
    const facet = find("provinces");
    expect(facet.sql).toContain(`where ${text} group by c.province_code`);
    expect(facet.params).toEqual(["open", "%cash%", USER_ID, FAILED, null, null, ROLE_ID, "Full-time"]);
    expect(find("totals").params).toEqual(facet.params); // anyLocation and "All provinces" too

    const chosen = await listParamsFor({ ...FULL, provinceCode: PAMPANGA, cityCodes: [] });
    expect(chosen.text).toBe(text);
    expect(chosen.params).toEqual(facet.params.with(4, PAMPANGA));
  });

  it("city: leaves out the cities only (the province stays); = the list for that city", async () => {
    const { text } = await listParamsFor(FULL);
    const facet = find("cities");
    expect(facet.sql).toContain(`where ${text} and c.province_code = $5::text group by c.city_code`);
    expect(facet.params).toEqual(["open", "%cash%", USER_ID, FAILED, BULACAN, null, ROLE_ID, "Full-time"]);

    const chosen = await listParamsFor({ ...FULL, cityCodes: [MALOLOS] });
    expect(chosen.text).toBe(text);
    expect(chosen.params).toEqual(facet.params.with(5, [MALOLOS]));
  });

  it("job role: leaves out the job role; = the list for that role; the chosen role stays listed even at 0", async () => {
    const { text } = await listParamsFor(FULL);
    const facet = find("jobRoles");
    expect(facet.sql).toContain(`with matched as (select v.job_role_id from public.job_vacancy v where ${text})`);
    expect(facet.sql).toContain("left join matched m on m.job_role_id = r.job_role_id");
    expect(facet.sql).toContain("where m.job_role_id is not null or r.job_role_id = $9::uuid");
    expect(facet.params).toEqual(["open", "%cash%", USER_ID, FAILED, BULACAN, [BALIWAG, MALOLOS], null, "Full-time", ROLE_ID]);

    const chosen = await listParamsFor({ ...FULL, jobRoleId: OTHER_ROLE });
    expect(chosen.text).toBe(text);
    expect(chosen.params).toEqual(facet.params.slice(0, 8).with(6, OTHER_ROLE));

    // no role chosen: $9 is null, so only roles with vacancies are listed
    await listParamsFor({ ...FULL, jobRoleId: "" });
    expect(find("jobRoles").params[8]).toBeNull();
  });

  it("employment type: leaves out the type; = the list for that type; only the fixed list, in its order", async () => {
    const { text } = await listParamsFor(FULL);
    const facet = find("employmentTypes");
    expect(facet.sql).toContain(`where ${text} and v.employment_type = any($9::text[]) group by v.employment_type`);
    expect(facet.sql).toContain("order by array_position($9::text[], v.employment_type)");
    expect(facet.params).toEqual(["open", "%cash%", USER_ID, FAILED, BULACAN, [BALIWAG, MALOLOS], ROLE_ID, null, [...EMPLOYMENT_TYPES]]);

    const chosen = await listParamsFor({ ...FULL, employmentType: "Seasonal" });
    expect(chosen.text).toBe(text);
    expect(chosen.params).toEqual(facet.params.slice(0, 8).with(7, "Seasonal"));
  });

  it("place counts add the vacancies open to any location (counted once; a place without a row = anyLocation)", async () => {
    const res = await get(url(FULL));
    const { facets } = res.body.meta;
    expect(facets.anyLocation).toBe(2);
    expect(facets.provinces.map((p) => p.count)).toEqual([3 + 2]);
    expect(facets.cities.map((c) => c.count)).toEqual([2 + 2, 1 + 2]);
    expect(facets.jobRoles).toEqual(FACET_ROWS.jobRoles); // no any-location addition outside places
    expect(facets.employmentTypes).toEqual(FACET_ROWS.employmentTypes);
    const totals = find("totals");
    expect(totals.sql).toContain(`(count(*) filter (where not exists (select 1 from public.job_vacancy_city c where c.job_vacancy_id = v.job_vacancy_id)))::int as "anyLocation"`);
  });

  it("rule 4: with every filter on, no query reads the company and the response has no company field", async () => {
    const res = await get(url(FULL));
    expect(res.status).toBe(200);
    expect(queries).toHaveLength(9); // item 79: + the recommended count and the applicant's skills read
    for (const { sql } of queries) expectNoCompanyData(sql);
    expect(JSON.stringify(res.body)).not.toMatch(COMPANY_KEY);
    expect(JSON.stringify(res.body)).not.toMatch(/logo/i); // item 82
  });

  it("never exposes the company in the rows, the counts or any query", async () => {
    const res = await get(`/api/applicant/vacancies?provinceCode=${BULACAN}`);
    expect(JSON.stringify(res.body)).not.toMatch(COMPANY_KEY);
    expect(JSON.stringify(res.body)).not.toMatch(/logo/i); // item 82
    for (const { sql } of queries) expectNoCompanyData(sql);
  });
});

// Item 79: "Recommended for you" first = the listed jobs whose bank skills include at least one of the applicant's own
// bank skills (applicant_skill = MAT-06 of their current version). Display and order only. The api tests have no
// database, so the order is shown on the SQL text: it is computed in SQL (across pages), keys in decision B's order.
describe("item 79: recommended for you first (display and order only)", () => {
  const MY_SKILLS =
    "select s.skill_id from public.applicant_skill s join public.applicant ap on ap.applicant_id = s.applicant_id where ap.user_account_id = $3";
  const SKILL_MATCH = `cross join lateral ( select count(*)::int as required, (count(*) filter (where j.skill_id in (${MY_SKILLS})))::int as matched from public.job_vacancy_skill j where j.job_vacancy_id = v.job_vacancy_id) m`;
  const RECOMMENDED_FIRST = "m.matched desc, coalesce(m.matched::numeric / nullif(m.required, 0), 0) desc";
  const ANY_LOCATION_SQL = "not exists (select 1 from public.job_vacancy_city c where c.job_vacancy_id = v.job_vacancy_id)";
  const OTHER_USER = "99999999-9999-4999-8999-999999999999";
  const FULL = `search=cash&provinceCode=${BULACAN}&cityCodes=${BALIWAG},${MALOLOS}&jobRoleId=${ROLE_ID}&employmentType=Full-time`;
  const list = () => queries.find((q) => q.sql.includes("left(v.job_description, 200)"));
  const total = () => queries.find((q) => q.sql.includes("count(*)::int as total"));
  const recommended = () => queries.find((q) => q.sql.includes('count(*)::int as "recommended"'));
  const skillsRead = () => queries.find((q) => q.sql.includes("d.snapshot->'skills'"));
  const filterText = () => total().sql.slice(total().sql.indexOf(" where ") + " where ".length);
  function keysOf(value, out = []) {
    if (Array.isArray(value)) for (const item of value) keysOf(item, out);
    else if (value && typeof value === "object") {
      for (const [key, inner] of Object.entries(value)) {
        out.push(key);
        keysOf(inner, out);
      }
    }
    return out;
  }

  it("the list: per job its bank skills and how many this applicant has (applicant_skill, user $3), as two counts", async () => {
    const res = await get("/api/applicant/vacancies");
    expect(res.status).toBe(200);
    const sql = list().sql;
    expect(sql).toContain(
      `${ANY_LOCATION_SQL} as "anyLocation", v.posted_at as "postedAt", m.matched as "matchedSkillCount", m.required as "requiredSkillCount" from public.job_vacancy v ${SKILL_MATCH} where ${filterText()} order by`,
    );
    expect(list().params[2]).toBe(USER_ID); // $3 = the signed-in user
    expect(res.body.data[0]).toMatchObject({ matchedSkillCount: 1, requiredSkillCount: 2 });
  });

  it("order (decision B): matched desc, then matched / required desc, then the chosen sort, then the id; in SQL, so across pages", async () => {
    await get("/api/applicant/vacancies?page=2");
    expect(list().sql).toContain(
      `order by ${RECOMMENDED_FIRST}, v.posted_at desc nulls last, lower(v.job_title), v.job_vacancy_id limit $9 offset $10`,
    );
    expect(list().params.slice(8)).toEqual([20, 20]); // page 2 = the same order, offset 20
    queries = [];
    await get("/api/applicant/vacancies?sort=title&page=3&pageSize=5");
    expect(list().sql).toContain(
      `order by ${RECOMMENDED_FIRST}, lower(v.job_title), v.posted_at desc nulls last, v.job_vacancy_id limit $9 offset $10`,
    );
    expect(list().params.slice(8)).toEqual([5, 10]);
  });

  it("ties: other jobs (matched 0, also a pre-bank job with required 0) all get share 0, so they keep the chosen sort", async () => {
    await get("/api/applicant/vacancies");
    const sql = list().sql;
    // a vacancy with no job_vacancy_skill rows: count(*) = 0 required, 0 matched (a lateral aggregate always returns a row)
    expect(sql).toContain("select count(*)::int as required, (count(*) filter (where j.skill_id in (");
    expect(sql).toContain("from public.job_vacancy_skill j where j.job_vacancy_id = v.job_vacancy_id) m");
    expect(sql).not.toMatch(/left join lateral|nulls first/);
    // the share: 0 / 0 → null → 0 (never ranked apart from the other jobs with share 0); no "nulls last" on it
    expect(sql).toContain("coalesce(m.matched::numeric / nullif(m.required, 0), 0) desc, v.posted_at");
    // recommended = matched > 0: the first key; the count uses the same condition
    expect(sql).toContain(`order by ${RECOMMENDED_FIRST}, `);
    expect(recommended().sql).toMatch(/and m\.matched > 0$/);
  });

  it("meta.recommended = the recommended count of the whole filtered list: the list's filter, its parameters, + matched > 0", async () => {
    recommendedCount = 3;
    const res = await get(`/api/applicant/vacancies?${FULL}`);
    expect(res.body.meta.recommended).toBe(3);
    expect(recommended().sql).toBe(
      `select count(*)::int as "recommended" from public.job_vacancy v ${SKILL_MATCH} where ${filterText()} and m.matched > 0`,
    );
    expect(recommended().params).toEqual(total().params);
    expect(recommended().params).toEqual(["open", "%cash%", USER_ID, FAILED, BULACAN, [BALIWAG, MALOLOS], ROLE_ID, "Full-time"]);
  });

  it("rows keep the database order with their counts; meta has page, pageSize, total, recommended, hasSkills, facets", async () => {
    const row = (id, title, matched, required) => ({ ...listRows[0], vacancyId: id, jobTitle: title, matchedSkillCount: matched, requiredSkillCount: required });
    listRows = [
      row("66666666-6666-4666-8666-666666666601", "Cashier", 2, 3),
      row("66666666-6666-4666-8666-666666666602", "Bagger", 1, 4),
      row("66666666-6666-4666-8666-666666666603", "Typed skills", 0, 0), // pre-bank vacancy
    ];
    recommendedCount = 2;
    const res = await get("/api/applicant/vacancies");
    expect(res.body.data.map((r) => [r.jobTitle, r.matchedSkillCount, r.requiredSkillCount])).toEqual([
      ["Cashier", 2, 3],
      ["Bagger", 1, 4],
      ["Typed skills", 0, 0],
    ]);
    expect(Object.keys(res.body.meta)).toEqual(["page", "pageSize", "total", "recommended", "hasSkills", "facets"]);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 20, total: 1, recommended: 2, hasSkills: true });
  });

  it("decision E: hasSkills from the current data version's skills (versionSkills); false with none or no version", async () => {
    const cases = [
      [[], false], // no data version (no Setup yet)
      [[{ skills: [], sectionSkills: "Cash handling" }], false], // reviewed to an empty list: the version's list wins
      [[{ skills: null, sectionSkills: "" }], false], // backfilled v1, empty skills section
      [[{ skills: null, sectionSkills: null }], false],
      [[{ skills: null, sectionSkills: "Cash handling\nPOS system operation" }], true], // backfilled v1 with skills text
      [[{ skills: ["Typing"], sectionSkills: "" }], true], // a skill not in the bank still counts as a skill
    ];
    for (const [rows, expected] of cases) {
      mySkillsRows = rows;
      queries = [];
      const res = await get("/api/applicant/vacancies");
      expect(res.body.meta.hasSkills).toBe(expected);
    }
    expect(skillsRead().sql).toBe(
      "select d.snapshot->'skills' as \"skills\", d.match_sections->'skills' as \"sectionSkills\" from public.applicant ap join public.applicant_data_version d on d.data_version_id = ap.current_data_version_id where ap.user_account_id = $1",
    );
    expect(skillsRead().params).toEqual([USER_ID]);
  });

  it("the total and every filter count are unchanged: today's SQL, no skill table, no match condition", async () => {
    await get(`/api/applicant/vacancies?${FULL}`);
    expect(total().sql).toBe(`select count(*)::int as total from public.job_vacancy v where ${filterText()}`);
    const counts = queries.filter((q) => q !== list() && q !== recommended() && q !== skillsRead());
    expect(counts).toHaveLength(6); // total + provinces, cities, totals, roles, types
    for (const q of counts) {
      expect(q.sql).not.toMatch(/applicant_skill|job_vacancy_skill|m\.matched|lateral/);
      expect(q.params.slice(0, 4)).toEqual(["open", "%cash%", USER_ID, FAILED]);
    }
  });

  it("aliases: one mapping only, MAT-06's stored result (applicant_skill); no query reads skill_alias or maps again", async () => {
    await get("/api/applicant/vacancies");
    await get(`/api/applicant/vacancies/${VACANCY_ID}`);
    for (const q of queries) expect(q.sql).not.toMatch(/skill_alias/);
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../src/modules/public-vacancies/public-vacancies.repository.js", import.meta.url), "utf8");
    expect(source).toContain("public.applicant_skill");
    expect(source).not.toMatch(/skill_alias|mapSkills|mapChips|loadSkillIndex|buildSkillIndex|normalizeSkillTerm/);
  });

  it("only this applicant's skills: a userId or applicantId in the link is ignored; $3 / $1 are always the signed-in user", async () => {
    const res = await get(`/api/applicant/vacancies?userId=${OTHER_USER}&applicantId=${OTHER_USER}`);
    expect(res.status).toBe(200);
    expect(list().params[2]).toBe(USER_ID);
    expect(recommended().params[2]).toBe(USER_ID);
    expect(skillsRead().params).toEqual([USER_ID]);
    expect(JSON.stringify(queries.map((q) => q.params))).not.toContain(OTHER_USER);
    expect(list().sql).toContain("where ap.user_account_id = $3");
  });

  it("no score, threshold, percentage or weight in the rows or meta (a count for display only)", async () => {
    const res = await get(`/api/applicant/vacancies?${FULL}`);
    expect(keysOf(res.body).filter((key) => /score|threshold|percent|weight|wsm|share|similarity/i.test(key))).toEqual([]);
    expect(JSON.stringify(res.body)).not.toContain("%");
    for (const q of [list(), recommended()]) expect(q.sql).not.toMatch(/matching_result|matching_score|evaluation|threshold/i);
  });

  it("rule 4: the new queries never read the company; the response has no company field", async () => {
    const res = await get(`/api/applicant/vacancies?${FULL}`);
    expect(queries).toHaveLength(9);
    for (const { sql } of queries) expectNoCompanyData(sql);
    expect(JSON.stringify(res.body)).not.toMatch(COMPANY_KEY);
    expect(JSON.stringify(res.body)).not.toMatch(/logo/i); // item 82
  });

  it("job detail: skillsYouHave = the vacancy's bank skills this applicant has, in the vacancy's order; no new parameter", async () => {
    const res = await get(`/api/applicant/vacancies/${VACANCY_ID}`);
    expect(res.body.data.skillsYouHave).toEqual(["Cash handling"]);
    const detail = queries.find((q) => q.sql.includes("where v.job_vacancy_id = $1"));
    expect(detail.sql).toContain(
      `v.required_skills as "requiredSkills", coalesce((select array_agg(k.name order by j.sort_order) from public.job_vacancy_skill j join public.skill k on k.skill_id = j.skill_id where j.job_vacancy_id = v.job_vacancy_id and j.skill_id in (${MY_SKILLS})), '{}') as "skillsYouHave",`,
    );
    expect(detail.params).toEqual([VACANCY_ID, "open", USER_ID, FAILED]);
    expectNoCompanyData(detail.sql);
    expect(detail.sql).not.toMatch(/skill_alias|matching|score/i);
  });
});

describe("GET /api/applicant/vacancies/:id", () => {
  it("returns the posting without company, age, or gender fields (TC-26, RA 10911)", async () => {
    const res = await get(`/api/applicant/vacancies/${VACANCY_ID}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(JOB);
    expect(Object.keys(res.body.data).filter((key) => COMPANY_KEY.test(key))).toEqual([]);
    expect(JSON.stringify(res.body)).not.toMatch(/logo/i); // item 82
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
