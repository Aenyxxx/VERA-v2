// Decision 51: job roles, mounted at /admin/job-roles (HR and admin, A14). No delete (deactivate instead).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { create, list, status, update } from "./job-roles.controller.js";
import { jobRoleBodySchema, jobRoleParams, jobRoleStatusSchema, listJobRolesQuery } from "./job-roles.schemas.js";

export const jobRolesRouter = Router();

jobRolesRouter.get("/", validate({ query: listJobRolesQuery }), list);
jobRolesRouter.post("/", validate({ body: jobRoleBodySchema }), create);
jobRolesRouter.patch("/:id", validate({ params: jobRoleParams, body: jobRoleBodySchema }), update);
jobRolesRouter.patch("/:id/status", validate({ params: jobRoleParams, body: jobRoleStatusSchema }), status);
