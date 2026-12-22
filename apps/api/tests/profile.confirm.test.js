// POST /api/applicant/profile/confirm (FR-PROF-04; TC-13). Decision 66: + the jobs reviewed at Setup.
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeQueries, isVersionStatement, USER_ID, versionQueries } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({
  uploadFile: vi.fn(async () => {}),
  copyFile: vi.fn(async () => {}), // item 87: the draft file is copied (was moveFile)
  removeFiles: vi.fn(async () => {}),
}));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const storage = await import("../src/lib/storage.js");
const { connectionProblem } = await import("../src/lib/errors.js");
const { logger } = await import("../src/lib/logger.js");
const { app } = await import("../src/app.js");

const DRAFT = {
  filePath: `drafts/${USER_ID}/abc.pdf`,
  originalFilename: "Juan_Resume.pdf",
  fileSizeBytes: 12345,
  extraction: {
    rawText: "raw",
    standardizedText: "std",
    sections: { skills: "Cash handling" },
    skillsText: "Cash handling",
    experienceText: "Cashier",
    yearsExperience: 2.5,
    profile: { firstName: "JUAN" },
    warnings: ["no dates found in experience (years counted as 0)"],
    extractorVersion: "1.0.0",
  },
};

const PROFILE = {
  firstName: "Juan",
  middleName: "",
  lastName: "Dela Cruz",
  suffix: "Jr.",
  contactNumber: "0917-123-4567",
  birthdate: "2002-07-10",
  gender: "male",
  heightCm: 172.7,
  addressLine: "Blk 5 Lot 3",
  // decision 46: PSGC codes (tests/fixtures/psgc): Bulacan → City of Baliwag → Sabang; the names come from the codes
  provinceCode: "0301400000",
  cityCode: "0301402000",
  barangayCode: "0301402002",
  zipCode: "3006",
  educationLevel: "senior_high",
};

// Decision 49 Part B: every confirm carries the applicant's declaration.
const confirm = (body = PROFILE) =>
  request(app).post("/api/applicant/profile/confirm").set("Authorization", "Bearer token").send({ declarationAccepted: true, ...body });

// the confirm statements in order; decision 44's v1 (written last) is checked in dataVersions.test.js
const txStatements = () =>
  txClient.query.mock.calls.filter(([sql]) => !isVersionStatement(sql)).map(([sql]) => sql.replace(/\s+/g, " ").trim());
// item 87: the draft delete answers rowCount 1 (exactly the draft that was read); 0 = another tab used it
const confirmTx = async (sql) =>
  versionQueries()(sql) ??
  (sql.includes("insert into public.resume ")
    ? { rows: [{ resumeId: "r-1" }] }
    : sql.startsWith("delete from public.resume_draft")
      ? { rows: [], rowCount: 1 }
      : { rows: [] });
// item 87: this attempt's copy of the draft file, <applicantId>/<new uuid>.pdf
const copyPathOf = (applicantId) => new RegExp(`^${applicantId}/[0-9a-f-]{36}\\.pdf$`);
const copiedPath = () => storage.copyFile.mock.calls.at(-1)?.[2];

