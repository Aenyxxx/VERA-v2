// Decision 55 remainder: Settings → Email templates, mounted at /admin/email-templates (HR and admin, A14).
// Item 65: the footer under every email, mounted at /admin/email-footer (its own path, so it never meets PUT /:key).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { footer, list, preview, reset, resetFooterText, save, saveFooterText, status } from "./email-templates.controller.js";
import { footerBody, keyParams, noBody, previewBody, statusBody, templateBody } from "./email-templates.schemas.js";

export const emailTemplatesRouter = Router();

emailTemplatesRouter.get("/", list);
emailTemplatesRouter.put("/:key", validate({ params: keyParams, body: templateBody }), save);
emailTemplatesRouter.post("/:key/reset", validate({ params: keyParams, body: noBody }), reset);
emailTemplatesRouter.patch("/:key/status", validate({ params: keyParams, body: statusBody }), status);
emailTemplatesRouter.post("/:key/preview", validate({ params: keyParams, body: previewBody }), preview);

export const emailFooterRouter = Router();

emailFooterRouter.get("/", footer);
emailFooterRouter.put("/", validate({ body: footerBody }), saveFooterText);
emailFooterRouter.post("/reset", validate({ body: noBody }), resetFooterText);
