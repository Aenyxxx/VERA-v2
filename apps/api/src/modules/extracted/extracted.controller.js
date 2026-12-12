import { getExtracted, lookupSkills } from "./extracted.service.js";

// GET /api/applicant/extracted (decision 44; read-only since decision 66)
export async function show(req, res) {
  res.json({ data: await getExtracted(req.auth.userId) });
}

// POST /api/applicant/skills/lookup { skills } (decision 50 Part B)
export async function lookup(req, res) {
  res.json({ data: await lookupSkills(req.valid.body) });
}
