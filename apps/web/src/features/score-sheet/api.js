import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

import { api, saveFile } from "@/lib/apiClient";

/**
 * Decision 56: GET /api/admin/applications/:id/score-sheet → the sheet's content (HR and admin; stored scores only).
 * 409 when the application has no evaluation yet (the page then shows its not-evaluated state).
 */
export function useScoreSheet(applicationId) {
  return useQuery({
    queryKey: ["score-sheet", applicationId],
    queryFn: () => api.get(`/admin/applications/${applicationId}/score-sheet`),
    enabled: Boolean(applicationId),
  });
}

/**
 * GET /api/admin/applications/:id/score-sheet.pdf → { blob, filename, headers } (built on request, never stored).
 * Item 92: the sheet, then the application's own resume; `X-Resume` says what happened to the resume.
 */
export function downloadScoreSheet(applicationId) {
  return api.download(`/admin/applications/${applicationId}/score-sheet.pdf`);
}

/** Item 92: GET /api/admin/applications/:id/score-sheet/resume → the Word resume itself (the second download). */
export function downloadScoreSheetResume(applicationId) {
  return api.download(`/admin/applications/${applicationId}/score-sheet/resume`);
}

export const RESUME_WORD_MESSAGE = "The resume is a Word file, so it was downloaded as a second file.";
export const RESUME_MISSING_MESSAGE =
  "The score sheet was downloaded, but the resume could not be added. Check the resume in Resume Screening.";

/**
 * Item 92: Download PDF (the score sheet page and the board's Printable pages menu). Saves the PDF; a Word resume
 * (X-Resume: word) follows as a second download (browsers may ask once to allow several downloads); a resume that could
 * not be added (X-Resume: missing) shows a warning. Any error is shown as a toast (a lost connection: the item 87
 * message). Returns "added" | "word" | "missing" | "error".
 */
export async function saveScoreSheet(applicationId) {
  let file;
  try {
    file = await downloadScoreSheet(applicationId);
  } catch (error) {
    toast.error(error.message);
    return "error";
  }
  saveFile(file);
  const resume = file.headers?.get("X-Resume") ?? "added";
  if (resume === "missing") {
    toast.warning(RESUME_MISSING_MESSAGE);
  } else if (resume === "word") {
    try {
      saveFile(await downloadScoreSheetResume(applicationId));
      toast.info(RESUME_WORD_MESSAGE);
    } catch (error) {
      toast.error(`The score sheet was downloaded. The Word resume was not: ${error.message}`);
      return "error";
    }
  }
  return resume;
}
