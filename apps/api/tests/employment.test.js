// Decision 45 (p4): Employment history — GET / PUT /api/applicant/employment, the zod rules (owner: a reason is required
// for previous jobs; a current job is "Still employed here"), gap notes, the declaration row, roles, and the shared
// total-experience / gap math.
import {
  CONSENT_KIND,
  DECLARATION,
  employmentSummary,
  formatExperience,
  formatYearMonth,
  jobMonths,
  LEAVING_REASONS,
  REASON_FOR_LEAVING,
  REASON_FOR_LEAVING_LABELS,
} from "@vera/shared";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { account, isVersionStatement, USER_ID, versionQueries } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");
const { insertWorkHistoryFromResume, reasonsComplete } = await import("../src/modules/employment/employment.service.js");

const APPLICANT_ID = "22222222-2222-2222-2222-222222222222";
const JOB_1 = "33333333-3333-4333-8333-333333333331";
const JOB_2 = "33333333-3333-4333-8333-333333333332";

const SAVED = [
  { employmentId: JOB_1, jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2022-03", endMonth: null,
    reasonForLeaving: "still_employed", reasonDetail: null, duties: "Processed payments", source: "resume" },
  { employmentId: JOB_2, jobTitle: "Sales Clerk", employer: "Puregold", startMonth: "2020-01", endMonth: "2021-12",
    reasonForLeaving: null, reasonDetail: null, duties: null, source: "resume" },
];

let state;
function routeQueries(sql) {
  if (sql.includes("from public.pool_invitation pi")) return { rows: state.pendingOffer ? [{ "?column?": 1 }] : [] };
  if (sql.includes("from public.user_account")) return { rows: state.account ? [state.account] : [] };
  const version = versionQueries({ applicantId: state.applicantId, snapshot: state.snapshot })(sql); // decision 44: every save is a data version
  if (version) return version;
  if (sql.includes("from public.employment_history")) return { rows: state.jobs };
  if (sql.includes("from public.employment_gap_note")) return { rows: state.notes };
  if (sql.includes("from public.applicant")) return { rows: state.applicantId ? [{ applicantId: state.applicantId }] : [] };
  return { rows: [] };
}

const get = () => request(app).get("/api/applicant/employment").set("Authorization", "Bearer token");
const put = (body) => request(app).put("/api/applicant/employment").set("Authorization", "Bearer token").send(body);
const job = (overrides = {}) => ({
  jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2022-03", endMonth: null, reasonForLeaving: null,
  reasonDetail: "", duties: "", ...overrides,
});
// the employment statements in order (decision 44's version statements are checked in dataVersions.test.js)
const txSql = () =>
  txClient.query.mock.calls
    .filter(([sql]) => !isVersionStatement(sql))
    .map(([sql, params]) => [sql.replace(/\s+/g, " ").trim(), params]);

beforeEach(() => {
  vi.clearAllMocks();
  // this month is Dec 2026 (Manila)
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T04:00:00Z"));
  state = { account: account(), applicantId: APPLICANT_ID, jobs: SAVED, notes: [] };
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => routeQueries(sql));
  txClient.query.mockImplementation(async (sql) => {
    if (sql.includes("from public.pool_invitation pi")) return { rows: state.pendingOffer ? [{ "?column?": 1 }] : [] };
    const version = versionQueries({ applicantId: state.applicantId, snapshot: state.snapshot })(sql);
    if (version) return version;
    return sql.includes("for update") ? { rows: state.jobs.map(({ employmentId }) => ({ employmentId })) } : { rows: [] };
  });
});
afterEach(() => vi.useRealTimers());

