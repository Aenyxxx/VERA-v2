// Resume Screening (PRD FR-SCR-01..06; TC-35..40, TC-42, TC-75): shortlist view, review sheet, verification
// (lock on the first HR action), document requests, Drop + refill, and the global lock order.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({
  uploadFile: vi.fn(),
  moveFile: vi.fn(),
  removeFiles: vi.fn(),
  signedUrl: vi.fn(async (bucket, path) => `https://storage.test/${bucket}/${path}?token=t`),
  signedUrls: vi.fn(),
}));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { signedUrls } = await import("../src/lib/storage.js");
const { app } = await import("../src/app.js");

const VACANCY_ID = "66666666-6666-4666-8666-666666666666";
const APP_ID = "77777777-7777-4777-8777-777777777777";
const APPLICANT_ID = "22222222-2222-4222-8222-222222222222";
const APPLICANT_USER = "88888888-8888-4888-8888-888888888888";
const RESUME_ID = "33333333-3333-4333-8333-333333333333";
const DOC_ID = "44444444-4444-4444-8444-444444444444";
const NEXT_APP = "99999999-9999-4999-8999-999999999999";

let role;
let appRow;
let resume;
let documents;
let requests;
let reuse;
let owner;
let lockedApp;
let screeningRows;
let txCalls;
let evaluationSummary;
let resumeReads; // params of every application-resume read (decision 16)

const hrApp = (overrides = {}) => ({
  applicationId: APP_ID,
  applicantId: APPLICANT_ID,
  vacancyId: VACANCY_ID,
  applicantType: "experienced",
  status: "shortlisted",
  statusReason: null,
  appliedAt: "2026-10-08T01:00:00.000Z",
  verificationStartedAt: null,
  applicationSource: "direct",
  jobTitle: "Cashier",
  companyName: "Kabayan Mart",
  userId: APPLICANT_USER,
  firstName: "Ana",
  middleName: null,
  lastName: "Cruz",
  suffix: null,
  email: "ana@vera.test",
  contactNumber: null,
  age: 24,
  gender: "female",
  educationLevel: "college_graduate",
  heightCm: 158,
  addressLine: "1 Rizal St",
  city: "Baliuag",
  province: "Bulacan",
  matchingScore: 79.31,
  skillsScore: 87.5,
  experienceScore: 71.11,
  yearsExperience: 0.5,
  matchedSkills: ["Handling cash and giving correct change"],
  missingSkills: [],
  skillMatches: [],
  experienceMatches: [],
  weights: { skills: 0.5, experience: 0.5 },
  modelName: "all-MiniLM-L6-v2",
  ...overrides,
});
const row = (overrides) => ({
  applicationId: APP_ID,
  applicantType: "experienced",
  status: "shortlisted",
  statusReason: null,
  appliedAt: "2026-10-08T01:00:00.000Z",
  verificationStartedAt: null,
  applicantName: "Ana Cruz",
  matchingScore: 79.31,
  resumeStatus: "verified",
  documentStatuses: ["verified"],
  newUploads: 0,
  pendingRequests: 0,
  ratingsOnFile: false,
  ...overrides,
});

