// POST /api/applicant/resume/replace (decision 16; PRD FR-PROF-06/07, BR-13; TC-16, TC-17). Decision 66: the review
// step's { skills?, jobs? } (absent = the new file as read); the reviewed jobs replace the Employment history.
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID, versionQueries } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/svcClient.js", () => ({ matchResume: vi.fn(), extractResume: vi.fn() }));
vi.mock("../src/lib/storage.js", () => ({
  uploadFile: vi.fn(async () => {}),
  copyFile: vi.fn(async () => {}), // item 87: the draft file is copied (was moveFile)
  removeFiles: vi.fn(async () => {}),
  signedUrl: vi.fn(async () => "https://signed"),
}));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const storage = await import("../src/lib/storage.js");
const { matchResume } = await import("../src/lib/svcClient.js");
const { connectionProblem, svcUnavailable } = await import("../src/lib/errors.js");
const { logger } = await import("../src/lib/logger.js");
const { app } = await import("../src/app.js");

const APPLICANT_ID = "22222222-2222-4222-8222-222222222222";
const NEW_RESUME = "33333333-3333-4333-8333-333333333334";
const DRAFT = {
  filePath: `drafts/${USER_ID}/abc.pdf`,
  originalFilename: "Juan_2026.pdf",
  fileSizeBytes: 4096,
  extraction: { standardizedText: "JUAN ...", sections: { skills: "Cash handling" }, yearsExperience: 1, profile: {}, warnings: [] },
};
const CURRENT_VIEW = {
  resumeId: NEW_RESUME,
  filePath: `${APPLICANT_ID}/abc.pdf`,
  fileName: "Juan_2026.pdf",
  fileSizeBytes: 4096,
  uploadedAt: "2026-10-18T01:00:00Z",
  verificationStatus: "pending",
  verificationRemarks: null,
};

let role;
let applicantId;
let draft;
let pendingOffer;
let pendingInTx;
let txCalls;
let savedJobs; // decision 66: the Employment history before the replace
let savedNotes;
let recomputable; // an application in waiting_pool / shortlisted (decision 44 recompute)

/** No argument = no body at all (an older client); an object is sent as the JSON body. */
const replace = (body) => {
  const req = request(app).post("/api/applicant/resume/replace").set("Authorization", "Bearer t");
  return body === undefined ? req : req.send(body);
};
const txIndex = (start) => txCalls.findIndex((c) => c.sql.startsWith(start));
// item 87: this attempt's copy of the draft file, <applicantId>/<new uuid>.pdf
const COPY_PATH = new RegExp(`^${APPLICANT_ID}/[0-9a-f-]{36}\\.pdf$`);
const copiedPath = () => storage.copyFile.mock.calls.at(-1)?.[2];

beforeEach(() => {
  vi.clearAllMocks();
  role = "applicant";
  applicantId = APPLICANT_ID;
  draft = DRAFT;
  pendingOffer = false;
  pendingInTx = undefined;
  txCalls = [];
  savedJobs = [];
  savedNotes = [];
  recomputable = null;

  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    const version = versionQueries({ applicantId })(sql); // decision 44: the replace is a data version (upload)
    if (version) return version;
    if (sql.includes('select employment_id as "employmentId", job_title')) return { rows: savedJobs }; // decision 66
    if (sql.includes("a.status = any($2::public.application_status[])")) return { rows: recomputable ? [recomputable] : [] };
    if (sql.includes("from public.resume_draft")) return { rows: draft ? [draft] : [] };
    if (sql.includes("from public.pool_invitation")) return { rows: pendingOffer ? [{}] : [] };
    if (sql.includes("from public.resume r")) return { rows: [CURRENT_VIEW] };
    return { rows: [] };
  });
  txClient.query.mockImplementation(async (sql, params) => {
    txCalls.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    const version = versionQueries({ applicantId })(sql);
    if (version) return version;
    if (sql.includes("from public.pool_invitation")) {
      const seen = pendingInTx === undefined ? pendingOffer : pendingInTx;
      return { rows: seen ? [{}] : [] };
    }
    if (sql.includes("insert into public.resume ")) return { rows: [{ resumeId: NEW_RESUME }] };
    if (sql.trim().startsWith("select to_char(gap_start")) return { rows: savedNotes }; // decision 66
    return { rows: [], rowCount: 1 };
  });
});