describe("shared: the A11 list and the total experience / gap math", () => {
  it("A11 reasons in order; previous jobs use all but 'Still employed here'", () => {
    expect(Object.values(REASON_FOR_LEAVING)).toEqual([
      "still_employed", "end_of_contract", "better_opportunity", "resigned_personal", "relocation", "health",
      "company_closed", "other",
    ]);
    expect(REASON_FOR_LEAVING_LABELS.company_closed).toBe("Company closed / laid off");
    expect(LEAVING_REASONS).toHaveLength(7);
    expect(LEAVING_REASONS).not.toContain("still_employed");
  });

  it("months are inclusive; a current job runs to this month", () => {
    expect(jobMonths({ startMonth: "2022-03", endMonth: "2022-06" }, "2026-12")).toBe(4);
    expect(jobMonths({ startMonth: "2026-01", endMonth: null }, "2026-12")).toBe(12);
    expect(jobMonths({ startMonth: "2022-06", endMonth: "2022-03" }, "2026-12")).toBe(0);
  });

  it("overlapping and back-to-back jobs count once; gaps of 2+ months between jobs only", () => {
    const summary = employmentSummary(
      [
        { startMonth: "2015-01", endMonth: "2015-12" }, // gap Jan–Feb 2016 (2 months) → listed
        { startMonth: "2016-03", endMonth: "2016-12" },
        { startMonth: "2017-02", endMonth: "2017-06" }, // gap Jan 2017 (1 month) → not listed
        { startMonth: "2017-07", endMonth: "2017-09" }, // back to back: no gap
        { startMonth: "2017-08", endMonth: "2018-02" }, // overlaps: counted once
      ],
      "2026-12",
    );
    expect(summary).toEqual({
      totalMonths: 12 + 10 + 13, // 2015, Mar–Dec 2016, Feb 2017–Feb 2018
      jobCount: 5,
      gaps: [{ start: "2016-01", end: "2016-02", months: 2 }],
    });
  });

  it("the time after the last job is not a gap; reversed months are left out", () => {
    expect(employmentSummary([{ startMonth: "2020-01", endMonth: "2020-06" }], "2026-12").gaps).toEqual([]);
    expect(employmentSummary([{ startMonth: "2020-06", endMonth: "2020-01" }], "2026-12")).toEqual({ totalMonths: 0, jobCount: 1, gaps: [] });
  });

  it("formats", () => {
    expect([81, 12, 24, 4, 1, 13, 0].map(formatExperience)).toEqual(["6 yrs 9 mos", "1 yr", "2 yrs", "4 mos", "1 mo", "1 yr 1 mo", "0 mos"]);
    expect(formatYearMonth("2022-03")).toBe("Mar 2022");
  });

  it("reasonsComplete: null without jobs; a current job needs none", () => {
    expect(reasonsComplete([])).toBeNull();
    expect(reasonsComplete(SAVED)).toBe(false);
    expect(reasonsComplete([SAVED[0], { ...SAVED[1], reasonForLeaving: "end_of_contract" }])).toBe(true);
  });
});

describe("GET /api/applicant/employment", () => {
  it("returns the jobs, the gap notes and the summary (total, jobs listed, gaps with their note)", async () => {
    state.jobs = [SAVED[0], { ...SAVED[1], endMonth: "2021-10" }]; // a gap Nov 2021 – Feb 2022
    state.notes = [{ gapStart: "2021-11", gapEnd: "2022-02", note: "Took care of family" }];
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      jobs: state.jobs,
      gapNotes: state.notes,
      summary: {
        totalMonths: 58 + 22, // Mar 2022 – Dec 2026, Jan 2020 – Oct 2021
        jobCount: 2,
        gaps: [{ start: "2021-11", end: "2022-02", months: 4, note: "Took care of family" }],
      },
    });
  });

  it("404 without a profile", async () => {
    state.applicantId = null;
    const res = await get();
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Your profile is not set up yet.");
  });

  it("roles: HR gets 403, no token 401", async () => {
    state.account = account({ role: "hr" });
    expect((await get()).status).toBe(403);
    expect((await request(app).get("/api/applicant/employment")).status).toBe(401);
  });
});