const hr = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const txSql = (start) => txCalls.filter((c) => c.sql.startsWith(start));
// Which table each "for update" locks, in order (the main FROM is the last one: lockVacancy has a subquery first).
const lockSequence = () =>
  txCalls.filter((c) => c.sql.endsWith("for update")).map((c) => [...c.sql.matchAll(/ from public\.(\w+)/g)].at(-1)[1]);

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  appRow = hrApp();
  resume = { resumeId: RESUME_ID, fileName: "Ana.pdf", verificationStatus: "verified", filePath: `${APPLICANT_ID}/r.pdf` };
  documents = [{ documentId: DOC_ID, documentType: "diploma", verificationStatus: "verified", newUpload: false }];
  requests = [];
  reuse = [];
  owner = APPLICANT_ID;
  lockedApp = { applicationId: APP_ID, applicantId: APPLICANT_ID, vacancyId: VACANCY_ID, applicantType: "experienced", status: "shortlisted", verificationStartedAt: null, resumeId: RESUME_ID };
  screeningRows = [];
  txCalls = [];
  evaluationSummary = null;

  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  resumeReads = [];
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    if (sql.includes("join public.v_applicant_profile p")) return { rows: appRow ? [appRow] : [] };
    if (sql.includes("join public.resume r on r.resume_id = a.resume_id")) {
      resumeReads.push(params); // decision 16: keyed by the application, not the applicant
      return { rows: resume ? [resume] : [] };
    }
    if (sql.includes('as "newUpload"')) return { rows: documents };
    if (sql.includes("from public.document_request\n")) return { rows: requests };
    if (sql.includes("with latest as")) return { rows: reuse };
    // S14 review-sheet summary (pg returns numeric as strings)
    if (sql.includes('as "reused"') && sql.includes("from public.final_evaluation")) return { rows: evaluationSummary ? [evaluationSummary] : [] };
    if (sql.includes('select applicant_id as "applicantId" from public.resume')) return { rows: owner ? [{ applicantId: owner }] : [] };
    if (sql.includes('select applicant_id as "applicantId" from public.supporting_document')) return { rows: owner ? [{ applicantId: owner }] : [] };
    if (sql.includes('as "firstTimeShortlisted"')) return { rows: [{ vacancyId: VACANCY_ID, jobTitle: "Cashier", companyName: "Kabayan Mart", quota: 4 }] };
    if (sql.includes('as "matchingThreshold"')) return { rows: [{ vacancyId: VACANCY_ID, jobTitle: "Cashier", companyName: "Kabayan Mart", quota: 4, slotsNeeded: 2 }] };
    if (sql.includes('as "documentStatuses"')) return { rows: screeningRows };
    if (sql.includes('file_path as "filePath"') && sql.includes("supporting_document")) {
      return { rows: [{ documentId: DOC_ID, documentType: "diploma", filePath: `${APPLICANT_ID}/diploma.pdf` }] };
    }
    return { rows: [] };
  });
  txClient.query.mockImplementation(async (sql, params) => {
    txCalls.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("application_cap") && sql.includes("for update")) return { rows: [{ status: "open", applicationCap: 16, applicationCount: 5 }] };
    if (sql.includes("from public.application where application_id = $1 for update")) return { rows: lockedApp ? [lockedApp] : [] };
    if (sql.includes("shortlist_per_group") && sql.includes("for update")) return { rows: [{ quota: 4, jobTitle: "Cashier" }] };
    if (sql.includes('as "occupied"')) return { rows: [{ occupied: 0 }] };
    if (sql.includes("join public.matching_result")) {
      return { rows: [{ applicationId: NEXT_APP, status: "waiting_pool", matchingScore: 70, appliedAt: "2026-10-08T02:00:00Z", userId: "u-next" }] };
    }
    if (sql.includes("current_setting('vera.actor_id'")) return { rows: [{ actor: USER_ID }] };
    if (sql.includes("from public.system_setting")) return { rows: [{ days: 3 }] };
    if (sql.includes('file_path as "filePath"')) return { rows: [{ documentId: DOC_ID, documentType: "diploma", filePath: "x" }] };
    if (sql.includes("insert into public.document_request")) return { rows: [{ requestId: "q1", dueAt: params[6] }] };
    return { rows: [], rowCount: 1 };
  });
});

describe("roles", () => {
  it("admin can do everything HR can (PRD §2): screening list, vacancy view, review sheet, and actions", async () => {
    role = "admin";
    expect((await hr("get", "/api/admin/screening")).status).toBe(200);
    expect((await hr("get", `/api/admin/screening/${VACANCY_ID}`)).status).toBe(200);
    expect((await hr("get", `/api/admin/applications/${APP_ID}`)).status).toBe(200);
    const verify = await hr("patch", `/api/admin/resumes/${RESUME_ID}/verification`).send({ status: "verified", applicationId: APP_ID });
    expect(verify.status).toBe(200);
  });

  it("TC-10: applicants cannot use screening", async () => {
    role = "applicant";
    expect((await hr("get", "/api/admin/screening")).status).toBe(403);
    expect((await hr("get", `/api/admin/applications/${APP_ID}`)).status).toBe(403);
  });
});

