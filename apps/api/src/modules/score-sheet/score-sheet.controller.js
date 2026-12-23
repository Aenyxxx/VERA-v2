import { getScoreSheet, getScoreSheetPdf, getScoreSheetResume } from "./score-sheet.service.js";

// GET /api/admin/applications/:id/score-sheet → the sheet's content (the page)
export async function show(req, res) {
  res.json({ data: await getScoreSheet(req.valid.params.id) });
}

// GET /api/admin/applications/:id/score-sheet.pdf → the PDF itself (the sheet, then the resume: item 92), built on
// request, never stored or cached. X-Resume: added | word | missing (the page says what happened to the resume).
export async function pdf(req, res) {
  const { fileName, bytes, resume } = await getScoreSheetPdf(req.valid.params.id);
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "X-Resume": resume,
    "Access-Control-Expose-Headers": "Content-Disposition, X-Resume",
    "Cache-Control": "no-store",
  });
  res.send(Buffer.from(bytes));
}

// GET /api/admin/applications/:id/score-sheet/resume → the application's own resume file (item 92: the Word resume's
// second download), streamed by the API, never stored or cached
export async function resume(req, res) {
  const { fileName, mimeType, bytes } = await getScoreSheetResume(req.valid.params.id);
  res.set({
    "Content-Type": mimeType,
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Access-Control-Expose-Headers": "Content-Disposition",
    "Cache-Control": "no-store",
  });
  res.send(Buffer.from(bytes));
}
