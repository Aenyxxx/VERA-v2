// Competency score sheet routes (decision 56, p11; TRD §6.3). Mounted in the admin area only (admin + HR, A16):
// an applicant token gets 403 there, and no applicant router, email or client packet uses this module.
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { pdf, show } from "./score-sheet.controller.js";
import { applicationParams } from "./score-sheet.schemas.js";

export const scoreSheetRouter = Router();

scoreSheetRouter.get("/applications/:id/score-sheet", validate({ params: applicationParams }), show);
scoreSheetRouter.get("/applications/:id/score-sheet.pdf", validate({ params: applicationParams }), pdf);
