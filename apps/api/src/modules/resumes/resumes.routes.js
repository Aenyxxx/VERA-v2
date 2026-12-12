import { Router } from "express";
import { rateLimit } from "express-rate-limit";

import { uploadResume } from "../../middleware/upload.js";
import { validate } from "../../middleware/validate.js";

import { parse, replace, show, url } from "./resumes.controller.js";
import { replaceBodySchema } from "./resumes.schemas.js";

export const resumesRouter = Router();

// TRD §7.3: parsing is expensive (svc + storage), so at most 20 requests per minute per IP.
const parseLimit = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "BUSINESS_RULE", message: "Too many uploads. Wait a minute and try again." } },
});

resumesRouter.get("/", show);
resumesRouter.get("/url", url);
resumesRouter.post("/parse", parseLimit, uploadResume("resume"), parse); // decision 43: PDF, DOCX, JPG, PNG
resumesRouter.post("/replace", validate({ body: replaceBodySchema }), replace); // decision 16; decision 66: { skills?, jobs? }
