// Apply flow (PRD FR-APP-01..07, FR-VAC-07, BR-01/04/05/14; TC-10, TC-27, TC-30..34) and the status panel list.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/svcClient.js", () => ({ matchResume: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { matchResume } = await import("../src/lib/svcClient.js");
const { svcUnavailable } = await import("../src/lib/errors.js");
const { app } = await import("../src/app.js");
const { applyLimitStore } = await import("../src/modules/applications/applications.routes.js");

const VACANCY_ID = "66666666-6666-4666-8666-666666666666";
const APPLICANT_ID = "22222222-2222-4222-8222-222222222222";
const RESUME_ID = "33333333-3333-4333-8333-333333333333";
const NEW_APP = "44444444-4444-4444-8444-444444444444";

const SECTIONS = { skills: "Cash handling\nPOS terminal\nCustomer service", experience: "Cashier, ABC Store\n2024-2025" };

// docs/test-cases.md standard data: Cashier (slots 2 → shortlist 4 per group, cap 16, threshold 40, age 18–35)
const CASHIER = {
  jobTitle: "Cashier",
  status: "open",
  requiredSkills: "Cash handling\nPOS system operation\nCustomer service\nIssuing receipts",
  experienceRequirement: "Cashier\nProcess cash and cashless payments\nBalance the cash drawer",
  minAge: 18,
  maxAge: 35,
  genderRequirement: "any",
  minEducationLevel: "senior_high",
  minHeightCm: null,
  matchingThreshold: 40,
};

const MATCH = {
  matchScore: 79.31,
  scores: { skills: 87.5, experience: 71.11 },
  yearsWorked: 0.5,
  matchedSkills: ["Cash handling", "POS system operation", "Customer service", "Issuing receipts"],
  missingSkills: [],
  skillMatches: [{ requirement: "Cash handling", evidence: "Cash handling", similarity: 0.92, credit: 1 }],
  experienceMatches: [],
  warnings: [],
  modelName: "all-MiniLM-L6-v2",
};

let role;
let applicantRow;
let vacancyRow;
let applied;
let locked;
let candidates;
let poolSql;
let txCalls;
let blocking; // ongoing or hired application of this applicant (BR-17)
let companyBlocked; // failed application at this vacancy's company (BR-19)
let blockingInTx; // what the re-check under the applicant lock sees (another tab may have applied meanwhile)
let currentDocIds; // the applicant's current supporting documents (decision 16)

const DOC_DIPLOMA = "77777777-7777-4777-8777-777777777771";
const DOC_CERT = "77777777-7777-4777-8777-777777777772";
const DOC_FOREIGN = "77777777-7777-4777-8777-777777777773";

// Decision 49 Part B: every apply carries the applicant's declaration.
const body = (overrides = {}) => ({ vacancyId: VACANCY_ID, applicantType: "experienced", declarationAccepted: true, ...overrides });
const post = (payload = body()) =>
  request(app).post("/api/applicant/applications").set("Authorization", "Bearer t").send(payload);
const txSql = (start) => txCalls.filter((c) => c.sql.startsWith(start));

