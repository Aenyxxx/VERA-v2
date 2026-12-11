// Decision 50 Part A: the skills bank (p7). HR and admin manage skills, categories and the "Other names on resumes"
// (aliases; used to read resumes in Part B, MAT-06). Rules, all ignoring case (unique indexes + the checks below,
// under one advisory lock so they cannot race): skill names are unique; aliases are unique across the bank; an alias
// is never a skill name (its own included); a skill is never named like an existing alias. A skill a vacancy uses
// cannot be deleted, only deactivated (an inactive skill is not offered for new picks).
import { withTransaction } from "../../db/tx.js";
import { businessRule, conflict, notFound, validationError } from "../../lib/errors.js";

import { parseCsv } from "./csv.js";
import {
  aliasesIn,
  categoryExists,
  countSkillTemplates,
  countSkillVacancies,
  deleteAliases,
  deleteSkill,
  findCategoryByName,
  findSkill,
  insertAliases,
  insertCategory,
  insertSkill,
  listCategories,
  findTerm,
  listSkillApplicants,
  listSkillOptions,
  listSkills,
  listSkillVacancies,
  listTerms,
  loadBank,
  lockSkillsBank,
  setSkillActive,
  setTermStatus,
  skillNamesIn,
  skillsSummary,
  updateSkill,
} from "./skills.repository.js";
import { cleanName, MAX_ALIASES, OPTIONS_BROWSE_LIMIT, OPTIONS_SEARCH_LIMIT } from "./skills.schemas.js";

const key = (text) => text.toLowerCase();
const MAX_IMPORT_ROWS = 1000;

const duplicateName = () =>
  conflict("A skill with this name already exists.", [{ path: "name", message: "A skill with this name already exists." }]);
const duplicateCategory = () =>
  conflict("A category with this name already exists.", [{ path: "newCategory", message: "A category with this name already exists." }]);

/** 23505 from the unique indexes (a race the lock did not cover, e.g. a category) → the same 409s. */
function uniqueViolation(error) {
  if (error.code !== "23505") return error;
  if (error.constraint === "skill_name_key") return duplicateName();
  if (error.constraint === "skill_category_name_key") return duplicateCategory();
  if (error.constraint === "skill_alias_alias_key") return conflict("One of the other names already belongs to a different skill.");
  return error;
}

/**
 * The name / alias rules for one skill (create or edit). Throws 400 for an alias equal to the skill's own name, 409
 * for a clash with another skill.
 */
async function assertNamesFree(db, { name, aliases, skillId = null }) {
  const own = aliases.find((alias) => key(alias) === key(name));
  if (own) {
    throw validationError(`"${own}" is the skill name. Other names on resumes must be different.`, [
      { path: "aliases", message: `"${own}" is the skill name, so it cannot be one of its other names.` },
    ]);
  }
  if ((await skillNamesIn(db, [key(name)], skillId)).length > 0) throw duplicateName();
  if ((await aliasesIn(db, [key(name)], skillId)).length > 0) {
    throw conflict(`"${name}" is already another name for a different skill.`, [
      { path: "name", message: `"${name}" is already another name for a different skill.` },
    ]);
  }
  const aliasKeys = aliases.map(key);
  const asNames = await skillNamesIn(db, aliasKeys, skillId);
  if (asNames.length > 0) {
    const alias = aliases.find((a) => asNames.includes(key(a)));
    throw conflict(`"${alias}" is a skill name, so it cannot be another name for a skill.`, [
      { path: "aliases", message: `"${alias}" is a skill name, so it cannot be another name for a skill.` },
    ]);
  }
  const taken = await aliasesIn(db, aliasKeys, skillId);
  if (taken.length > 0) {
    const alias = aliases.find((a) => taken.includes(key(a)));
    throw conflict(`"${alias}" is already another name for a different skill.`, [
      { path: "aliases", message: `"${alias}" is already another name for a different skill.` },
    ]);
  }
}

/** An existing category by id, or a new one by name (an existing name is reused). */
async function resolveCategory(client, { categoryId, newCategory }) {
  if (categoryId) {
    if (!(await categoryExists(client, categoryId))) {
      throw businessRule("That category no longer exists.", [{ path: "categoryId", message: "Choose a category" }]);
    }
    return categoryId;
  }
  const existing = await findCategoryByName(client, newCategory);
  return existing ? existing.categoryId : (await insertCategory(client, newCategory)).categoryId;
}

// ---------------------------------------------------------------- reads

