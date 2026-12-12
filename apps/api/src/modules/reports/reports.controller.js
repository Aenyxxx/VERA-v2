import { deployedList, exportDeployed, exportReport, runReport } from "./reports.service.js";

/** Sends a CSV download (never stored or cached). */
function sendCsv(res, { fileName, csv }) {
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Access-Control-Expose-Headers": "Content-Disposition",
    "Cache-Control": "no-store",
  });
  res.send(csv);
}

// GET /api/admin/reports
export async function run(req, res) {
  res.json({ data: await runReport(req.valid.query) });
}

// GET /api/admin/reports/export.csv
export async function exportCsv(req, res) {
  sendCsv(res, await exportReport(req.valid.query));
}

// GET /api/admin/reports/deployed (decision 64: the Deployed list, with names)
export async function deployed(req, res) {
  res.json({ data: await deployedList(req.valid.query) });
}

// GET /api/admin/reports/deployed.csv (decision 64)
export async function exportDeployedCsv(req, res) {
  sendCsv(res, await exportDeployed(req.valid.query));
}
