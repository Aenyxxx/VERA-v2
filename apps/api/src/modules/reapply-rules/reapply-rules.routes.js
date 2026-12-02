// Decision 52: reapply rules, mounted at /admin/reapply-rules (HR and admin, A14).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { list, putCompany, putDefault, removeCompany, showCompany } from "./reapply-rules.controller.js";
import { companyParams, reapplyRuleSchema } from "./reapply-rules.schemas.js";

export const reapplyRulesRouter = Router();

reapplyRulesRouter.get("/", list);
reapplyRulesRouter.put("/default", validate({ body: reapplyRuleSchema }), putDefault);
reapplyRulesRouter.get("/companies/:companyId", validate({ params: companyParams }), showCompany);
reapplyRulesRouter.put("/companies/:companyId", validate({ params: companyParams, body: reapplyRuleSchema }), putCompany);
reapplyRulesRouter.delete("/companies/:companyId", validate({ params: companyParams }), removeCompany);