describe("GET /api/admin/screening/:vacancyId (FR-SCR-01; TC-35, TC-37)", () => {
  it("returns both groups with quota, locked markers, verification progress, the waiting pool, and the not-shortlisted lists", async () => {
    screeningRows = [
      row({ applicationId: "a1", matchingScore: 70, verificationStartedAt: "2026-10-08T03:00:00Z" }),
      row({ applicationId: "a2", matchingScore: 90, documentStatuses: ["verified", "pending"], newUploads: 1 }),
      row({ applicationId: "a3", status: "waiting_pool", matchingScore: 60 }),
      row({ applicationId: "a4", applicantType: "first_time", matchingScore: 88, ratingsOnFile: true }),
      row({ applicationId: "a5", status: "prescreen_failed", matchingScore: null, statusReason: "Age must be between 18 and 35 (you are 40)." }),
      row({ applicationId: "a6", status: "below_threshold", matchingScore: 21.4, statusReason: "Matching score 21.4 is below the threshold 40." }),
    ];
    const res = await hr("get", `/api/admin/screening/${VACANCY_ID}`);
    expect(res.status).toBe(200);
    const { vacancy, groups, notShortlisted } = res.body.data;
    expect(vacancy).toMatchObject({ companyName: "Kabayan Mart", quota: 4 }); // HR sees the company

    const exp = groups.experienced;
    expect(exp.quota).toBe(4);
    expect(exp.shortlisted.map((s) => s.applicationId)).toEqual(["a2", "a1"]); // matching desc
    expect(exp.shortlisted[1]).toMatchObject({ locked: true, fullyVerified: true, documentsVerified: 1, documentsTotal: 1 });
    expect(exp.shortlisted[0]).toMatchObject({ locked: false, fullyVerified: false, newUploads: 1 }); // "New upload to verify"
    expect(exp.waitingPool.map((s) => s.applicationId)).toEqual(["a3"]);
    expect(groups.first_time.shortlisted[0]).toMatchObject({ applicationId: "a4", ratingsOnFile: true });

    expect(notShortlisted.prescreenFailed).toEqual([
      expect.objectContaining({ applicationId: "a5", reason: "Age must be between 18 and 35 (you are 40).", matchingScore: null }),
    ]);
    expect(notShortlisted.belowThreshold).toEqual([expect.objectContaining({ applicationId: "a6", matchingScore: 21.4 })]);
  });

  it("is 404 for an unknown vacancy", async () => {
    pool.query.mockImplementationOnce(async () => ({ rows: [account({ role })] })).mockImplementationOnce(async () => ({ rows: [] }));
    expect((await hr("get", `/api/admin/screening/${VACANCY_ID}`)).status).toBe(404);
  });
});

