// Decision 57: Recruitment Reports API (HR and admin). The SQL of each report type × group is checked (the whitelisted
// text and its parameters, Philippine-time bounds, the prospect-pool conditions), then the service through HTTP with the
// pool mocked: merging, the empty groups, totals = tiles, the average from the sums of the scored items, the whole-
// percent "% of endorsed" (also above 100), ordering, the CSV (BOM, quoting, formula guard, no applicant data), roles
// and the 400s. reports-columns.test.js checks every column against the migrations (mocks cannot).
import {
  ACCOUNT_STATUS,
  APPLICATION_STATUS,
  BLOCKS_APPLYING_STATUSES,
  ENDORSEMENT_STATUS,
  NO_CITY_LABEL,
  NO_CLIENT_LABEL,
  NO_JOB_ROLE_LABEL,
  POOL_AVAILABILITY,
  REPORT_COLUMN,
  REPORT_COLUMN_LABELS,
  REPORT_DEFAULTS,
  REPORT_GROUP,
  REPORT_MEASURE_COLUMNS,
  REPORT_SPLIT_COLUMNS,
  REPORT_TYPE,
  REPORT_TYPE_LABELS,
  REPORT_TYPE_MEASURE,
} from "@vera/shared";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { reportQuery } = await import("../src/modules/reports/reports.repository.js");
const { averageFinal, percentOfEndorsed } = await import("../src/modules/reports/reports.service.js");
const { freePoolEntry } = await import("../src/domain/pool.js");
const { app } = await import("../src/app.js");

const COMPANY = "66666666-6666-4666-8666-666666666666";
const ROLE = "55555555-5555-4555-8555-555555555555";
const CITY = "0301405000";
const RANGE = "from=2026-12-01&to=2026-12-06";
const norm = (sql) => sql.replace(/\s+/g, " ").trim();

let role;
let results; // the four report types, as the main grouping returns them
let chartResults; // the chart queries (by job role), when the main grouping is something else
let queries;

/** The report type of a query, read from its own base text. */
function typeOf(sql) {
  if (sql.includes("public.endorsement_item ei")) return REPORT_TYPE.ENDORSED;
  if (sql.includes("public.talent_pool tp")) return REPORT_TYPE.PROSPECT_POOL;
  if (sql.includes("a.status = $1::public.application_status")) return REPORT_TYPE.HIRES;
  return REPORT_TYPE.APPLICATIONS;
}
const isChart = (sql) => norm(sql).endsWith("group by v.job_role_id, jr.name");

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  results = {};
  chartResults = null;
  queries = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account\n") && sql.includes("where user_account_id = $1")) return { rows: [account({ role })] };
    const type = typeOf(sql);
    queries.push({ sql: norm(sql), params, type });
    const source = isChart(sql) && chartResults ? chartResults : results;
    return { rows: source[type] ?? [] };
  });
});

const call = (path) => request(app).get(path).set("Authorization", "Bearer t");
const reportOf = async (query) => {
  const res = await call(`/api/admin/reports?${RANGE}${query ? `&${query}` : ""}`);
  expect(res.status).toBe(200);
  return res.body.data;
};
const FILTERS = { from: "2026-12-01", to: "2026-12-06" };

// ---------------------------------------------------------------- shared constants

describe("@vera/shared report constants", () => {
  it("four types, four groups, seven columns; each type's measure; the defaults; the empty-group labels", () => {
    expect(Object.values(REPORT_TYPE)).toEqual(["endorsed", "prospect_pool", "hires", "applications"]);
    expect(Object.values(REPORT_TYPE_LABELS)).toEqual(["Endorsed applicants", "Prospect pool", "Deployed", "Applications"]);
    expect(Object.values(REPORT_GROUP)).toEqual(["jobRole", "client", "city", "month"]);
    expect(Object.values(REPORT_COLUMN)).toEqual(["jobRole", "client", "endorsed", "prospectPool", "hired", "avgFinal", "applications"]);
    expect(REPORT_COLUMN_LABELS.hired).toBe("Deployed"); // decision 37C
    expect(REPORT_SPLIT_COLUMNS).toEqual(["jobRole", "client"]);
    expect(REPORT_MEASURE_COLUMNS).toEqual(["endorsed", "prospectPool", "hired", "avgFinal", "applications"]);
    expect(REPORT_TYPE_MEASURE).toEqual({ endorsed: "endorsed", prospect_pool: "prospectPool", hires: "hired", applications: "applications" });
    expect(REPORT_DEFAULTS).toEqual({ type: "endorsed", groupBy: "jobRole", columns: ["endorsed", "prospectPool", "hired", "avgFinal"] });
    expect([NO_JOB_ROLE_LABEL, NO_CLIENT_LABEL, NO_CITY_LABEL]).toEqual(["No job role", "No client", "No city on profile"]);
  });
});

