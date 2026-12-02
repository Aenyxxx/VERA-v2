export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB (FR-PROF-01; the API checks again)

/** Client-side check before uploading. Returns an error message, or "" when the file is fine. */
export function pdfProblem(file, maxBytes = MAX_PDF_BYTES) {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!isPdf) return "Only PDF files are accepted. Save your file as a PDF and try again.";
  if (file.size > maxBytes) return "The file is larger than 10 MB. Upload a smaller PDF.";
  return "";
}

// Decision 43: a RESUME may be a PDF, a Word file (DOCX), a JPG or a PNG (read by OCR when it has no text). Supporting
// documents stay PDF only (pdfProblem). The API and the svc check the real type from the file's bytes again.
const RESUME_EXTENSIONS = ["pdf", "docx", "jpg", "jpeg", "png"];

/** The resume dropzone's settings (FileDropzone props). */
export const RESUME_UPLOAD = Object.freeze({
  accept:
    "application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,image/jpeg,.jpg,.jpeg,image/png,.png",
  formatNote: "PDF, Word (DOCX), JPG or PNG, up to 10 MB.",
  inputLabel: "Choose your resume file",
  problem: resumeProblem,
});

/** Client-side check of a resume before uploading: "" when fine, else the message. */
export function resumeProblem(file, maxBytes = MAX_PDF_BYTES) {
  const extension = file.name.toLowerCase().split(".").pop();
  if (!RESUME_EXTENSIONS.includes(extension)) return "Upload your resume as a PDF, Word (DOCX), JPG or PNG file.";
  if (file.size > maxBytes) return "The file is larger than 10 MB. Upload a smaller file.";
  return "";
}
