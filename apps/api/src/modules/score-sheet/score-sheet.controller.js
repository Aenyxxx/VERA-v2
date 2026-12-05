import { getScoreSheet, getScoreSheetPdf } from "./score-sheet.service.js";

// GET /api/admin/applications/:id/score-sheet → the sheet's content (the page)
export async function show(req, res) {
  res.json({ data: await getScoreSheet(req.valid.params.id) });
}

// GET /api/admin/applications/:id/score-sheet.pdf → the PDF itself, built on request, never stored or cached
export async function pdf(req, res) {
  const { fileName, bytes } = await getScoreSheetPdf(req.valid.params.id);
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Access-Control-Expose-Headers": "Content-Disposition",
    "Cache-Control": "no-store",
  });
  res.send(Buffer.from(bytes));
}
