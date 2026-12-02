// Decision 51: vacancy templates, mounted at /admin/vacancy-templates (HR and admin, A14). No delete (deactivate).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { create, list, show, status, update } from "./templates.controller.js";
import { listTemplatesQuery, templateBodySchema, templateParams, templateStatusSchema } from "./templates.schemas.js";

export const templatesRouter = Router();

templatesRouter.get("/", validate({ query: listTemplatesQuery }), list);
templatesRouter.post("/", validate({ body: templateBodySchema }), create);
templatesRouter.get("/:id", validate({ params: templateParams }), show);
templatesRouter.patch("/:id", validate({ params: templateParams, body: templateBodySchema }), update);
templatesRouter.patch("/:id/status", validate({ params: templateParams, body: templateStatusSchema }), status);
