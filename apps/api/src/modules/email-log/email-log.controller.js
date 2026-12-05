import { exportEmailLog, getEmailLog } from "./email-log.service.js";

// GET /api/admin/email-log
export async function list(req, res) {
  res.json(await getEmailLog(req.valid.query));
}

// GET /api/admin/email-log/export.csv (never stored or cached)
export async function exportCsv(req, res) {
  const { fileName, csv } = await exportEmailLog(req.valid.query);
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Access-Control-Expose-Headers": "Content-Disposition",
    "Cache-Control": "no-store",
  });
  res.send(csv);
}
