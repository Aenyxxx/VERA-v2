import { exportReport, runReport } from "./reports.service.js";

// GET /api/admin/reports
export async function run(req, res) {
  res.json({ data: await runReport(req.valid.query) });
}

// GET /api/admin/reports/export.csv (never stored or cached)
export async function exportCsv(req, res) {
  const { fileName, csv } = await exportReport(req.valid.query);
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Access-Control-Expose-Headers": "Content-Disposition",
    "Cache-Control": "no-store",
  });
  res.send(csv);
}
