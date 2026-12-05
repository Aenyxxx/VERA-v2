// Interview routes (TRD §6.2, §6.3). Two routers: the admin one is mounted behind requireRole(admin, hr),
// the applicant one behind requireRole(applicant).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import {
  edit,
  emailPreview,
  interviewers,
  list,
  mine,
  noShow,
  rescheduleApprove,
  rescheduleDecline,
  rescheduleRequest,
  schedule,
  show,
} from "./interviews.controller.js";
import {
  approveRescheduleSchema,
  editSchema,
  emailPreviewSchema,
  idParams,
  listQuery,
  rescheduleRequestSchema,
  scheduleSchema,
} from "./interviews.schemas.js";

export const adminInterviewsRouter = Router();

adminInterviewsRouter.get("/interviewers", interviewers);
adminInterviewsRouter.get("/interviews", validate({ query: listQuery }), list);
adminInterviewsRouter.post("/interviews", validate({ body: scheduleSchema }), schedule);
adminInterviewsRouter.post("/interviews/email-preview", validate({ body: emailPreviewSchema }), emailPreview); // decision 53
adminInterviewsRouter.get("/interviews/:id", validate({ params: idParams }), show); // decision 53
adminInterviewsRouter.patch("/interviews/:id", validate({ params: idParams, body: editSchema }), edit);
adminInterviewsRouter.post("/interviews/:id/no-show", validate({ params: idParams }), noShow);
// Phase 4 (decision 20): answer the applicant's reschedule request
adminInterviewsRouter.post(
  "/interviews/:id/reschedule/approve",
  validate({ params: idParams, body: approveRescheduleSchema }),
  rescheduleApprove,
);
adminInterviewsRouter.post("/interviews/:id/reschedule/decline", validate({ params: idParams }), rescheduleDecline);

export const applicantInterviewsRouter = Router();

applicantInterviewsRouter.get("/", mine);
// Decision 37: no "/:id/confirm" (notify only: the interview is set when HR schedules it)
applicantInterviewsRouter.post("/:id/reschedule-request", validate({ params: idParams, body: rescheduleRequestSchema }), rescheduleRequest);