beforeEach(() => {
  vi.clearAllMocks();
  applyLimitStore.resetAll();
  role = "applicant";
  applicantRow = {
    applicantId: APPLICANT_ID,
    age: 24,
    gender: "female",
    educationLevel: "college_graduate",
    heightCm: 158,
    resumeId: RESUME_ID,
    sections: SECTIONS,
    addressComplete: true, // decision 46 / A9: province, city, barangay and ZIP set
  };
  vacancyRow = { ...CASHIER };
  applied = false;
  locked = { status: "open", slotsNeeded: 2, applicationCap: 16, applicationCount: 3 };
  candidates = () => [
    { applicationId: NEW_APP, status: "waiting_pool", matchingScore: 79.31, appliedAt: "2026-10-10T08:00:00Z", userId: USER_ID },
  ];
  poolSql = [];
  txCalls = [];
  blocking = null;
  companyBlocked = false;
  blockingInTx = undefined;
  currentDocIds = [DOC_DIPLOMA, DOC_CERT];

  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  matchResume.mockResolvedValue(MATCH);
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    poolSql.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("from public.v_applicant_profile")) return { rows: applicantRow ? [applicantRow] : [] };
    if (sql.includes("v.matching_threshold")) return { rows: vacancyRow ? [vacancyRow] : [] };
    if (sql.includes("select 1 from public.application where")) return { rows: applied ? [{}] : [] };
    if (sql.includes('as "blocked"')) return { rows: [{ blocked: companyBlocked }] };
    if (sql.includes('as "jobTitle"') && sql.includes("limit 1")) return { rows: blocking ? [blocking] : [] };
    return { rows: [] };
  });
  txClient.query.mockImplementation(async (sql, params) => {
    txCalls.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("application_cap") && sql.includes("for update")) return { rows: locked ? [locked] : [] };
    if (sql.includes("shortlist_per_group") && sql.includes("for update")) return { rows: [{ quota: 4, jobTitle: "Cashier" }] };
    if (sql.includes("insert into public.application ")) return { rows: [{ applicationId: NEW_APP }] };
    if (sql.includes('as "occupied"')) return { rows: [{ occupied: 0 }] };
    if (sql.includes("join public.matching_result")) return { rows: candidates() };
    if (sql.includes("current_setting('vera.actor_id'")) return { rows: [{ actor: USER_ID }] };
    if (sql.includes('as "blocked"')) return { rows: [{ blocked: companyBlocked }] };
    if (sql.includes("from public.supporting_document")) {
      return { rows: params[1].filter((id) => currentDocIds.includes(id)).map((documentId) => ({ documentId })) };
    }
    if (sql.includes('as "jobTitle"') && sql.includes("limit 1")) {
      const seen = blockingInTx === undefined ? blocking : blockingInTx;
      return { rows: seen ? [seen] : [] };
    }
    return { rows: [], rowCount: 1 };
  });
});