/** GET /api/admin/skills → { data, meta } */
export async function searchSkills(query) {
  const { rows, total } = await listSkills(query);
  return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
}

export const getSkillsSummary = () => skillsSummary();

/**
 * GET /api/admin/skills/options: the vacancy picker. Without a search, every active skill (ordered by category,
 * then name; the page groups them); with a search, the active skills whose name or alias contains it.
 * `truncated` says the list was cut at its limit.
 */
export async function getSkillOptions({ search }) {
  const limit = search ? OPTIONS_SEARCH_LIMIT : OPTIONS_BROWSE_LIMIT;
  const rows = await listSkillOptions({ search, limit });
  return { data: rows.slice(0, limit), meta: { truncated: rows.length > limit } };
}

export async function getSkill(skillId) {
  const skill = await findSkill(skillId);
  if (!skill) throw notFound("Skill not found.");
  return { ...skill, vacancies: await listSkillVacancies(skillId) };
}

export const getCategories = () => listCategories();

// ---------------------------------------------------------------- writes

export async function createSkill(body, userId) {
  try {
    const skillId = await withTransaction(userId, async (client) => {
      await lockSkillsBank(client);
      await assertNamesFree(client, body);
      const categoryId = await resolveCategory(client, body);
      const id = await insertSkill(client, { name: body.name, categoryId, createdBy: userId });
      await insertAliases(client, id, body.aliases);
      return id;
    });
    return getSkill(skillId);
  } catch (error) {
    throw uniqueViolation(error);
  }
}

/** Name, category and the full "Other names on resumes" list (replaced). */
export async function editSkill(skillId, body, userId) {
  try {
    await withTransaction(userId, async (client) => {
      await lockSkillsBank(client);
      if (!(await findSkill(skillId, client))) throw notFound("Skill not found.");
      await assertNamesFree(client, { ...body, skillId });
      const categoryId = await resolveCategory(client, body);
      await updateSkill(client, skillId, { name: body.name, categoryId });
      await deleteAliases(client, skillId);
      await insertAliases(client, skillId, body.aliases);
    });
    return getSkill(skillId);
  } catch (error) {
    throw uniqueViolation(error);
  }
}

/** Deactivate (no longer offered for new picks; vacancies keep it) or activate again. */
export async function changeSkillStatus(skillId, { isActive }, userId) {
  await withTransaction(userId, async (client) => {
    await lockSkillsBank(client);
    if (!(await setSkillActive(client, skillId, isActive))) throw notFound("Skill not found.");
  });
  return getSkill(skillId);
}

const counted = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Only a skill no vacancy and no template (decision 51) uses; otherwise 409 with the counts (deactivate it instead). */
export async function removeSkill(skillId, userId) {
  await withTransaction(userId, async (client) => {
    await lockSkillsBank(client);
    if (!(await findSkill(skillId, client))) throw notFound("Skill not found.");
    const vacancies = await countSkillVacancies(client, skillId);
    const templates = await countSkillTemplates(client, skillId);
    if (vacancies > 0 || templates > 0) {
      const uses = [
        vacancies > 0 && counted(vacancies, "vacancy", "vacancies"),
        templates > 0 && counted(templates, "template", "templates"),
      ].filter(Boolean);
      throw conflict(`This skill is used by ${uses.join(" and ")}. Deactivate it instead.`);
    }
    await deleteSkill(client, skillId);
  });
}

export async function createCategory({ name }, userId) {
  try {
    return await withTransaction(userId, async (client) => {
      if (await findCategoryByName(client, name)) throw duplicateCategory();
      return insertCategory(client, name);
    });
  } catch (error) {
    throw uniqueViolation(error);
  }
}

// ---------------------------------------------------------------- import (CSV: skill, category, aliases)

const splitAliases = (cell) =>
  String(cell ?? "")
    .split(/[;|]/)
    .map(cleanName)
    .filter(Boolean);

/** CSV text → rows { line, skill, category, aliases } (header names ignore case and order; aliases optional). */
function readImportRows(csv) {
  const table = parseCsv(csv);
  if (table.length === 0) throw validationError("The file is empty.");
  const header = table[0].map((cell) => cleanName(cell).toLowerCase());
  const col = { skill: header.indexOf("skill"), category: header.indexOf("category"), aliases: header.indexOf("aliases") };
  if (col.skill < 0 || col.category < 0) {
    throw validationError('The first line must name the columns: skill, category, aliases (e.g. "skill,category,aliases").');
  }
  const body = table.slice(1);
  if (body.length > MAX_IMPORT_ROWS) throw validationError(`At most ${MAX_IMPORT_ROWS} skills per file.`);
  return body.map((cells, i) => ({
    line: i + 2,
    skill: cleanName(cells[col.skill]),
    category: cleanName(cells[col.category]),
    aliases: col.aliases >= 0 ? splitAliases(cells[col.aliases]) : [],
  }));
}

