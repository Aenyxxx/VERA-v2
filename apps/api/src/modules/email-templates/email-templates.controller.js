import { getTemplates, previewTemplate, resetTemplate, saveTemplate, setTemplateStatus } from "./email-templates.service.js";

// GET /api/admin/email-templates
export async function list(req, res) {
  res.json({ data: await getTemplates() });
}

// PUT /api/admin/email-templates/:key
export async function save(req, res) {
  res.json({ data: await saveTemplate(req.auth.userId, req.valid.params.key, req.valid.body) });
}

// POST /api/admin/email-templates/:key/reset
export async function reset(req, res) {
  res.json({ data: await resetTemplate(req.auth.userId, req.valid.params.key) });
}

// PATCH /api/admin/email-templates/:key/status
export async function status(req, res) {
  res.json({ data: await setTemplateStatus(req.auth.userId, req.valid.params.key, req.valid.body) });
}

// POST /api/admin/email-templates/:key/preview (read-only)
export async function preview(req, res) {
  res.json({ data: previewTemplate(req.valid.params.key, req.valid.body) });
}
