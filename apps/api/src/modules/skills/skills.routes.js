// Decision 50 Part A: skills bank routes, mounted at /admin/skills and /admin/skill-categories (HR and admin, A14).
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import {
  addCategory,
  categories,
  create,
  importConfirm,
  importPreview,
  list,
  options,
  remove,
  show,
  status,
  summary,
  update,
} from "./skills.controller.js";
import {
  categoryBodySchema,
  importBodySchema,
  listSkillsQuery,
  skillBodySchema,
  skillOptionsQuery,
  skillParams,
  skillStatusSchema,
} from "./skills.schemas.js";

export const skillsRouter = Router();

// the fixed paths first, so they are never read as /:id
skillsRouter.get("/", validate({ query: listSkillsQuery }), list);
skillsRouter.get("/summary", summary);
skillsRouter.get("/options", validate({ query: skillOptionsQuery }), options);
skillsRouter.post("/import/preview", validate({ body: importBodySchema }), importPreview);
skillsRouter.post("/import", validate({ body: importBodySchema }), importConfirm);
skillsRouter.post("/", validate({ body: skillBodySchema }), create);
skillsRouter.get("/:id", validate({ params: skillParams }), show);
skillsRouter.patch("/:id", validate({ params: skillParams, body: skillBodySchema }), update);
skillsRouter.patch("/:id/status", validate({ params: skillParams, body: skillStatusSchema }), status);
skillsRouter.delete("/:id", validate({ params: skillParams }), remove);

export const skillCategoriesRouter = Router();

skillCategoriesRouter.get("/", categories);
skillCategoriesRouter.post("/", validate({ body: categoryBodySchema }), addCategory);
