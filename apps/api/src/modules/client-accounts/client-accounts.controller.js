import {
  changeClientAccountStatus,
  createClientAccount,
  getClientAccounts,
  updateClientAccount,
} from "./client-accounts.service.js";

// GET /api/admin/client-accounts?companyId=
export async function list(req, res) {
  res.json({ data: await getClientAccounts(req.valid.query) });
}

// POST /api/admin/client-accounts
export async function create(req, res) {
  res.status(201).json({ data: await createClientAccount(req.auth.userId, req.valid.body) });
}

// PATCH /api/admin/client-accounts/:id
export async function update(req, res) {
  res.json({ data: await updateClientAccount(req.valid.params.id, req.valid.body) });
}

// PATCH /api/admin/client-accounts/:id/status
export async function status(req, res) {
  res.json({ data: await changeClientAccountStatus(req.valid.params.id, req.valid.body.accountStatus) });
}