// ---------------------------------------------------------------- SQL per type × group

const NO_FILTER = [null, false, null, false, null];

const TYPE_SQL = {
  [REPORT_TYPE.ENDORSED]: {
    from: [
      "from public.endorsement_item ei join public.endorsement e on e.endorsement_id = ei.endorsement_id join public.application a on a.application_id = ei.application_id join public.applicant p on p.applicant_id = a.applicant_id join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id join public.company c on c.company_id = v.company_id left join public.job_role jr on jr.job_role_id = v.job_role_id",
    ],
    where: "where e.status = $1::public.endorsement_status and e.sent_at >= ($2::date at time zone 'Asia/Manila') and e.sent_at < (($3::date + 1) at time zone 'Asia/Manila') and ($4::uuid is null or v.company_id = $4::uuid) and (not $5::boolean or v.job_role_id is null) and ($6::uuid is null or v.job_role_id = $6::uuid) and (not $7::boolean or p.city_code is null) and ($8::text is null or p.city_code = $8::text)",
    measures: `count(*)::int as "count", count(ei.final_score)::int as "scored", coalesce(sum(ei.final_score * 100), 0)::bigint as "finalCents"`,
    values: [ENDORSEMENT_STATUS.SENT, "2026-12-01", "2026-12-06", ...NO_FILTER],
    event: "e.sent_at",
  },
  [REPORT_TYPE.PROSPECT_POOL]: {
    from: [
      "from public.talent_pool tp join public.applicant p on p.applicant_id = tp.applicant_id join public.user_account u on u.user_account_id = p.user_account_id",
      "left join lateral (select la.job_vacancy_id from public.application la where la.applicant_id = tp.applicant_id order by la.applied_at desc, la.application_id desc limit 1) last on true left join public.job_vacancy v on v.job_vacancy_id = last.job_vacancy_id left join public.company c on c.company_id = v.company_id left join public.job_role jr on jr.job_role_id = v.job_role_id",
    ],
    where: `where ${norm(freePoolEntry("tp", "$1"))} and tp.availability = $2::public.pool_availability and u.account_status = $3::public.account_status and u.talent_pool_opt_in and ($4::uuid is null or v.company_id = $4::uuid) and (not $5::boolean or v.job_role_id is null) and ($6::uuid is null or v.job_role_id = $6::uuid) and (not $7::boolean or p.city_code is null) and ($8::text is null or p.city_code = $8::text)`,
    measures: `count(*)::int as "count"`,
    values: [BLOCKS_APPLYING_STATUSES, POOL_AVAILABILITY.AVAILABLE, ACCOUNT_STATUS.ACTIVE, ...NO_FILTER],
    event: "tp.added_at",
  },
  [REPORT_TYPE.HIRES]: {
    from: [
      "from public.application a join public.applicant p on p.applicant_id = a.applicant_id join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id join public.company c on c.company_id = v.company_id left join public.job_role jr on jr.job_role_id = v.job_role_id",
    ],
    where: "where a.status = $1::public.application_status and a.status_changed_at >= ($2::date at time zone 'Asia/Manila') and a.status_changed_at < (($3::date + 1) at time zone 'Asia/Manila') and ($4::uuid is null or v.company_id = $4::uuid) and (not $5::boolean or v.job_role_id is null) and ($6::uuid is null or v.job_role_id = $6::uuid) and (not $7::boolean or p.city_code is null) and ($8::text is null or p.city_code = $8::text)",
    measures: `count(*)::int as "count"`,
    values: [APPLICATION_STATUS.HIRED, "2026-12-01", "2026-12-06", ...NO_FILTER],
    event: "a.status_changed_at",
  },
  [REPORT_TYPE.APPLICATIONS]: {
    from: [
      "from public.application a join public.applicant p on p.applicant_id = a.applicant_id join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id join public.company c on c.company_id = v.company_id left join public.job_role jr on jr.job_role_id = v.job_role_id",
    ],
    where: "where true and a.applied_at >= ($1::date at time zone 'Asia/Manila') and a.applied_at < (($2::date + 1) at time zone 'Asia/Manila') and ($3::uuid is null or v.company_id = $3::uuid) and (not $4::boolean or v.job_role_id is null) and ($5::uuid is null or v.job_role_id = $5::uuid) and (not $6::boolean or p.city_code is null) and ($7::text is null or p.city_code = $7::text)",
    measures: `count(*)::int as "count"`,
    values: ["2026-12-01", "2026-12-06", ...NO_FILTER],
    event: "a.applied_at",
  },
};