describe("POST /api/applicant/profile/confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    pool.query.mockImplementation(fakeQueries({ draft: DRAFT }));
    txClient.query.mockImplementation(confirmTx);
  });

  it("saves applicant, resume, and extraction together and deletes the draft (TC-13)", async () => {
    const res = await confirm();

    expect(res.status).toBe(201);
    const applicantId = res.body.data.applicantId;
    expect(applicantId).toMatch(/^[0-9a-f-]{36}$/);

    // item 87: the draft file is COPIED before the transaction (was moved to `${applicantId}/abc.pdf`) and removed after it
    expect(storage.copyFile).toHaveBeenCalledTimes(1);
    expect(storage.copyFile).toHaveBeenCalledWith("resumes", DRAFT.filePath, expect.stringMatching(copyPathOf(applicantId)));
    expect(storage.copyFile.mock.invocationCallOrder[0]).toBeLessThan(withTransaction.mock.invocationCallOrder[0]);
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [DRAFT.filePath]);
    expect(storage.removeFiles.mock.invocationCallOrder[0]).toBeGreaterThan(withTransaction.mock.invocationCallOrder[0]);
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function)); // vera.actor_id = the applicant

    const sql = txStatements();
    expect(sql[0]).toMatch(/^insert into public\.applicant/);
    expect(sql[1]).toMatch(/^insert into public\.resume \(/);
    expect(sql[2]).toMatch(/^insert into public\.resume_extraction/);
    expect(sql[3]).toMatch(/^delete from public\.resume_draft/);
    // item 87: exactly the draft that was read (the user's row AND its file path)
    expect(sql[3]).toBe("delete from public.resume_draft where user_account_id = $1 and file_path = $2");
    expect(txClient.query.mock.calls[3][1]).toEqual([USER_ID, DRAFT.filePath]);
    // Decision 49 Part B: the declaration is stored in the same transaction, last
    expect(sql[4]).toMatch(/^insert into public\.consent_record/);
    expect(sql).toHaveLength(5);
    const [, consentParams] = txClient.query.mock.calls[4];
    expect(consentParams.slice(0, 6)).toEqual([
      USER_ID, "profile_declaration", true, "1.0", "5b116e6b082d344c829857fea0006b521061d86bf07168652303bc9d0e3f9995", "profile",
    ]);

    const applicantParams = txClient.query.mock.calls[0][1];
    expect(applicantParams).toEqual([
      applicantId, USER_ID, "Juan", null, "Dela Cruz", "Jr.", "0917-123-4567",
      "2002-07-10", "male", 172.7, "Blk 5 Lot 3", "City of Baliwag", "Bulacan", "senior_high",
      "0301400000", "0301402000", "0301402002", "Sabang", "3006", // decision 46: codes, barangay name, ZIP
    ]);
    const extractionParams = txClient.query.mock.calls[2][1];
    expect(extractionParams[0]).toBe("r-1");
    expect(extractionParams[3]).toEqual({ skills: "Cash handling" });
    expect(extractionParams[6]).toBe(2.5);
  });

  it("decision 45: the resume's work history (EXT-07) pre-fills the Employment history in the same transaction", async () => {
    pool.query.mockImplementation(
      fakeQueries({
        draft: {
          ...DRAFT,
          extraction: {
            ...DRAFT.extraction,
            workHistory: [
              { title: "Barista", employer: "Kape Co.", start: "2024-03", end: null, duties: "Made drinks" },
              { title: "Cashier", employer: "Kabayan Mart", start: "2020-01", end: "2023-12", duties: "" },
            ],
          },
        },
      }),
    );
    const res = await confirm();
    expect(res.status).toBe(201);
    const applicantId = res.body.data.applicantId;
    const sql = txStatements();
    expect(sql.slice(3, 5).every((s) => s.startsWith("insert into public.employment_history"))).toBe(true);
    expect(sql[5]).toMatch(/^delete from public.resume_draft/);
    expect(sql[6]).toMatch(/^insert into public.consent_record/);
    expect(txClient.query.mock.calls.slice(3, 5).map(([, params]) => params)).toEqual([
      [applicantId, "Barista", "Kape Co.", "2024-03-01", null, "still_employed", null, "Made drinks", "resume", 0],
      [applicantId, "Cashier", "Kabayan Mart", "2020-01-01", "2023-12-01", null, null, null, "resume", 1],
    ]);
  });

  it("a failed transaction removes this attempt's copy and keeps the draft file (500)", async () => {
    withTransaction.mockRejectedValueOnce(new Error("db down"));
    const res = await confirm();

    expect(res.status).toBe(500);
    // item 87: was "moved back to drafts"; now only this attempt's copy is removed, never the draft file
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [copiedPath()]);
    expect(copiedPath()).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/);
  });

  it("returns 409 PROFILE_EXISTS when a concurrent confirm already created the profile; this attempt's copy removed", async () => {
    withTransaction.mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: "23505" }));
    const res = await confirm();
    expect(res.status).toBe(409);
    // item 87 (added): its own code; the losing attempt removes only its own copy
    expect(res.body.error).toEqual({ code: "PROFILE_EXISTS", message: "Your profile is already set up." });
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [copiedPath()]);
    expect(storage.removeFiles).not.toHaveBeenCalledWith("resumes", [DRAFT.filePath]);
  });

  it("requires an uploaded resume first", async () => {
    pool.query.mockImplementation(fakeQueries({ draft: null }));
    const res = await confirm();
    expect(res.status).toBe(422);
    // item 87: code UPLOAD_AGAIN and its message (was BUSINESS_RULE "Upload your resume first.")
    expect(res.body.error).toEqual({ code: "UPLOAD_AGAIN", message: "Please upload your resume again." });
    expect(storage.copyFile).not.toHaveBeenCalled();
  });

  it("refuses when the profile already exists", async () => {
    pool.query.mockImplementation(fakeQueries({ hasProfile: true, draft: DRAFT }));
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROFILE_EXISTS"); // item 87 (added)
    expect(storage.copyFile).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing last name", { lastName: "" }, "lastName"],
    ["a future birthday", { birthdate: "2999-01-01" }, "birthdate"],
    ["an unknown gender", { gender: "other" }, "gender"],
    ["an unknown education level", { educationLevel: "phd" }, "educationLevel"],
    ["an impossible height", { heightCm: 20 }, "heightCm"],
    ["a malformed contact number", { contactNumber: "call me" }, "contactNumber"],
  ])("rejects %s", async (_label, change, field) => {
    const res = await confirm({ ...PROFILE, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toContain(field);
    expect(storage.copyFile).not.toHaveBeenCalled();
  });

  it("accepts optional fields left empty", async () => {
    const res = await confirm({ ...PROFILE, middleName: null, suffix: "", heightCm: null });
    expect(res.status).toBe(201);
  });

  it.each([
    ["missing", { contactNumber: undefined }],
    ["empty", { contactNumber: "" }],
    ["null", { contactNumber: null }],
  ])("owner change (Dec 2, 2026): the contact number is required (%s → 400)", async (_label, change) => {
    const res = await confirm({ ...PROFILE, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toContain("contactNumber");
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["without", { declarationAccepted: undefined }],
    ["with false", { declarationAccepted: false }],
  ])("decision 49 Part B: %s the declaration → 400, nothing moved or written", async (_label, change) => {
    const res = await confirm({ ...PROFILE, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "declarationAccepted", message: "Confirm the declaration first." })]),
    );
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
    expect(txClient.query).not.toHaveBeenCalled();
  });

  describe("decision 46: the PSGC address", () => {
    it.each([
      ["a city outside the chosen province", { cityCode: "0305416000" }, "cityCode", "Choose your city or municipality"],
      ["a barangay outside the chosen city", { barangayCode: "0301410001" }, "barangayCode", "Choose your barangay"],
      ["an unknown province code", { provinceCode: "0999900000" }, "provinceCode", "Choose your province"],
      ["an unknown barangay code", { barangayCode: "0301402999" }, "barangayCode", "Choose your barangay"],
      ["a malformed code", { cityCode: "Malolos" }, "cityCode", "Choose your city or municipality"],
      ["no province", { provinceCode: undefined }, "provinceCode", "Choose your province"],
      ["no barangay", { barangayCode: "" }, "barangayCode", "Choose your barangay"],
      ["a 3-digit ZIP", { zipCode: "300" }, "zipCode", "Enter your 4-digit ZIP code"],
      ["a ZIP with a letter", { zipCode: "30a6" }, "zipCode", "Enter your 4-digit ZIP code"],
      ["no ZIP", { zipCode: undefined }, "zipCode", "Enter your 4-digit ZIP code"],
    ])("%s → 400 on that field, nothing moved or written", async (_label, change, path, message) => {
      const res = await confirm({ ...PROFILE, ...change });
      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual(expect.arrayContaining([{ path, message }]));
      expect(storage.copyFile).not.toHaveBeenCalled();
      expect(withTransaction).not.toHaveBeenCalled();
    });

    it("writes the names FROM the codes; names sent by the client are ignored", async () => {
      const res = await confirm({ ...PROFILE, city: "Fake City", province: "Fake Province", barangay: "Fake" });
      expect(res.status).toBe(201);
      const params = txClient.query.mock.calls[0][1];
      expect(params.slice(10, 13)).toEqual(["Blk 5 Lot 3", "City of Baliwag", "Bulacan"]);
      expect(params.slice(14)).toEqual(["0301400000", "0301402000", "0301402002", "Sabang", "3006"]);
    });

    it("Metro Manila (NCR, A10) and an independent city under its geographic province are accepted", async () => {
      let res = await confirm({ ...PROFILE, provinceCode: "1300000000", cityCode: "1380600000", barangayCode: "1380601001", zipCode: "1012" });
      expect(res.status).toBe(201);
      expect(txClient.query.mock.calls[0][1].slice(11, 13)).toEqual(["City of Manila", "Metro Manila"]);
      expect(txClient.query.mock.calls[0][1][17]).toBe("Barangay 1 (Tondo I)");

      vi.clearAllMocks();
      pool.query.mockImplementation(fakeQueries({ draft: DRAFT }));
      supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
      txClient.query.mockImplementation(confirmTx);
      res = await confirm({ ...PROFILE, provinceCode: "0305400000", cityCode: "0330100000", barangayCode: "0330100001", zipCode: "2009" });
      expect(res.status).toBe(201);
      expect(txClient.query.mock.calls[0][1].slice(11, 13)).toEqual(["Angeles City", "Pampanga"]);
    });
  });
});

