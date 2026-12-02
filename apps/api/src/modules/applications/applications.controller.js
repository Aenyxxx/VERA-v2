import { requestEvidence } from "../consents/consents.repository.js";

import { applyToVacancy, getMyApplications } from "./applications.service.js";

// POST /api/applicant/applications { vacancyId, applicantType, attachDocumentIds?, declarationAccepted: true }
export async function apply(req, res) {
  const { declarationAccepted: _accepted, ...body } = req.valid.body;
  res.status(201).json({ data: await applyToVacancy(req.auth.userId, body, requestEvidence(req)) });
}

// GET /api/applicant/applications
export async function list(req, res) {
  res.json({ data: await getMyApplications(req.auth.userId) });
}
