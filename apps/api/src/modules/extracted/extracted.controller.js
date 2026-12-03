import { requestEvidence } from "../consents/consents.repository.js";

import { getExtracted, lookupSkills, saveExtracted } from "./extracted.service.js";

// GET /api/applicant/extracted (decision 44)
export async function show(req, res) {
  res.json({ data: await getExtracted(req.auth.userId) });
}

// PUT /api/applicant/extracted { skills, educationLevel, contactNumber, declarationAccepted: true }
export async function save(req, res) {
  const { skills, educationLevel, contactNumber } = req.valid.body;
  res.json({ data: await saveExtracted({ userId: req.auth.userId, skills, educationLevel, contactNumber, evidence: requestEvidence(req) }) });
}

// POST /api/applicant/skills/lookup { skills } (decision 50 Part B)
export async function lookup(req, res) {
  res.json({ data: await lookupSkills(req.valid.body) });
}