describe("GET /api/admin/applications/:id (FR-SCR-02, FR-SCR-06; TC-42)", () => {
  it("returns the review sheet: applicant, company, matching details, documents, and the next step", async () => {
    documents = [{ documentId: DOC_ID, documentType: "diploma", verificationStatus: "pending", newUpload: true }];
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.vacancy).toEqual({ vacancyId: VACANCY_ID, jobTitle: "Cashier", companyName: "Kabayan Mart" });
    expect(data.matching).toMatchObject({ matchingScore: 79.31, matchedSkills: ["Handling cash and giving correct change"] });
    expect(data.matching.warnings).toEqual([]); // a stored null shows as no warnings
    expect(data.documents[0].newUpload).toBe(true);
    expect(data.resume).not.toHaveProperty("filePath");
    expect(data.fullyVerified).toBe(false);
    expect(data.nextStep).toBeNull(); // TC-42: a pending document keeps the next step closed
  });

  it("decision 45: the review sheet carries the applicant's employment history (jobs with reasons, total, gaps with notes)", async () => {
    const jobs = [
      { employmentId: "e1", jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2022-03", endMonth: "2025-06",
        reasonForLeaving: "end_of_contract", reasonDetail: "Five-month contract renewals ended", duties: null, source: "resume" },
      { employmentId: "e2", jobTitle: "Sales Clerk", employer: "Puregold", startMonth: "2020-01", endMonth: "2021-10",
        reasonForLeaving: "better_opportunity", reasonDetail: null, duties: null, source: "applicant" },
    ];
    const reads = [];
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes("from public.employment_history")) {
        reads.push(params);
        return { rows: jobs };
      }
      if (sql.includes("from public.employment_gap_note")) return { rows: [{ gapStart: "2021-11", gapEnd: "2022-02", note: "Studied" }] };
      return base(sql, params);
    });

    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.status).toBe(200);
    expect(reads).toEqual([[APPLICANT_ID]]);
    expect(res.body.data.employmentHistory).toEqual({
      jobs,
      totalMonths: 40 + 22,
      jobCount: 2,
      gaps: [{ start: "2021-11", end: "2022-02", months: 4, note: "Studied" }],
    });
  });

  it("decision 45: an applicant without employment rows gets an empty history", async () => {
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data.employmentHistory).toEqual({ jobs: [], totalMonths: 0, jobCount: 0, gaps: [] });
  });

  it("decision 16 (TC-113): documents attached when applying are marked; verification is unchanged", async () => {
    const OTHER_DOC = "99999999-9999-4999-8999-999999999991";
    documents = [
      { documentId: DOC_ID, documentType: "diploma", verificationStatus: "verified", newUpload: false },
      { documentId: OTHER_DOC, documentType: "tor", verificationStatus: "verified", newUpload: false },
    ];
    const attachedSql = [];
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes("from public.application_document")) {
        attachedSql.push(params);
        return { rows: [{ documentId: DOC_ID }] };
      }
      return base(sql, params);
    });

    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.status).toBe(200);
    expect(attachedSql).toEqual([[APP_ID]]);
    expect(res.body.data.documents.map((d) => [d.documentId, d.attachedWhenApplying])).toEqual([
      [DOC_ID, true],
      [OTHER_DOC, false],
    ]);
    expect(res.body.data.fullyVerified).toBe(true);
  });

  it("answer 15: the stored svc warnings (decision 12 whole-resume fallback) are in the review sheet's matching details", async () => {
    const warning = "no skills section found: the whole resume was used for skills";
    appRow = hrApp({ warnings: [warning] });
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data.matching.warnings).toEqual([warning]);
    const [sql] = pool.query.mock.calls.find(([s]) => s.includes('m.model_name as "modelName"'));
    expect(sql).toContain('m.model_name as "modelName", m.warnings');
  });

  it("fully verified, no earlier evaluation → next step = schedule interview (S13 placeholder)", async () => {
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data).toMatchObject({ fullyVerified: true, nextStep: "schedule_interview", reusableEvaluation: null });
  });

  it("fully verified with ratings on file → next step = reuse ratings, with the chain-resolved source (BR-21)", async () => {
    reuse = [{ sourceApplicationId: "orig", jobTitle: "Cashier", companyName: "Kabayan Mart", ratedAt: "2026-10-09T01:00:00Z" }];
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data.nextStep).toBe("reuse_ratings");
    expect(res.body.data.reusableEvaluation).toEqual(reuse[0]);
    const lookup = pool.query.mock.calls.find(([sql]) => sql.includes("with latest as"));
    expect(lookup[1]).toEqual([APPLICANT_ID, APP_ID]);
  });

  it("no evaluation yet → evaluation is null (S14)", async () => {
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data.evaluation).toBeNull();
  });

  it("after Compute final score: the stored evaluation summary with numbers, not strings, and no next step (S14)", async () => {
    lockedApp.status = "passed";
    appRow = hrApp({ status: "passed" });
    evaluationSummary = { interviewScore: "76.67", finalScore: "78.34", passed: true, overallRating: 4, reused: true };
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data.evaluation).toEqual({ interviewScore: 76.67, finalScore: 78.34, passed: true, overallRating: 4, reused: true });
    expect(res.body.data.nextStep).toBeNull();
  });

  it("a pending request keeps it not fully verified (FR-SCR-06)", async () => {
    requests = [{ requestId: "q1", status: "pending" }];
    expect((await hr("get", `/api/admin/applications/${APP_ID}`)).body.data.fullyVerified).toBe(false);
  });

  it("decision 16: the review sheet and the resume link read the application's own resume, by application id", async () => {
    resume = { resumeId: RESUME_ID, fileName: "Ana_2025.pdf", verificationStatus: "verified", filePath: `${APPLICANT_ID}/old.pdf` };
    const sheet = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(sheet.status).toBe(200);
    expect(sheet.body.data.resume).toMatchObject({ resumeId: RESUME_ID, fileName: "Ana_2025.pdf", verificationStatus: "verified" });
    const link = await hr("get", `/api/admin/applications/${APP_ID}/resume/url`);
    expect(link.body.data.url).toContain(`resumes/${APPLICANT_ID}/old.pdf`);
    expect(resumeReads).toEqual([[APP_ID], [APP_ID]]);
  });

  it("decision 16: the shortlist's resume status comes from the application's resume_id", async () => {
    screeningRows = [row({ applicationId: "a1" })];
    expect((await hr("get", `/api/admin/screening/${VACANCY_ID}`)).status).toBe(200);
    const [sql] = pool.query.mock.calls.find(([q]) => q.includes('as "documentStatuses"'));
    expect(sql).toMatch(/where r\.resume_id = a\.resume_id\) as "resumeStatus"/);
    expect(sql).not.toMatch(/r\.is_current/);
  });

  it("signed links come from the right buckets and only for this applicant's current files", async () => {
    const resumeLink = await hr("get", `/api/admin/applications/${APP_ID}/resume/url`);
    expect(resumeLink.body.data.url).toContain(`resumes/${APPLICANT_ID}/r.pdf`);
    const docLink = await hr("get", `/api/admin/applications/${APP_ID}/documents/${DOC_ID}/url`);
    expect(docLink.body.data.url).toContain(`documents/${APPLICANT_ID}/diploma.pdf`);
    const lookup = pool.query.mock.calls.find(([sql]) => sql.includes('file_path as "filePath"') && sql.includes("supporting_document"));
    expect(lookup[1]).toEqual([APPLICANT_ID, DOC_ID]);
  });
});

