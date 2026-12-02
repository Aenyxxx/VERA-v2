import { getEffectiveRule, getReapplyRules, setCompanyRule, setDefaultRule, useDefaultRule } from "./reapply-rules.service.js";

// GET /api/admin/reapply-rules
export async function list(req, res) {
  res.json({ data: await getReapplyRules() });
}

// PUT /api/admin/reapply-rules/default
export async function putDefault(req, res) {
  res.json({ data: await setDefaultRule(req.valid.body, req.auth.userId) });
}

// GET /api/admin/reapply-rules/companies/:companyId (the rule a new vacancy of this client copies)
export async function showCompany(req, res) {
  res.json({ data: await getEffectiveRule(req.valid.params.companyId) });
}

// PUT /api/admin/reapply-rules/companies/:companyId
export async function putCompany(req, res) {
  res.json({ data: await setCompanyRule(req.valid.params.companyId, req.valid.body, req.auth.userId) });
}

// DELETE /api/admin/reapply-rules/companies/:companyId (back to the default rule)
export async function removeCompany(req, res) {
  res.json({ data: await useDefaultRule(req.valid.params.companyId, req.auth.userId) });
}
