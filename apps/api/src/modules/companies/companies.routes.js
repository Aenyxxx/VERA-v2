import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { clientApproval, create, list, show, update } from "./companies.controller.js";
import { clientApprovalSchema, companyIdParams, companySchema, listCompaniesQuery } from "./companies.schemas.js";

export const companiesRouter = Router();

companiesRouter.get("/", validate({ query: listCompaniesQuery }), list);
companiesRouter.post("/", validate({ body: companySchema }), create);
companiesRouter.get("/:id", validate({ params: companyIdParams }), show);
companiesRouter.patch("/:id", validate({ params: companyIdParams, body: companySchema }), update);
companiesRouter.patch("/:id/client-approval", validate({ params: companyIdParams, body: clientApprovalSchema }), clientApproval); // decision 59
