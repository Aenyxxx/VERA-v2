import { listRubric } from "./competencies.repository.js";
import { getLog, getProfile, saveProfile } from "./competencies.service.js";

// GET /api/admin/competencies — the Competency Profile's active items by section (the vacancy form, check scripts)
export async function list(req, res) {
  res.json({ data: await listRubric() });
}

// GET /api/admin/competency-profile — decision 54 (p10): sections, default weights, active items, page version
export async function showProfile(req, res) {
  res.json({ data: await getProfile() });
}

// PUT /api/admin/competency-profile — decision 54: one save for the whole page (HR and admin, A14)
export async function updateProfile(req, res) {
  res.json({ data: await saveProfile(req.auth.userId, req.valid.body) });
}

// GET /api/admin/competency-profile/log?page= — decision 54: the edit log (audit_log, newest first)
export async function log(req, res) {
  res.json(await getLog(req.valid.query));
}