describe("PUT /api/applicant/employment", () => {
  const body = (jobs, gapNotes = []) => ({ jobs, gapNotes, declarationAccepted: true });

  it("one transaction: removed jobs deleted, kept jobs updated (source kept), new jobs inserted as applicant, order saved, declaration stored", async () => {
    const res = await put(
      body([
        job({ jobTitle: "Barista", employer: "Kape Co.", startMonth: "2026-06", endMonth: null }), // new, first
        { ...job({ employmentId: JOB_1, endMonth: "2026-05", reasonForLeaving: "better_opportunity", reasonDetail: "Higher pay" }) },
        // JOB_2 is left out → deleted
      ]),
    );
    expect(res.status).toBe(200);
    expect(withTransaction).toHaveBeenCalledOnce();
    expect(withTransaction.mock.calls[0][0]).toBe(USER_ID);

    const sql = txSql();
    const [lock, del, insert, update, gapDelete, consent] = sql;
    expect(lock[0]).toMatch(/for update$/);
    expect(del[0]).toMatch(/^delete from public.employment_history .* not \(employment_id = any\(\$2::uuid\[\]\)\)/);
    expect(del[1]).toEqual([APPLICANT_ID, [JOB_1]]);

    expect(insert[0]).toMatch(/^insert into public.employment_history/);
    expect(insert[1]).toEqual([APPLICANT_ID, "Barista", "Kape Co.", "2026-06-01", null, "still_employed", null, null, "applicant", 0]);

    expect(update[0]).toMatch(/^update public.employment_history set job_title/);
    expect(update[0]).not.toMatch(/source/); // a resume row keeps its badge
    expect(update[1]).toEqual([JOB_1, APPLICANT_ID, "Cashier", "Kabayan Mart", "2022-03-01", "2026-05-01", "better_opportunity", "Higher pay", null, 1]);

    expect(gapDelete[0]).toMatch(/^delete from public.employment_gap_note/);
    expect(consent[0]).toMatch(/^insert into public.consent_record/);
    expect(consent[1].slice(0, 6)).toEqual([USER_ID, CONSENT_KIND.PROFILE_DECLARATION, true, DECLARATION.version, DECLARATION.hash, "profile"]);
    expect(sql).toHaveLength(6);
  });

  it("a current job is always 'Still employed here', whatever was sent", async () => {
    await put(body([job({ reasonForLeaving: "health" })]));
    const insert = txSql().find(([s]) => s.startsWith("insert into public.employment_history"));
    expect(insert[1][5]).toBe("still_employed");
  });

  it("an empty list deletes every job (a first-time applicant)", async () => {
    const res = await put(body([]));
    expect(res.status).toBe(200);
    expect(txSql()[1][1]).toEqual([APPLICANT_ID, []]);
  });

  it.each([
    ["a previous job without a reason", job({ endMonth: "2023-01" }), "jobs.0.reasonForLeaving", "Choose why you left this job"],
    ["'Still employed here' on a previous job", job({ endMonth: "2023-01", reasonForLeaving: "still_employed" }), "jobs.0.reasonForLeaving", "Choose why you left this job"],
    ["an unknown reason", job({ endMonth: "2023-01", reasonForLeaving: "fired" }), "jobs.0.reasonForLeaving", "Choose why you left this job"],
    ["a start month in the future", job({ startMonth: "2027-01" }), "jobs.0.startMonth", "The month cannot be in the future"],
    ["an end month in the future", job({ endMonth: "2027-01", reasonForLeaving: "other" }), "jobs.0.endMonth", "The month cannot be in the future"],
    ["an end before the start", job({ endMonth: "2021-01", reasonForLeaving: "other" }), "jobs.0.endMonth", "The end month must be on or after the start month"],
    ["a malformed month", job({ startMonth: "2022-13" }), "jobs.0.startMonth", "Enter the start month"],
    ["no employer", job({ employer: "  " }), "jobs.0.employer", "Enter the employer"],
    ["no job title", job({ jobTitle: "" }), "jobs.0.jobTitle", "Enter the job title"],
    ["a detail over 500", job({ endMonth: "2023-01", reasonForLeaving: "other", reasonDetail: "x".repeat(501) }), "jobs.0.reasonDetail", "Use at most 500 characters"],
  ])("400 for %s", async (_label, badJob, path, message) => {
    const res = await put(body([badJob]));
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path, message });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("400 for a 31st job and for a job listed twice", async () => {
    const many = Array.from({ length: 31 }, () => job());
    expect((await put(body(many))).status).toBe(400);
    const twice = await put(body([job({ employmentId: JOB_1 }), job({ employmentId: JOB_1 })]));
    expect(twice.status).toBe(400);
    expect(twice.body.error.message).toBe("A job is listed twice.");
  });

  it("404 for a job id that is not the applicant's (nothing written)", async () => {
    const res = await put(body([job({ employmentId: "44444444-4444-4444-8444-444444444444" })]));
    expect(res.status).toBe(404);
    expect(txSql().filter(([s]) => !s.endsWith("for update"))).toEqual([]);
  });

  it("400 without the declaration", async () => {
    const { declarationAccepted: _d, ...noDeclaration } = body([job()]);
    const res = await put(noDeclaration);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path: "declarationAccepted", message: "Confirm the declaration first." });
  });

  describe("gap notes", () => {
    const jobsWithGap = [
      job({ employmentId: JOB_1 }), // Mar 2022 – now
      job({ employmentId: JOB_2, jobTitle: "Sales Clerk", startMonth: "2020-01", endMonth: "2021-10", reasonForLeaving: "end_of_contract" }),
    ]; // gap Nov 2021 – Feb 2022

    it("a note for a real gap is stored; an empty note is dropped", async () => {
      const res = await put(
        body(jobsWithGap, [
          { gapStart: "2021-11", gapEnd: "2022-02", note: " Took care of family " },
          { gapStart: "2021-11", gapEnd: "2022-02", note: "   " },
        ]),
      );
      expect(res.status).toBe(200);
      const inserts = txSql().filter(([s]) => s.startsWith("insert into public.employment_gap_note"));
      expect(inserts.map(([, params]) => params)).toEqual([[APPLICANT_ID, "2021-11-01", "2022-02-01", "Took care of family"]]);
    });

    it("422 for a note whose gap is not in the submitted jobs (nothing written)", async () => {
      const res = await put(body(jobsWithGap, [{ gapStart: "2021-12", gapEnd: "2022-02", note: "Studied" }]));
      expect(res.status).toBe(422);
      expect(res.body.error.message).toMatch(/This gap is no longer in your history/);
      expect(withTransaction).not.toHaveBeenCalled();
    });

    it("400 for a note over 500 characters", async () => {
      const res = await put(body(jobsWithGap, [{ gapStart: "2021-11", gapEnd: "2022-02", note: "x".repeat(501) }]));
      expect(res.status).toBe(400);
    });
  });

  it("roles: HR gets 403", async () => {
    state.account = account({ role: "hr" });
    expect((await put(body([job()]))).status).toBe(403);
  });
});

