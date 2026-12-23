// Endorsement Management routes (TRD §6.3, S16 + Phase 2), mounted on the admin area (admin + HR only).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import {
  advance,
  finalInterview,
  list,
  outcome,
  print,
  remove,
  show,
  trainingFailed,
} from "./endorsements.controller.js";
import {
  advanceSchema,
  endorsementParams,
  finalInterviewSchema,
  itemParams,
  noBody,
  outcomeSchema,
  removeSchema,
  vacancyParams,
} from "./endorsements.schemas.js";

export const endorsementsRouter = Router();

endorsementsRouter.get("/endorsements", list);
endorsementsRouter.get("/endorsements/print/:endorsementId", validate({ params: endorsementParams }), print); // before /:vacancyId
endorsementsRouter.get("/endorsements/:vacancyId", validate({ params: vacancyParams }), show);
// Decision 39-3: POST /endorsements (Create endorsement) removed → 404; Notify on the Ranking tab creates each batch.
endorsementsRouter.post("/endorsement-items/:id/final-interview", validate({ params: itemParams, body: finalInterviewSchema }), finalInterview);
// Decision 37C: one client stage forward (replaces /for-hiring) and Training failed at For training (by item)
endorsementsRouter.post("/endorsement-items/:id/advance", validate({ params: itemParams, body: advanceSchema }), advance);
endorsementsRouter.post("/endorsement-items/:id/training-failed", validate({ params: itemParams, body: noBody }), trainingFailed);
endorsementsRouter.patch("/endorsement-items/:id/outcome", validate({ params: itemParams, body: outcomeSchema }), outcome);
// Item 92: GET /applications/:id/packet (decisions 21, 33) removed → 404. The score sheet PDF with the resume replaces
// the endorsement packet (modules/score-sheet).
// Decision 39-3: Remove at the final interview (by item; replaces /applications/:id/remove-from-endorsement → 404)
endorsementsRouter.post("/endorsement-items/:id/remove", validate({ params: itemParams, body: removeSchema }), remove);