describe("verification (FR-SCR-02/03; TC-38)", () => {
  const verify = (path, body) => hr("patch", path).send(body);

  it("marks the resume verified, records HR, and locks the slot on the first action", async () => {
    const res = await verify(`/api/admin/resumes/${RESUME_ID}/verification`, { status: "verified", applicationId: APP_ID });
    expect(res.status).toBe(200);
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function)); // HR is the actor
    expect(lockSequence()).toEqual(["job_vacancy", "application"]); // global order, applicant row not needed
    const start = txSql("update public.application set verification_started_at = now()");
    expect(start[0].sql).toMatch(/verification_started_at is null/); // only the first action sets it
    const update = txSql("update public.resume");
    expect(update[0].params).toEqual([RESUME_ID, APPLICANT_ID, "verified", null, USER_ID]);
  });

  it("rejects a document only with remarks; nothing is dropped automatically", async () => {
    expect((await verify(`/api/admin/documents/${DOC_ID}/verification`, { status: "rejected", applicationId: APP_ID })).status).toBe(400);
    const res = await verify(`/api/admin/documents/${DOC_ID}/verification`, {
      status: "rejected",
      remarks: "Expired NBI clearance.",
      applicationId: APP_ID,
    });
    expect(res.status).toBe(200);
    expect(txSql("update public.supporting_document")[0].params).toEqual([DOC_ID, APPLICANT_ID, "rejected", "Expired NBI clearance.", USER_ID]);
    expect(txSql("update public.application set status")).toHaveLength(0);
  });

  it("decision 16: after a replacement HR still verifies the resume sent with this application (archived)", async () => {
    // The old resume stays the application's resume_id; it is no longer current, which no longer matters.
    const res = await verify(`/api/admin/resumes/${RESUME_ID}/verification`, { status: "verified", applicationId: APP_ID });
    expect(res.status).toBe(200);
    const update = txSql("update public.resume");
    expect(update[0].params).toEqual([RESUME_ID, APPLICANT_ID, "verified", null, USER_ID]);
    expect(update[0].sql).not.toContain("is_current");
    expect(pool.query.mock.calls.find(([sql]) => sql.includes('select applicant_id as "applicantId" from public.resume'))[0]).not.toContain(
      "is_current",
    );
  });

  it("decision 16: the applicant's newer resume is not offered for this application → 422, nothing written", async () => {
    const NEW_RESUME = "33333333-3333-4333-8333-333333333334";
    const res = await verify(`/api/admin/resumes/${NEW_RESUME}/verification`, { status: "verified", applicationId: APP_ID });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toBe("This is not the resume sent with this application. Refresh the page.");
    expect(lockSequence()).toEqual(["job_vacancy", "application"]); // checked under the application lock
    expect(txSql("update public.resume")).toHaveLength(0);
    expect(txSql("update public.application set verification_started_at")).toHaveLength(0); // slot not locked either
  });

  it("refuses a document of another applicant", async () => {
    owner = "someone-else";
    const res = await verify(`/api/admin/documents/${DOC_ID}/verification`, { status: "verified", applicationId: APP_ID });
    expect(res.status).toBe(422);
    expect(txSql("update public.supporting_document")).toHaveLength(0);
  });

  it("refuses when the application left screening (e.g. displaced or dropped meanwhile)", async () => {
    lockedApp = { ...lockedApp, status: "waiting_pool" };
    const res = await verify(`/api/admin/resumes/${RESUME_ID}/verification`, { status: "verified", applicationId: APP_ID });
    expect(res.status).toBe(409);
    expect(txSql("update")).toHaveLength(0);
  });
});

