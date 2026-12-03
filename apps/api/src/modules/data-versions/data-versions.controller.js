import { getHistoryResumeUrl, getResumeHistory } from "./data-versions.service.js";

// GET /api/admin/applications/:id/history (decision 44, p6)
export async function history(req, res) {
  res.json({ data: await getResumeHistory(req.valid.params.id) });
}

// GET /api/admin/applications/:id/history/resume-url?version=first|latest
export async function historyResumeUrl(req, res) {
  res.json({ data: await getHistoryResumeUrl(req.valid.params.id, req.valid.query.version) });
}
