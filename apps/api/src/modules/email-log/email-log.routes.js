// Decision 55 remainder: Settings → Email log, mounted at /admin/email-log (HR and admin, A14).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { exportCsv, list } from "./email-log.controller.js";
import { logFilters, logQuery } from "./email-log.schemas.js";

export const emailLogRouter = Router();

emailLogRouter.get("/", validate({ query: logQuery }), list);
emailLogRouter.get("/export.csv", validate({ query: logFilters }), exportCsv);