describe("POST /api/applicant/applications", () => {
  it("TC-10: HR cannot apply", async () => {
    role = "hr";
    const res = await post();
    expect(res.status).toBe(403);
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("TC-29 (API): the applicant type is required", async () => {
    const res = await post({ vacancyId: VACANCY_ID });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("TC-28 (API): refuses an applicant without a confirmed profile", async () => {
    applicantRow = null;
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("Confirm your profile before applying.");
  });

  it.each([
    ["no current resume", { resumeId: null, sections: null }],
    ["empty extracted sections", { sections: { skills: "  ", experience: "" } }],
  ])("refuses with %s before calling the svc", async (_label, patch) => {
    Object.assign(applicantRow, patch);
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(
      "We could not read your resume details. Please replace your resume in My Documents, then apply again.",
    );
    expect(matchResume).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("decision 46 / A9: an older profile without the PSGC address → 400 ADDRESS_INCOMPLETE before anything else", async () => {
    applicantRow.addressComplete = false;
    const res = await post();
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({
      code: "ADDRESS_INCOMPLETE",
      message: "Complete your address on My Profile (province, city or municipality, barangay and ZIP code) before applying.",
    });
    expect(matchResume).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(pool.query.mock.calls.some(([sql]) => sql.includes("from public.job_vacancy"))).toBe(false); // checked first
    const [applicantSql] = pool.query.mock.calls.find(([sql]) => sql.includes('as "addressComplete"'));
    expect(applicantSql).toContain("join public.applicant a on a.applicant_id = p.applicant_id");
    expect(applicantSql.replace(/\s+/g, " ")).toContain(
      "(a.province_code is not null and a.city_code is not null and a.barangay_code is not null and a.zip_code is not null)",
    );
  });

  it("returns 404 when the vacancy is not open", async () => {
    vacancyRow.status = "closed";
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("This job is no longer open.");
  });

  it("TC-34: one application per vacancy", async () => {
    applied = true;
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "CONFLICT", message: "You already applied for this job." });
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("decision 49 Part B: the declaration is stored in the apply transaction (source apply), right after the application", async () => {
    const res = await post();
    expect(res.status).toBe(201);
    const consents = txSql("insert into public.consent_record");
    expect(consents).toHaveLength(1);
    expect(consents[0].params.slice(0, 6)).toEqual([
      USER_ID, "profile_declaration", true, "1.0", "5b116e6b082d344c829857fea0006b521061d86bf07168652303bc9d0e3f9995", "apply",
    ]);
    const applicationIndex = txCalls.findIndex((c) => c.sql.startsWith("insert into public.application "));
    expect(txCalls.indexOf(consents[0])).toBeGreaterThan(applicationIndex);
  });

  it.each([
    ["without", { declarationAccepted: undefined }],
    ["with false", { declarationAccepted: false }],
  ])("decision 49 Part B: %s the declaration → 400; no svc call, nothing written", async (_label, change) => {
    const res = await post(body(change));
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(["declarationAccepted"]);
    expect(res.body.error.details[0].message).toBe("Confirm the declaration first.");
    expect(matchResume).not.toHaveBeenCalled();
    expect(txCalls).toEqual([]);
  });

  it("decision 47: a city outside the vacancy's deployment cities → prescreen_failed with the location reason, no svc call", async () => {
    vacancyRow.cityCodes = ["0301402000"];
    applicantRow.cityCode = "0301410000";
    const res = await post();

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: "prescreen_failed", failedConditions: ["Your city or municipality is outside this job's area."] });
    expect(matchResume).not.toHaveBeenCalled();
    const [insert] = txSql("insert into public.application ");
    expect(insert.params[4]).toBe("prescreen_failed");
    expect(insert.params[5]).toBe("Your city or municipality is outside this job's area.");
    const [notice] = txSql("insert into public.notification");
    expect(notice.params[4]).toContain("You do not meet this job's requirements: Your city or municipality is outside this job's area.");
    // the inputs come from the SQL: the applicant's city code and the vacancy's deployment cities
    const sqls = pool.query.mock.calls.map(([sql]) => sql.replace(/\s+/g, " "));
    expect(sqls.some((s) => s.includes('a.city_code as "cityCode"') && s.includes("from public.v_applicant_profile p"))).toBe(true);
    expect(sqls.some((s) => s.includes('from public.job_vacancy_city vc where vc.job_vacancy_id = v.job_vacancy_id order by vc.city_code) as "cityCodes"'))).toBe(true);
  });

  it("decision 47: a city among the deployment cities passes the prescreen and is matched", async () => {
    vacancyRow.cityCodes = ["0301402000"];
    applicantRow.cityCode = "0301402000";
    const res = await post();
    expect(res.status).toBe(201);
    expect(res.body.data.status).not.toBe("prescreen_failed");
    expect(matchResume).toHaveBeenCalledOnce();
  });

  it("TC-30: prescreen fails on age → prescreen_failed, no svc call, the notification names the condition", async () => {
    applicantRow.age = 40;
    const res = await post();

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      applicationId: NEW_APP,
      status: "prescreen_failed",
      failedConditions: ["Age must be between 18 and 35 (you are 40)."],
    });
    expect(matchResume).not.toHaveBeenCalled();
    const [insert] = txSql("insert into public.application ");
    expect(insert.params).toEqual([APPLICANT_ID, VACANCY_ID, RESUME_ID, "experienced", "prescreen_failed", "Age must be between 18 and 35 (you are 40).", "direct", null]); // decision 44: no version in this fixture
    expect(txSql("insert into public.matching_result")).toHaveLength(0);
    // Decision 17: kept in the applicant pool ("Waiting"); the earlier active entry is closed first (domain/pool.js)
    const closeIndex = txCalls.findIndex((c) => c.sql.startsWith("update public.talent_pool set removed_at = now()"));
    const poolIndex = txCalls.findIndex((c) => c.sql.startsWith("insert into public.talent_pool"));
    expect(closeIndex).toBeGreaterThan(-1);
    expect(poolIndex).toBeGreaterThan(closeIndex);
    expect(txCalls[poolIndex].params).toEqual([APPLICANT_ID, NEW_APP, "prescreen_failed"]);
    const [notice] = txSql("insert into public.notification");
    expect(notice.params[2]).toBe("prescreen_failed");
    expect(notice.params[3]).toBe("Not shortlisted for Cashier");
    expect(notice.params[4]).toBe(
      "You do not meet this job's requirements: Age must be between 18 and 35 (you are 40). " +
        "We keep your profile in our applicant pool and will invite you when a job fits. You can apply to other jobs.",
    );
    expect(txSql("select shortlist_per_group")).toHaveLength(0); // no shortlist refresh
  });

  it("TC-31: matching below the threshold → below_threshold, result stored, notified, no shortlist refresh", async () => {
    matchResume.mockResolvedValue({ ...MATCH, matchScore: 21.4 });
    const res = await post();

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("below_threshold");
    expect(res.body.data).not.toHaveProperty("matchingScore");
    expect(txSql("insert into public.application ")[0].params[4]).toBe("below_threshold");
    expect(txSql("insert into public.matching_result")[0].params[1]).toBe(21.4);
    const [notice] = txSql("insert into public.notification");
    expect(notice.params.slice(2, 5)).toEqual([
      "below_threshold",
      "Not shortlisted for Cashier",
      "Your resume did not match this job's requirements closely enough. " +
        "We keep your profile in our applicant pool and will invite you when a job fits. You can apply to other jobs.",
    ]);
    // Decision 17: kept in the applicant pool ("Waiting")
    expect(txSql("insert into public.talent_pool").map((c) => c.params)).toEqual([[APPLICANT_ID, NEW_APP, "below_threshold"]]);
    expect(txSql("select shortlist_per_group")).toHaveLength(0);
  });

  it("a qualified application (waiting_pool) never writes a pool row", async () => {
    candidates = () => [];
    const res = await post();
    expect(res.body.data.status).toBe("waiting_pool");
    expect(txSql("insert into public.application ")).toHaveLength(1);
    expect(txSql("insert into public.talent_pool")).toEqual([]);
  });

  it("below_threshold keeps its full matching_result row, written in the same transaction as the application", async () => {
    matchResume.mockResolvedValue({ ...MATCH, matchScore: 21.4 });
    const res = await post();

    expect(res.body.data.status).toBe("below_threshold");
    expect(withTransaction).toHaveBeenCalledTimes(1);
    const [insert] = txSql("insert into public.application ");
    const results = txSql("insert into public.matching_result");
    expect(results).toHaveLength(1);
    expect(txCalls.indexOf(results[0])).toBeGreaterThan(txCalls.indexOf(insert));
    expect(results[0].params).toEqual([
      NEW_APP,
      21.4,
      87.5,
      71.11,
      0.5,
      JSON.stringify(MATCH.matchedSkills),
      JSON.stringify([]),
      JSON.stringify(MATCH.skillMatches),
      JSON.stringify([]),
      JSON.stringify([]),
      JSON.stringify({ skills: 0.5, experience: 0.5 }),
      "all-MiniLM-L6-v2",
    ]);
    expect(pool.query.mock.calls.some(([sql]) => sql.includes("insert into public.matching_result"))).toBe(false);
  });

  it.each([
    ["waiting_pool", 79.31, 1],
    ["below_threshold", 21.4, 1],
  ])("%s → exactly one matching_result row", async (status, matchScore, rows) => {
    candidates = () => [];
    matchResume.mockResolvedValue({ ...MATCH, matchScore });
    const res = await post();
    expect(res.body.data.status).toBe(status);
    expect(txSql("insert into public.matching_result")).toHaveLength(rows);
  });

  it("TC-32: Experienced → svc gets the stored sections, job fields and 0.5/0.5; waiting_pool, then shortlisted by the refresh", async () => {
    const res = await post();

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ applicationId: NEW_APP, status: "shortlisted" });
    expect(matchResume).toHaveBeenCalledWith({
      sections: SECTIONS,
      job: { skills: CASHIER.requiredSkills, experience: CASHIER.experienceRequirement }, // no minYears (decision 11)
      weights: { skills: 0.5, experience: 0.5 },
    });

    const [insert] = txSql("insert into public.application ");
    expect(insert.params[4]).toBe("waiting_pool");
    const [result] = txSql("insert into public.matching_result");
    expect(result.params.slice(0, 5)).toEqual([NEW_APP, 79.31, 87.5, 71.11, 0.5]);
    expect(JSON.parse(result.params[10])).toEqual({ skills: 0.5, experience: 0.5 });
    expect(result.params[11]).toBe("all-MiniLM-L6-v2");

    // The applicant's own insert is attributed to them; the refresh moves run as the system.
    const clearIndex = txCalls.findIndex((c) => c.sql === "select set_config('vera.actor_id', '', true)");
    expect(txCalls.indexOf(insert)).toBeLessThan(clearIndex);
    const [promotion] = txSql("update public.application");
    expect(promotion.params).toEqual([NEW_APP, "waiting_pool", "shortlisted", "shortlist refresh"]);
    expect(txCalls.indexOf(promotion)).toBeGreaterThan(clearIndex);
    expect(txSql("insert into public.notification").map((n) => n.params[2])).toEqual(["application_submitted", "shortlisted"]);
  });

  it("stays in the waiting pool when the refresh does not promote it", async () => {
    candidates = () => [];
    const res = await post();
    expect(res.body.data.status).toBe("waiting_pool");
    expect(res.body.data.message).toMatch(/was received/);
  });

  it("TC-33: First-time → weights skills 1 / experience 0", async () => {
    await post(body({ applicantType: "first_time" }));
    expect(matchResume.mock.calls[0][0].weights).toEqual({ skills: 1, experience: 0 });
    expect(JSON.parse(txSql("insert into public.matching_result")[0].params[10])).toEqual({ skills: 1, experience: 0 });
    expect(txSql("insert into public.application ")[0].params[3]).toBe("first_time");
  });

  describe("MAT-04 weights follow the vacancy's experience criterion (experience text only, decision 11)", () => {
    const sentWeights = () => matchResume.mock.calls[0][0].weights;
    const storedWeights = () => JSON.parse(txSql("insert into public.matching_result")[0].params[10]);

    it("Experienced on a job with no experience criterion (blank text) → 1/0 sent and stored", async () => {
      vacancyRow = { ...CASHIER, experienceRequirement: "   " };
      await post();
      expect(matchResume.mock.calls[0][0].job).toEqual({ skills: CASHIER.requiredSkills, experience: "   " }); // svc input unchanged
      expect(sentWeights()).toEqual({ skills: 1, experience: 0 });
      expect(storedWeights()).toEqual({ skills: 1, experience: 0 });
    });

    it("Experienced on a job with experience text keeps 0.5/0.5", async () => {
      vacancyRow = { ...CASHIER };
      await post();
      expect(sentWeights()).toEqual({ skills: 0.5, experience: 0.5 });
      expect(storedWeights()).toEqual({ skills: 0.5, experience: 0.5 });
    });

    it("Experienced on a job with blank text → 1/0, even if an old row still carries minYearsExperience 1", async () => {
      vacancyRow = { ...CASHIER, experienceRequirement: null, minYearsExperience: 1 };
      await post();
      expect(matchResume.mock.calls[0][0].job).toEqual({ skills: CASHIER.requiredSkills, experience: "" });
      expect(sentWeights()).toEqual({ skills: 1, experience: 0 });
      expect(storedWeights()).toEqual({ skills: 1, experience: 0 });
    });

    it("First-time on a job with no experience criterion is unchanged (1/0)", async () => {
      vacancyRow = { ...CASHIER, experienceRequirement: null };
      await post(body({ applicantType: "first_time" }));
      expect(sentWeights()).toEqual({ skills: 1, experience: 0 });
      expect(storedWeights()).toEqual({ skills: 1, experience: 0 });
    });
  });

  it("rounds the score once (39.995 → 40.00), stores it, and applies the threshold to the stored value", async () => {
    matchResume.mockResolvedValue({ ...MATCH, matchScore: 39.995 });
    const res = await post();
    expect(res.body.data.status).not.toBe("below_threshold");
    expect(txSql("insert into public.matching_result")[0].params[1]).toBe(40);
  });

  it("TC-27: the application that reaches the cap closes the vacancy; the next one is refused", async () => {
    locked.applicationCount = 15; // 15 qualified of 16
    const first = await post();
    expect(first.status).toBe(201);
    const [close] = txSql("update public.job_vacancy");
    expect(close.params).toEqual([VACANCY_ID, "closed", false, true]);
    // Phase 3: the cap close takes the job out of "open" → its pending job invitations expire, after the move
    const [expire] = txSql("update public.pool_invitation pi");
    expect(expire.params).toEqual([VACANCY_ID, "job_invitation", "expired", "pending"]);
    expect(txCalls.indexOf(expire)).toBeGreaterThan(txCalls.indexOf(close));

    txCalls = [];
    locked = { ...locked, applicationCount: 16 };
    const next = await post();
    expect(next.status).toBe(409);
    expect(next.body.error.message).toBe("Applications for this job just closed.");
    expect(txSql("insert into")).toHaveLength(0);
  });

  it("refuses a qualified outcome when the cap filled while matching ran (re-checked under the lock)", async () => {
    locked.applicationCount = 16;
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "CONFLICT", message: "Applications for this job just closed." });
    expect(matchResume).toHaveBeenCalled(); // the match result is discarded
    expect(txSql("insert into")).toHaveLength(0);
  });

  it("refuses any outcome when the vacancy closed while matching ran", async () => {
    locked.status = "closed";
    applicantRow.age = 40; // prescreen_failed outcome
    const res = await post();
    expect(res.status).toBe(409);
    expect(txSql("insert into")).toHaveLength(0);
  });

  it("still records a rejected outcome at a full cap (it never uses up the cap)", async () => {
    locked.applicationCount = 16;
    matchResume.mockResolvedValue({ ...MATCH, matchScore: 12 });
    const res = await post();
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("below_threshold");
    expect(txSql("update public.job_vacancy")).toHaveLength(0);
  });

  it("svc down → 503 and nothing is written", async () => {
    matchResume.mockRejectedValue(svcUnavailable());
    const res = await post();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("SVC_UNAVAILABLE");
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("two submits at the same time → the unique index answers 409", async () => {
    txClient.query.mockImplementation(async (sql) => {
      if (sql.includes("application_cap")) return { rows: [locked] };
      if (sql.includes("insert into public.application ")) throw Object.assign(new Error("duplicate"), { code: "23505" });
      return { rows: [] };
    });
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("You already applied for this job.");
  });
});

