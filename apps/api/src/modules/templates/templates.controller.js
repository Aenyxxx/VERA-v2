import { changeTemplateStatus, createTemplate, editTemplate, getTemplate, searchTemplates } from "./templates.service.js";

// GET /api/admin/vacancy-templates?search=&jobRoleId=&status=
export async function list(req, res) {
  res.json({ data: await searchTemplates(req.valid.query) });
}

// GET /api/admin/vacancy-templates/:id
export async function show(req, res) {
  res.json({ data: await getTemplate(req.valid.params.id) });
}

// POST /api/admin/vacancy-templates
export async function create(req, res) {
  res.status(201).json({ data: await createTemplate(req.valid.body, req.auth.userId) });
}

// PATCH /api/admin/vacancy-templates/:id
export async function update(req, res) {
  res.json({ data: await editTemplate(req.valid.params.id, req.valid.body, req.auth.userId) });
}

// PATCH /api/admin/vacancy-templates/:id/status
export async function status(req, res) {
  res.json({ data: await changeTemplateStatus(req.valid.params.id, req.valid.body, req.auth.userId) });
}
