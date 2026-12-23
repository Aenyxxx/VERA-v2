// Items 93 + 94: Forgot password. Public (no bearer token: the user is not signed in), so it is mounted before every
// signed-in area; the service reads and checks the account's role and status at each step instead of requireRole.
import { Router } from "express";
import { MemoryStore, rateLimit } from "express-rate-limit";

import { validate } from "../../middleware/validate.js";

import { request, save, verify } from "./password-reset.controller.js";
import { requestCodeSchema, savePasswordSchema, verifyCodeSchema } from "./password-reset.schemas.js";
import { TOO_MANY } from "./password-reset.service.js";

// Per visitor and minute: each code is an email (request), and the code and ticket must not be guessed.
export const resetRequestLimitStore = new MemoryStore(); // exported so tests can reset them
export const resetVerifyLimitStore = new MemoryStore();
export const resetSaveLimitStore = new MemoryStore();

const perMinute = (store, limit) =>
  rateLimit({
    store,
    windowMs: 60_000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: { code: "BUSINESS_RULE", message: TOO_MANY } },
  });

export const passwordResetRouter = Router();
passwordResetRouter.post("/request", perMinute(resetRequestLimitStore, 5), validate({ body: requestCodeSchema }), request);
passwordResetRouter.post("/verify", perMinute(resetVerifyLimitStore, 10), validate({ body: verifyCodeSchema }), verify);
passwordResetRouter.post("/save", perMinute(resetSaveLimitStore, 10), validate({ body: savePasswordSchema }), save);
