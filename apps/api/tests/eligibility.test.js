// RANK-06 reapply rule (v2 decision 52; supersedes the fixed 1-year company block of BR-19 / decision 5). ONE SQL fragment
// (domain/eligibility.js → reapplyBlock) used by apply, the job list / counts / detail, pool matching (RANK-05) and the
// rematch scan (RANK-04); its JS mirror (blocksReapply, reapplyOpensOn) proves the rule on dates and gives HR the date.
import { readFileSync } from "node:fs";
import path from "node:path";

import { APPLICATION_OUTCOME, APPLICATION_STATUS, DEFAULT_REAPPLY_RULE, REAPPLY_SCOPE_STATUSES } from "@vera/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));

const { pool } = await import("../src/db/pool.js");
const { blocksReapply, FAILED_STATUSES, notReapplyBlocked, reapplyBlock, reapplyOpensOn, REAPPLY_SCOPES_PARAM, shiftMonths } =
  await import("../src/domain/eligibility.js");
const { consumeReapplyException, isReapplyBlocked } = await import("../src/modules/applications/applications.repository.js");
const { listRematchVacancies } = await import("../src/modules/rematch/rematch.repository.js");
const { listPoolCandidates } = await import("../src/modules/invitations/invitations.repository.js");
const { findOpenVacancy, listJobFacets, listOpenVacancies } = await import("../src/modules/public-vacancies/public-vacancies.repository.js");

const flat = (sql) => sql.replace(/\s+/g, " ").trim();
const USER = "11111111-1111-4111-8111-111111111111";
const V1_WINDOW = "fa.status_changed_at > now() - make_interval(years => 1)"; // the old rule's text (decision 5)
const FRAGMENT = flat(reapplyBlock("$5", "$6"));

