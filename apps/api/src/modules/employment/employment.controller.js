import { requestEvidence } from "../consents/consents.repository.js";

import { getEmployment, saveEmployment } from "./employment.service.js";

// GET /api/applicant/employment (decision 45)
export async function show(req, res) {
  res.json({ data: await getEmployment(req.auth.userId) });
}

// PUT /api/applicant/employment { jobs, gapNotes, declarationAccepted: true } (decision 45; declaration: decision 49)
export async function save(req, res) {
  const { jobs, gapNotes } = req.valid.body;
  res.json({ data: await saveEmployment({ userId: req.auth.userId, jobs, gapNotes, evidence: requestEvidence(req) }) });
}
