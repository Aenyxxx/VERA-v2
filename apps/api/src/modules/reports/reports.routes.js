// Decision 57: Recruitment Reports, mounted at /admin/reports (HR and admin; applicants 403). Read-only.
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { exportCsv, run } from "./reports.controller.js";
import { reportQuery } from "./reports.schemas.js";

export const reportsRouter = Router();

reportsRouter.get("/", validate({ query: reportQuery }), run);
reportsRouter.get("/export.csv", validate({ query: reportQuery }), exportCsv);
