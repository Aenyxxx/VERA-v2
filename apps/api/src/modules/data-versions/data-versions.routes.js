import { Router } from "express";
import { z } from "zod";

import { validate } from "../../middleware/validate.js";

import { history, historyResumeUrl } from "./data-versions.controller.js";

// Mounted on the staff router (HR and admin). Decision 44: the applicant's data versions for one application.
export const dataVersionsRouter = Router();

const idParams = z.object({ id: z.uuid("Application not found.") });
const versionQuery = z.object({ version: z.enum(["first", "latest"], "Choose the first or the latest version.") });

dataVersionsRouter.get("/applications/:id/history", validate({ params: idParams }), history);
dataVersionsRouter.get("/applications/:id/history/resume-url", validate({ params: idParams, query: versionQuery }), historyResumeUrl);