/**
 * The import plan: every row is add (new skill, maybe a new category), add_aliases (an existing skill gains new
 * wording; a different category is noted and kept), unchanged, or error (with the reason). Rows are checked against
 * the bank AND the rows above them, by the same rules as the panel.
 */
function planImport(rows, bank) {
  const skillByKey = new Map(bank.skills.map((s) => [key(s.name), s]));
  const aliasOwner = new Map(bank.aliases.map((a) => [key(a.alias), a.skillId]));
  const categoryByKey = new Map(bank.categories.map((c) => [key(c.name), c]));
  const newCategories = new Map();
  const seen = new Map(); // skill key → first line in the file

  const plan = rows.map((row) => {
    const result = { ...row, action: "error" };
    if (!row.skill) return { ...result, message: "The skill is missing." };
    if (!row.category) return { ...result, message: "The category is missing." };
    if (row.skill.length > 100) return { ...result, message: "The skill name is longer than 100 characters." };
    if (row.category.length > 60) return { ...result, message: "The category is longer than 60 characters." };
    if (row.aliases.some((a) => a.length > 100)) return { ...result, message: "A wording is longer than 100 characters." };
    const skillKey = key(row.skill);
    if (seen.has(skillKey)) return { ...result, message: `Same skill as line ${seen.get(skillKey)}.` };
    seen.set(skillKey, row.line);

    const existing = skillByKey.get(skillKey);
    if (!existing && aliasOwner.has(skillKey)) return { ...result, message: `"${row.skill}" is already another name for a different skill.` };
    const ownerId = existing?.skillId ?? `new:${skillKey}`;
    const aliases = row.aliases.filter((a, i, all) => all.findIndex((b) => key(b) === key(a)) === i);
    const fresh = [];
    for (const alias of aliases) {
      const aliasKey = key(alias);
      if (aliasKey === skillKey) return { ...result, message: `"${alias}" is the skill name, so it cannot be one of its other names.` };
      if (skillByKey.has(aliasKey)) return { ...result, message: `"${alias}" is a skill name, so it cannot be another name for a skill.` };
      const owner = aliasOwner.get(aliasKey);
      if (owner && owner !== ownerId) return { ...result, message: `"${alias}" is already another name for a different skill.` };
      if (!owner) fresh.push(alias);
    }
    if (aliases.length > MAX_ALIASES) return { ...result, message: `At most ${MAX_ALIASES} wordings per skill.` };

    // the row is valid: record it so the rows below see it
    for (const alias of fresh) aliasOwner.set(key(alias), ownerId);
    if (existing) {
      const note = key(existing.categoryName) === key(row.category) ? undefined : `Category kept as "${existing.categoryName}".`;
      return fresh.length > 0
        ? { ...row, aliases: fresh, action: "add_aliases", skillId: existing.skillId, message: note }
        : { ...row, aliases: [], action: "unchanged", skillId: existing.skillId, message: note };
    }
    skillByKey.set(skillKey, { skillId: ownerId, name: row.skill, categoryName: row.category });
    const categoryKey = key(row.category);
    if (!categoryByKey.has(categoryKey) && !newCategories.has(categoryKey)) newCategories.set(categoryKey, row.category);
    return { ...row, aliases: fresh, action: "add", newCategory: !categoryByKey.has(categoryKey) };
  });

  const count = (action) => plan.filter((r) => r.action === action).length;
  return {
    rows: plan,
    summary: {
      add: count("add"),
      addAliases: count("add_aliases"),
      unchanged: count("unchanged"),
      errors: count("error"),
      newCategories: [...newCategories.values()],
    },
  };
}

/** POST /api/admin/skills/import/preview: the plan, nothing written. */
export async function previewImport({ csv }) {
  return planImport(readImportRows(csv), await loadBank());
}

