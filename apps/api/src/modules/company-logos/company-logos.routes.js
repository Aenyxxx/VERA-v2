// Item 82: company logo. The staff routes are mounted at /admin/companies (admin and HR) BEFORE the companies router,
// so the /logos path is never read as a company id; the client route at /client/company/logo (role client, its own
// company only). Nothing here is mounted in the applicant area (rule 4).
import { Router } from "express";

import { uploadLogo } from "../../middleware/upload.js";
import { validate } from "../../middleware/validate.js";
import { companyIdParams } from "../companies/companies.schemas.js";

import { clientUrl, remove, staffUrls, upload } from "./company-logos.controller.js";

export const staffLogoRouter = Router();

staffLogoRouter.get("/logos", staffUrls);
staffLogoRouter.put("/:id/logo", validate({ params: companyIdParams }), uploadLogo("logo"), upload);
staffLogoRouter.delete("/:id/logo", validate({ params: companyIdParams }), remove);

export const clientLogoRouter = Router();

clientLogoRouter.get("/", clientUrl);
