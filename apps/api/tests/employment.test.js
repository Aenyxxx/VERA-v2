// Decision 45 (p4): Employment history — GET / PUT /api/applicant/employment, the zod rules (owner: a reason is required
// for previous jobs; a current job is "Still employed here"), gap notes, the declaration row, roles, and the shared
// total-experience / gap math. Decision 66: the PUT keeps the saved job content (409 otherwise) and writes only the
// reasons; the resume's jobs (jobsFromResume), carried reasons and the reviewed jobs written at confirm / replace.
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
vi.mock("../src/lib/svcClient.js", () => ({ matchResume: vi.fn(), extractResume: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { matchResume } = await import("../src/lib/svcClient.js");
const { app } = await import("../src/app.js");
const { carryReasons, fromItem90, jobsFromResume, reasonsComplete, reviewedJobs, writeReviewedJobs, WORK_HISTORY_LOCKED } =
  await import("../src/modules/employment/employment.service.js");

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
/** A saved job as My Profile sends it back (decision 66: its content unchanged), with the given overrides. */
const keep = ({ source: _source, ...saved }, overrides = {}) => ({ ...saved, ...overrides });
// decision 66: the statements that change data (a refused save writes none)
const writes = () => txSql().filter(([s]) => /^(insert|update|delete)/.test(s));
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
    if (sql.includes('select employment_id as "employmentId", job_title')) return { rows: state.jobs }; // decision 66: listJobs under the lock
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

  it("decision 66: one transaction: only the saved jobs' reasons are updated (never the content, the order or the source), gap notes replaced, declaration stored", async () => {
    const res = await put(
      body([
        keep(SAVED[1], { reasonForLeaving: "better_opportunity", reasonDetail: "Higher pay" }), // sent in another order
        keep(SAVED[0]),
      ]),
    );
    expect(res.status).toBe(200);
    expect(withTransaction).toHaveBeenCalledOnce();
    expect(withTransaction.mock.calls[0][0]).toBe(USER_ID);

    const sql = txSql();
    const [lock, list, update2, update1, gapDelete, consent] = sql;
    expect(lock[0]).toMatch(/for update$/);
    expect(list[0]).toMatch(/^select employment_id as "employmentId", job_title .* from public.employment_history where applicant_id = \$1/);

    for (const update of [update2, update1]) {
      expect(update[0]).toBe(
        "update public.employment_history set reason_for_leaving = $3, reason_detail = $4 where employment_id = $1 and applicant_id = $2",
      );
      expect(update[0]).not.toMatch(/job_title|employer|start_month|end_month|duties|sort_order|source/);
    }
    expect(update2[1]).toEqual([JOB_2, APPLICANT_ID, "better_opportunity", "Higher pay"]);
    expect(update1[1]).toEqual([JOB_1, APPLICANT_ID, "still_employed", null]);

    expect(gapDelete[0]).toMatch(/^delete from public.employment_gap_note/);
    expect(consent[0]).toMatch(/^insert into public.consent_record/);
    expect(consent[1].slice(0, 6)).toEqual([USER_ID, CONSENT_KIND.PROFILE_DECLARATION, true, DECLARATION.version, DECLARATION.hash, "profile"]);
    expect(sql).toHaveLength(6);
    expect(writes().filter(([s]) => /employment_history/.test(s) && !s.startsWith("update"))).toEqual([]); // nothing inserted or deleted
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("a current job is always 'Still employed here', whatever was sent", async () => {
    await put(body([keep(SAVED[0], { reasonForLeaving: "health" }), keep(SAVED[1], { reasonForLeaving: "other" })]));
    const update = txSql().find(([s, params]) => s.startsWith("update public.employment_history") && params[0] === JOB_1);
    expect(update[1][2]).toBe("still_employed");
  });

  it("decision 66: an empty list is saved when no job is saved (a first-time applicant); with saved jobs it is a removal → 409", async () => {
    state.jobs = [];
    expect((await put(body([]))).status).toBe(200);
    expect(writes().filter(([s]) => /employment_history/.test(s))).toEqual([]);

    vi.clearAllMocks();
    state.jobs = SAVED;
    const res = await put(body([]));
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: "CONFLICT", message: WORK_HISTORY_LOCKED });
    expect(writes()).toEqual([]);
  });

  it("decision 66 (owner D2(a)): a saved job read without an employer (or title) still saves its reason", async () => {
    state.jobs = [SAVED[0], { ...SAVED[1], jobTitle: "", employer: "" }];
    const res = await put(body([keep(SAVED[0]), keep(state.jobs[1], { reasonForLeaving: "end_of_contract" })]));
    expect(res.status).toBe(200);
    const update = txSql().find(([s, params]) => s.startsWith("update public.employment_history") && params[0] === JOB_2);
    expect(update[1]).toEqual([JOB_2, APPLICANT_ID, "end_of_contract", null]);
  });

  it.each([
    ["a previous job without a reason", job({ endMonth: "2023-01" }), "jobs.0.reasonForLeaving", "Choose why you left this job"],
    ["'Still employed here' on a previous job", job({ endMonth: "2023-01", reasonForLeaving: "still_employed" }), "jobs.0.reasonForLeaving", "Choose why you left this job"],
    ["an unknown reason", job({ endMonth: "2023-01", reasonForLeaving: "fired" }), "jobs.0.reasonForLeaving", "Choose why you left this job"],
    ["a start month in the future", job({ startMonth: "2027-01" }), "jobs.0.startMonth", "The month cannot be in the future"],
    ["an end month in the future", job({ endMonth: "2027-01", reasonForLeaving: "other" }), "jobs.0.endMonth", "The month cannot be in the future"],
    ["an end before the start", job({ endMonth: "2021-01", reasonForLeaving: "other" }), "jobs.0.endMonth", "The end month must be on or after the start month"],
    ["a malformed month", job({ startMonth: "2022-13" }), "jobs.0.startMonth", "Enter the start month"],
    ["no employer field at all", (({ employer: _e, ...rest }) => rest)(job()), "jobs.0.employer", "Enter the employer"],
    ["a title over 100", job({ jobTitle: "x".repeat(101) }), "jobs.0.jobTitle", "Use at most 100 characters"],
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
    const savedWithGap = [SAVED[0], { ...SAVED[1], endMonth: "2021-10" }]; // Mar 2022 – now; Jan 2020 – Oct 2021
    const jobsWithGap = [keep(savedWithGap[0]), keep(savedWithGap[1], { reasonForLeaving: "end_of_contract" })]; // gap Nov 2021 – Feb 2022
    beforeEach(() => {
      state.jobs = savedWithGap;
    });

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

describe("decision 66: job content changes only at the review after an upload (PUT → 409)", () => {
  const withReason = keep(SAVED[1], { reasonForLeaving: "other" });
  const { employmentId: _id, ...withoutId } = withReason;

  it.each([
    ["the job title changed", [keep(SAVED[0], { jobTitle: "Head Cashier" }), withReason]],
    ["the employer changed", [keep(SAVED[0], { employer: "Kabayan Mart Plaridel" }), withReason]],
    ["the start month changed", [keep(SAVED[0], { startMonth: "2022-04" }), withReason]],
    ["the end month changed", [keep(SAVED[0]), { ...withReason, endMonth: "2021-11" }]],
    ["a current job ended", [keep(SAVED[0], { endMonth: "2026-11", reasonForLeaving: "other" }), withReason]],
    ["the duties changed", [keep(SAVED[0], { duties: "Processed payments and returns" }), withReason]],
    ["a job added", [keep(SAVED[0]), withReason, job({ jobTitle: "Barista", employer: "Kape Co.", startMonth: "2026-06" })]],
    ["a job removed", [keep(SAVED[0])]],
    ["a job removed and added again with the same content", [keep(SAVED[0]), withoutId]],
    ["the contents of two saved jobs swapped", [{ ...keep(SAVED[0]), employmentId: JOB_2 }, { ...withReason, employmentId: JOB_1 }]],
  ])("%s → 409 with the exact error, nothing written, no svc call", async (_label, jobs) => {
    const res = await put({ jobs, gapNotes: [], declarationAccepted: true });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { code: "CONFLICT", message: "Upload a new resume to change your work history." } });
    expect(writes()).toEqual([]);
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("the same jobs in another order → 200, and the order is not written (it is what matching reads the jobs in)", async () => {
    const res = await put({ jobs: [withReason, keep(SAVED[0])], gapNotes: [], declarationAccepted: true });
    expect(res.status).toBe(200);
    expect(writes().filter(([s]) => /sort_order/.test(s))).toEqual([]);
  });

  it("spaces around the content and an empty duties text count as the saved content (trimmed, empty = none)", async () => {
    const res = await put({
      jobs: [keep(SAVED[0], { jobTitle: " Cashier ", duties: " Processed payments " }), { ...withReason, duties: "" }],
      gapNotes: [],
      declarationAccepted: true,
    });
    expect(res.status).toBe(200);
  });
});

describe("decision 44: an employment save is a data version", () => {
  it("an edit version, last in the transaction after the declaration", async () => {
    const res = await request(app)
      .put("/api/applicant/employment")
      .set("Authorization", "Bearer token")
      .send({ jobs: [keep(SAVED[0]), keep(SAVED[1], { reasonForLeaving: "end_of_contract" })], gapNotes: [], declarationAccepted: true });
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

  it("decision 66: job content changed (a new job) → 409 'Upload a new resume…' (job content is never saved here), nothing written, no svc call", async () => {
    const res = await send([job({ jobTitle: "Barista", employer: "Kape Co.", startMonth: "2026-06" })]);
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: "CONFLICT", message: WORK_HISTORY_LOCKED });
    expect(res.body.error.message).not.toBe(PENDING);
    expect(writes()).toEqual([]);
    expect(matchResume).not.toHaveBeenCalled();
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

describe("decision 66: the resume's jobs (jobsFromResume), carried reasons and the reviewed jobs", () => {
  const WORK_HISTORY = [
    { title: "Barista", employer: "Kape Co.", start: "2024-03", end: null, duties: "Made drinks" },
    { title: "Cashier", employer: "", start: "2020-01", end: "2023-12", duties: "" },
    { title: "Future", employer: "X", start: "2027-01", end: null, duties: "" }, // after this month
    { title: "Reversed", employer: "X", start: "2020-05", end: "2020-01", duties: "" },
    { title: "Bad", employer: "X", start: "March 2020", end: null, duties: "" },
  ];
  const BARISTA = { jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks" };
  const CASHIER = { jobTitle: "Cashier", employer: "", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };
  const INSERT = /^insert into public\.employment_history/;

  it("jobsFromResume: current job 'Still employed here', previous jobs without a reason, empty duties = none; bad entries skipped", () => {
    expect(jobsFromResume(WORK_HISTORY, "2026-12")).toEqual([BARISTA, CASHIER]);
    expect(jobsFromResume(undefined, "2026-12")).toEqual([]); // an extraction from before decision 45
    const long = jobsFromResume([{ title: ` ${"t".repeat(120)} `, employer: "e".repeat(200), start: "2020-01", end: null, duties: "d".repeat(2100) }], "2026-12")[0];
    expect([long.jobTitle.length, long.employer.length, long.duties.length]).toEqual([100, 150, 2000]);
  });

  it("carryReasons: a previous job without a reason takes the saved job's reason (same title, employer, start month; trimmed, any case)", () => {
    const saved = [
      { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2021-12", reasonForLeaving: "end_of_contract", reasonDetail: "Seasonal" },
      { jobTitle: "Crew", employer: "ClayGo", startMonth: "2022-01", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null },
    ];
    const jobs = [
      { jobTitle: " cashier ", employer: "KABAYAN MART", startMonth: "2020-01", endMonth: "2021-06", reasonForLeaving: null, reasonDetail: null }, // end month differs: still the same job
      { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-02", endMonth: "2021-12", reasonForLeaving: null, reasonDetail: null }, // another start month
      { jobTitle: "Crew", employer: "ClayGo", startMonth: "2022-01", endMonth: "2024-01", reasonForLeaving: null, reasonDetail: null }, // "Still employed here" is never carried to a previous job
      { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2021-12", reasonForLeaving: "relocation", reasonDetail: "Moved" }, // its own reason wins
    ];
    expect(carryReasons(jobs, saved).map((j) => [j.reasonForLeaving, j.reasonDetail])).toEqual([
      ["end_of_contract", "Seasonal"],
      [null, null],
      [null, null],
      ["relocation", "Moved"],
    ]);
    expect(carryReasons(jobs, saved).map(({ reasonForLeaving: _r, reasonDetail: _d, ...content }) => content)).toEqual(
      jobs.map(({ reasonForLeaving: _r, reasonDetail: _d, ...content }) => content),
    ); // never the content
  });

  it("reviewedJobs: no jobs sent or the same content (any order, reasons added) = not edited; a changed, added or removed job = edited", () => {
    const fileJobs = jobsFromResume(WORK_HISTORY);
    expect(reviewedJobs({ workHistory: WORK_HISTORY })).toEqual({ fileJobs, reviewed: fileJobs, workHistoryEdited: false });
    const sameContent = [{ ...CASHIER, reasonForLeaving: "other", duties: null }, BARISTA];
    expect(reviewedJobs({ workHistory: WORK_HISTORY, jobs: sameContent }).workHistoryEdited).toBe(false);
    expect(reviewedJobs({ workHistory: WORK_HISTORY, jobs: [BARISTA, { ...CASHIER, employer: "Kabayan Mart" }] }).workHistoryEdited).toBe(true);
    expect(reviewedJobs({ workHistory: WORK_HISTORY, jobs: [BARISTA] }).workHistoryEdited).toBe(true);
    expect(reviewedJobs({ workHistory: WORK_HISTORY, jobs: [...fileJobs, BARISTA] }).workHistoryEdited).toBe(true);
    expect(reviewedJobs({ workHistory: [], jobs: [] }).workHistoryEdited).toBe(false);
  });

  it("writeReviewedJobs at confirm: the reviewed order (sort_order = index); a file job is 'resume', a changed one 'applicant'; nothing locked or deleted", async () => {
    const client = { query: vi.fn(async () => ({ rows: [] })) };
    const fileJobs = jobsFromResume(WORK_HISTORY, "2026-12");
    const reviewed = [{ ...CASHIER, employer: "Kabayan Mart", reasonForLeaving: "end_of_contract" }, BARISTA];
    expect(await writeReviewedJobs(client, APPLICANT_ID, { reviewed, fileJobs })).toBe(2);
    expect(client.query.mock.calls.map(([sql, params]) => [INSERT.test(sql.replace(/\s+/g, " ").trim()), params])).toEqual([
      [true, [APPLICANT_ID, "Cashier", "Kabayan Mart", "2020-01-01", "2023-12-01", "end_of_contract", null, null, "applicant", 0]],
      [true, [APPLICANT_ID, "Barista", "Kape Co.", "2024-03-01", null, "still_employed", null, "Made drinks", "resume", 1]],
    ]);
  });

  it("writeReviewedJobs at replace: locks the rows, deletes every saved job, inserts the reviewed list, keeps only the gap notes whose gap remains", async () => {
    const client = {
      query: vi.fn(async (sql) => {
        if (sql.includes("for update")) return { rows: [{ employmentId: JOB_1 }, { employmentId: JOB_2 }] };
        if (sql.includes("from public.employment_gap_note")) {
          return { rows: [{ gapStart: "2024-01", gapEnd: "2024-02", note: "Studied" }, { gapStart: "2019-01", gapEnd: "2019-06", note: "Gone gap" }] };
        }
        return { rows: [] };
      }),
    };
    const fileJobs = jobsFromResume(WORK_HISTORY, "2026-12"); // Cashier Jan 2020 – Dec 2023, Barista Mar 2024 – now: gap Jan – Feb 2024
    await writeReviewedJobs(client, APPLICANT_ID, { reviewed: fileJobs, fileJobs, replacing: true });
    const sql = client.query.mock.calls.map(([s, params]) => [s.replace(/\s+/g, " ").trim(), params]);
    expect(sql[0][0]).toMatch(/^select employment_id as "employmentId" from public.employment_history .* for update$/);
    expect(sql[1][0]).toMatch(/from public.employment_gap_note/);
    expect(sql[2]).toEqual([
      "delete from public.employment_history where applicant_id = $1 and not (employment_id = any($2::uuid[]))",
      [APPLICANT_ID, []],
    ]);
    expect(sql.slice(3, 5).map(([s, params]) => [INSERT.test(s), params.at(-2), params.at(-1)])).toEqual([
      [true, "resume", 0],
      [true, "resume", 1],
    ]);
    expect(sql[5][0]).toMatch(/^delete from public.employment_gap_note/);
    expect(sql.slice(6)).toEqual([
      ["insert into public.employment_gap_note (applicant_id, gap_start, gap_end, note) values ($1, $2::date, $3::date, $4)", [APPLICANT_ID, "2024-01-01", "2024-02-01", "Studied"]],
    ]);
  });

  it("no workHistory and no jobs sent: nothing inserted", async () => {
    const client = { query: vi.fn() };
    const { fileJobs, reviewed } = reviewedJobs({ workHistory: undefined });
    expect(await writeReviewedJobs(client, APPLICANT_ID, { reviewed, fileJobs })).toBe(0);
    expect(client.query).not.toHaveBeenCalled();
  });
});

describe("item 90: jobs from a 1.6.0 extraction (blank months, future months, filling a blank)", () => {
  const BLANK = { title: "Store Operations Intern", employer: "ClayGo", start: "", end: "", duties: "486 hours" };
  const NO_EMPLOYER = { title: "Cashier", employer: "", start: "2020-01", end: "2023-12", duties: "" };
  const FUTURE = { title: "Bagger", employer: "SM", start: "2045-01", end: null, duties: "" }; // a '45 two-digit year
  const ENTRIES = [BLANK, { ...NO_EMPLOYER, end: "" }, FUTURE,
    { title: "Reversed", employer: "X", start: "2020-05", end: "2020-01", duties: "" },
    { title: "Bad", employer: "X", start: "March 2020", end: null, duties: "" }];
  const row = (job) => [job.jobTitle, job.employer, job.startMonth, job.endMonth, job.reasonForLeaving];
  const read = (overrides = {}) => ({ jobTitle: "Store Operations Intern", employer: "ClayGo", startMonth: "", endMonth: "",
    reasonForLeaving: null, reasonDetail: null, duties: "486 hours", ...overrides });

  it("fromItem90: extractions of 1.6.0 and later only", () => {
    expect(["1.6.0", "1.6.2", "1.10.0", "2.0.0"].map(fromItem90)).toEqual([true, true, true, true]);
    expect(["1.5.0", "1.0.0", null, undefined, "", "abc"].map(fromItem90)).toEqual([false, false, false, false, false, false]);
  });

  it("jobsFromResume (1.6.0): a blank month stays blank and is never a current job; a future month is kept to be flagged (Option A); reversed and unreadable months are still skipped", () => {
    expect(jobsFromResume(ENTRIES, "2026-12", { item90: true }).map(row)).toEqual([
      ["Store Operations Intern", "ClayGo", "", "", null],
      ["Cashier", "", "2020-01", "", null],                     // a blank end: not "Still employed here"
      ["Bagger", "SM", "2045-01", null, "still_employed"],      // end null = Present: a current job
    ]);
  });

  it("the same entries read as 1.5.0 or before: blank and future months skipped exactly as before", () => {
    expect(jobsFromResume(ENTRIES, "2026-12")).toEqual([]);
    expect(jobsFromResume([NO_EMPLOYER], "2026-12").map(row)).toEqual([["Cashier", "", "2020-01", "2023-12", null]]);
  });

  it("reasonsComplete: a blank end is not a current job, so it needs its reason; a current job (null) never does", () => {
    expect(reasonsComplete([{ endMonth: "", reasonForLeaving: null }])).toBe(false);
    expect(reasonsComplete([{ endMonth: null, reasonForLeaving: "still_employed" }])).toBe(true);
    expect(reasonsComplete([{ endMonth: "2023-12", reasonForLeaving: "other" }])).toBe(true);
  });

  it.each([
    ["the start and end months filled", [read({ startMonth: "2024-06", endMonth: "2024-08" })]],
    ["'I still work here' for a blank end", [read({ startMonth: "2024-06", endMonth: null, reasonForLeaving: "still_employed" })]],
    ["a reason added", [read({ startMonth: "2024-06", endMonth: "2024-08", reasonForLeaving: "end_of_contract" })]],
  ])("1.6.0: only blanks filled (%s) is not an edit", (_label, jobs) => {
    expect(reviewedJobs({ workHistory: [BLANK], jobs, extractorVersion: "1.6.0" }).workHistoryEdited).toBe(false);
  });

  it.each([
    ["a title VERA read changed", [read({ jobTitle: "Store Intern", startMonth: "2024-06", endMonth: "2024-08" })]],
    ["an employer VERA read cleared", [read({ employer: "", startMonth: "2024-06", endMonth: "2024-08" })]],
    ["the duties changed", [read({ duties: "486 hours\nStocked shelves" })]],
    ["a job added", [read(), read({ jobTitle: "Bagger", startMonth: "2023-01", endMonth: "2023-05", duties: null })]],
    ["the job removed", []],
  ])("1.6.0: %s is an edit", (_label, jobs) => {
    expect(reviewedJobs({ workHistory: [BLANK], jobs, extractorVersion: "1.6.0" }).workHistoryEdited).toBe(true);
  });

  it("filling empty duties is an edit (it adds matching content); filling an empty employer is not (1.6.0)", () => {
    const cashier = { jobTitle: "Cashier", employer: "", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };
    expect(reviewedJobs({ workHistory: [NO_EMPLOYER], jobs: [{ ...cashier, duties: "Handled cash" }], extractorVersion: "1.6.0" })
      .workHistoryEdited).toBe(true);
    expect(reviewedJobs({ workHistory: [NO_EMPLOYER], jobs: [{ ...cashier, employer: "Kabayan Mart" }], extractorVersion: "1.6.0" })
      .workHistoryEdited).toBe(false);
  });

  it("a 1.5.0 draft is read exactly as before: filling its empty employer is still an edit", () => {
    const cashier = { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };
    expect(reviewedJobs({ workHistory: [NO_EMPLOYER], jobs: [cashier], extractorVersion: "1.5.0" }).workHistoryEdited).toBe(true);
    expect(reviewedJobs({ workHistory: [NO_EMPLOYER], jobs: [cashier] }).workHistoryEdited).toBe(true);
  });

  it("saving a 1.6.0 file's jobs as read (no review sent) with a blank month → a 400 naming each field; parsing never refuses", () => {
    let error;
    try {
      reviewedJobs({ workHistory: [BLANK], extractorVersion: "1.6.0", saving: true });
    } catch (caught) {
      error = caught;
    }
    expect(error?.issues.map((issue) => issue.path.join("."))).toEqual(["jobs.0.startMonth", "jobs.0.endMonth"]);
    expect(reviewedJobs({ workHistory: [BLANK], extractorVersion: "1.6.0" }).reviewed.map((j) => j.startMonth)).toEqual([""]);
    expect(() => reviewedJobs({ workHistory: [NO_EMPLOYER], extractorVersion: "1.5.0", saving: true })).not.toThrow();
  });
});

describe("item 90: My Profile still refuses any job content change, a filled blank too (409, decision 66)", () => {
  const NO_EMPLOYER = { employmentId: JOB_2, jobTitle: "Sales Clerk", employer: "", startMonth: "2020-01", endMonth: "2021-12",
    reasonForLeaving: "other", reasonDetail: null, duties: null, source: "resume" };

  it.each([
    ["the empty employer filled", { employer: "Puregold" }],
    ["the empty duties filled", { duties: "Stocked shelves" }],
  ])("%s → 409, nothing written", async (_label, overrides) => {
    state.jobs = [SAVED[0], NO_EMPLOYER];
    const res = await put({ jobs: [keep(SAVED[0]), keep(NO_EMPLOYER, overrides)], gapNotes: [], declarationAccepted: true });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { code: "CONFLICT", message: WORK_HISTORY_LOCKED } });
    expect(writes()).toEqual([]);
  });

  it("the same jobs sent back unchanged → 200", async () => {
    state.jobs = [SAVED[0], NO_EMPLOYER];
    expect((await put({ jobs: [keep(SAVED[0]), keep(NO_EMPLOYER)], gapNotes: [], declarationAccepted: true })).status).toBe(200);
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
