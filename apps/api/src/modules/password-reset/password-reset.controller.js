import { requestCode, savePassword, verifyCode } from "./password-reset.service.js";

// POST /api/auth/password-reset/request
export async function request(req, res) {
  res.json({ data: await requestCode(req.valid.body.email) });
}

// POST /api/auth/password-reset/verify
export async function verify(req, res) {
  const { email, code } = req.valid.body;
  res.json({ data: await verifyCode(email, code) });
}

// POST /api/auth/password-reset/save
export async function save(req, res) {
  const { ticket, password } = req.valid.body;
  res.json({ data: await savePassword(ticket, password) });
}
