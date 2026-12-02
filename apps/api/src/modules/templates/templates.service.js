// Decision 51 (p14): vacancy templates, managed in Settings → Job roles and skills (HR and admin, A14). A template
// pre-fills the vacancy form only: matching and scoring read the vacancy, never the template. Rules: the job role is
// active (or the template's own); the name is unique within the role, ignoring case; the section weights total 100;
// the skills come from the bank and are active (or already on this template). Never a company, slots or a status.
import { SECTION_CODES } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import { businessRule, conflict, notFound } from "../../lib/errors.js";
import { findJobRole } from "../job-roles/job-roles.repository.js";

import {
  findSkillsForTemplate,
  findTemplate,
  insertTemplate,
  listTemplates,
  listTemplateSkills,
  replaceTemplateSkills,
  setTemplateActive,
  updateTemplate,
} from "./templates.repository.js";

export const inactiveRole = () =>
  businessRule("Choose an active job role.", [{ path: "jobRoleId", message: "This job role is inactive or no longer exists." }]);
const skillNotInBank = () =>
  businessRule("A chosen skill is not in the skills bank.", [
    { path: "skillIds", message: "A chosen skill is no longer in the bank. Choose again." },
  ]);
const duplicateName = () =>
  conflict("This job role already has a template with this name.", [
    { path: "name", message: "This job role already has a template with this name." },
  ]);

/** [{ sectionCode, weight }] → the stored object { A, B, C } (a missing section is 0). */
export const toStoredWeights = (list) =>
  Object.fromEntries(SECTION_CODES.map((code) => [code, list.find((w) => w.sectionCode === code)?.weight ?? 0]));
/** The stored object → [{ sectionCode, weight }] in section order. */
export const toWeightList = (stored) => SECTION_CODES.map((code) => ({ sectionCode: code, weight: Number(stored?.[code] ?? 0) }));

/** Constraint errors from Postgres → readable API errors (a race the checks did not cover). */
function dbError(error) {
  if (error.code === "23505" && error.constraint === "vacancy_template_name_key") return duplicateName();
  if (error.code === "23503" && error.constraint === "vacancy_template_skill_skill_fk") return skillNotInBank();
  return error;
}

async function assertRole(db, jobRoleId, currentRoleId = null) {
  const role = await findJobRole(db, jobRoleId);
  if (!role || (!role.isActive && role.jobRoleId !== currentRoleId)) throw inactiveRole();
}

async function assertSkills(db, skillIds, templateId = null) {
  const found = new Map((await findSkillsForTemplate(db, skillIds, templateId)).map((s) => [s.skillId, s]));
  if (skillIds.some((id) => !found.has(id) || (!found.get(id).isActive && !found.get(id).linked))) throw skillNotInBank();
}

const toApi = ({ sectionWeights, ...row }) => ({ ...row, sectionWeights: toWeightList(sectionWeights) });

/** GET /api/admin/vacancy-templates */
export async function searchTemplates(query) {
  return (await listTemplates(query)).map(toApi);
}

/** GET /api/admin/vacancy-templates/:id → the template with its skills in order. */
export async function getTemplate(templateId) {
  const template = await findTemplate(templateId);
  if (!template) throw notFound("Template not found.");
  return { ...toApi(template), skills: await listTemplateSkills(templateId) };
}

export async function createTemplate(body, userId) {
  await assertRole(pool, body.jobRoleId);
  await assertSkills(pool, body.skillIds);
  try {
    const templateId = await withTransaction(userId, async (client) => {
      const id = await insertTemplate(client, { ...body, sectionWeights: toStoredWeights(body.sectionWeights) }, userId);
      await replaceTemplateSkills(client, id, body.skillIds);
      return id;
    });
    return getTemplate(templateId);
  } catch (error) {
    throw dbError(error);
  }
}

/** Every field and the full skill list (replaced, in the new order). */
export async function editTemplate(templateId, body, userId) {
  try {
    await withTransaction(userId, async (client) => {
      const current = await findTemplate(templateId, client);
      if (!current) throw notFound("Template not found.");
      await assertRole(client, body.jobRoleId, current.jobRoleId);
      await assertSkills(client, body.skillIds, templateId);
      await updateTemplate(client, templateId, { ...body, sectionWeights: toStoredWeights(body.sectionWeights) });
      await replaceTemplateSkills(client, templateId, body.skillIds);
    });
  } catch (error) {
    throw dbError(error);
  }
  return getTemplate(templateId);
}

/** Deactivate (no longer offered on New vacancy) or activate again. */
export async function changeTemplateStatus(templateId, { isActive }, userId) {
  await withTransaction(userId, async (client) => {
    if (!(await setTemplateActive(client, templateId, isActive))) throw notFound("Template not found.");
  });
  return getTemplate(templateId);
}
