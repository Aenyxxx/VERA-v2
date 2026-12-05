import { env } from "../../config/env.js";

import { callbackQuery } from "./calendar.schemas.js";
import {
  disconnect,
  finishConnect,
  getCalendarStatus,
  saveCalendarSettings,
  saveInterviewDefaults,
  sendTestInvite,
  startConnect,
} from "./calendar.service.js";

// GET /api/admin/integrations/google
export async function status(req, res) {
  res.json({ data: await getCalendarStatus() });
}

// POST /api/admin/integrations/google/connect (admin)
export async function connect(req, res) {
  res.json({ data: startConnect(req.auth.userId) });
}

// GET /api/admin/integrations/google/callback (Google's redirect; no bearer token: the state decides)
export async function callback(req, res) {
  const parsed = callbackQuery.safeParse(req.query ?? {});
  let to;
  try {
    to = parsed.success ? await finishConnect(parsed.data) : `${env.WEB_ORIGIN}/admin/settings?tab=calendar&calendar=error&reason=bad_request`;
  } catch {
    to = `${env.WEB_ORIGIN}/admin/settings?tab=calendar&calendar=error&reason=failed`;
  }
  res.set("Cache-Control", "no-store").redirect(302, to);
}

// DELETE /api/admin/integrations/google (admin)
export async function remove(req, res) {
  res.json({ data: await disconnect() });
}

// PUT /api/admin/integrations/google/settings
export async function putSettings(req, res) {
  res.json({ data: await saveCalendarSettings(req.auth.userId, req.valid.body) });
}

// POST /api/admin/integrations/google/test-invite
export async function testInvite(req, res) {
  res.json({ data: await sendTestInvite(req.auth.email) });
}

// PUT /api/admin/interview-defaults
export async function putDefaults(req, res) {
  res.json({ data: await saveInterviewDefaults(req.auth.userId, req.valid.body) });
}