const CITY_CASE = "case when p.city_code is null then null else concat_ws(', ', p.city, p.province) end";
const GROUP_SQL = {
  [REPORT_GROUP.JOB_ROLE]: () => ({ select: `v.job_role_id as "jobRoleId", jr.name as "jobRole"`, groupBy: "group by v.job_role_id, jr.name" }),
  [REPORT_GROUP.CLIENT]: () => ({ select: `v.company_id as "companyId", c.company_name as "client"`, groupBy: "group by v.company_id, c.company_name" }),
  [REPORT_GROUP.CITY]: () => ({ select: `p.city_code as "cityCode", ${CITY_CASE} as "city"`, groupBy: `group by p.city_code, ${CITY_CASE}` }),
  [REPORT_GROUP.MONTH]: (event) => ({
    select: `to_char(${event} at time zone 'Asia/Manila', 'YYYY-MM') as "month"`,
    groupBy: `group by to_char(${event} at time zone 'Asia/Manila', 'YYYY-MM')`,
  }),
};

describe("report SQL: each type × each group (whitelisted text, every value a parameter)", () => {
  const combos = Object.values(REPORT_TYPE).flatMap((type) => Object.values(REPORT_GROUP).map((group) => [type, group]));

  it.each(combos)("%s grouped by %s", (type, group) => {
    const t = TYPE_SQL[type];
    const g = GROUP_SQL[group](t.event);
    const { sql, values } = reportQuery(type, FILTERS, [group]);
    const text = norm(sql);
    expect(text.startsWith(`select ${g.select}, ${t.measures} `)).toBe(true);
    for (const part of t.from) expect(text).toContain(part);
    expect(text).toContain(`${t.where} ${g.groupBy}`);
    expect(text.endsWith(g.groupBy)).toBe(true);
    expect(values).toEqual(t.values);
    expect(text).not.toContain("2026-12"); // the dates are parameters, never in the text
  });

  it("Philippine-time bounds on the three dated types; the prospect pool has NO date bound (a snapshot)", () => {
    for (const type of [REPORT_TYPE.ENDORSED, REPORT_TYPE.HIRES, REPORT_TYPE.APPLICATIONS]) {
      const text = norm(reportQuery(type, FILTERS, ["jobRole"]).sql);
      expect(text).toContain(`${TYPE_SQL[type].event} >= ($`);
      expect(text).toMatch(/< \(\(\$\d::date \+ 1\) at time zone 'Asia\/Manila'\)/);
    }
    const pool = reportQuery(REPORT_TYPE.PROSPECT_POOL, FILTERS, ["month"]);
    expect(pool.sql).not.toContain("::date");
    expect(pool.values).not.toContain("2026-12-01");
    expect(norm(pool.sql)).toContain(`to_char(tp.added_at at time zone 'Asia/Manila', 'YYYY-MM') as "month"`);
  });

  it("prospect pool (A8, A15): free + available entry, active account, opted in; LEFT JOIN LATERAL last application (applied_at desc, application_id desc)", () => {
    const text = norm(reportQuery(REPORT_TYPE.PROSPECT_POOL, FILTERS, ["jobRole"]).sql);
    expect(text).toContain("tp.removed_at is null");
    expect(text).toContain("b.status = any($1::public.application_status[])");
    expect(text).toContain("tp.availability = $2::public.pool_availability");
    expect(text).toContain("u.account_status = $3::public.account_status");
    expect(text).toContain("and u.talent_pool_opt_in");
    expect(text).toContain("left join lateral (select la.job_vacancy_id from public.application la where la.applicant_id = tp.applicant_id order by la.applied_at desc, la.application_id desc limit 1) last on true");
    expect(text).not.toMatch(/(?<!left )join public\.job_vacancy v/); // an entry without an application is never dropped
    expect(text).not.toMatch(/(?<!left )join public\.company c/);
  });

  it("filters: client, job role, city are parameters; 'none' sets the empty-group flags", () => {
    const some = reportQuery(REPORT_TYPE.APPLICATIONS, { ...FILTERS, companyId: COMPANY, jobRoleId: ROLE, cityCode: CITY }, ["jobRole"]);
    expect(some.values).toEqual(["2026-12-01", "2026-12-06", COMPANY, false, ROLE, false, CITY]);
    const none = reportQuery(REPORT_TYPE.APPLICATIONS, { ...FILTERS, jobRoleId: "none", cityCode: "none" }, ["jobRole"]);
    expect(none.values).toEqual(["2026-12-01", "2026-12-06", null, true, null, true, null]);
  });

  it("split columns add their keys after the group: client, then job role", () => {
    const text = norm(reportQuery(REPORT_TYPE.ENDORSED, FILTERS, ["client", "jobRole"]).sql);
    expect(text).toContain(`select v.company_id as "companyId", c.company_name as "client", v.job_role_id as "jobRoleId", jr.name as "jobRole", count(*)`);
    expect(text.endsWith("group by v.company_id, c.company_name, v.job_role_id, jr.name")).toBe(true);
  });

  it("no applicant name, email, contact number or address is ever selected", () => {
    for (const type of Object.values(REPORT_TYPE)) {
      for (const group of Object.values(REPORT_GROUP)) {
        const text = reportQuery(type, FILTERS, [group]).sql;
        expect(text).not.toMatch(/email|first_name|last_name|middle_name|contact_number|address_line|barangay|zip_code/);
      }
    }
  });
});

