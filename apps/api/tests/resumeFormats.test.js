// Decision 43: resume types by their bytes (lib/fileTypes.js), resume.mime_type from the stored file, and
// resume_extraction.extraction_source / ocr_confidence (never stored with a non-OCR source: the DB check would refuse).
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { RESUME_TYPES, resumeTypeOf, resumeTypeOfPath } from "../src/lib/fileTypes.js";
import { insertExtraction, insertResume } from "../src/modules/applicant-profile/applicant-profile.repository.js";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

describe("resume types by their first bytes", () => {
  it.each([
    ["a PDF", Buffer.from("%PDF-1.7 ..."), "application/pdf"],
    ["a PNG", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), "image/png"],
    ["a JPG", Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0]), "image/jpeg"],
    ["a DOCX", Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.from("..word/document.xml..")]), DOCX_MIME],
  ])("%s", (_label, bytes, mime) => {
    expect(resumeTypeOf(bytes).mime).toBe(mime);
  });

  it.each([
    ["a zip that is not Word", Buffer.from("PK\u0003\u0004 xl/workbook.xml")],
    ["a GIF", Buffer.from("GIF89a")],
    ["text", Buffer.from("hello")],
    ["an old .doc", Buffer.from([0xd0, 0xcf, 0x11, 0xe0])],
  ])("%s is not a resume type", (_label, bytes) => {
    expect(resumeTypeOf(bytes)).toBeNull();
  });

  it("the stored file's extension gives the type back (resumes before 43 are .pdf)", () => {
    expect(resumeTypeOfPath("p1/abc.docx")).toBe(RESUME_TYPES.docx);
    expect(resumeTypeOfPath("p1/abc.jpg")).toBe(RESUME_TYPES.jpg);
    expect(resumeTypeOfPath("p1/abc.png")).toBe(RESUME_TYPES.png);
    expect(resumeTypeOfPath("p1/abc.pdf")).toBe(RESUME_TYPES.pdf);
    expect(resumeTypeOfPath("odd")).toBe(RESUME_TYPES.pdf);
  });
});

describe("what is stored", () => {
  const client = () => ({ query: vi.fn().mockResolvedValue({ rows: [{ resumeId: "r-1" }] }) });

  it.each([
    ["p1/a.pdf", "application/pdf"],
    ["p1/a.docx", DOCX_MIME],
    ["p1/a.jpg", "image/jpeg"],
    ["p1/a.png", "image/png"],
  ])("resume %s → mime_type %s", async (filePath, mime) => {
    const db = client();
    await insertResume(db, { applicantId: "p1", filePath, originalFilename: "x", fileSizeBytes: 10 });
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain("(applicant_id, file_path, original_filename, file_size_bytes, mime_type)");
    expect(params).toEqual(["p1", filePath, "x", 10, mime]);
  });

  it("OCR: extraction_source ocr and the confidence summary", async () => {
    const db = client();
    const ocr = { meanConfidence: 71.4, lowConfidenceWords: [{ text: "Kabayam", confidence: 41, page: 1, line: 3 }] };
    await insertExtraction(db, "r-1", { rawText: "x", standardizedText: "x", source: "ocr", ocr });
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain("extractor_version, extraction_source, ocr_confidence)");
    expect(params.slice(-2)).toEqual(["ocr", JSON.stringify(ocr)]);
  });

  it.each([
    ["an extraction made before 43 (no source)", {}, "pdf_text"],
    ["a text PDF", { source: "pdf_text", ocr: null }, "pdf_text"],
    ["a DOCX", { source: "docx", ocr: null }, "docx"],
    ["a non-OCR source that somehow carries ocr", { source: "docx", ocr: { meanConfidence: 1, lowConfidenceWords: [] } }, "docx"],
  ])("%s → source %s, ocr_confidence null", async (_label, extra, source) => {
    const db = client();
    await insertExtraction(db, "r-1", { rawText: "x", standardizedText: "x", ...extra });
    expect(db.query.mock.calls[0][1].slice(-2)).toEqual([source, null]);
  });
});

describe("migration 20261206009500_v2_resume_formats (static check)", () => {
  const sql = readFileSync(path.join(import.meta.dirname, "../../../supabase/migrations/20261206009500_v2_resume_formats.sql"), "utf8")
    .replace(/--.*$/gm, "")
    .replace(/\s+/g, " ");

  it("one transaction, sorts after the reapply rules (20261206009000)", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    expect(["20261206009500", "20261206009000"].sort()[1]).toBe("20261206009500");
  });

  it("extraction_source (default pdf_text, 3 values) and ocr_confidence only with ocr", () => {
    expect(sql).toContain("add column if not exists extraction_source text not null default 'pdf_text'");
    expect(sql).toContain("add column if not exists ocr_confidence jsonb;");
    expect(sql).toContain("check (extraction_source in ('pdf_text', 'docx', 'ocr'))");
    expect(sql).toContain("check (ocr_confidence is null or (extraction_source = 'ocr' and jsonb_typeof(ocr_confidence) = 'object'))");
  });

  it("the resumes bucket takes the 4 types; documents are not touched", () => {
    expect(sql).toContain(
      `set allowed_mime_types = array[ 'application/pdf', '${DOCX_MIME}', 'image/jpeg', 'image/png'] where id = 'resumes';`,
    );
    expect(sql).not.toMatch(/'documents'/);
    for (const t of Object.values(RESUME_TYPES)) expect(sql).toContain(`'${t.mime}'`);
  });
});
