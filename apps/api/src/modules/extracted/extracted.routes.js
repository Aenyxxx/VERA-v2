import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { lookup, show } from "./extracted.controller.js";
import { skillLookupSchema } from "./extracted.schemas.js";

// Mounted under /api/applicant (applicant role only). Decision 44: the applicant's confirmed skills, read-only on My
// Profile since decision 66 (skills change only at the review after an upload; the PUT was removed, so it answers 404).
export const extractedRouter = Router();

extractedRouter.get("/", show);

// Mounted under /api/applicant/skills (applicant role only). Decision 50 Part B: the chips' labels (mapped / not in the bank).
export const skillLookupRouter = Router();

skillLookupRouter.post("/lookup", validate({ body: skillLookupSchema }), lookup);
