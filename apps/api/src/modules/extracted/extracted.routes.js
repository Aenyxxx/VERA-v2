import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { lookup, save, show } from "./extracted.controller.js";
import { extractedBodySchema, skillLookupSchema } from "./extracted.schemas.js";

// Mounted under /api/applicant (applicant role only). Decision 44: Review extracted details — skills, education,
// contact; Save asks for the declaration (decision 49) and adds a data version.
export const extractedRouter = Router();

extractedRouter.get("/", show);
extractedRouter.put("/", validate({ body: extractedBodySchema }), save);

// Mounted under /api/applicant/skills (applicant role only). Decision 50 Part B: the chips' labels (mapped / not in the bank).
export const skillLookupRouter = Router();

skillLookupRouter.post("/lookup", validate({ body: skillLookupSchema }), lookup);
