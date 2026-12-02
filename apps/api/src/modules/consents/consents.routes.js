import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { updateTalentPool } from "./consents.controller.js";
import { talentPoolSchema } from "./consents.schemas.js";

// Mounted under /api/applicant (applicant role only).
export const consentsRouter = Router();

consentsRouter.patch("/talent-pool", validate({ body: talentPoolSchema }), updateTalentPool);