let queries;
beforeEach(() => {
  vi.clearAllMocks();
  queries = [];
  pool.query.mockImplementation(async (sql, params) => {
    queries.push({ sql: flat(sql), params });
    // the totals (count(*)::int as total) and, decision 47, the filter-count totals (as "total")
    return { rows: /count\(\*\)::int as "?total/.test(sql) ? [{ total: 0, anyLocation: 0 }] : [] };
  });
});

describe("RANK-06 SQL fragment", () => {
  it("reads the vacancy's rule columns and the scopes map; compares only job_vacancy.company_id", () => {
    expect(FRAGMENT.startsWith("exists (")).toBe(true);
    expect(FRAGMENT).toContain("where fp.user_account_id = $5");
    expect(FRAGMENT).toContain("and fv.company_id = v.company_id");
    expect(FRAGMENT).toContain("and fa.status::text = any(array(select jsonb_array_elements_text($6::jsonb -> v.reapply_applies_to::text)))");
    expect(FRAGMENT).toContain(
      "and (case v.reapply_counts_from when 'application_date' then fa.applied_at else fa.status_changed_at end) > now() - (case v.reapply_wait_unit when 'month' then make_interval(months => v.reapply_wait_value) else make_interval(years => v.reapply_wait_value) end)",
    );
    expect(FRAGMENT).toContain(
      "and not (v.reapply_allow_early and exists ( select 1 from public.reapply_exception re where re.applicant_id = fp.applicant_id and re.company_id = v.company_id and re.used_at is null))",
    );
    expect(FRAGMENT).not.toMatch(/public\.company\b|company_name/);
    expect(notReapplyBlocked("$3", "$4")).toBe(`not ${reapplyBlock("$3", "$4")}`);
  });

  it("the scopes parameter is the shared map: any_failed = the v1 failed list; all_previous = every finished status", () => {
    expect(JSON.parse(REAPPLY_SCOPES_PARAM)).toEqual(REAPPLY_SCOPE_STATUSES);
    expect(REAPPLY_SCOPE_STATUSES.any_failed).toEqual(["did_not_pass", "not_hired", "training_failed", "dropped"]);
    expect(REAPPLY_SCOPE_STATUSES.any_failed).toEqual(FAILED_STATUSES);
    expect(REAPPLY_SCOPE_STATUSES.not_hired_or_training_failed).toEqual(["not_hired", "training_failed"]);
    expect(REAPPLY_SCOPE_STATUSES.not_hired).toEqual(["not_hired"]);
    expect(REAPPLY_SCOPE_STATUSES.all_previous).toEqual([...APPLICATION_OUTCOME.FAILED, ...APPLICATION_OUTCOME.NEUTRAL]);
    for (const ongoing of [...APPLICATION_OUTCOME.ONGOING, APPLICATION_STATUS.HIRED]) {
      expect(REAPPLY_SCOPE_STATUSES.all_previous).not.toContain(ongoing); // BR-17 already blocks those
    }
  });

  it("v1 proof (text): with the migration's column defaults the time test IS the old 1-year condition", () => {
    const migration = readFileSync(
      path.join(import.meta.dirname, "../../../supabase/migrations/20261206009000_v2_reapply_rules.sql"),
      "utf8",
    ).replace(/\s+/g, " ");
    const defaults = {
      "v.reapply_wait_value": migration.match(/reapply_wait_value smallint not null default (\d+)/)[1],
      "v.reapply_wait_unit": migration.match(/reapply_wait_unit public\.reapply_wait_unit not null default '(\w+)'/)[1],
      "v.reapply_applies_to": migration.match(/reapply_applies_to public\.reapply_scope not null default '(\w+)'/)[1],
      "v.reapply_counts_from": migration.match(/reapply_counts_from public\.reapply_counts_from not null default '(\w+)'/)[1],
      "v.reapply_allow_early": migration.match(/reapply_allow_early boolean not null default (\w+)/)[1],
    };
    expect(defaults).toEqual({
      "v.reapply_wait_value": "1",
      "v.reapply_wait_unit": "year",
      "v.reapply_applies_to": "any_failed",
      "v.reapply_counts_from": "result_date",
      "v.reapply_allow_early": "false",
    });
    // evaluate "(case <column> when 'x' then A else B end)" for the default value
    let sql = FRAGMENT.replace(/\(case (v\.\w+) when '(\w+)' then (.+?) else (.+?) end\)/g, (_, column, when, then, other) =>
      defaults[column] === when ? then : other,
    );
    sql = sql.replace("v.reapply_wait_value", defaults["v.reapply_wait_value"]);
    expect(sql).toContain(`and ${V1_WINDOW} and`);
    expect(defaults["v.reapply_allow_early"]).toBe("false"); // "not (false and …)" = true: no exception applies
    expect(DEFAULT_REAPPLY_RULE).toEqual({ waitValue: 1, waitUnit: "year", appliesTo: "any_failed", countsFrom: "result_date", allowEarly: false });
    expect(migration).toContain(
      `'{"waitValue":1,"waitUnit":"year","appliesTo":"any_failed","countsFrom":"result_date","allowEarly":false}'`,
    );
  });
});

// ---------------------------------------------------------------- the rule on dates (JS mirror of the SQL)

const NOW = new Date("2027-06-15T08:00:00.000Z");
const rule = (over = {}) => ({ ...DEFAULT_REAPPLY_RULE, ...over });
const app = (status, { changed, applied } = {}) => ({
  status,
  statusChangedAt: changed ?? "2020-01-01T00:00:00.000Z",
  appliedAt: applied ?? "2020-01-01T00:00:00.000Z",
});
const OUTSIDE = { // a finished status that is NOT in each scope (or null: every finished status is in it)
  any_failed: APPLICATION_STATUS.NOT_SELECTED,
  not_hired_or_training_failed: APPLICATION_STATUS.DID_NOT_PASS,
  not_hired: APPLICATION_STATUS.TRAINING_FAILED,
  all_previous: null,
};

describe("RANK-06 on dates: every scope × unit × counts from", () => {
  const combos = [];
  for (const appliesTo of Object.keys(REAPPLY_SCOPE_STATUSES)) {
    for (const [waitValue, waitUnit, months] of [[6, "month", 6], [2, "year", 24]]) {
      for (const countsFrom of ["result_date", "application_date"]) combos.push({ appliesTo, waitValue, waitUnit, months, countsFrom });
    }
  }

  it.each(combos)("%o", ({ appliesTo, waitValue, waitUnit, months, countsFrom }) => {
    const r = rule({ appliesTo, waitValue, waitUnit, countsFrom });
    const edge = shiftMonths(NOW, -months); // from must be AFTER now − wait to block
    const justInside = new Date(edge.getTime() + 1000).toISOString();
    const at = (when) => (countsFrom === "result_date" ? { changed: when } : { applied: when });
    const other = (when) => (countsFrom === "result_date" ? { applied: when } : { changed: when });

    for (const status of REAPPLY_SCOPE_STATUSES[appliesTo]) {
      expect(blocksReapply(app(status, at(justInside)), r, NOW)).toBe(true); // 1 s inside the wait
      expect(blocksReapply(app(status, at(edge.toISOString())), r, NOW)).toBe(false); // exactly the wait: free
      // only the counted date matters: the other one inside the wait changes nothing
      expect(blocksReapply(app(status, { ...at(edge.toISOString()), ...other(NOW.toISOString()) }), r, NOW)).toBe(false);
    }
    if (OUTSIDE[appliesTo]) expect(blocksReapply(app(OUTSIDE[appliesTo], at(justInside)), r, NOW)).toBe(false);
    expect(blocksReapply(app(APPLICATION_STATUS.HIRED, at(justInside)), r, NOW)).toBe(false); // never a reapply case
  });
});

describe("RANK-06 boundaries and the HR date", () => {
  it("months are clamped at month end like Postgres (Mar 31 − 1 month, leap years)", () => {
    expect(shiftMonths("2027-03-31T10:00:00Z", -1).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(shiftMonths("2028-03-31T10:00:00Z", -1).toISOString()).toBe("2028-02-29T10:00:00.000Z");
    expect(shiftMonths("2028-02-29T10:00:00Z", 12).toISOString()).toBe("2029-02-28T10:00:00.000Z");
    expect(shiftMonths("2027-01-31T00:00:00Z", 13).toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(shiftMonths("2027-12-15T00:00:00Z", 1).toISOString()).toBe("2028-01-15T00:00:00.000Z");
  });

  it("1 month from Mar 31: a result on Feb 28 + 1 s still blocks; Feb 28 itself is free (now = Mar 31)", () => {
    const now = new Date("2027-03-31T08:00:00Z");
    const r = rule({ waitValue: 1, waitUnit: "month" });
    expect(blocksReapply(app("not_hired", { changed: "2027-02-28T08:00:01Z" }), r, now)).toBe(true);
    expect(blocksReapply(app("not_hired", { changed: "2027-02-28T08:00:00Z" }), r, now)).toBe(false);
  });

  it("reapplyOpensOn: the latest from + wait among the blocking applications, else null", () => {
    const r = rule(); // 1 year from the result, any failed
    const apps = [
      app("not_hired", { changed: "2027-01-10T00:00:00Z" }),
      app("dropped", { changed: "2026-09-01T00:00:00Z" }),
      app("not_selected", { changed: "2027-05-01T00:00:00Z" }), // neutral: never counts for any_failed
      app("did_not_pass", { changed: "2025-01-01T00:00:00Z" }), // already over
    ];
    expect(reapplyOpensOn(apps, r, NOW).toISOString()).toBe("2028-01-10T00:00:00.000Z");
    expect(reapplyOpensOn([apps[2], apps[3]], r, NOW)).toBeNull();
    expect(reapplyOpensOn([app("not_hired", { applied: "2027-05-01T00:00:00Z", changed: "2026-01-01T00:00:00Z" })], rule({ countsFrom: "application_date", waitValue: 3, waitUnit: "month" }), NOW).toISOString()).toBe("2027-08-01T00:00:00.000Z");
  });

  it("v1 proof (dates): the default rule answers exactly like v1 over every status × date around the boundary", () => {
    const v1 = (a, now) => FAILED_STATUSES.includes(a.status) && new Date(a.statusChangedAt) > shiftMonths(now, -12);
    const offsets = [-800, -400, -366, -365, -364, -1, 0, 1, 30].map((days) => days * 24 * 3600 * 1000);
    let compared = 0;
    for (const status of Object.values(APPLICATION_STATUS)) {
      for (const offset of [...offsets, -365 * 24 * 3600 * 1000 + 1000, -365 * 24 * 3600 * 1000 - 1000]) {
        const changed = new Date(NOW.getTime() + offset).toISOString();
        const a = app(status, { changed, applied: "2019-01-01T00:00:00Z" });
        expect(blocksReapply(a, DEFAULT_REAPPLY_RULE, NOW)).toBe(v1(a, NOW));
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(200);
  });
});

describe("every caller uses the same fragment and the scopes parameter", () => {
  const BLOCK = "fa.status::text = any(array(select jsonb_array_elements_text(";

  it("apply eligibility (pre-check and under-lock re-check, invitation and rematch accepts): isReapplyBlocked", async () => {
    await isReapplyBlocked("v-1", USER);
    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toContain(flat(reapplyBlock("$2", "$3")));
    expect(queries[0].params).toEqual(["v-1", USER, REAPPLY_SCOPES_PARAM]);
  });

  it("rematch scan (RANK-04): listRematchVacancies", async () => {
    await listRematchVacancies({ applicantId: "a-1", userId: USER, talentPoolId: "tp-1" });
    expect(queries[0].sql).toContain(`and not ${flat(reapplyBlock("$2", "$3"))}`);
    expect(queries[0].params[2]).toBe(REAPPLY_SCOPES_PARAM);
    expect(queries[0].sql).not.toMatch(/min_years/); // decision 11
  });

  it("pool matching (RANK-05): listPoolCandidates", async () => {
    await listPoolCandidates("v-1");
    expect(queries[0].sql).toContain(`and not ${flat(reapplyBlock("p.user_account_id", "$4"))}`);
    expect(queries[0].params[3]).toBe(REAPPLY_SCOPES_PARAM);
  });

  it("applicant job list and count, the filter counts (decision 47), and job detail", async () => {
    await listOpenVacancies({ search: "", page: 1, pageSize: 20, openStatus: "open", userId: USER });
    await listJobFacets({ openStatus: "open", userId: USER, provinceCode: "0301400000" });
    await findOpenVacancy("v-1", "open", USER);
    expect(queries).toHaveLength(8); // list, count, 5 count queries, detail
    for (const { sql, params } of queries) {
      expect(sql).toContain(`not exists ( select 1 from public.application fa`);
      expect(sql).toContain(BLOCK);
      expect(params).toContain(REAPPLY_SCOPES_PARAM);
      expect(params).not.toContainEqual(FAILED_STATUSES);
    }
  });

  it("the early reapply is consumed by the application: one update, the unused one at that client", async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [] }) };
    await consumeReapplyException(client, { applicantId: "a-1", vacancyId: "v-1", applicationId: "app-1" });
    const [[sql, params]] = client.query.mock.calls;
    expect(flat(sql)).toBe(
      "update public.reapply_exception set used_at = now(), used_application_id = $3::uuid where applicant_id = $1::uuid and used_at is null and company_id = (select company_id from public.job_vacancy where job_vacancy_id = $2::uuid)",
    );
    expect(params).toEqual(["a-1", "v-1", "app-1"]);
  });
});
