// Decision 55 remainder: Settings → Email templates, mounted at /admin/email-templates (HR and admin, A14).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { list, preview, reset, save, status } from "./email-templates.controller.js";
import { keyParams, noBody, statusBody, templateBody } from "./email-templates.schemas.js";

export const emailTemplatesRouter = Router();

emailTemplatesRouter.get("/", list);
emailTemplatesRouter.put("/:key", validate({ params: keyParams, body: templateBody }), save);
emailTemplatesRouter.post("/:key/reset", validate({ params: keyParams, body: noBody }), reset);
emailTemplatesRouter.patch("/:key/status", validate({ params: keyParams, body: statusBody }), status);
emailTemplatesRouter.post("/:key/preview", validate({ params: keyParams, body: templateBody }), preview);