describe("decision 44: confirm writes v1 of the applicant's data versions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    pool.query.mockImplementation(fakeQueries({ draft: DRAFT }));
    txClient.query.mockImplementation(confirmTx);
  });
  const versionInsert = () => txClient.query.mock.calls.find(([sql]) => sql.includes("insert into public.applicant_data_version"));

  it("v1 (upload) last in the confirm transaction, after the declaration; skills = the resume's phrases when none sent", async () => {
    const res = await confirm();
    expect(res.status).toBe(201);
    const sql = txClient.query.mock.calls.map(([s]) => s.replace(/\s+/g, " ").trim());
    const consent = sql.findIndex((s) => s.startsWith("insert into public.consent_record"));
    const version = sql.findIndex((s) => s.startsWith("insert into public.applicant_data_version"));
    expect(version).toBeGreaterThan(consent);
    const [applicantId, versionNumber, kind, , snapshot, matchSections, changed, createdBy] = versionInsert()[1];
    expect([applicantId, versionNumber, kind, changed, createdBy]).toEqual([res.body.data.applicantId, 1, "upload", "[]", USER_ID]);
    expect(JSON.parse(matchSections)).toEqual(DRAFT.extraction.sections); // the stored text, unchanged
    expect(JSON.parse(snapshot).skills).toEqual(["Cash handling"]);
  });

  it("the chips reviewed at Setup become v1's skills and the matching input", async () => {
    const res = await confirm({ ...PROFILE, skills: ["Cash handling", "Inventory", "cash handling"] });
    expect(res.status).toBe(201);
    const [, , , , snapshot, matchSections] = versionInsert()[1];
    expect(JSON.parse(snapshot).skills).toEqual(["Cash handling", "Inventory"]); // duplicates dropped, as MAT-01 does
    expect(JSON.parse(matchSections).skills).toBe("Cash handling, Inventory");
  });

  it("a chip with a comma or under 3 characters → 400 (it would not survive MAT-01 as one phrase)", async () => {
    const res = await confirm({ ...PROFILE, skills: ["Cash handling, POS", "Go"] });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(expect.arrayContaining([
      { path: "skills.0", message: "Add one skill at a time (no commas or semicolons)." },
      { path: "skills.1", message: "A skill needs at least 3 characters." },
    ]));
  });

  it("an empty skill list is allowed (svc then reads the whole resume for skills, decision 12)", async () => {
    const res = await confirm({ ...PROFILE, skills: [] });
    expect(res.status).toBe(201);
    const [, , , , snapshot, matchSections] = versionInsert()[1];
    expect(JSON.parse(snapshot).skills).toEqual([]);
    expect(JSON.parse(matchSections).skills).toBe("");
  });
});

