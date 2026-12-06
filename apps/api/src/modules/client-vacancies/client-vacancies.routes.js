// Decision 59: the client area (/api/client/vacancies). Mounted behind authenticate + requireRole(client) +
// requireClientCompany (routes.js). No route updates or deletes an approval event (append-only).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { approve, changes, list, show } from "./client-vacancies.controller.js";
import { approveSchema, clientVacanciesQuery, clientVacancyIdParams, requestChangesSchema } from "./client-vacancies.schemas.js";

export const clientVacanciesRouter = Router();

clientVacanciesRouter.get("/", validate({ query: clientVacanciesQuery }), list);
clientVacanciesRouter.get("/:id", validate({ params: clientVacancyIdParams }), show);
clientVacanciesRouter.post("/:id/approve", validate({ params: clientVacancyIdParams, body: approveSchema }), approve);
clientVacanciesRouter.post("/:id/request-changes", validate({ params: clientVacancyIdParams, body: requestChangesSchema }), changes);
