import {
  addTermAsSkill,
  changeSkillStatus,
  createCategory,
  createSkill,
  editSkill,
  getCategories,
  getSkill,
  getSkillApplicants,
  getSkillOptions,
  getSkillsSummary,
  ignoreTerm,
  importSkills,
  mapTermToSkill,
  previewImport,
  removeSkill,
  searchSkills,
  searchTerms,
} from "./skills.service.js";

// GET /api/admin/skills
export async function list(req, res) {
  res.json(await searchSkills(req.valid.query));
}

// GET /api/admin/skills/summary
export async function summary(req, res) {
  res.json({ data: await getSkillsSummary() });
}

// GET /api/admin/skills/options
export async function options(req, res) {
  res.json(await getSkillOptions(req.valid.query));
}

// GET /api/admin/skills/:id
export async function show(req, res) {
  res.json({ data: await getSkill(req.valid.params.id) });
}

// POST /api/admin/skills
export async function create(req, res) {
  res.status(201).json({ data: await createSkill(req.valid.body, req.auth.userId) });
}

// PATCH /api/admin/skills/:id
export async function update(req, res) {
  res.json({ data: await editSkill(req.valid.params.id, req.valid.body, req.auth.userId) });
}

// PATCH /api/admin/skills/:id/status
export async function status(req, res) {
  res.json({ data: await changeSkillStatus(req.valid.params.id, req.valid.body, req.auth.userId) });
}

// DELETE /api/admin/skills/:id
export async function remove(req, res) {
  await removeSkill(req.valid.params.id, req.auth.userId);
  res.status(204).end();
}

// POST /api/admin/skills/import/preview
export async function importPreview(req, res) {
  res.json({ data: await previewImport(req.valid.body) });
}

// POST /api/admin/skills/import
export async function importConfirm(req, res) {
  res.json({ data: await importSkills(req.valid.body, req.auth.userId) });
}

// GET /api/admin/skill-categories
export async function categories(req, res) {
  res.json({ data: await getCategories() });
}

// POST /api/admin/skill-categories
export async function addCategory(req, res) {
  res.status(201).json({ data: await createCategory(req.valid.body, req.auth.userId) });
}

// ---------------------------------------------------------------- decision 50 Part B

// GET /api/admin/skills/:id/applicants?limit=5
export async function applicants(req, res) {
  res.json({ data: await getSkillApplicants(req.valid.params.id, req.valid.query) });
}

// GET /api/admin/skills/terms?status=new|ignored|mapped
export async function terms(req, res) {
  res.json(await searchTerms(req.valid.query));
}

// POST /api/admin/skills/terms/map { term, skillId }
export async function mapTerm(req, res) {
  res.json({ data: await mapTermToSkill(req.valid.body, req.auth.userId) });
}

// POST /api/admin/skills/terms/add { term, name?, categoryId | newCategory }
export async function addTerm(req, res) {
  res.status(201).json({ data: await addTermAsSkill(req.valid.body, req.auth.userId) });
}

// POST /api/admin/skills/terms/ignore { term }
export async function ignore(req, res) {
  res.json({ data: await ignoreTerm(req.valid.body, req.auth.userId) });
}
