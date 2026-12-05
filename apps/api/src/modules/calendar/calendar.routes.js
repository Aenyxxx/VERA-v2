// Decision 53 routes. calendarRouter is mounted at /admin/integrations/google behind requireRole(admin, hr): connect and
// disconnect are admin only (A14). interviewDefaultsRouter is mounted at /admin/interview-defaults. The callback router
// is mounted at /admin/integrations/google/callback BEFORE the admin area (Google's redirect has no bearer token; the
// one-time state minted for an authenticated admin protects it).
import { ROLES } from "@vera/shared";
import { Router } from "express";
import { MemoryStore, rateLimit } from "express-rate-limit";

import { env } from "../../config/env.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { callback, connect, putDefaults, putSettings, remove, status, testInvite } from "./calendar.controller.js";
import { calendarSettingsSchema, interviewDefaultsSchema } from "./calendar.schemas.js";

// The callback does no work without a known one-time state (checked first, in memory); the limit stops guessing.
export const callbackLimitStore = new MemoryStore(); // exported so tests can reset it
const callbackLimit = rateLimit({
  store: callbackLimitStore,
  windowMs: 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (req, res) => res.redirect(302, `${env.WEB_ORIGIN}/admin/settings?tab=calendar&calendar=error&reason=too_many_attempts`),
});

export const calendarCallbackRouter = Router();
calendarCallbackRouter.get("/", callbackLimit, callback);

export const calendarRouter = Router();
calendarRouter.get("/", status);
calendarRouter.post("/connect", requireRole(ROLES.ADMIN), connect);
calendarRouter.delete("/", requireRole(ROLES.ADMIN), remove);
calendarRouter.put("/settings", validate({ body: calendarSettingsSchema }), putSettings);
calendarRouter.post("/test-invite", testInvite);

export const interviewDefaultsRouter = Router();
interviewDefaultsRouter.put("/", validate({ body: interviewDefaultsSchema }), putDefaults);
