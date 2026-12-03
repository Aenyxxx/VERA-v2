// POST /api/applicant/profile/confirm (FR-PROF-04; TC-13).
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeQueries, isVersionStatement, USER_ID, versionQueries } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({
  uploadFile: vi.fn(async () => {}),
  moveFile: vi.fn(async () => {}),
  removeFiles: vi.fn(async () => {}),
}));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const storage = await import("../src/lib/storage.js");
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
const confirmTx = async (sql) =>
  versionQueries()(sql) ?? (sql.includes("insert into public.resume ") ? { rows: [{ resumeId: "r-1" }] } : { rows: [] });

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

    expect(storage.moveFile).toHaveBeenCalledWith("resumes", DRAFT.filePath, `${applicantId}/abc.pdf`);
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function)); // vera.actor_id = the applicant

    const sql = txStatements();
    expect(sql[0]).toMatch(/^insert into public\.applicant/);
    expect(sql[1]).toMatch(/^insert into public\.resume \(/);
    expect(sql[2]).toMatch(/^insert into public\.resume_extraction/);
    expect(sql[3]).toMatch(/^delete from public\.resume_draft/);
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

  it("moves the file back to drafts when the transaction fails", async () => {
    withTransaction.mockRejectedValueOnce(new Error("db down"));
    const res = await confirm();

    expect(res.status).toBe(500);
    expect(storage.moveFile).toHaveBeenLastCalledWith("resumes", expect.stringMatching(/\/abc\.pdf$/), DRAFT.filePath);
  });

  it("returns 409 when a concurrent confirm already created the profile", async () => {
    withTransaction.mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: "23505" }));
    const res = await confirm();
    expect(res.status).toBe(409);
  });

  it("requires an uploaded resume first", async () => {
    pool.query.mockImplementation(fakeQueries({ draft: null }));
    const res = await confirm();
    expect(res.status).toBe(422);
    expect(res.body.error).toMatchObject({ code: "BUSINESS_RULE", message: "Upload your resume first." });
    expect(storage.moveFile).not.toHaveBeenCalled();
  });

  it("refuses when the profile already exists", async () => {
    pool.query.mockImplementation(fakeQueries({ hasProfile: true, draft: DRAFT }));
    const res = await confirm();
    expect(res.status).toBe(409);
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
    expect(storage.moveFile).not.toHaveBeenCalled();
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
    expect(storage.moveFile).not.toHaveBeenCalled();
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
    expect(storage.moveFile).not.toHaveBeenCalled();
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
      expect(storage.moveFile).not.toHaveBeenCalled();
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
});
