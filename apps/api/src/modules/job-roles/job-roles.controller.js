import { changeJobRoleStatus, createJobRole, editJobRole, getJobRoles } from "./job-roles.service.js";

// GET /api/admin/job-roles?status=
export async function list(req, res) {
  res.json({ data: await getJobRoles(req.valid.query) });
}

// POST /api/admin/job-roles
export async function create(req, res) {
  res.status(201).json({ data: await createJobRole(req.valid.body, req.auth.userId) });
}

// PATCH /api/admin/job-roles/:id
export async function update(req, res) {
  res.json({ data: await editJobRole(req.valid.params.id, req.valid.body, req.auth.userId) });
}

// PATCH /api/admin/job-roles/:id/status
export async function status(req, res) {
  res.json({ data: await changeJobRoleStatus(req.valid.params.id, req.valid.body, req.auth.userId) });
}
