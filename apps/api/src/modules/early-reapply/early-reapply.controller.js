import { getApplicantReapply, grantEarlyReapply } from "./early-reapply.service.js";

// GET /api/admin/applicants/:applicantId/reapply
export async function show(req, res) {
  res.json({ data: await getApplicantReapply(req.valid.params.applicantId) });
}

// POST /api/admin/applicants/:applicantId/reapply-exceptions
export async function grant(req, res) {
  res.status(201).json({ data: await grantEarlyReapply(req.valid.params.applicantId, req.valid.body, req.auth.userId) });
}
