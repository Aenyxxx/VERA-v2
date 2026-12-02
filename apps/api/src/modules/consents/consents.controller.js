import { requestEvidence } from "./consents.repository.js";
import { changeTalentPoolOptIn } from "./consents.service.js";

// PATCH /api/applicant/consents/talent-pool { optIn }
export async function updateTalentPool(req, res) {
  const result = await changeTalentPoolOptIn({ userId: req.auth.userId, optIn: req.valid.body.optIn, evidence: requestEvidence(req) });
  res.json({ data: result });
}