describe("document requests (FR-SCR-04; TC-39)", () => {
  const ask = (body) => hr("post", "/api/admin/document-requests").send(body);

  it("creates the request with the setting's deadline, marks the target for re-upload, notifies, and locks the slot", async () => {
    const before = Date.now();
    const res = await ask({ applicationId: APP_ID, documentType: "diploma", targetDocumentId: DOC_ID, reason: "The copy is blurred." });
    expect(res.status).toBe(201);
    const insert = txSql("insert into public.document_request")[0];
    expect(insert.params.slice(0, 6)).toEqual([APPLICANT_ID, APP_ID, "diploma", DOC_ID, "The copy is blurred.", USER_ID]);
    const days = (new Date(insert.params[6]).getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(2.99);
    expect(days).toBeLessThan(3.01);
    expect(txSql("update public.supporting_document")[0].sql).toMatch(/verification_status = 'reupload_requested'/);
    expect(txSql("update public.application set verification_started_at")).toHaveLength(1);
    const notice = txSql("insert into public.notification")[0];
    expect(notice.params).toEqual([
      APPLICANT_USER,
      APP_ID,
      "document_requested",
      "Document requested: Diploma",
      expect.stringContaining("Reason: The copy is blurred."),
      "/applicant/documents",
      true,
    ]);
    expect(notice.params[4]).not.toMatch(/kabayan/i);
  });

  it("refuses the resume type while resume replacement is deferred", async () => {
    const res = await ask({ applicationId: APP_ID, documentType: "resume", reason: "Unreadable" });
    expect(res.status).toBe(400);
  });

  it("refuses a removed type (decision 29: Certificate, Diploma, Other only)", async () => {
    const res = await ask({ applicationId: APP_ID, documentType: "nbi_clearance", reason: "The copy is blurred." });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(["documentType"]);
  });

  it("requires a reason", async () => {
    const res = await ask({ applicationId: APP_ID, documentType: "diploma", reason: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(["reason"]);
  });

  it("DELETE withdraws only a pending request", async () => {
    expect((await hr("delete", "/api/admin/document-requests/55555555-5555-4555-8555-555555555555")).status).toBe(404);
  });
});

describe("POST /api/admin/applications/:id/drop (FR-SCR-05 simplified; TC-75)", () => {
  it("drops with the reason, cancels requests, notifies without company or reason, and refills from the waiting pool", async () => {
    const res = await hr("post", `/api/admin/applications/${APP_ID}/drop`).send({ reason: "failed_verification", remarks: "Fake NBI clearance" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ applicationId: APP_ID, status: "dropped", promoted: [NEXT_APP] });

    // Global lock order, before any write.
    expect(lockSequence().slice(0, 3)).toEqual(["job_vacancy", "applicant", "application"]);

    const [dropped, promoted] = txSql("update public.application set status");
    expect(dropped.params).toEqual([APP_ID, "shortlisted", "dropped", "Dropped by HR: Failed document verification — Fake NBI clearance"]);
    expect(promoted.params).toEqual([NEXT_APP, "waiting_pool", "shortlisted", "shortlist refresh"]);

    // HR is the actor for the drop; the refill runs as the system (actor cleared before it).
    const clear = txCalls.findIndex((c) => c.sql === "select set_config('vera.actor_id', '', true)");
    expect(txCalls.indexOf(dropped)).toBeLessThan(clear);
    expect(txCalls.indexOf(promoted)).toBeGreaterThan(clear);

    expect(txSql("update public.document_request set status = 'cancelled'")).toHaveLength(1);
    const notice = txSql("insert into public.notification")[0];
    expect(notice.params[2]).toBe("application_dropped");
    expect(notice.params[4]).toBe("Your application for Cashier has been closed. You can apply to other jobs.");

    // Decision 18 (answer 4): the dropped applicant is kept in the applicant pool ("Waiting"), after the drop, under
    // the applicant lock taken above
    const [poolRow] = txSql("insert into public.talent_pool");
    expect(poolRow.params).toEqual([APPLICANT_ID, APP_ID, "dropped"]);
    expect(txCalls.indexOf(poolRow)).toBeGreaterThan(txCalls.indexOf(dropped));
    expect(txCalls.indexOf(txSql("update public.talent_pool set removed_at = now()")[0])).toBeLessThan(txCalls.indexOf(poolRow));
  });

  it("only from screening", async () => {
    lockedApp = { ...lockedApp, status: "interview_scheduled" };
    expect((await hr("post", `/api/admin/applications/${APP_ID}/drop`).send({ reason: "no_response" })).status).toBe(409);
  });

  it("requires a known reason", async () => {
    expect((await hr("post", `/api/admin/applications/${APP_ID}/drop`).send({ reason: "because" })).status).toBe(400);
  });
});

describe("decision 48: photos on the screening views", () => {
  const signAll = () =>
    signedUrls.mockImplementation(async (bucket, paths) => new Map(paths.map((p) => [p, `https://storage.test/${bucket}/${p}`])));

  it("vacancy view: shortlist, waiting pool and not-shortlisted rows carry photoUrl (one storage call), never photoPath", async () => {
    signAll();
    screeningRows = [
      row({ applicationId: "a1", matchingScore: 90, photoPath: "p1/a.jpg" }),
      row({ applicationId: "a2", status: "waiting_pool", matchingScore: 60, photoPath: null }),
      row({ applicationId: "a3", status: "below_threshold", matchingScore: 21.4, photoPath: "p3/c.png" }),
    ];
    const res = await hr("get", `/api/admin/screening/${VACANCY_ID}`);

    expect(res.status).toBe(200);
    expect(pool.query.mock.calls.find(([s]) => s.includes('as "documentStatuses"'))[0]).toContain('p.photo_path as "photoPath"');
    expect(signedUrls).toHaveBeenCalledTimes(1);
    expect(signedUrls).toHaveBeenCalledWith("photos", ["p1/a.jpg", "p3/c.png"]);
    const { groups, notShortlisted } = res.body.data;
    expect(groups.experienced.shortlisted[0].photoUrl).toBe("https://storage.test/photos/p1/a.jpg");
    expect(groups.experienced.waitingPool[0].photoUrl).toBeNull();
    expect(notShortlisted.belowThreshold[0].photoUrl).toBe("https://storage.test/photos/p3/c.png");
    expect(JSON.stringify(res.body)).not.toContain("photoPath");
  });

  it("review sheet: the applicant object carries applicantId (the web loads the photo from the staff route)", async () => {
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.data.applicant.applicantId).toBe(APPLICANT_ID);
    expect(signedUrls).not.toHaveBeenCalled();
  });
});

describe("decision 46: the review sheet address", () => {
  it("adds the barangay and ZIP from applicant (the view has no address codes); null for a profile not yet completed", async () => {
    appRow = hrApp({ barangay: "Sabang", zipCode: "3006", city: "City of Baliwag" });
    let res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data.applicant).toMatchObject({
      addressLine: "1 Rizal St", barangay: "Sabang", city: "City of Baliwag", province: "Bulacan", zipCode: "3006",
    });
    const [sql] = pool.query.mock.calls.find(([q]) => q.includes("join public.v_applicant_profile p"));
    expect(sql).toContain("join public.applicant pa on pa.applicant_id = a.applicant_id");
    expect(sql).toContain('pa.barangay, pa.zip_code as "zipCode"');

    appRow = hrApp();
    res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data.applicant).toMatchObject({ barangay: null, zipCode: null });
  });
});