/** POST /api/admin/skills/import: the same plan, rebuilt under the lock, applied (valid rows only) in one transaction. */
export async function importSkills({ csv }, userId) {
  const rows = readImportRows(csv);
  try {
    return await withTransaction(userId, async (client) => {
      await lockSkillsBank(client);
      const bank = await loadBank(client);
      const { rows: plan, summary } = planImport(rows, bank);
      const categoryIds = new Map(bank.categories.map((c) => [key(c.name), c.categoryId]));
      for (const name of summary.newCategories) categoryIds.set(key(name), (await insertCategory(client, name)).categoryId);

      let aliasesAdded = 0;
      for (const row of plan) {
        if (row.action === "add") {
          const id = await insertSkill(client, { name: row.skill, categoryId: categoryIds.get(key(row.category)), createdBy: userId });
          await insertAliases(client, id, row.aliases);
          aliasesAdded += row.aliases.length;
        } else if (row.action === "add_aliases") {
          await insertAliases(client, row.skillId, row.aliases);
          aliasesAdded += row.aliases.length;
        }
      }
      return {
        added: summary.add,
        aliasesAdded,
        unchanged: summary.unchanged,
        skipped: summary.errors,
        categoriesAdded: summary.newCategories.length,
      };
    });
  } catch (error) {
    throw uniqueViolation(error);
  }
}

// ---------------------------------------------------------------- decision 50 Part B: applicants and Review terms
// Review-terms decisions change the bank only (skill, skill_alias, unmapped_skill_term). They never touch a data
// version, an application or a matching result: a new alias reaches an applicant at their next skills save (MAT-06,
// never retroactive).

/** GET /api/admin/skills/:id/applicants → { total, applicants: [{ applicantId, name, inTalentPool, since }] } */
export async function getSkillApplicants(skillId, { limit }) {
  if (!(await findSkill(skillId))) throw notFound("Skill not found.");
  return listSkillApplicants(skillId, limit);
}

/** GET /api/admin/skills/terms → { data, meta } */
export async function searchTerms(query) {
  const { rows, total } = await listTerms(query);
  return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
}

async function openTerm(client, term) {
  const row = await findTerm(client, term);
  if (!row) throw notFound("This term is no longer in the list. Refresh the page.");
  if (row.status === "mapped") throw conflict(`"${row.displayTerm}" is already another name for ${row.mappedSkillName ?? "a skill"}.`);
  return row;
}

/** Map to a skill: the term (as written) becomes one of the skill's "Other names on resumes" — 50A rules apply. */
export async function mapTermToSkill({ term, skillId }, userId) {
  try {
    await withTransaction(userId, async (client) => {
      await lockSkillsBank(client);
      const row = await openTerm(client, term);
      const skill = await findSkill(skillId, client);
      if (!skill) throw notFound("Skill not found.");
      if (!skill.isActive) throw businessRule("Choose an active skill.");
      const alias = cleanName(row.displayTerm);
      if (key(alias) === key(skill.name)) throw conflict(`"${alias}" is already this skill's name.`);
      if ((await skillNamesIn(client, [key(alias)])).length > 0) throw conflict(`"${alias}" is a skill name, so it cannot be another name for a skill.`);
      if ((await aliasesIn(client, [key(alias)])).length > 0) throw conflict(`"${alias}" is already another name for a different skill.`);
      await insertAliases(client, skillId, [alias]);
      await setTermStatus(client, term, "mapped", skillId);
    });
  } catch (error) {
    throw uniqueViolation(error);
  }
  return findTerm(undefined, term);
}

/** Add as a new skill (name = the term as written unless HR changes it) — 50A rules apply. */
export async function addTermAsSkill({ term, name, categoryId, newCategory }, userId) {
  try {
    await withTransaction(userId, async (client) => {
      await lockSkillsBank(client);
      const row = await openTerm(client, term);
      const skillName = cleanName(name ?? row.displayTerm);
      await assertNamesFree(client, { name: skillName, aliases: [] });
      const category = await resolveCategory(client, { categoryId, newCategory });
      const skillId = await insertSkill(client, { name: skillName, categoryId: category, createdBy: userId });
      await setTermStatus(client, term, "mapped", skillId);
    });
  } catch (error) {
    throw uniqueViolation(error);
  }
  return findTerm(undefined, term);
}

/** Ignore: the term leaves "Need review" (it is kept, with its count, under Ignored). */
export async function ignoreTerm({ term }, userId) {
  await withTransaction(userId, async (client) => {
    await openTerm(client, term);
    await setTermStatus(client, term, "ignored");
  });
  return findTerm(undefined, term);
}
