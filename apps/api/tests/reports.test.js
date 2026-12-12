// Decision 57: Recruitment Reports API (HR and admin). The SQL of each report type × group is checked (the whitelisted
// text and its parameters, Philippine-time bounds, the prospect-pool conditions), then the service through HTTP with the
// pool mocked: merging, the empty groups, totals = tiles, the average from the sums of the scored items, the whole-
// percent "% of endorsed" (also above 100), ordering, the CSV (BOM, quoting, formula guard, no applicant data), roles
// and the 400s. reports-columns.test.js checks every column against the migrations (mocks cannot).
// Decision 64: the Deployed list (names) and its CSV: the same FROM / WHERE / values as the Deployed count, so its rows
// = the Deployed total; no other report runs it or returns a name. Every name here is fake.
import { readFileSync } from "node:fs";

import {
  ACCOUNT_STATUS,
  APPLICATION_STATUS,
  BLOCKS_APPLYING_STATUSES,
  dayLabel,
  DEPLOYED_LIST_LABELS,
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
const { deployedListQuery, reportBase, reportQuery } = await import("../src/modules/reports/reports.repository.js");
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
let deployedRows; // decision 64: what the Deployed list query returns
let queries;

const DEPLOYED_LIST = "deployed_list";
// Fake people (never real data): an accent for the BOM check, a formula start for the guard.
const PENA = { applicantName: "Juana Peña Dela Cruz", jobTitle: "Cashier", client: "Kabayan Mart", deployedOn: "2026-12-05" };
const FORMULA = { applicantName: "=Test Applicant", jobTitle: "Store Crew", client: 'Clay "Go" Inc.', deployedOn: "2026-12-02" };

/** The report type of a query, read from its own base text (the Deployed list first: it shares the Deployed base). */
function typeOf(sql) {
  if (sql.includes('as "applicantName"')) return DEPLOYED_LIST;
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
  deployedRows = [PENA, FORMULA];
  queries = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account\n") && sql.includes("where user_account_id = $1")) return { rows: [account({ role })] };
    const type = typeOf(sql);
    queries.push({ sql: norm(sql), params, type });
    if (type === DEPLOYED_LIST) return { rows: deployedRows };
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

  it("decision 64: the Deployed list's four columns in order; dayLabel writes a Philippine day as 'Dec 5, 2026'", () => {
    expect(DEPLOYED_LIST_LABELS).toEqual({ applicantName: "Applicant", jobTitle: "Job title", client: "Client", deployedOn: "Deployed on" });
    expect(Object.keys(DEPLOYED_LIST_LABELS)).toEqual(["applicantName", "jobTitle", "client", "deployedOn"]);
    expect(dayLabel("2026-12-05")).toBe("Dec 5, 2026");
    expect(dayLabel("2026-01-01")).toBe("Jan 1, 2026");
    expect(dayLabel("2026-10-31")).toBe("Oct 31, 2026");
    expect(dayLabel("2027-02-28")).toBe("Feb 28, 2027");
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

// ---------------------------------------------------------------- decision 64: the Deployed list SQL

const HIRES_FROM = TYPE_SQL[REPORT_TYPE.HIRES].from[0];
const HIRES_WHERE = TYPE_SQL[REPORT_TYPE.HIRES].where;
const LIST_SELECT = `select trim(concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.suffix)) as "applicantName", v.job_title as "jobTitle", c.company_name as "client", to_char(a.status_changed_at at time zone 'Asia/Manila', 'YYYY-MM-DD') as "deployedOn"`;

/** The WHERE part of a normalized query (between "where " and the group by / order by). */
const whereOf = (sql) => norm(sql).match(/ where (.*?) (group|order) by /)[1];

// The filter combinations of the proof; each one a valid report query (from ≤ to).
const COMBOS = [
  ["no filter", FILTERS],
  ["a client", { ...FILTERS, companyId: COMPANY }],
  ["a job role", { ...FILTERS, jobRoleId: ROLE }],
  ["No job role", { ...FILTERS, jobRoleId: "none" }],
  ["a city", { ...FILTERS, cityCode: CITY }],
  ["No city on profile", { ...FILTERS, cityCode: "none" }],
  ["every filter together", { ...FILTERS, companyId: COMPANY, jobRoleId: ROLE, cityCode: CITY }],
  ["one day", { from: "2026-12-05", to: "2026-12-05" }],
  ["all time (the web preset's From)", { from: "2025-01-01", to: "2026-12-12" }],
];

describe("Deployed list SQL (decision 64): the Deployed count's own FROM / WHERE / values, names only here", () => {
  it("the exact text: four allow-listed columns, the Deployed base, newest deployment first; every value a parameter", () => {
    const { sql, values } = deployedListQuery(FILTERS);
    expect(norm(sql)).toBe(`${LIST_SELECT} ${HIRES_FROM} ${HIRES_WHERE} order by a.status_changed_at desc, a.application_id`);
    expect(values).toEqual(TYPE_SQL[REPORT_TYPE.HIRES].values);
    expect(sql).not.toContain("2026-12");
  });

  it("selects no email, phone, address, birthdate, photo or id", () => {
    const select = norm(deployedListQuery(FILTERS).sql).split(" from ")[0];
    expect(select).not.toMatch(/email|contact_number|address_line|barangay|zip_code|city_code|birth|photo|_id\b|resume/);
    expect([...select.matchAll(/as "(\w+)"/g)].map((m) => m[1])).toEqual(Object.keys(DEPLOYED_LIST_LABELS));
  });

  it.each(COMBOS)("%s: the list's FROM, WHERE and values = the Deployed count's, for every group (so rows = total)", (_, filters) => {
    const list = deployedListQuery(filters);
    const base = reportBase(REPORT_TYPE.HIRES, filters);
    expect(list.values).toEqual(base.values);
    expect(norm(list.sql)).toContain(`from ${norm(base.from)} where ${norm(base.where)} order by`);
    for (const group of Object.values(REPORT_GROUP)) {
      const count = reportQuery(REPORT_TYPE.HIRES, filters, [group]);
      expect(count.values).toEqual(list.values);
      expect(whereOf(count.sql)).toBe(whereOf(list.sql));
      expect(norm(count.sql)).toContain(norm(base.from));
    }
  });

  it("reportBase is the base of every report type (the counts' text is unchanged by the split)", () => {
    for (const type of Object.values(REPORT_TYPE)) {
      const base = reportBase(type, FILTERS);
      const count = reportQuery(type, FILTERS, ["jobRole"]);
      expect(count.values).toEqual(base.values);
      expect(norm(count.sql)).toContain(`from ${norm(base.from)} where ${norm(base.where)} group by`);
    }
  });

  it("names are selected in ONE place of the repository: DEPLOYED_LIST_COLUMNS", () => {
    const source = readFileSync(new URL("../src/modules/reports/reports.repository.js", import.meta.url), "utf8");
    for (const column of ["first_name", "middle_name", "last_name", "suffix"]) expect(source.split(column)).toHaveLength(2);
    const block = source.slice(source.indexOf("const DEPLOYED_LIST_COLUMNS"), source.indexOf("/**", source.indexOf("const DEPLOYED_LIST_COLUMNS")));
    expect(block).toContain("p.first_name, p.middle_name, p.last_name, p.suffix");
    expect(source.match(/DEPLOYED_LIST_COLUMNS/g)).toHaveLength(3); // the header comment, the constant, its one use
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

// ---------------------------------------------------------------- decision 64: the Deployed list

describe("GET /api/admin/reports/deployed (decision 64)", () => {
  it("every row in the query's order, total = the number of rows; ONE read-only query, the Deployed base", async () => {
    const res = await call(`/api/admin/reports/deployed?${RANGE}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ rows: [PENA, FORMULA], total: 2 });
    expect(queries).toHaveLength(1);
    expect(queries[0].type).toBe(DEPLOYED_LIST);
    expect(queries[0].sql).toBe(norm(deployedListQuery(FILTERS).sql));
    expect(queries[0].params).toEqual(TYPE_SQL[REPORT_TYPE.HIRES].values);
  });

  it("type, group and columns do not change the list (the report's query string works as is)", async () => {
    await call(`/api/admin/reports/deployed?${RANGE}&type=endorsed&groupBy=month&columns=applications`);
    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toBe(norm(deployedListQuery(FILTERS).sql));
  });

  it.each([
    ["no filter", ""],
    ["a client and a job role", `companyId=${COMPANY}&jobRoleId=${ROLE}`],
    ["No job role and No city on profile", "jobRoleId=none&cityCode=none"],
    ["a city", `cityCode=${CITY}`],
  ])("%s: the list gets the Deployed count's exact parameters, and its total = the Deployed tile", async (_, filter) => {
    const query = `${RANGE}${filter ? `&${filter}` : ""}`;
    results = { hires: [{ jobRoleId: ROLE, jobRole: "Cashier", count: 1 }, { jobRoleId: null, jobRole: null, count: 1 }] };
    const report = await reportOf(`type=hires&${filter}`);
    const list = (await call(`/api/admin/reports/deployed?${query}`)).body.data;
    const countQuery = queries.find((q) => q.type === REPORT_TYPE.HIRES);
    const listQuery = queries.find((q) => q.type === DEPLOYED_LIST);
    expect(listQuery.params).toEqual(countQuery.params);
    expect(whereOf(listQuery.sql)).toBe(whereOf(countQuery.sql));
    expect(list.total).toBe(report.tiles.hired);
    expect(list.rows).toHaveLength(report.totals.hired);
  });

  it("All time (the web preset: from 2025-01-01 to today) is accepted and includes a deployment from an earlier month", async () => {
    const october = { applicantName: "Pedro Test Santos", jobTitle: "Bagger", client: "Kabayan Mart", deployedOn: "2026-10-14" };
    deployedRows = [PENA, october];
    const res = await call("/api/admin/reports/deployed?from=2025-01-01&to=2026-12-12");
    expect(res.status).toBe(200);
    expect(res.body.data.rows).toContainEqual(october);
    expect(res.body.data.total).toBe(2);
    expect(queries[0].params.slice(1, 3)).toEqual(["2025-01-01", "2026-12-12"]);
  });

  it("no cap on the span: a range of many years is accepted (the schema has no minimum date or maximum span)", async () => {
    expect((await call("/api/admin/reports/deployed?from=2000-01-01&to=2026-12-12")).status).toBe(200);
    expect((await call("/api/admin/reports?from=2000-01-01&to=2026-12-12")).status).toBe(200);
  });

  it("an empty list → rows [] and total 0", async () => {
    deployedRows = [];
    expect((await call(`/api/admin/reports/deployed?${RANGE}`)).body.data).toEqual({ rows: [], total: 0 });
  });

  it.each(["/deployed", "/deployed.csv"])("400 on a bad filter or range on %s; nothing read", async (path) => {
    for (const query of [`${RANGE}&companyId=not-a-uuid`, `${RANGE}&cityCode=Baliuag`, "from=2026-12-07&to=2026-12-06", "to=2026-12-06"]) {
      const res = await call(`/api/admin/reports${path}?${query}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(queries).toHaveLength(0);
  });
});

describe("GET /api/admin/reports/deployed.csv (decision 64)", () => {
  it("BOM, the four headers, every row with the day as 'Dec 5, 2026', quoted cells, formula guard, CRLF, file name, no-store", async () => {
    const res = await call(`/api/admin/reports/deployed.csv?${RANGE}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="vera-deployed-applicants-2026-12-01-to-2026-12-06.csv"');
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    expect(res.text).toBe(
      "﻿" +
        [
          '"Applicant","Job title","Client","Deployed on"',
          '"Juana Peña Dela Cruz","Cashier","Kabayan Mart","Dec 5, 2026"',
          '"\'=Test Applicant","Store Crew","Clay ""Go"" Inc.","Dec 2, 2026"',
        ].join("\r\n") +
        "\r\n",
    );
    expect(queries.map((q) => q.type)).toEqual([DEPLOYED_LIST]);
  });

  it("the file name shows the real From and To (All time: from 2025-01-01)", async () => {
    const res = await call("/api/admin/reports/deployed.csv?from=2025-01-01&to=2026-12-12");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="vera-deployed-applicants-2025-01-01-to-2026-12-12.csv"');
  });

  it("an empty list: the BOM and the header only", async () => {
    deployedRows = [];
    const res = await call(`/api/admin/reports/deployed.csv?${RANGE}`);
    expect(res.text).toBe('﻿"Applicant","Job title","Client","Deployed on"\r\n');
  });
});

describe("the report and its CSV return no applicant data for any type, Deployed included (only /deployed* has names)", () => {
  const combos = Object.values(REPORT_TYPE).flatMap((type) => Object.values(REPORT_GROUP).map((group) => [type, group]));

  it.each(combos)("%s by %s: the report and its CSV never run the list query and contain no name", async (type, group) => {
    const query = `${RANGE}&type=${type}&groupBy=${group}&columns=${Object.values(REPORT_COLUMN).join(",")}`;
    const report = await call(`/api/admin/reports?${query}`);
    const csv = await call(`/api/admin/reports/export.csv?${query}`);
    expect(report.status).toBe(200);
    expect(csv.status).toBe(200);
    expect(queries.some((q) => q.type === DEPLOYED_LIST)).toBe(false);
    for (const text of [JSON.stringify(report.body), csv.text]) {
      expect(text).not.toContain(PENA.applicantName);
      expect(text).not.toContain("Test Applicant");
      expect(text).not.toMatch(/applicantName|deployedOn/);
    }
  });

  it("the aggregate CSV of the Deployed report is unchanged: counts only, no list section", async () => {
    results = { hires: [{ jobRoleId: ROLE, jobRole: "Cashier", count: 2 }] };
    const res = await call(`/api/admin/reports/export.csv?${RANGE}&type=hires&columns=hired`);
    expect(res.text).toBe('﻿"Job role","Deployed"\r\n"Cashier","2"\r\n"Total","2"\r\n');
  });
});

// ---------------------------------------------------------------- roles

describe("roles (HR and admin; rule 4 is staff-only here)", () => {
  // Decision 64: the Deployed list and its CSV have the same roles as the report.
  const PATHS = ["", "/export.csv", "/deployed", "/deployed.csv"];

  it.each(["hr", "admin"])("%s → 200 on the report, the export, the Deployed list and its CSV", async (r) => {
    role = r;
    for (const path of PATHS) expect((await call(`/api/admin/reports${path}?${RANGE}`)).status).toBe(200);
  });

  it.each(["applicant", "client"])("%s → 403 on all four; nothing read", async (r) => {
    role = r;
    for (const path of PATHS) {
      const res = await call(`/api/admin/reports${path}?${RANGE}`);
      expect(res.status).toBe(403);
      expect(res.text).not.toContain(PENA.applicantName);
    }
    expect(queries).toHaveLength(0);
  });

  it("no token → 401 on all four; nothing read", async () => {
    for (const path of PATHS) expect((await request(app).get(`/api/admin/reports${path}?${RANGE}`)).status).toBe(401);
    expect(queries).toHaveLength(0);
  });
});