describe("decision 44: an employment save is a data version", () => {
  it("an edit version, last in the transaction after the declaration", async () => {
    const res = await request(app)
      .put("/api/applicant/employment")
      .set("Authorization", "Bearer token")
      .send({ jobs: [{ employmentId: JOB_1, jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2022-03", endMonth: null }], gapNotes: [], declarationAccepted: true });
    expect(res.status).toBe(200);
    const all = txClient.query.mock.calls.map(([sql, params]) => [sql.replace(/\s+/g, " ").trim(), params]);
    const consent = all.findIndex(([s]) => s.startsWith("insert into public.consent_record"));
    const version = all.findIndex(([s]) => s.startsWith("insert into public.applicant_data_version"));
    expect(version).toBeGreaterThan(consent);
    expect(all[version][1][2]).toBe("edit");
  });
});

describe("audit M2(a): a pending job offer or invitation", () => {
  const PENDING = "You have a pending job offer or invitation. Answer it first, then update your skills or work history.";
  const send = (jobs) => put({ jobs, gapNotes: [], declarationAccepted: true });
  const saved = SAVED.map(({ jobTitle, employer, startMonth, endMonth, duties }) => ({ jobTitle, employer, startMonth, endMonth, duties }));

  beforeEach(() => {
    state.pendingOffer = true;
    // the current version already holds the saved jobs, so only a content change moves the matching input
    state.snapshot = {
      profile: {}, skills: null, employment: saved, gapNotes: [], resume: { resumeId: "r1", fileName: "resume.pdf" },
      matchBasis: { skills: "resume", experience: "resume" },
    };
  });

  it("job content changed (a new job) → 409, nothing written", async () => {
    const res = await send([job({ jobTitle: "Barista", employer: "Kape Co.", startMonth: "2026-06" })]);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(PENDING);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("only reasons for leaving and their detail changed → saved (200)", async () => {
    const res = await send([
      { ...job({ employmentId: JOB_1, duties: "Processed payments" }) },
      { ...job({ employmentId: JOB_2, jobTitle: "Sales Clerk", employer: "Puregold", startMonth: "2020-01", endMonth: "2021-12" }), reasonForLeaving: "end_of_contract", reasonDetail: "Seasonal" },
    ]);
    expect(res.status).toBe(200);
    expect(withTransaction).toHaveBeenCalledOnce();
  });
});

describe("Setup pre-fill (insertWorkHistoryFromResume)", () => {
  it("resume rows: source resume, current job 'Still employed here', previous jobs without a reason; bad entries skipped", async () => {
    const client = { query: vi.fn(async () => ({ rows: [] })) };
    const count = await insertWorkHistoryFromResume(
      client,
      APPLICANT_ID,
      [
        { title: "Barista", employer: "Kape Co.", start: "2024-03", end: null, duties: "Made drinks" },
        { title: "Cashier", employer: "", start: "2020-01", end: "2023-12", duties: "" },
        { title: "Future", employer: "X", start: "2027-01", end: null, duties: "" }, // after this month
        { title: "Reversed", employer: "X", start: "2020-05", end: "2020-01", duties: "" },
        { title: "Bad", employer: "X", start: "March 2020", end: null, duties: "" },
      ],
      "2026-12",
    );
    expect(count).toBe(2);
    expect(client.query.mock.calls.map(([, params]) => params)).toEqual([
      [APPLICANT_ID, "Barista", "Kape Co.", "2024-03-01", null, "still_employed", null, "Made drinks", "resume", 0],
      [APPLICANT_ID, "Cashier", "", "2020-01-01", "2023-12-01", null, null, null, "resume", 1],
    ]);
  });

  it("no workHistory (an extraction from before decision 45) inserts nothing", async () => {
    const client = { query: vi.fn() };
    expect(await insertWorkHistoryFromResume(client, APPLICANT_ID, undefined, "2026-12")).toBe(0);
    expect(client.query).not.toHaveBeenCalled();
  });
});

describe("migration 20261206010000_v2_employment_history.sql", () => {
  it("creates the two tables with the A11 check, RLS on and no policies", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync(new URL("../../../supabase/migrations/20261206010000_v2_employment_history.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/create table if not exists public\.employment_history/);
    expect(sql).toMatch(/create table if not exists public\.employment_gap_note/);
    for (const reason of Object.values(REASON_FOR_LEAVING)) expect(sql).toContain(`'${reason}'`);
    expect(sql.match(/enable row level security/g)).toHaveLength(2);
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).toMatch(/employment_history_still_employed_check/);
  });
});
