// Decision 57: Recruitment Reports, mounted at /admin/reports (HR and admin; applicants 403). Read-only.
// Decision 64: the Deployed list (names) and its CSV, same query string; the other two routes never return names.
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { deployed, exportCsv, exportDeployedCsv, run } from "./reports.controller.js";
import { reportQuery } from "./reports.schemas.js";

export const reportsRouter = Router();

reportsRouter.get("/", validate({ query: reportQuery }), run);
reportsRouter.get("/export.csv", validate({ query: reportQuery }), exportCsv);
reportsRouter.get("/deployed", validate({ query: reportQuery }), deployed);
reportsRouter.get("/deployed.csv", validate({ query: reportQuery }), exportDeployedCsv);
