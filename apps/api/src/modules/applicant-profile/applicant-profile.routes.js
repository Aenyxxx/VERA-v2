import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { confirm, show, update } from "./applicant-profile.controller.js";
import { confirmBodySchema, profileBodySchema } from "./applicant-profile.schemas.js";

export const applicantProfileRouter = Router();

// Decision 49 Part B: confirm and edit require declarationAccepted: true (400 otherwise); the API stores it.
applicantProfileRouter.get("/", show);
applicantProfileRouter.patch("/", validate({ body: profileBodySchema }), update);
applicantProfileRouter.post("/confirm", validate({ body: confirmBodySchema }), confirm); // decision 44: + skills
