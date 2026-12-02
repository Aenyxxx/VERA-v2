// Decision 48: profile photo. Applicant routes are mounted at /applicant/profile/photo (applicant role); the staff
// route at /admin/applicants (admin and HR).
import { Router } from "express";

import { uploadImage } from "../../middleware/upload.js";
import { validate } from "../../middleware/validate.js";
import { applicantParams } from "../applicants/applicants.schemas.js";

import { applicantUrl, ownUrl, remove, upload } from "./photos.controller.js";

export const applicantPhotoRouter = Router();

applicantPhotoRouter.put("/", uploadImage("photo"), upload);
applicantPhotoRouter.delete("/", remove);
applicantPhotoRouter.get("/url", ownUrl);

export const adminPhotoRouter = Router();

adminPhotoRouter.get("/:applicantId/photo/url", validate({ params: applicantParams }), applicantUrl);