describe("POST /api/applicant/resume/replace", () => {
  it("archives the old resume, saves the new one unverified with its extraction, and leaves the profile alone", async () => {
    const res = await replace();

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      resumeId: NEW_RESUME,
      fileName: "Juan_2026.pdf",
      fileSizeBytes: 4096,
      uploadedAt: "2026-10-18T01:00:00Z",
      verificationStatus: "pending",
      verificationRemarks: null,
    });
    // item 87: the draft file is COPIED to a path no other attempt uses (was moved to `${APPLICANT_ID}/abc.pdf`)
    expect(storage.copyFile).toHaveBeenCalledTimes(1);
    expect(storage.copyFile).toHaveBeenCalledWith("resumes", DRAFT.filePath, expect.stringMatching(COPY_PATH));
    expect(storage.copyFile.mock.invocationCallOrder[0]).toBeLessThan(withTransaction.mock.invocationCallOrder[0]);
    const copy = copiedPath();

    // One transaction: lock → re-check offers → archive → insert resume → extraction → delete draft.
    const order = [
      txIndex("select 1 from public.applicant where applicant_id = $1 for update"),
      txCalls.findIndex((c) => c.sql.includes("from public.pool_invitation")),
      txIndex("update public.resume set is_current = false, archived_at = now()"),
      txIndex("insert into public.resume "),
      txIndex("insert into public.resume_extraction"),
      txIndex("delete from public.resume_draft"),
    ];
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(txCalls[order[0]].params).toEqual([APPLICANT_ID]);
    expect(txCalls[order[2]].params).toEqual([APPLICANT_ID]);
    // decision 43: mime_type from the stored file's extension
    expect(txCalls[order[3]].params).toEqual([APPLICANT_ID, copy, "Juan_2026.pdf", 4096, "application/pdf"]); // item 87: the copy
    expect(txCalls[order[4]].params[0]).toBe(NEW_RESUME);
    // item 87: exactly the draft that was read is deleted (the user's row AND its file path)
    expect(txCalls[order[5]].sql).toBe("delete from public.resume_draft where user_account_id = $1 and file_path = $2");
    expect(txCalls[order[5]].params).toEqual([USER_ID, DRAFT.filePath]);

    // Profile unchanged (decision 44: only the applicant's current version moves); with no application in
    // waiting_pool / shortlisted nothing is recomputed, so no application changes (they keep application.resume_id).
    expect(txCalls.filter((c) => c.sql.startsWith("update public.applicant")).map((c) => c.sql)).toEqual([
      "update public.applicant set current_data_version_id = $2 where applicant_id = $1",
    ]);
    expect(txCalls.some((c) => c.sql.startsWith("update public.application"))).toBe(false);
    // item 87: after the commit the draft file is removed, once; the copy (now in use) never (was: moved once, never back)
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [DRAFT.filePath]);
    expect(storage.removeFiles.mock.invocationCallOrder[0]).toBeGreaterThan(withTransaction.mock.invocationCallOrder[0]);
  });

  it("no draft → 422 and nothing moved or written", async () => {
    draft = null;
    const res = await replace();
    expect(res.status).toBe(422);
    expect(res.body.error).toEqual({ code: "NO_DRAFT", message: "Upload your new resume first." }); // item 87: own code (was BUSINESS_RULE)
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a pending job offer or invitation → 409 before anything is moved", async () => {
    pendingOffer = true;
    const res = await replace();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("Answer your pending job offer or invitation first.");
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("an offer that arrived meanwhile is caught under the lock: 409, this attempt's copy removed, no resume written", async () => {
    pendingInTx = true;
    const res = await replace();
    expect(res.status).toBe(409);
    expect(txCalls.some((c) => c.sql.includes("from public.pool_invitation"))).toBe(true);
    expect(txIndex("update public.resume")).toBe(-1);
    // item 87: was "the file moved back"; now the copy is removed and the draft file stays
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [copiedPath()]);
  });

  it("a failed transaction removes this attempt's copy and keeps the draft file (500)", async () => {
    const base = txClient.query.getMockImplementation();
    txClient.query.mockImplementation(async (sql, params) => {
      if (sql.includes("insert into public.resume_extraction")) throw new Error("db down");
      return base(sql, params);
    });
    const res = await replace();
    expect(res.status).toBe(500);
    // item 87: was moveFile × 2 (there and back); now one copy, and only the copy removed
    expect(storage.copyFile).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [copiedPath()]);
    expect(storage.removeFiles).not.toHaveBeenCalledWith("resumes", [DRAFT.filePath]);
  });

  it("needs a confirmed profile", async () => {
    applicantId = null;
    const res = await replace();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("Confirm your profile before replacing your resume.");
    expect(storage.copyFile).not.toHaveBeenCalled();
  });

  it("is for applicants only", async () => {
    role = "hr";
    const res = await replace();
    expect(res.status).toBe(403);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("decision 44: a resume replace is a data version", () => {
  it("an upload version, last in the replace transaction, with the new file's own sections as matching input", async () => {
    const res = await replace();
    expect(res.status).toBe(200);
    const insert = txCalls.find((c) => c.sql.startsWith("insert into public.applicant_data_version"));
    expect(txCalls.indexOf(insert)).toBeGreaterThan(txCalls.findIndex((c) => c.sql.startsWith("delete from public.resume_draft")));
    expect(insert.params[2]).toBe("upload");
    expect(JSON.parse(insert.params[5])).toEqual(DRAFT.extraction.sections ?? {});
  });
});

describe("item 90: replacing with a 1.6.0 draft (blank fields; filling one is not an edit)", () => {
  const SECTIONS = { skills: "Cash handling", experience: "Store Operations Intern - ClayGo\n486 hours\nCashier\nJan 2020 - Dec 2023" };
  const workHistory = [
    { title: "Store Operations Intern", employer: "ClayGo", start: "", end: "", duties: "486 hours" },
    { title: "Cashier", employer: "", start: "2020-01", end: "2023-12", duties: "" },
  ];
  const draftOf = (extractorVersion) => ({ ...DRAFT, extraction: { ...DRAFT.extraction, extractorVersion, sections: SECTIONS, workHistory } });
  const INTERN = { jobTitle: "Store Operations Intern", employer: "ClayGo", startMonth: "2024-06", endMonth: "2024-08", reasonForLeaving: null, reasonDetail: null, duties: "486 hours" };
  const CASHIER = { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };
  const versionInsert = () => txCalls.find((c) => c.sql.startsWith("insert into public.applicant_data_version"));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T04:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("only the blanks filled → the matching text is the new file's, byte for byte, and nothing is recomputed", async () => {
    draft = draftOf("1.6.0");
    const res = await replace({ jobs: [INTERN, CASHIER] });
    expect(res.status).toBe(200);
    const [, , , , snapshot, matchSections] = versionInsert().params;
    expect(matchSections).toBe(JSON.stringify(SECTIONS));
    expect(JSON.parse(snapshot).matchBasis).toEqual({ skills: "resume", experience: "resume" });
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("the new file as read (no body) with a blank month → 400 naming each field; nothing moved or written", async () => {
    draft = draftOf("1.6.0");
    const res = await replace();
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(["jobs.0.startMonth", "jobs.0.endMonth"]);
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a 1.5.0 draft replaces exactly as before: filling its empty employer is an edit of the work history", async () => {
    draft = draftOf("1.5.0");
    const res = await replace({ jobs: [CASHIER] });
    expect(res.status).toBe(200);
    expect(JSON.parse(versionInsert().params[4]).matchBasis).toEqual({ skills: "resume", experience: "jobs" });
  });
});

describe("decision 66: the replace review (skills + jobs; option A: the new file's jobs replace the Employment history)", () => {
  const SECTIONS = { skills: "Cash handling", experience: "Barista - Kape Co.\nMar 2024 - Present\nCashier - Kabayan Mart\nJan 2020 - Dec 2023" };
  const DRAFT_JOBS = {
    ...DRAFT,
    extraction: {
      ...DRAFT.extraction,
      sections: SECTIONS,
      workHistory: [
        { title: "Barista", employer: "Kape Co.", start: "2024-03", end: null, duties: "Made drinks" },
        { title: "Cashier", employer: "Kabayan Mart", start: "2020-01", end: "2023-12", duties: "" },
      ],
    },
  };
  // the parse response's `jobs` for this file (decision 66), as the review step sends them back
  const BARISTA = { jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks" };
  const CASHIER = { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };
  const SAVED = [
    { employmentId: "44444444-4444-4444-8444-444444444441", jobTitle: "cashier ", employer: "KABAYAN MART", startMonth: "2020-01", endMonth: "2023-11",
      reasonForLeaving: "end_of_contract", reasonDetail: "Seasonal", duties: null, source: "resume" },
    { employmentId: "44444444-4444-4444-8444-444444444442", jobTitle: "Bagger", employer: "SM", startMonth: "2018-01", endMonth: "2019-06",
      reasonForLeaving: "other", reasonDetail: null, duties: null, source: "applicant" },
  ];
  const versionInsert = () => txCalls.find((c) => c.sql.startsWith("insert into public.applicant_data_version"));
  const jobInserts = () => txCalls.filter((c) => c.sql.startsWith("insert into public.employment_history")).map((c) => c.params.slice(1));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T04:00:00Z")); // this month: Dec 2026 (Manila)
    draft = DRAFT_JOBS;
    savedJobs = SAVED;
    // gap Jan – Feb 2024 stays in the new list (Cashier to Dec 2023, Barista from Mar 2024); Jul – Dec 2019 does not
    savedNotes = [{ gapStart: "2024-01", gapEnd: "2024-02", note: "Studied" }, { gapStart: "2019-07", gapEnd: "2019-12", note: "Looked for work" }];
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["no body (an older client, check-p4)", undefined],
    ["an empty body {}", {}],
    ["the parse's skills and jobs sent back as read", { skills: ["Cash handling"], jobs: [BARISTA, CASHIER] }],
  ])("%s = the new file as read: matching input byte for byte; the file's jobs replace the history (reasons carried, gap notes kept while their gap remains)", async (_label, body) => {
    const res = await replace(body);
    expect(res.status).toBe(200);
    expect(matchResume).not.toHaveBeenCalled(); // nothing to recompute (no application in waiting_pool / shortlisted)
    const [, , kind, , snapshot, matchSections] = versionInsert().params;
    expect(kind).toBe("upload");
    expect(matchSections).toBe(JSON.stringify(SECTIONS)); // byte for byte
    expect(JSON.parse(snapshot).matchBasis).toEqual({ skills: "resume", experience: "resume" });

    // inside the one transaction, after the locks and the new resume, before the draft is deleted and the version written
    const order = [
      txIndex("select 1 from public.applicant where applicant_id = $1 for update"),
      txIndex("insert into public.resume_extraction"),
      txCalls.findIndex((c) => c.sql.startsWith('select employment_id as "employmentId" from public.employment_history') && c.sql.endsWith("for update")),
      txIndex("delete from public.employment_history"),
      txIndex("insert into public.employment_history"),
      txIndex("delete from public.employment_gap_note"),
      txIndex("delete from public.resume_draft"),
      txIndex("insert into public.applicant_data_version"),
    ];
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(txCalls[order[3]].params).toEqual([APPLICANT_ID, []]); // every saved job removed

    expect(jobInserts()).toEqual([
      ["Barista", "Kape Co.", "2024-03-01", null, "still_employed", null, "Made drinks", "resume", 0],
      ["Cashier", "Kabayan Mart", "2020-01-01", "2023-12-01", "end_of_contract", "Seasonal", null, "resume", 1], // carried
    ]);
    expect(txCalls.filter((c) => c.sql.startsWith("insert into public.employment_gap_note")).map((c) => c.params)).toEqual([
      [APPLICANT_ID, "2024-01-01", "2024-02-01", "Studied"],
    ]);
  });

  it("edited skills and jobs + an application in waiting_pool: svc /match BEFORE the transaction with the reviewed input; vacancy → applicant → job rows locks", async () => {
    recomputable = {
      applicationId: "app1", vacancyId: "vac1", status: "waiting_pool", applicantType: "experienced", jobTitle: "Cashier",
      requiredSkills: "Cash handling", experienceRequirement: "Cashier experience", matchingThreshold: 40, weights: { skills: 0.5, experience: 0.5 },
    };
    matchResume.mockResolvedValue({ matchScore: 70, scores: { skills: 80, experience: 60 }, matchedSkills: [], missingSkills: [], modelName: "m" });
    const res = await replace({
      skills: ["Cash handling", "Forklift operation"],
      jobs: [BARISTA, { ...CASHIER, duties: "Handled cash" }, { jobTitle: "Bagger", employer: "SM", startMonth: "2018-01", endMonth: "2019-06" }],
    });
    expect(res.status).toBe(200);
    expect(matchResume).toHaveBeenCalledOnce();
    expect(matchResume.mock.invocationCallOrder[0]).toBeLessThan(withTransaction.mock.invocationCallOrder[0]);
    expect(matchResume.mock.calls[0][0].sections).toEqual({
      skills: "Cash handling, Forklift operation",
      experience: "Barista, Kape Co.: Made drinks\nCashier, Kabayan Mart: Handled cash\nBagger, SM",
    });
    expect(JSON.parse(versionInsert().params[4]).matchBasis).toEqual({ skills: "confirmed", experience: "jobs" });

    const vacancyLock = txCalls.findIndex((c) => c.sql.includes("from public.job_vacancy v") && c.sql.endsWith("for update"));
    const applicantLock = txIndex("select 1 from public.applicant where applicant_id = $1 for update");
    const jobsLock = txCalls.findIndex((c) => c.sql.startsWith('select employment_id as "employmentId" from public.employment_history'));
    expect([vacancyLock, applicantLock > vacancyLock, jobsLock > applicantLock]).toEqual([0, true, true]);

    expect(jobInserts().map((p) => [p[0], p[1], p[4], p.at(-2), p.at(-1)])).toEqual([
      ["Barista", "Kape Co.", "still_employed", "resume", 0],
      ["Cashier", "Kabayan Mart", "end_of_contract", "applicant", 1], // changed duties: the applicant's; its reason still carried
      ["Bagger", "SM", "other", "applicant", 2], // added back at the review (not in the file); the saved reason carried
    ]);
  });

  it("item 87: svc /match fails before the transaction → 503 SVC_UNAVAILABLE; nothing copied or written (the retry starts clean)", async () => {
    recomputable = {
      applicationId: "app1", vacancyId: "vac1", status: "waiting_pool", applicantType: "experienced", jobTitle: "Cashier",
      requiredSkills: "Cash handling", experienceRequirement: "Cashier experience", matchingThreshold: 40, weights: { skills: 0.5, experience: 0.5 },
    };
    matchResume.mockRejectedValue(svcUnavailable());
    const res = await replace({ skills: ["Cash handling", "Forklift operation"], jobs: [BARISTA, CASHIER] });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("SVC_UNAVAILABLE");
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(storage.removeFiles).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown key", { skills: ["Cash handling"], extra: true }],
    ["a saved job id in the review", { jobs: [{ ...BARISTA, employmentId: SAVED[0].employmentId }] }],
    ["a job without a title", { jobs: [{ ...BARISTA, jobTitle: "" }] }],
    ["a chip with a comma", { skills: ["Cash handling, POS"] }],
    ["a chip under 3 characters", { skills: ["Go"] }],
    ["51 skills", { skills: Array.from({ length: 51 }, (_, i) => `Skill ${i}`) }],
    ["31 jobs", { jobs: Array.from({ length: 31 }, () => BARISTA) }],
    ["a previous job with 'Still employed here'", { jobs: [{ ...CASHIER, reasonForLeaving: "still_employed" }] }],
  ])("400 for %s; nothing moved or written", async (_label, body) => {
    const res = await replace(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a pending job offer or invitation → 409 before anything is moved, also with a reviewed body", async () => {
    pendingOffer = true;
    const res = await replace({ skills: ["Forklift operation"], jobs: [BARISTA] });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("Answer your pending job offer or invitation first.");
    expect(matchResume).not.toHaveBeenCalled();
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("the new file has no jobs and none are added: the saved jobs and their gap notes are removed (the web warns first)", async () => {
    draft = { ...DRAFT_JOBS, extraction: { ...DRAFT_JOBS.extraction, workHistory: [] } };
    const res = await replace({});
    expect(res.status).toBe(200);
    expect(txCalls.find((c) => c.sql.startsWith("delete from public.employment_history")).params).toEqual([APPLICANT_ID, []]);
    expect(jobInserts()).toEqual([]);
    expect(txCalls.some((c) => c.sql.startsWith("insert into public.employment_gap_note"))).toBe(false);
    expect(versionInsert().params[5]).toBe(JSON.stringify(SECTIONS)); // still the file's own text
  });
});

// Item 87: the network drops at each step of Replace resume; what is left behind and what the second press does.
describe("item 87: Replace resume when the network drops", () => {
  const dropped = () => Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
  const PLAIN = { code: "CONNECTION", message: "Connection problem. Please try again." };
  let savedPaths; // resume rows' file paths, as resumePathSaved reads them

  beforeEach(() => {
    savedPaths = [];
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) =>
      sql.startsWith("select 1 from public.resume where file_path = $1") ? { rows: savedPaths.includes(params[0]) ? [{}] : [] } : base(sql, params),
    );
  });
  // The transaction runs, its COMMIT is sent, and the answer is lost (db/tx.js marks such an error commitUnknown).
  const loseCommitAnswer = () =>
    withTransaction.mockImplementationOnce(async (_actor, fn) => {
      await fn(txClient);
      throw Object.assign(dropped(), { commitUnknown: true });
    });

  it("reading the draft fails (dropped) → 503, nothing copied or written", async () => {
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes("from public.resume_draft")) throw dropped();
      return base(sql, params);
    });
    const res = await replace();
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual(PLAIN);
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("the copy request is lost → 503; this attempt's path removed (best effort), no transaction; the second press works", async () => {
    storage.copyFile.mockRejectedValueOnce(connectionProblem());
    const first = await replace();
    expect(first.status).toBe(503);
    expect(first.body.error).toEqual(PLAIN);
    const lostCopy = copiedPath();
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [lostCopy]);
    expect(withTransaction).not.toHaveBeenCalled();

    const second = await replace();
    expect(second.status).toBe(200);
    expect(copiedPath()).not.toBe(lostCopy); // a new path: never one an earlier attempt used
    expect(storage.copyFile).toHaveBeenLastCalledWith("resumes", DRAFT.filePath, expect.stringMatching(COPY_PATH)); // no re-upload
  });

  it("the draft file is gone (the Dec 21 case: the draft row is still there) → 422 UPLOAD_AGAIN, nothing written or removed", async () => {
    storage.copyFile.mockRejectedValueOnce(Object.assign(new Error("The file was not found."), { status: 404, fileMissing: true }));
    const res = await replace();
    expect(res.status).toBe(422);
    expect(res.body.error).toEqual({ code: "UPLOAD_AGAIN", message: "Please upload your resume again." });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(storage.removeFiles).not.toHaveBeenCalled();
  });

  it("two tabs: the other tab replaced first and removed the draft file → the check again finds no draft → 422 NO_DRAFT (not 'upload again')", async () => {
    let reads = 0;
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes("from public.resume_draft")) return { rows: ++reads === 1 ? [DRAFT] : [] };
      return base(sql, params);
    });
    storage.copyFile.mockRejectedValueOnce(Object.assign(new Error("The file was not found."), { status: 404, fileMissing: true }));
    const res = await replace();
    expect(res.status).toBe(422);
    expect(res.body.error).toEqual({ code: "NO_DRAFT", message: "Upload your new resume first." });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("the connection drops inside the transaction (before COMMIT) → 503; the copy removed, the draft file kept; the second press saves once", async () => {
    let failOnce = true;
    const base = txClient.query.getMockImplementation();
    txClient.query.mockImplementation(async (sql, params) => {
      if (failOnce && sql.includes("insert into public.resume ")) {
        failOnce = false;
        throw dropped();
      }
      return base(sql, params);
    });
    const first = await replace();
    expect(first.status).toBe(503);
    expect(first.body.error).toEqual(PLAIN);
    const firstCopy = copiedPath();
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [firstCopy]);
    expect(storage.removeFiles).not.toHaveBeenCalledWith("resumes", [DRAFT.filePath]);

    txCalls = [];
    const second = await replace();
    expect(second.status).toBe(200);
    expect(copiedPath()).not.toBe(firstCopy);
    expect(txCalls.filter((c) => c.sql.startsWith("insert into public.resume ")).map((c) => c.params[1])).toEqual([copiedPath()]);
    expect(txCalls.filter((c) => c.sql.startsWith("insert into public.applicant_data_version"))).toHaveLength(1);
    expect(storage.removeFiles).toHaveBeenLastCalledWith("resumes", [DRAFT.filePath]); // after the commit
  });

  it("COMMIT answer lost but saved (a resume row points at the copy) → 200 with the normal answer; the draft file removed", async () => {
    loseCommitAnswer();
    storage.copyFile.mockImplementationOnce(async (_bucket, _from, to) => savedPaths.push(to));
    const res = await replace();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      resumeId: NEW_RESUME,
      fileName: "Juan_2026.pdf",
      fileSizeBytes: 4096,
      uploadedAt: "2026-10-18T01:00:00Z",
      verificationStatus: "pending",
      verificationRemarks: null,
    });
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [DRAFT.filePath]);
  });

  it.each([
    ["not found", () => {}],
    [
      "the read fails too",
      () => {
        const base = pool.query.getMockImplementation();
        pool.query.mockImplementation(async (sql, params) => {
          if (sql.startsWith("select 1 from public.resume where file_path")) throw dropped();
          return base(sql, params);
        });
      },
    ],
  ])("COMMIT answer lost, %s → 503 (pressing again is safe: the plain message); the copy AND the draft file kept", async (_label, setUp) => {
    setUp();
    loseCommitAnswer();
    const warn = vi.spyOn(logger, "warn");
    const res = await replace();
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual(PLAIN);
    expect(storage.removeFiles).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith({ userId: USER_ID }, "resume save unknown: copy and draft file kept");
    warn.mockRestore();
  });

  it("the commit works but removing the draft file fails → still 200; only the user id is logged", async () => {
    storage.removeFiles.mockRejectedValueOnce(new Error("storage down"));
    const warn = vi.spyOn(logger, "warn");
    const res = await replace();
    expect(res.status).toBe(200);
    expect(warn).toHaveBeenCalledWith({ userId: USER_ID }, "resume draft file not removed");
    warn.mockRestore();
  });

  it("the draft was replaced or used by another tab during the save (0 rows deleted) → 409 UPLOAD_AGAIN; no version written; the copy removed", async () => {
    const base = txClient.query.getMockImplementation();
    txClient.query.mockImplementation(async (sql, params) =>
      sql.startsWith("delete from public.resume_draft") ? (txCalls.push({ sql, params }), { rows: [], rowCount: 0 }) : base(sql, params),
    );
    const res = await replace();
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: "UPLOAD_AGAIN", message: "Please upload your resume again." });
    expect(txCalls.some((c) => c.sql.startsWith("insert into public.applicant_data_version"))).toBe(false);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [copiedPath()]);
    expect(storage.removeFiles).not.toHaveBeenCalledWith("resumes", [DRAFT.filePath]);
  });

  it("two tabs: the other tab's replace committed first (a newer version) → 409, and only THIS attempt's copy is removed", async () => {
    const base = txClient.query.getMockImplementation();
    txClient.query.mockImplementation(async (sql, params) =>
      sql.includes("select current_data_version_id") ? { rows: [{ dataVersionId: "dddddddd-dddd-4ddd-8ddd-dddddddddd09" }] } : base(sql, params),
    );
    const res = await replace();
    expect(res.status).toBe(409);
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [copiedPath()]);
    expect(txCalls.some((c) => c.sql.startsWith("insert into public.resume "))).toBe(false);
  });
});
