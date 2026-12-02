// Decision 52: HR's early reapply, mounted at /admin/applicants (HR and admin, A14).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { grant, show } from "./early-reapply.controller.js";
import { applicantParams, earlyReapplySchema } from "./early-reapply.schemas.js";

export const earlyReapplyRouter = Router();

earlyReapplyRouter.get("/:applicantId/reapply", validate({ params: applicantParams }), show);
earlyReapplyRouter.post("/:applicantId/reapply-exceptions", validate({ params: applicantParams, body: earlyReapplySchema }), grant);
