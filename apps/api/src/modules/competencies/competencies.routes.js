import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { list, log, showProfile, updateProfile } from "./competencies.controller.js";
import { logQuerySchema, profileSchema } from "./competencies.schemas.js";

export const competenciesRouter = Router();

competenciesRouter.get("/", list);

// Decision 54 (p10): the editable Competency Profile, mounted at /admin/competency-profile (HR and admin, A14).
export const competencyProfileRouter = Router();

competencyProfileRouter.get("/", showProfile);
competencyProfileRouter.put("/", validate({ body: profileSchema }), updateProfile);
competencyProfileRouter.get("/log", validate({ query: logQuerySchema }), log);
