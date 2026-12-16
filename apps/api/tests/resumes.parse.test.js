// POST /api/applicant/resume/parse (FR-PROF-01..03; TC-11, TC-12; decision 16 replacement draft). Decision 66's `jobs`
// is tested in resumes.capture.test.js (this file already uses most of the 20 uploads per minute).
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, fakeQueries, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({
  uploadFile: vi.fn(async () => {}),
  moveFile: vi.fn(async () => {}),
  removeFiles: vi.fn(async () => {}),
}));
vi.mock("../src/lib/svcClient.js", () => ({ extractResume: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const storage = await import("../src/lib/storage.js");
const { extractResume } = await import("../src/lib/svcClient.js");
const { svcUnavailable, validationError } = await import("../src/lib/errors.js");
const { app } = await import("../src/app.js");

const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(100)]);
const EXTRACTION = {
  pageCount: 1,
  rawText: "JUAN DELA CRUZ ...",
  standardizedText: "JUAN DELA CRUZ ...",
  sections: { skills: "Cash handling", experience: "Cashier" },
  skillsText: "Cash handling",
  experienceText: "Cashier",
  yearsExperience: 2.5,
  profile: { firstName: "JUAN", lastName: "DELA CRUZ", email: "juan@resume.test", educationLevel: "senior_high" },
  warnings: [],
  extractorVersion: "1.0.0",
};

const upload = (file = PDF, name = "resume.pdf", type = "application/pdf") =>
  request(app)
    .post("/api/applicant/resume/parse")
    .set("Authorization", "Bearer token")
    .attach("resume", file, { filename: name, contentType: type });

describe("POST /api/applicant/resume/parse", () => {
  let queries;

  beforeEach(() => {
    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    queries = [];
    pool.query.mockImplementation(async (sql, params) => {
      queries.push(sql);
      return fakeQueries()(sql, params);
    });
    extractResume.mockResolvedValue(EXTRACTION);
  });

  it("parses the PDF, stores a draft, and returns the pre-filled profile with the account email", async () => {
    const res = await upload();

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      // decision 46: no province / city extracted → no codes to pre-select
      profile: { ...EXTRACTION.profile, provinceCode: null, cityCode: null, barangayCode: null, email: "applicant@vera.test" },
      warnings: [],
      fileName: "resume.pdf",
      yearsExperience: 2.5,
      skills: ["Cash handling"], // decision 44: the chips reviewed at Setup (MAT-01 phrases of the Skills section)
      jobs: [], // decision 66: the jobs reviewed at Setup (no workHistory in this extraction)
      capture: {
        fileName: "resume.pdf", fileSizeBytes: PDF.length, mimeType: "application/pdf", source: "pdf_text", pageCount: 1,
        text: "JUAN DELA CRUZ ...", ocr: null,
        jobsFound: 0,
        found: { personalInfo: true, education: false, experience: true, skills: true, reasonForLeaving: null },
      },
    });
    expect(extractResume).toHaveBeenCalledWith(expect.any(Buffer), "resume.pdf", "application/pdf");
    expect(storage.uploadFile).toHaveBeenCalledWith(
      "resumes",
      expect.stringMatching(new RegExp(`^drafts/${USER_ID}/[0-9a-f-]{36}\\.pdf$`)),
      expect.any(Buffer),
      "application/pdf",
    );
    expect(extractResume.mock.invocationCallOrder[0]).toBeLessThan(storage.uploadFile.mock.invocationCallOrder[0]);
    expect(queries.some((sql) => sql.includes("insert into public.resume_draft"))).toBe(true);
  });

  // Item 83: + the barangay (its code inside the matched city) and the ZIP code, passed as read. The rows are reused
  // (not new uploads): the parse route allows 20 requests a minute and this file is near it.
  it.each([
    ["Bulacan", "Malolos", "Atlag", { provinceCode: "0301400000", cityCode: "0301410000", barangayCode: "0301410002" }], // "City of Malolos" in PSGC
    ["NCR", "Quezon City", "Commonwealth", { provinceCode: "1300000000", cityCode: "1381300000", barangayCode: "1381300002" }], // NCR → Metro Manila (A10)
    ["Pampanga", "Angeles City", "Balibago", { provinceCode: "0305400000", cityCode: "0330100000", barangayCode: "0330100001" }], // HUC under its province
    ["Bulacan", "Baliuag", "Sabang", { provinceCode: "0301400000", cityCode: null, barangayCode: null }], // old spelling: the applicant picks (no city, no barangay guess)
  ])("decision 46: the extracted %s / %s / %s pre-select the PSGC codes", async (province, city, barangay, codes) => {
    extractResume.mockResolvedValue({ ...EXTRACTION, profile: { ...EXTRACTION.profile, province, city, barangay, zipCode: "2009" } });
    const res = await upload();
    expect(res.status).toBe(200);
    expect(res.body.data.profile).toMatchObject({ province, city, barangay, zipCode: "2009", ...codes });
  });

  it("removes the previous draft file when a new resume is parsed", async () => {
    pool.query.mockImplementation(fakeQueries({ draft: { filePath: `drafts/${USER_ID}/old.pdf` } }));
    await upload();
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [`drafts/${USER_ID}/old.pdf`]);
  });

  it("rejects a request without a file", async () => {
    const res = await request(app).post("/api/applicant/resume/parse").set("Authorization", "Bearer token");
    expect(res.status).toBe(400);
    expect(extractResume).not.toHaveBeenCalled();
  });

  it("rejects a file that is not a PDF, DOCX, JPG or PNG (TC-11; decision 43)", async () => {
    const res = await upload(Buffer.from("GIF89a picture"), "resume.gif", "image/gif");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Upload your resume as a PDF, Word (DOCX), JPG or PNG file.");
    expect(extractResume).not.toHaveBeenCalled();
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it("rejects a file named .pdf that is not a PDF", async () => {
    const res = await upload(Buffer.from("not a pdf at all"));
    expect(res.status).toBe(400);
  });

  it("rejects a PDF larger than 10 MB (TC-11)", async () => {
    const big = Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(10 * 1024 * 1024 + 1)]);
    const res = await upload(big);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/10 MB/);
    expect(extractResume).not.toHaveBeenCalled();
  });

  it("passes on the svc message for a scanned PDF and saves nothing (TC-11)", async () => {
    extractResume.mockRejectedValue(validationError("This PDF has no selectable text. Upload a text-based PDF (not a scanned image)."));
    const res = await upload();
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/no selectable text/);
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(queries.some((sql) => sql.includes("resume_draft") && sql.includes("insert"))).toBe(false);
  });

  it("returns 503 when the svc is down", async () => {
    extractResume.mockRejectedValue(svcUnavailable());
    const res = await upload();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("SVC_UNAVAILABLE");
  });

  it("decision 16: with a confirmed profile it stores a replacement draft and returns no profile (no auto-fill)", async () => {
    pool.query.mockImplementation(async (sql, params) => {
      queries.push(sql);
      return fakeQueries({ hasProfile: true })(sql, params);
    });
    const res = await upload();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      warnings: [], fileName: "resume.pdf", yearsExperience: 2.5, skills: ["Cash handling"], jobs: [],
      capture: {
        fileName: "resume.pdf", fileSizeBytes: PDF.length, mimeType: "application/pdf", source: "pdf_text", pageCount: 1,
        text: "JUAN DELA CRUZ ...", ocr: null,
        jobsFound: 0,
        found: { personalInfo: true, education: false, experience: true, skills: true, reasonForLeaving: null },
      },
    });
    expect(extractResume).toHaveBeenCalledWith(expect.any(Buffer), "resume.pdf", "application/pdf");
    expect(queries.some((sql) => sql.includes("insert into public.resume_draft"))).toBe(true);
    expect(queries.some((sql) => /insert into public\.(resume|applicant) /.test(sql))).toBe(false); // nothing replaced yet
  });

  it("is for applicants only", async () => {
    pool.query.mockImplementation(fakeQueries({ account: account({ role: "hr" }) }));
    const res = await upload();
    expect(res.status).toBe(403);
  });
});

