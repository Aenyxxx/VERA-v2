import { Router } from "express";
import { z } from "zod";

import { validate } from "../../middleware/validate.js";

import { copy, create, defaults, list, pastPostings, sendApproval, show, statusAction, update } from "./vacancies.controller.js";
import { listVacanciesQuery, pastPostingsQuery, reopenSchema, vacancyIdParams, vacancySchema } from "./vacancies.schemas.js";

export const vacanciesRouter = Router();

const noBody = z.object({}).optional().default({});

vacanciesRouter.get("/defaults", defaults);
vacanciesRouter.get("/past-postings", validate({ query: pastPostingsQuery }), pastPostings); // decision 51, before /:id
vacanciesRouter.get("/", validate({ query: listVacanciesQuery }), list);
vacanciesRouter.post("/", validate({ body: vacancySchema }), create);
vacanciesRouter.get("/:id", validate({ params: vacancyIdParams }), show);
vacanciesRouter.get("/:id/copy", validate({ params: vacancyIdParams }), copy); // decision 51
vacanciesRouter.patch("/:id", validate({ params: vacancyIdParams }), update);
vacanciesRouter.post("/:id/publish", validate({ params: vacancyIdParams, body: noBody }), statusAction("publish"));
vacanciesRouter.post("/:id/close", validate({ params: vacancyIdParams, body: noBody }), statusAction("close"));
vacanciesRouter.post("/:id/reopen", validate({ params: vacancyIdParams, body: reopenSchema }), statusAction("reopen"));
vacanciesRouter.post("/:id/archive", validate({ params: vacancyIdParams, body: noBody }), statusAction("archive"));
vacanciesRouter.post("/:id/unarchive", validate({ params: vacancyIdParams, body: noBody }), statusAction("unarchive")); // decision 40-5
vacanciesRouter.post("/:id/send-for-approval", validate({ params: vacancyIdParams, body: noBody }), sendApproval); // decision 59