describe("decision 66: the jobs reviewed at Setup", () => {
  const SECTIONS = { skills: "Cash handling", experience: "Barista - Kape Co.\nMar 2024 - Present\nMade drinks\nCashier\nJan 2020 - Dec 2023" };
  const WITH_JOBS = {
    ...DRAFT,
    extraction: {
      ...DRAFT.extraction,
      sections: SECTIONS,
      workHistory: [
        { title: "Barista", employer: "Kape Co.", start: "2024-03", end: null, duties: "Made drinks" },
        { title: "Cashier", employer: "", start: "2020-01", end: "2023-12", duties: "" }, // EXT-07 found no employer
      ],
    },
  };
  // the parse response's `jobs` for this file (jobsFromResume), as the review step sends them back
  const BARISTA = { jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks" };
  const CASHIER = { jobTitle: "Cashier", employer: "", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };
  const versionInsert = () => txClient.query.mock.calls.find(([sql]) => sql.includes("insert into public.applicant_data_version"));
  const jobInserts = () =>
    txClient.query.mock.calls.filter(([sql]) => sql.includes("insert into public.employment_history")).map(([, params]) => params.slice(1));

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T04:00:00Z")); // this month: Dec 2026 (Manila)
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    pool.query.mockImplementation(fakeQueries({ draft: WITH_JOBS }));
    txClient.query.mockImplementation(confirmTx);
  });
  afterEach(() => vi.useRealTimers());

  it("jobs left as read (another order, a reason added, the empty employer kept: D2(a)) → the stored text byte for byte, rows 'resume' in the order sent", async () => {
    const res = await confirm({ ...PROFILE, jobs: [{ ...CASHIER, reasonForLeaving: "end_of_contract", reasonDetail: "Contract ended" }, BARISTA] });
    expect(res.status).toBe(201);
    const [, , , , snapshot, matchSections] = versionInsert()[1];
    expect(matchSections).toBe(JSON.stringify(SECTIONS)); // byte for byte
    expect(JSON.parse(snapshot).matchBasis).toEqual({ skills: "resume", experience: "resume" });
    expect(jobInserts()).toEqual([
      ["Cashier", "", "2020-01-01", "2023-12-01", "end_of_contract", "Contract ended", null, "resume", 0],
      ["Barista", "Kape Co.", "2024-03-01", null, "still_employed", null, "Made drinks", "resume", 1],
    ]);
  });

  it("a job changed at the review → experience = one line per reviewed job (in the order sent); the changed row is 'applicant'", async () => {
    const res = await confirm({ ...PROFILE, jobs: [BARISTA, { ...CASHIER, employer: "Kabayan Mart", duties: "- Handled cash\n- Opened the store" }] });
    expect(res.status).toBe(201);
    const [, , , , snapshot, matchSections] = versionInsert()[1];
    expect(JSON.parse(matchSections)).toEqual({
      skills: "Cash handling",
      experience: "Barista, Kape Co.: Made drinks\nCashier, Kabayan Mart: Handled cash; Opened the store",
    });
    expect(JSON.parse(snapshot).matchBasis).toEqual({ skills: "resume", experience: "jobs" });
    expect(jobInserts().map((p) => [p[0], p[1], p.at(-2), p.at(-1)])).toEqual([
      ["Barista", "Kape Co.", "resume", 0],
      ["Cashier", "Kabayan Mart", "applicant", 1],
    ]);
  });

  it("a job added and one removed → edited; every job removed → an empty experience (the applicant's choice at Setup)", async () => {
    let res = await confirm({ ...PROFILE, jobs: [{ ...BARISTA, jobTitle: "Shift Lead" }] });
    expect(res.status).toBe(201);
    expect(JSON.parse(versionInsert()[1][5]).experience).toBe("Shift Lead, Kape Co.: Made drinks");
    expect(jobInserts().map((p) => p.at(-2))).toEqual(["applicant"]);

    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    pool.query.mockImplementation(fakeQueries({ draft: WITH_JOBS }));
    txClient.query.mockImplementation(confirmTx);
    res = await confirm({ ...PROFILE, jobs: [] });
    expect(res.status).toBe(201);
    expect(JSON.parse(versionInsert()[1][5]).experience).toBe("");
    expect(jobInserts()).toEqual([]);
  });

  it("no jobs sent (an older client) = the file's jobs as read, the stored text byte for byte", async () => {
    const res = await confirm();
    expect(res.status).toBe(201);
    expect(versionInsert()[1][5]).toBe(JSON.stringify(SECTIONS));
    expect(jobInserts()).toEqual([
      ["Barista", "Kape Co.", "2024-03-01", null, "still_employed", null, "Made drinks", "resume", 0],
      ["Cashier", "", "2020-01-01", "2023-12-01", null, null, null, "resume", 1],
    ]);
  });

  it.each([
    ["no job title", { ...BARISTA, jobTitle: " " }, "jobs.0.jobTitle", "Enter the job title"],
    ["a start month in the future", { ...BARISTA, startMonth: "2027-01" }, "jobs.0.startMonth", "The month cannot be in the future"],
    ["an end before the start", { ...CASHIER, endMonth: "2019-12" }, "jobs.0.endMonth", "The end month must be on or after the start month"],
    ["'Still employed here' on a previous job", { ...CASHIER, reasonForLeaving: "still_employed" }, "jobs.0.reasonForLeaving", "Choose why you left this job"],
    ["an unknown key (a saved job id)", { ...BARISTA, employmentId: "33333333-3333-4333-8333-333333333331" }, "jobs.0", null],
  ])("400 for %s; nothing moved or written", async (_label, badJob, path, message) => {
    const res = await confirm({ ...PROFILE, jobs: [badJob] });
    expect(res.status).toBe(400);
    if (message) expect(res.body.error.details).toContainEqual({ path, message });
    else expect(res.body.error.details.map((d) => d.path)).toContain(path);
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("400 for a 31st job", async () => {
    const res = await confirm({ ...PROFILE, jobs: Array.from({ length: 31 }, () => BARISTA) });
    expect(res.status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("item 90: a 1.6.0 draft at Setup (blank fields; filling one is not an edit)", () => {
  const SECTIONS = { skills: "Cash handling", experience: "Store Operations Intern - ClayGo\n486 hours\nCashier\nJan 2020 - Dec 2023" };
  const workHistory = [
    { title: "Store Operations Intern", employer: "ClayGo", start: "", end: "", duties: "486 hours" },
    { title: "Cashier", employer: "", start: "2020-01", end: "2023-12", duties: "" },
  ];
  const draftOf = (extractorVersion) => ({ ...DRAFT, extraction: { ...DRAFT.extraction, extractorVersion, sections: SECTIONS, workHistory } });
  const INTERN = { jobTitle: "Store Operations Intern", employer: "ClayGo", startMonth: "2024-06", endMonth: "2024-08", reasonForLeaving: null, reasonDetail: null, duties: "486 hours" };
  const CASHIER = { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };
  const versionInsert = () => txClient.query.mock.calls.find(([sql]) => sql.includes("insert into public.applicant_data_version"));

  function useDraft(extractorVersion) {
    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    pool.query.mockImplementation(fakeQueries({ draft: draftOf(extractorVersion) }));
    txClient.query.mockImplementation(confirmTx);
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T04:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("only the blanks filled (the intern's months, the cashier's employer) → the matching text is the file's, byte for byte", async () => {
    useDraft("1.6.0");
    const res = await confirm({ ...PROFILE, jobs: [INTERN, CASHIER] });
    expect(res.status).toBe(201);
    const [, , , , snapshot, matchSections] = versionInsert()[1];
    expect(matchSections).toBe(JSON.stringify(SECTIONS));
    expect(JSON.parse(snapshot).matchBasis).toEqual({ skills: "resume", experience: "resume" });
  });

  it("a value VERA read changed → the reviewed jobs become the experience text (as before)", async () => {
    useDraft("1.6.0");
    const res = await confirm({ ...PROFILE, jobs: [{ ...INTERN, jobTitle: "Store Intern" }, CASHIER] });
    expect(res.status).toBe(201);
    expect(JSON.parse(versionInsert()[1][4]).matchBasis).toEqual({ skills: "resume", experience: "jobs" });
  });

  it("no jobs sent (an older client) with a blank month → 400 naming each field; nothing moved or written", async () => {
    useDraft("1.6.0");
    const res = await confirm();
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(["jobs.0.startMonth", "jobs.0.endMonth"]);
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a 1.5.0 draft confirms exactly as before: filling its empty employer is an edit of the work history", async () => {
    useDraft("1.5.0");
    const res = await confirm({ ...PROFILE, jobs: [CASHIER] }); // the blank-month entry was never a job in 1.5.0
    expect(res.status).toBe(201);
    expect(JSON.parse(versionInsert()[1][4]).matchBasis).toEqual({ skills: "resume", experience: "jobs" });
  });
});

// Item 87: the network drops at each step of Confirm profile; what is left behind and what the second press does.
describe("item 87: Confirm profile when the network drops", () => {
  const dropped = () => Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
  const PLAIN = { code: "CONNECTION", message: "Connection problem. Please try again." };
  const missing = () => Object.assign(new Error("The file was not found."), { status: 404, fileMissing: true });
  let savedPaths; // resume rows' file paths, as resumePathSaved reads them
  let hasProfile;

  beforeEach(() => {
    vi.clearAllMocks();
    savedPaths = [];
    hasProfile = [false]; // one answer per read of hasApplicantProfile; the last one repeats
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    const base = fakeQueries({ draft: DRAFT });
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.startsWith("select 1 from public.resume where file_path = $1")) return { rows: savedPaths.includes(params[0]) ? [{}] : [] };
      if (sql.includes(PROFILE_CHECK)) return { rows: [{ hasProfile: hasProfile.length > 1 ? hasProfile.shift() : hasProfile[0] }] };
      return base(sql, params);
    });
    txClient.query.mockImplementation(confirmTx);
  });
  const PROFILE_CHECK = "select exists (select 1 from public.applicant where user_account_id = $1)"; // hasApplicantProfile
  // The transaction runs, its COMMIT is sent, and the answer is lost (db/tx.js marks such an error commitUnknown).
  const loseCommitAnswer = () =>
    withTransaction.mockImplementationOnce(async (_actor, fn) => {
      await fn(txClient);
      throw Object.assign(dropped(), { commitUnknown: true });
    });
  const applicantInserts = () =>
    txClient.query.mock.calls.filter(([sql]) => /^insert into public\.applicant \(/.test(sql.replace(/\s+/g, " ").trim()));

  it("the profile check fails (dropped) → 503; nothing copied or written", async () => {
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes(PROFILE_CHECK)) throw dropped();
      return base(sql, params);
    });
    const res = await confirm();
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual(PLAIN);
    expect(storage.copyFile).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("the copy request is lost → 503; this attempt's path removed (best effort); the second press copies again from the same draft and saves", async () => {
    storage.copyFile.mockRejectedValueOnce(connectionProblem());
    const first = await confirm();
    expect(first.status).toBe(503);
    expect(first.body.error).toEqual(PLAIN);
    const lostCopy = copiedPath();
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [lostCopy]);
    expect(withTransaction).not.toHaveBeenCalled();

    const second = await confirm();
    expect(second.status).toBe(201);
    expect(storage.copyFile).toHaveBeenLastCalledWith("resumes", DRAFT.filePath, expect.stringMatching(copyPathOf(second.body.data.applicantId)));
    expect(copiedPath()).not.toBe(lostCopy);
  });

  it("the draft file is gone (the Dec 21 case) → 422 UPLOAD_AGAIN 'Please upload your resume again.'; nothing written or removed", async () => {
    storage.copyFile.mockRejectedValueOnce(missing());
    const res = await confirm();
    expect(res.status).toBe(422);
    expect(res.body.error).toEqual({ code: "UPLOAD_AGAIN", message: "Please upload your resume again." });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(storage.removeFiles).not.toHaveBeenCalled();
  });

  it("two tabs: the other tab confirmed first and removed the draft file → the check again finds the profile → 409 PROFILE_EXISTS (not 'upload again')", async () => {
    hasProfile = [false, true];
    storage.copyFile.mockRejectedValueOnce(missing());
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROFILE_EXISTS");
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("the connection drops inside the transaction (before COMMIT) → 503; the copy removed, the draft file kept; the second press saves once", async () => {
    let failOnce = true;
    txClient.query.mockImplementation(async (sql, params) => {
      if (failOnce && sql.includes("insert into public.resume_extraction")) {
        failOnce = false;
        throw dropped();
      }
      return confirmTx(sql, params);
    });
    const first = await confirm();
    expect(first.status).toBe(503);
    expect(first.body.error).toEqual(PLAIN);
    const firstCopy = copiedPath();
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [firstCopy]);
    expect(storage.removeFiles).not.toHaveBeenCalledWith("resumes", [DRAFT.filePath]);

    txClient.query.mockClear();
    const second = await confirm();
    expect(second.status).toBe(201);
    expect(copiedPath()).not.toBe(firstCopy);
    expect(applicantInserts()).toHaveLength(1); // one applicant, one consent, one version in the saving attempt
    expect(txClient.query.mock.calls.filter(([sql]) => sql.includes("insert into public.consent_record"))).toHaveLength(1);
    expect(txClient.query.mock.calls.filter(([sql]) => sql.includes("insert into public.applicant_data_version"))).toHaveLength(1);
    expect(storage.removeFiles).toHaveBeenLastCalledWith("resumes", [DRAFT.filePath]);
  });

  it("COMMIT answer lost but saved (a resume row points at the copy) → 201 { applicantId } as usual; the draft file removed", async () => {
    loseCommitAnswer();
    storage.copyFile.mockImplementationOnce(async (_bucket, _from, to) => savedPaths.push(to));
    const res = await confirm();
    expect(res.status).toBe(201);
    expect(Object.keys(res.body.data)).toEqual(["applicantId"]);
    expect(copiedPath()).toMatch(copyPathOf(res.body.data.applicantId));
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
    const res = await confirm();
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual(PLAIN);
    expect(storage.removeFiles).not.toHaveBeenCalled();
  });

  it("the answer was lost after a real save: the second press finds the profile → 409 PROFILE_EXISTS (the web opens My Profile)", async () => {
    hasProfile = [true];
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("PROFILE_EXISTS");
    expect(storage.copyFile).not.toHaveBeenCalled();
  });

  it("the commit works but removing the draft file fails → still 201; only the user id is logged", async () => {
    storage.removeFiles.mockRejectedValueOnce(new Error("storage down"));
    const warn = vi.spyOn(logger, "warn");
    const res = await confirm();
    expect(res.status).toBe(201);
    expect(warn).toHaveBeenCalledWith({ userId: USER_ID }, "resume draft file not removed");
    warn.mockRestore();
  });

  it("the draft was replaced by another tab's upload during the save (0 rows deleted) → 409 UPLOAD_AGAIN; no consent or version; the copy removed", async () => {
    txClient.query.mockImplementation(async (sql, params) =>
      sql.startsWith("delete from public.resume_draft") ? { rows: [], rowCount: 0 } : confirmTx(sql, params),
    );
    const res = await confirm();
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual({ code: "UPLOAD_AGAIN", message: "Please upload your resume again." });
    expect(txClient.query.mock.calls.some(([sql]) => sql.includes("insert into public.consent_record"))).toBe(false);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [copiedPath()]);
    expect(storage.removeFiles).not.toHaveBeenCalledWith("resumes", [DRAFT.filePath]);
  });
});
