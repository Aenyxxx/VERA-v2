import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { save, show } from "./employment.controller.js";
import { employmentBodySchema } from "./employment.schemas.js";

// Mounted under /api/applicant (applicant role only). Decision 45: the whole list is saved at once, with the
// applicant's declaration (decision 49); HR reads it on the review sheet (screening), never the client packet.
export const employmentRouter = Router();

employmentRouter.get("/", show);
employmentRouter.put("/", validate({ body: employmentBodySchema }), save);