describe("decision 43: resume types and the Capture check", () => {
  const DOCX = Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.from("....word/document.xml....")]);
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);
  const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  let queries;

  beforeEach(() => {
    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    queries = [];
    pool.query.mockImplementation(async (sql, params) => {
      queries.push(sql);
      return fakeQueries()(sql, params);
    });
    extractResume.mockResolvedValue(EXTRACTION);
  });

  it.each([
    ["a Word file", DOCX, "resume.docx", "application/octet-stream", DOCX_MIME, "docx"],
    ["a PNG", PNG, "scan.png", "image/png", "image/png", "png"],
    ["a JPG (any browser mimetype)", JPG, "photo.jpg", "application/octet-stream", "image/jpeg", "jpg"],
    ["a PDF", PDF, "resume.pdf", "application/pdf", "application/pdf", "pdf"],
  ])("accepts %s by its bytes; stores it with its real extension and content type; sends the true type to the svc", async (_label, file, name, sentAs, mime, ext) => {
    const res = await upload(file, name, sentAs);
    expect(res.status).toBe(200);
    expect(extractResume).toHaveBeenCalledWith(expect.any(Buffer), name, mime);
    expect(storage.uploadFile).toHaveBeenCalledWith("resumes", expect.stringMatching(new RegExp(`^drafts/${USER_ID}/[0-9a-f-]{36}\\.${ext}$`)), expect.any(Buffer), mime);
    expect(res.body.data.capture.mimeType).toBe(mime);
  });

  it("a renamed file is typed by its bytes (a PNG named .pdf is stored as .png; the svc then refuses the mismatch)", async () => {
    await upload(PNG, "resume.pdf", "application/pdf");
    expect(extractResume).toHaveBeenCalledWith(expect.any(Buffer), "resume.pdf", "image/png");
    expect(storage.uploadFile.mock.calls[0][1]).toMatch(/\.png$/);
  });

  it("a fake 'docx' (a zip without word/document.xml) is refused before the svc", async () => {
    const res = await upload(Buffer.from("PK\u0003\u0004 just a zip"), "resume.docx", DOCX_MIME);
    expect(res.status).toBe(400);
    expect(extractResume).not.toHaveBeenCalled();
  });

  it("capture: an OCR read carries the source, the page count, the text and the confidence summary", async () => {
    const ocr = { meanConfidence: 71.4, lowConfidenceWords: [{ text: "Kabayam", confidence: 41, page: 1, line: 3 }] };
    extractResume.mockResolvedValue({
      ...EXTRACTION,
      source: "ocr",
      pageCount: 2,
      rawText: "JUAN DELA CRUZ\nKabayam Mart",
      ocr,
      profile: { firstName: "JUAN", lastName: "DELA CRUZ", email: "", contactNumber: "" },
      sections: { experience: "Cashier", education: "Baliuag NHS", skills: "" },
    });
    const res = await upload(PNG, "scan.png", "image/png");
    expect(res.body.data.capture).toEqual({
      fileName: "scan.png", fileSizeBytes: PNG.length, mimeType: "image/png", source: "ocr", pageCount: 2,
      text: "JUAN DELA CRUZ\nKabayam Mart", ocr,
      // a name but no email or contact number → personal information not found; no skills section text
      jobsFound: 0,
      found: { personalInfo: false, education: true, experience: true, skills: false, reasonForLeaving: null },
    });
  });

  it("the size and count errors no longer say PDF (errorHandler; the 10 MB upload itself is TC-11 above)", async () => {
    const multer = (await import("multer")).default;
    const { errorHandler } = await import("../src/middleware/errorHandler.js");
    const answer = (code) => {
      const res = { status: vi.fn(() => res), json: vi.fn(() => res), headersSent: false };
      errorHandler(new multer.MulterError(code), {}, res, () => {});
      return res.json.mock.calls[0][0].error.message;
    };
    expect(answer("LIMIT_FILE_SIZE")).toBe("The file is larger than 10 MB. Upload a smaller file.");
    expect(answer("LIMIT_FILE_COUNT")).toBe("Upload one file.");
  });

  it("supporting documents stay PDF only (uploadPdf)", async () => {
    const { uploadPdf } = await import("../src/middleware/upload.js");
    const check = uploadPdf("file")[1];
    expect(() => check({ file: { buffer: PNG, mimetype: "image/png" } }, {}, () => {})).toThrow(
      "Only PDF files are accepted. Save your document as a PDF and try again.", // audit L2: not "your resume"
    );
  });
});
