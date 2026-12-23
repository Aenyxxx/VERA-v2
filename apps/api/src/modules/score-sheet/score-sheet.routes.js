// Competency score sheet routes (decision 56, p11; TRD §6.3). Mounted in the admin area only (admin + HR, A16):
// an applicant or client token gets 403 there, and no applicant or client router, email or notice uses this module.
// Item 92: the PDF carries the resume and replaces the removed endorsement packet; /resume is the Word resume's
// second download.
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { pdf, resume, show } from "./score-sheet.controller.js";
import { applicationParams } from "./score-sheet.schemas.js";

export const scoreSheetRouter = Router();

scoreSheetRouter.get("/applications/:id/score-sheet", validate({ params: applicationParams }), show);
scoreSheetRouter.get("/applications/:id/score-sheet.pdf", validate({ params: applicationParams }), pdf);
scoreSheetRouter.get("/applications/:id/score-sheet/resume", validate({ params: applicationParams }), resume);