describe("decision 44: Resume uploaded, Last changed and the HR flags", () => {
  it("screening rows carry the application's resume date, the latest change after v1 and both flags", async () => {
    screeningRows = [
      row({ applicationId: "a1", matchingScore: 70, resumeUploadedAt: "2026-11-01T02:00:00Z", lastChangeAt: "2026-12-01T03:00:00Z", lastChangeKind: "edit" }),
      row({ applicationId: "a2", matchingScore: 80, resumeUploadedAt: "2026-12-02T02:00:00Z", lastChangeAt: "2026-12-02T02:00:00Z", lastChangeKind: "upload", newResumeToVerify: true }),
      row({ applicationId: "a3", status: "waiting_pool", matchingScore: 60, resumeUploadedAt: "2026-10-01T02:00:00Z", lastChangeAt: null, changedAfterInterview: true }),
    ];
    const res = await hr("get", `/api/admin/screening/${VACANCY_ID}`);
    const { shortlisted, waitingPool } = res.body.data.groups.experienced;
    expect(shortlisted.find((s) => s.applicationId === "a1")).toMatchObject({
      resumeUploadedAt: "2026-11-01T02:00:00Z", lastChange: { at: "2026-12-01T03:00:00Z", kind: "edit" }, changedAfterInterview: false, newResumeToVerify: false,
    });
    expect(shortlisted.find((s) => s.applicationId === "a2")).toMatchObject({ lastChange: { kind: "upload" }, newResumeToVerify: true });
    expect(waitingPool[0]).toMatchObject({ lastChange: null, changedAfterInterview: true }); // "No changes"
    const [sql] = pool.query.mock.calls.find(([s]) => s.includes('as "documentStatuses"'));
    expect(sql).toContain('as "resumeUploadedAt"');
    expect(sql).toContain('as "changedAfterInterview"');
    expect(sql).toContain('as "newResumeToVerify"');
  });

  it("the review sheet carries both flags (computed in the same query)", async () => {
    appRow = hrApp({ changedAfterInterview: true, newResumeToVerify: true });
    const res = await hr("get", `/api/admin/applications/${APP_ID}`);
    expect(res.body.data.application).toMatchObject({ changedAfterInterview: true, newResumeToVerify: true });
    const [sql] = pool.query.mock.calls.find(([s]) => s.includes("join public.v_applicant_profile p"));
    expect(sql).toMatch(/nr\.uploaded_at > a\.applied_at/);
  });
});

describe("item 82: the screening list carries companyId (the staff avatar shows the company logo)", () => {
  it("selects v.company_id next to the company name; the GROUP BY is unchanged and no logo is read here", async () => {
    const res = await hr("get", "/api/admin/screening");
    expect(res.status).toBe(200);
    const [sql] = pool.query.mock.calls.find(([s]) => s.includes('as "firstTimeShortlisted"'));
    const flat = sql.replace(/\s+/g, " ");
    expect(flat).toContain(
      'select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", v.company_id as "companyId", c.company_name as "companyName",',
    );
    expect(flat).toContain("group by v.job_vacancy_id, c.company_name order by");
    expect(sql).not.toMatch(/logo/i);
  });
});