// ---------------------------------------------------------------- derived values

describe("derived values", () => {
  it("averageFinal: exact hundredths, rounded once half-up; null when nothing is scored", () => {
    expect(averageFinal(15875, 2)).toBe(79.38); // 79.375 → 79.38
    expect(averageFinal(23875, 3)).toBe(79.58);
    expect(averageFinal(0, 0)).toBeNull();
  });

  it("percentOfEndorsed: whole percent half-up; above 100 as is; null when none endorsed", () => {
    expect(percentOfEndorsed(57, 200)).toBe(29); // 28.5 → 29
    expect(percentOfEndorsed(23, 51)).toBe(45);
    expect(percentOfEndorsed(3, 2)).toBe(150);
    expect(percentOfEndorsed(1, 0)).toBeNull();
  });
});

// ---------------------------------------------------------------- GET /api/admin/reports

describe("GET /api/admin/reports", () => {
  it("defaults: Endorsed by job role, the default columns; six read-only queries (4 types + the 2 chart queries)", async () => {
    await reportOf("");
    expect(queries).toHaveLength(6);
    expect(queries.map((q) => q.type).sort()).toEqual(["applications", "endorsed", "endorsed", "hires", "prospect_pool", "prospect_pool"]);
    for (const q of queries) expect(q.sql.startsWith("select ")).toBe(true);
  });

  it("merges the four types by group; 'No job role' is its own row; totals = tiles = the sums; the average from the sums, not a mean of means", async () => {
    results = {
      endorsed: [
        { jobRoleId: ROLE, jobRole: "Cashier", count: 2, scored: 2, finalCents: "15875" },
        { jobRoleId: null, jobRole: null, count: 1, scored: 1, finalCents: "8000" },
      ],
      prospect_pool: [
        { jobRoleId: ROLE, jobRole: "Cashier", count: 3 },
        { jobRoleId: null, jobRole: null, count: 1 },
      ],
      hires: [{ jobRoleId: ROLE, jobRole: "Cashier", count: 1 }],
      applications: [
        { jobRoleId: ROLE, jobRole: "Cashier", count: 10 },
        { jobRoleId: "r2", jobRole: "Store Crew", count: 4 }, // only Applications, not shown by default → no row
      ],
    };
    const data = await reportOf("");
    expect(data.rows).toEqual([
      { jobRoleId: ROLE, jobRole: "Cashier", endorsed: 2, prospectPool: 3, hired: 1, applications: 10, avgFinal: 79.38 },
      { jobRoleId: null, jobRole: null, endorsed: 1, prospectPool: 1, hired: 0, applications: 0, avgFinal: 80 },
    ]);
    expect(data.totals).toEqual({ endorsed: 3, prospectPool: 4, hired: 1, applications: 14, avgFinal: 79.58 }); // not (79.38 + 80) / 2 = 79.69
    expect(data.tiles).toEqual({ endorsed: 3, prospectPool: 4, hired: 1, hiredPercent: 33, avgFinal: 79.58 });
    expect(data.chart).toEqual([
      { jobRoleId: ROLE, jobRole: "Cashier", endorsed: 2, prospectPool: 3 },
      { jobRoleId: null, jobRole: null, endorsed: 1, prospectPool: 1 },
    ]);
  });

  it("Avg final is over the items WITH a stored score: 3 endorsed, 2 scored (80.00, 70.00) → Endorsed 3, Avg 75.00", async () => {
    results = { endorsed: [{ jobRoleId: ROLE, jobRole: "Cashier", count: 3, scored: 2, finalCents: "15000" }] };
    const data = await reportOf("");
    expect(data.rows).toEqual([{ jobRoleId: ROLE, jobRole: "Cashier", endorsed: 3, prospectPool: 0, hired: 0, applications: 0, avgFinal: 75 }]);
    expect(data.tiles.endorsed).toBe(3);
    expect(data.tiles.avgFinal).toBe(75);
    expect(data.totals.avgFinal).toBe(75);
  });

  it("'% of endorsed' above 100 is returned as is (3 Deployed, 2 endorsed → 150)", async () => {
    results = {
      endorsed: [{ jobRoleId: ROLE, jobRole: "Cashier", count: 2, scored: 2, finalCents: "16000" }],
      hires: [{ jobRoleId: ROLE, jobRole: "Cashier", count: 3 }],
    };
    const data = await reportOf("");
    expect(data.tiles.hired).toBe(3);
    expect(data.tiles.hiredPercent).toBe(150);
  });

  it("a pool entry without an application row counts in the pool tile and the 'No job role' row; pool total = pool tile", async () => {
    results = {
      prospect_pool: [
        { jobRoleId: ROLE, jobRole: "Cashier", count: 2 },
        { jobRoleId: null, jobRole: null, count: 1 }, // the LEFT JOIN LATERAL found no application
      ],
    };
    const data = await reportOf("type=prospect_pool");
    expect(data.tiles.prospectPool).toBe(3);
    expect(data.rows.find((r) => r.jobRoleId === null)).toMatchObject({ jobRole: null, prospectPool: 1 });
    expect(data.totals.prospectPool).toBe(data.tiles.prospectPool);
    expect(data.rows.reduce((sum, r) => sum + r.prospectPool, 0)).toBe(data.tiles.prospectPool);
  });

  it("grouped by client, a pool entry without an application is the 'No client' row (companyId null), listed last", async () => {
    chartResults = { prospect_pool: [{ jobRoleId: null, jobRole: null, count: 3 }] };
    results = {
      prospect_pool: [
        { companyId: null, client: null, count: 1 },
        { companyId: COMPANY, client: "Kabayan Mart", count: 2 },
      ],
    };
    const data = await reportOf("type=prospect_pool&groupBy=client");
    expect(data.rows).toEqual([
      { companyId: COMPANY, client: "Kabayan Mart", endorsed: 0, prospectPool: 2, hired: 0, applications: 0, avgFinal: null },
      { companyId: null, client: null, endorsed: 0, prospectPool: 1, hired: 0, applications: 0, avgFinal: null },
    ]);
    expect(data.chart).toEqual([{ jobRoleId: null, jobRole: null, endorsed: 0, prospectPool: 3 }]);
  });

  it("'No city on profile' (cityCode null) is its own row; cityCode=none reaches the SQL as the flag", async () => {
    results = { endorsed: [{ cityCode: null, city: null, count: 1, scored: 1, finalCents: "7000" }] };
    const data = await reportOf("groupBy=city&cityCode=none");
    expect(data.rows).toEqual([{ cityCode: null, city: null, endorsed: 1, prospectPool: 0, hired: 0, applications: 0, avgFinal: 70 }]);
    const endorsedQuery = queries.find((q) => q.type === "endorsed" && q.sql.includes('"cityCode"'));
    expect(endorsedQuery.params.slice(3)).toEqual([null, false, null, true, null]);
  });

  it("split columns: group by Client with Job role ticked → one row per client and job role", async () => {
    results = {
      endorsed: [
        { companyId: COMPANY, client: "Kabayan Mart", jobRoleId: ROLE, jobRole: "Cashier", count: 2, scored: 2, finalCents: "16000" },
        { companyId: COMPANY, client: "Kabayan Mart", jobRoleId: null, jobRole: null, count: 1, scored: 1, finalCents: "7000" },
      ],
      hires: [{ companyId: COMPANY, client: "Kabayan Mart", jobRoleId: ROLE, jobRole: "Cashier", count: 1 }],
    };
    chartResults = {};
    const data = await reportOf("groupBy=client&columns=jobRole,endorsed,hired");
    expect(data.rows).toEqual([
      { companyId: COMPANY, client: "Kabayan Mart", jobRoleId: ROLE, jobRole: "Cashier", endorsed: 2, prospectPool: 0, hired: 1, applications: 0, avgFinal: 80 },
      { companyId: COMPANY, client: "Kabayan Mart", jobRoleId: null, jobRole: null, endorsed: 1, prospectPool: 0, hired: 0, applications: 0, avgFinal: 70 },
    ]);
    expect(queries.find((q) => q.type === "hires" && !isChart(q.sql)).sql.endsWith("group by v.company_id, c.company_name, v.job_role_id, jr.name")).toBe(true);
  });

  it("the type's measure is always shown; a row with nothing shown is dropped; rows by the type's measure, then label", async () => {
    results = {
      applications: [
        { jobRoleId: "r1", jobRole: "Cashier", count: 4 },
        { jobRoleId: "r2", jobRole: "Bagger", count: 4 },
        { jobRoleId: "r3", jobRole: "Store Crew", count: 9 },
      ],
      prospect_pool: [{ jobRoleId: "r4", jobRole: "Driver", count: 5 }], // Prospect pool is not ticked → no Driver row
    };
    const data = await reportOf("type=applications&columns=endorsed");
    expect(data.rows.map((r) => r.jobRole)).toEqual(["Store Crew", "Bagger", "Cashier"]);
    expect(data.totals.prospectPool).toBe(5); // still in the totals and the tile
  });

  it("group by Month: rows in date order, whatever the counts", async () => {
    chartResults = {};
    results = {
      endorsed: [
        { month: "2026-12", count: 1, scored: 1, finalCents: "8000" },
        { month: "2026-10", count: 5, scored: 5, finalCents: "40000" },
        { month: "2026-11", count: 2, scored: 2, finalCents: "15000" },
      ],
    };
    const data = await reportOf("groupBy=month");
    expect(data.rows.map((r) => r.month)).toEqual(["2026-10", "2026-11", "2026-12"]);
  });

  it("empty result: no rows, zero counts, the average and '% of endorsed' null", async () => {
    const data = await reportOf("");
    expect(data).toEqual({
      tiles: { endorsed: 0, prospectPool: 0, hired: 0, hiredPercent: null, avgFinal: null },
      chart: [],
      rows: [],
      totals: { endorsed: 0, prospectPool: 0, hired: 0, applications: 0, avgFinal: null },
    });
  });

  it("an unknown (valid) client id → 200 with empty results, not 404", async () => {
    const data = await reportOf(`companyId=${COMPANY}`);
    expect(data.rows).toEqual([]);
    expect(queries[0].params).toContain(COMPANY);
  });

  it.each([
    ["type=everything", "type"],
    ["groupBy=applicant", "groupBy"],
    ["columns=endorsed,email", "columns"],
    ["companyId=not-a-uuid", "companyId"],
    ["jobRoleId=cashier", "jobRoleId"],
    ["cityCode=Baliuag", "cityCode"],
  ])("400 on a bad filter: %s", async (query, field) => {
    const res = await call(`/api/admin/reports?${RANGE}&${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(JSON.stringify(res.body.error.details)).toContain(field);
    expect(queries).toHaveLength(0);
  });

  it.each([
    ["from=2026-12-07&to=2026-12-06", "The end date is before the start date."],
    ["from=2026-02-30&to=2026-03-01", "Use a date (YYYY-MM-DD)."],
    ["to=2026-12-06", null],
    ["from=2026-12-01", null],
  ])("400 on a bad range: %s", async (query, message) => {
    const res = await call(`/api/admin/reports?${query}`);
    expect(res.status).toBe(400);
    if (message) expect(JSON.stringify(res.body.error.details)).toContain(message);
    expect(queries).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- CSV

describe("GET /api/admin/reports/export.csv", () => {
  it("the table on the screen + a Total row: BOM, quoted cells, CRLF, formula guard, file name, no-store", async () => {
    chartResults = {};
    results = {
      endorsed: [
        { companyId: COMPANY, client: "=HYPERLINK(\"http://x\")", count: 2, scored: 2, finalCents: "15875" },
        { companyId: "c2", client: 'Clay "Go" Inc.', count: 1, scored: 1, finalCents: "8000" },
      ],
      hires: [{ companyId: COMPANY, client: "=HYPERLINK(\"http://x\")", count: 1 }],
    };
    const res = await call(`/api/admin/reports/export.csv?${RANGE}&groupBy=client&columns=endorsed,hired,avgFinal`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="vera-report-endorsed-2026-12-01-to-2026-12-06.csv"');
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.text).toBe(
      "﻿" +
        [
          '"Client","Endorsed","Deployed","Avg final score"',
          '"\'=HYPERLINK(""http://x"")","2","1","79.38"',
          '"Clay ""Go"" Inc.","1","0","80.00"',
          '"Total","3","1","79.58"',
        ].join("\r\n") +
        "\r\n",
    );
  });

  it("empty groups are named; split columns follow the group; Month as YYYY-MM; no applicant data (no @)", async () => {
    results = {
      endorsed: [
        { jobRoleId: null, jobRole: null, cityCode: null, city: null, count: 1, scored: 1, finalCents: "7000" },
      ],
    };
    chartResults = {};
    let lines = (await call(`/api/admin/reports/export.csv?${RANGE}&groupBy=city&columns=jobRole,endorsed`)).text.split("\r\n");
    expect(lines[0]).toBe('﻿"City / Municipality","Job role","Endorsed"');
    expect(lines[1]).toBe('"No city on profile","No job role","1"');
    expect(lines[2]).toBe('"Total","","1"');

    results = { prospect_pool: [{ month: "2026-11", count: 4 }] };
    const res = await call(`/api/admin/reports/export.csv?${RANGE}&type=prospect_pool&groupBy=month&columns=`);
    lines = res.text.split("\r\n");
    expect(lines.slice(0, 3)).toEqual(['﻿"Month","Prospect pool"', '"2026-11","4"', '"Total","4"']);
    expect(res.text).not.toContain("@");
  });

  it("an empty report: the header and a Total row of zeros (average empty)", async () => {
    const res = await call(`/api/admin/reports/export.csv?${RANGE}`);
    expect(res.text).toBe(
      '﻿"Job role","Endorsed","Prospect pool","Deployed","Avg final score"\r\n"Total","0","0","0",""\r\n',
    );
  });
});

// ---------------------------------------------------------------- roles

describe("roles (HR and admin; rule 4 is staff-only here)", () => {
  it.each(["hr", "admin"])("%s → 200 on the report and the export", async (r) => {
    role = r;
    expect((await call(`/api/admin/reports?${RANGE}`)).status).toBe(200);
    expect((await call(`/api/admin/reports/export.csv?${RANGE}`)).status).toBe(200);
  });

  it("applicant → 403 on both; nothing read", async () => {
    role = "applicant";
    expect((await call(`/api/admin/reports?${RANGE}`)).status).toBe(403);
    expect((await call(`/api/admin/reports/export.csv?${RANGE}`)).status).toBe(403);
    expect(queries).toHaveLength(0);
  });

  it("no token → 401", async () => {
    const res = await request(app).get(`/api/admin/reports?${RANGE}`);
    expect(res.status).toBe(401);
    expect(queries).toHaveLength(0);
  });
});