describe("decision 16: attach documents when applying (TC-113)", () => {
  const LINK_SQL = "insert into public.application_document";

  it("checks the ids under the applicant lock and links them after the application insert", async () => {
    const res = await post(body({ attachDocumentIds: [DOC_DIPLOMA, DOC_CERT] }));

    expect(res.status).toBe(201);
    const lockIndex = txCalls.findIndex((c) => c.sql.startsWith("select 1 from public.applicant where"));
    const check = txCalls.findIndex((c) => c.sql.includes("from public.supporting_document"));
    const insert = txCalls.findIndex((c) => c.sql.startsWith("insert into public.application "));
    const [link] = txSql(LINK_SQL);
    expect(txCalls[check].params).toEqual([APPLICANT_ID, [DOC_DIPLOMA, DOC_CERT]]);
    expect(txCalls[check].sql).toContain("is_current");
    expect(link.params).toEqual([NEW_APP, [DOC_DIPLOMA, DOC_CERT]]);
    expect(lockIndex).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(lockIndex);
    expect(txCalls.indexOf(link)).toBeGreaterThan(insert);
  });

  it("attaching is optional: no ids → no check and no links", async () => {
    const res = await post();
    expect(res.status).toBe(201);
    expect(txSql("insert into public.application ")).toHaveLength(1);
    expect(txCalls.some((c) => c.sql.includes("from public.supporting_document"))).toBe(false);
    expect(txSql(LINK_SQL)).toHaveLength(0);
  });

  it("a document that is not one of the applicant's current documents → 422, nothing written", async () => {
    const res = await post(body({ attachDocumentIds: [DOC_DIPLOMA, DOC_FOREIGN] }));
    expect(res.status).toBe(422);
    expect(res.body.error.message).toBe("Choose from your current documents.");
    expect(txCalls.some((c) => c.sql.includes("from public.supporting_document"))).toBe(true);
    expect(txSql("insert into public.application ")).toHaveLength(0);
    expect(txSql(LINK_SQL)).toHaveLength(0);
  });

  it("a replaced document (no longer current) is refused the same way", async () => {
    currentDocIds = [DOC_CERT]; // DOC_DIPLOMA was re-uploaded meanwhile
    const res = await post(body({ attachDocumentIds: [DOC_DIPLOMA] }));
    expect(res.status).toBe(422);
    expect(txSql("insert into public.application ")).toHaveLength(0);
  });

  it("links are kept for a screening failure too (pool entry), so HR sees what was sent", async () => {
    applicantRow.age = 40;
    const res = await post(body({ attachDocumentIds: [DOC_CERT] }));
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("prescreen_failed");
    expect(txSql(LINK_SQL)[0].params).toEqual([NEW_APP, [DOC_CERT]]);
  });

  it("400 for duplicate ids, a non-uuid, or more than 20 ids", async () => {
    const tooMany = Array.from({ length: 21 }, (_, i) => `77777777-7777-4777-8777-${String(i).padStart(12, "0")}`);
    for (const attachDocumentIds of [[DOC_DIPLOMA, DOC_DIPLOMA], ["tor"], tooMany]) {
      const res = await post(body({ attachDocumentIds }));
      expect(res.status).toBe(400);
    }
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("one ongoing application and the company block (BR-17..BR-19)", () => {
  const ONGOING_MESSAGE = "You already have an ongoing application. You can apply to another job once it is finished.";

  it("TC-73: an ongoing application blocks applying anywhere, before prescreen or matching", async () => {
    blocking = { status: "shortlisted", jobTitle: "Store Crew" };
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "CONFLICT", message: ONGOING_MESSAGE });
    expect(matchResume).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("TC-82: hired blocks applying (until training_failed)", async () => {
    blocking = { status: "hired", jobTitle: "Store Crew" };
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("You are already hired through Confiable Manpower, so you cannot apply to another job.");
  });

  it("only ongoing and hired statuses are looked up as blocking", async () => {
    await post();
    const lookup = poolSql.find((q) => q.sql.includes('as "jobTitle"') && q.sql.includes("limit 1"));
    expect(lookup.params).toEqual([
      APPLICANT_ID,
      ["waiting_pool", "shortlisted", "interview_scheduled", "interview_confirmed", "passed",
        "passed_awaiting_confirmation", "for_endorsement", "endorsed", "final_interview_scheduled", "for_hiring",
        "for_training", "for_requirements", "for_orientation", "hired"], // decision 37C: the client stages are ongoing
    ]);
  });

  it("TC-75: a vacancy at a failed company is refused with a generic message (no company, no reason)", async () => {
    companyBlocked = true;
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("This job is not available for your application.");
    expect(JSON.stringify(res.body)).not.toMatch(/company|kabayan|claygo|failed|rejected|logo/i);
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("TC-76 (decision 52 default rule): only failed outcomes block a company; prescreen_failed, below_threshold, not_selected, standby do not", async () => {
    await post();
    const check = poolSql.find((q) => q.sql.includes('as "blocked"'));
    const scopes = JSON.parse(check.params[2]); // RANK-06: the vacancy's applies_to picks its list; default any_failed
    expect(check.params.slice(0, 2)).toEqual([VACANCY_ID, USER_ID]);
    expect(scopes.any_failed).toEqual(["did_not_pass", "not_hired", "training_failed", "dropped"]);
    expect(check.sql).toContain("-> v.reapply_applies_to::text");
    for (const neutral of ["prescreen_failed", "below_threshold", "not_selected", "standby", "archived"]) {
      expect(scopes.any_failed).not.toContain(neutral);
    }
    expect(check.sql).not.toMatch(/public\.company\b|company_name/);
  });

  it("re-checks under the applicant lock: another tab applied while matching ran → 409, nothing written", async () => {
    blockingInTx = { status: "waiting_pool", jobTitle: "Store Crew" };
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(ONGOING_MESSAGE);
    // Lock order: job_vacancy → applicant → application (DATABASE_SCHEMA §8)
    expect(txCalls[0].sql).toMatch(/from public\.job_vacancy v where v\.job_vacancy_id = \$1 for update/);
    expect(txCalls[1].sql).toBe("select 1 from public.applicant where applicant_id = $1 for update");
    expect(txSql("insert into")).toHaveLength(0);
  });

  it("re-checks the company block under the lock too", async () => {
    // Free before matching (pool check), blocked by the time the transaction re-checks.
    const base = txClient.query.getMockImplementation();
    txClient.query.mockImplementation(async (sql, params) =>
      sql.includes('as "blocked"') ? { rows: [{ blocked: true }] } : base(sql, params),
    );
    const res = await post();
    expect(res.status).toBe(404);
    expect(txSql("insert into")).toHaveLength(0);
  });

  it("TC-83: two simultaneous applies to different jobs → the one-ongoing index answers with the ongoing message", async () => {
    txClient.query.mockImplementation(async (sql) => {
      if (sql.includes("application_cap")) return { rows: [locked] };
      if (sql.includes("insert into public.application ")) {
        throw Object.assign(new Error("duplicate key"), { code: "23505", constraint: "application_one_ongoing_per_applicant" });
      }
      return { rows: [] };
    });
    const res = await post();
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(ONGOING_MESSAGE);
  });

  it("TC-74 / TC-77: after a neutral or failed outcome elsewhere the applicant applies again with fresh matching", async () => {
    blocking = null; // e.g. an earlier below_threshold or not_hired at another company
    const res = await post(body({ applicantType: "first_time" }));
    expect(res.status).toBe(201);
    expect(matchResume).toHaveBeenCalledTimes(1); // matched against THIS vacancy, never reused
    expect(matchResume.mock.calls[0][0].job.skills).toBe(CASHIER.requiredSkills);
    expect(txSql("insert into public.application ")[0].params[3]).toBe("first_time"); // type chosen again
  });
});

it("TRD §7.3: at most 20 applications per minute per IP", async () => {
  applied = true; // cheap 409s; the limiter runs first
  for (let i = 0; i < 20; i += 1) expect((await post()).status).toBe(409);
  const res = await post();
  expect(res.status).toBe(429);
  expect(res.body.error.code).toBe("BUSINESS_RULE");
});

describe("GET /api/applicant/applications", () => {
  it("lists the applicant's applications without company, reasons, or scores", async () => {
    const row = {
      applicationId: NEW_APP,
      vacancyId: VACANCY_ID,
      jobTitle: "Cashier",
      applicantType: "experienced",
      status: "waiting_pool",
      appliedAt: "2026-10-10T08:00:00.000Z",
      statusChangedAt: "2026-10-10T08:00:00.000Z",
      nextDueAt: null,
    };
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
      poolSql.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      return { rows: [row] };
    });

    const res = await request(app).get("/api/applicant/applications").set("Authorization", "Bearer t");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([row]);
    expect(JSON.stringify(res.body)).not.toMatch(/logo/i); // item 82
    const [{ sql, params }] = poolSql;
    expect(sql).not.toMatch(/company|status_reason|matching|logo/i);
    // nextDueAt = the earliest pending document request only
    expect(params).toEqual([USER_ID, "pending"]);
    expect(sql).toContain(
      '(select min(q.due_at) from public.document_request q where q.application_id = a.application_id and q.status = $2) as "nextDueAt"',
    );
    // decision 37: no interview (37A) or endorsement (37B) confirmation deadline, and no confirmation message
    expect(sql).not.toMatch(/confirm_due_at|interview_schedule|action_due_at|confirmMessage|public\.notification/);
  });

  it("TC-10: HR cannot read the applicant status panel", async () => {
    role = "hr";
    const res = await request(app).get("/api/applicant/applications").set("Authorization", "Bearer t");
    expect(res.status).toBe(403);
  });
});

describe("decision 52: the early reapply is used by the next application to that client", () => {
  it("right after the application insert, in the same transaction, once", async () => {
    expect((await post()).status).toBe(201);
    const insertAt = txCalls.findIndex((c) => c.sql.startsWith("insert into public.application "));
    const consumeAt = txCalls.findIndex((c) => c.sql.startsWith("update public.reapply_exception"));
    expect(insertAt).toBeGreaterThan(-1);
    expect(consumeAt).toBe(insertAt + 1);
    expect(txCalls[consumeAt].params).toEqual([APPLICANT_ID, VACANCY_ID, NEW_APP]);
    expect(txSql("update public.reapply_exception")).toHaveLength(1);
  });

  it("also when the application is prescreen_failed (any next application to that client uses it)", async () => {
    applicantRow.age = 40;
    expect((await post()).body.data.status).toBe("prescreen_failed");
    expect(txSql("update public.reapply_exception")).toHaveLength(1);
  });

  it("a blocked apply (RANK-06) writes nothing, so nothing is used", async () => {
    companyBlocked = true;
    await post();
    expect(txSql("update public.reapply_exception")).toEqual([]);
  });
});
