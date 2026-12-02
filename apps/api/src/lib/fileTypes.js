// Decision 43: the file types a RESUME may be (supporting documents stay PDF only). The type comes from the file's
// first bytes, never from the browser's mimetype or the name; the svc checks again that the name agrees (EXT-01).

export const RESUME_TYPES = Object.freeze({
  pdf: Object.freeze({ mime: "application/pdf", ext: "pdf", label: "PDF" }),
  docx: Object.freeze({
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ext: "docx",
    label: "Word (DOCX)",
  }),
  jpg: Object.freeze({ mime: "image/jpeg", ext: "jpg", label: "JPG" }),
  png: Object.freeze({ mime: "image/png", ext: "png", label: "PNG" }),
});

export const RESUME_TYPE_MESSAGE = "Upload your resume as a PDF, Word (DOCX), JPG or PNG file.";

const PDF = Buffer.from("%PDF");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = Buffer.from([0xff, 0xd8, 0xff]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/** The resume type of these bytes, or null. A DOCX is a zip that names its word/document.xml part. */
export function resumeTypeOf(buffer) {
  if (buffer.subarray(0, 4).equals(PDF)) return RESUME_TYPES.pdf;
  if (buffer.subarray(0, 8).equals(PNG)) return RESUME_TYPES.png;
  if (buffer.subarray(0, 3).equals(JPG)) return RESUME_TYPES.jpg;
  if (buffer.subarray(0, 4).equals(ZIP) && buffer.includes("word/document.xml")) return RESUME_TYPES.docx;
  return null;
}

/** The type of a stored resume from its storage path's extension (resumes before 43 are all .pdf). */
export function resumeTypeOfPath(filePath) {
  const ext = String(filePath).split(".").pop().toLowerCase();
  return Object.values(RESUME_TYPES).find((t) => t.ext === ext) ?? RESUME_TYPES.pdf;
}
