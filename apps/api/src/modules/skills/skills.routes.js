// Decision 50 Part A: skills bank routes, mounted at /admin/skills and /admin/skill-categories (HR and admin, A14).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import {
  addCategory,
  addTerm,
  applicants,
  categories,
  create,
  ignore,
  importConfirm,
  importPreview,
  list,
  mapTerm,
  options,
  remove,
  show,
  status,
  summary,
  terms,
  update,
} from "./skills.controller.js";
import {
  categoryBodySchema,
  importBodySchema,
  listSkillsQuery,
  skillBodySchema,
  skillOptionsQuery,
  skillParams,
  skillApplicantsQuery,
  skillStatusSchema,
  termAddSchema,
  termBodySchema,
  termMapSchema,
  termsQuery,
} from "./skills.schemas.js";

export const skillsRouter = Router();

// the fixed paths first, so they are never read as /:id
skillsRouter.get("/", validate({ query: listSkillsQuery }), list);
skillsRouter.get("/summary", summary);
skillsRouter.get("/options", validate({ query: skillOptionsQuery }), options);
skillsRouter.post("/import/preview", validate({ body: importBodySchema }), importPreview);
skillsRouter.post("/import", validate({ body: importBodySchema }), importConfirm);
// decision 50 Part B: Review terms (resume wording the bank does not know yet)
skillsRouter.get("/terms", validate({ query: termsQuery }), terms);
skillsRouter.post("/terms/map", validate({ body: termMapSchema }), mapTerm);
skillsRouter.post("/terms/add", validate({ body: termAddSchema }), addTerm);
skillsRouter.post("/terms/ignore", validate({ body: termBodySchema }), ignore);
skillsRouter.post("/", validate({ body: skillBodySchema }), create);
skillsRouter.get("/:id", validate({ params: skillParams }), show);
skillsRouter.get("/:id/applicants", validate({ params: skillParams, query: skillApplicantsQuery }), applicants); // 50 Part B
skillsRouter.patch("/:id", validate({ params: skillParams, body: skillBodySchema }), update);
skillsRouter.patch("/:id/status", validate({ params: skillParams, body: skillStatusSchema }), status);
skillsRouter.delete("/:id", validate({ params: skillParams }), remove);

export const skillCategoriesRouter = Router();

skillCategoriesRouter.get("/", categories);
skillCategoriesRouter.post("/", validate({ body: categoryBodySchema }), addCategory);
