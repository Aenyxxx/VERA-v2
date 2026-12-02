// SQL for vacancy templates (decision 51). Writes take the transaction client first. No column for a company, slots
// or a status exists on vacancy_template, so none can be stored.
import { pool } from "../../db/pool.js";

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

const TEMPLATE_COLUMNS = `
  t.vacancy_template_id as "templateId", t.name, t.job_role_id as "jobRoleId", r.name as "jobRoleName",
  r.is_active as "jobRoleActive", t.job_description as "jobDescription",
  t.key_responsibilities as "keyResponsibilities", t.experience_requirement as "experienceRequirement",
  t.min_education_level as "minEducationLevel", t.section_weights as "sectionWeights",
  t.usage_count as "usageCount", t.is_active as "isActive",
  case when t.reapply_wait_value is null then null
       else json_build_object('waitValue', t.reapply_wait_value, 'waitUnit', t.reapply_wait_unit,
                              'appliesTo', t.reapply_applies_to, 'countsFrom', t.reapply_counts_from,
                              'allowEarly', t.reapply_allow_early) end as "reapply",
  (select count(*)::int from public.vacancy_template_skill ts where ts.vacancy_template_id = t.vacancy_template_id)
    as "skillCount"`;

/**
 * Templates whose name or job role contains the search, by role then name.
 * @param {{ search: string, jobRoleId?: string, status: "active"|"inactive"|"all" }} q
 */
export async function listTemplates(q, db = pool) {
  const { rows } = await db.query(
    `select ${TEMPLATE_COLUMNS}
       from public.vacancy_template t
       join public.job_role r on r.job_role_id = t.job_role_id
      where ($1::text is null or t.name ilike $1 or r.name ilike $1)
        and ($2::uuid is null or t.job_role_id = $2::uuid)
        and ($3::boolean is null or t.is_active = $3::boolean)
      order by lower(r.name), lower(t.name)`,
    [q.search ? `%${escapeLike(q.search)}%` : null, q.jobRoleId ?? null, q.status === "all" ? null : q.status === "active"],
  );
  return rows;
}

export async function findTemplate(templateId, db = pool) {
  const { rows } = await db.query(
    `select ${TEMPLATE_COLUMNS}
       from public.vacancy_template t
       join public.job_role r on r.job_role_id = t.job_role_id
      where t.vacancy_template_id = $1::uuid`,
    [templateId],
  );
  return rows[0] ?? null;
}

/** The template's bank skills in their order. */
export async function listTemplateSkills(templateId, db = pool) {
  const { rows } = await db.query(
    `select s.skill_id as "skillId", s.name, s.is_active as "isActive"
       from public.vacancy_template_skill ts
       join public.skill s on s.skill_id = ts.skill_id
      where ts.vacancy_template_id = $1::uuid
      order by ts.sort_order`,
    [templateId],
  );
  return rows;
}

/** The chosen skills with whether they are active and whether this template already uses them. */
export async function findSkillsForTemplate(db, skillIds, templateId = null) {
  const { rows } = await db.query(
    `select s.skill_id as "skillId", s.is_active as "isActive",
            exists (select 1 from public.vacancy_template_skill ts
                     where ts.vacancy_template_id = $2::uuid and ts.skill_id = s.skill_id) as linked
       from public.skill s
      where s.skill_id = any($1::uuid[])`,
    [skillIds, templateId],
  );
  return rows;
}

const TEMPLATE_PARAMS = (t) => [
  t.jobRoleId, t.name, t.jobDescription, t.keyResponsibilities, t.experienceRequirement, t.minEducationLevel,
  JSON.stringify(t.sectionWeights),
  // decision 52: the template's reapply rule, all five or none (null = the client's rule)
  t.reapply?.waitValue ?? null, t.reapply?.waitUnit ?? null, t.reapply?.appliesTo ?? null, t.reapply?.countsFrom ?? null,
  t.reapply?.allowEarly ?? null,
];

/** `t.sectionWeights` is the stored object { A, B, C }. Returns vacancy_template_id. */
export async function insertTemplate(client, t, createdBy) {
  const { rows } = await client.query(
    `insert into public.vacancy_template
       (job_role_id, name, job_description, key_responsibilities, experience_requirement, min_education_level,
        section_weights, reapply_wait_value, reapply_wait_unit, reapply_applies_to, reapply_counts_from,
        reapply_allow_early, created_by)
     values ($1::uuid, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::public.reapply_wait_unit, $10::public.reapply_scope,
             $11::public.reapply_counts_from, $12, $13::uuid)
     returning vacancy_template_id as "templateId"`,
    [...TEMPLATE_PARAMS(t), createdBy],
  );
  return rows[0].templateId;
}

export async function updateTemplate(client, templateId, t) {
  await client.query(
    `update public.vacancy_template
        set job_role_id = $2::uuid, name = $3, job_description = $4, key_responsibilities = $5,
            experience_requirement = $6, min_education_level = $7, section_weights = $8::jsonb,
            reapply_wait_value = $9, reapply_wait_unit = $10::public.reapply_wait_unit,
            reapply_applies_to = $11::public.reapply_scope, reapply_counts_from = $12::public.reapply_counts_from,
            reapply_allow_early = $13
      where vacancy_template_id = $1::uuid`,
    [templateId, ...TEMPLATE_PARAMS(t)],
  );
}

/** Replace the template's skills, keeping the chosen order. */
export async function replaceTemplateSkills(client, templateId, skillIds) {
  await client.query("delete from public.vacancy_template_skill where vacancy_template_id = $1::uuid", [templateId]);
  for (const [index, skillId] of skillIds.entries()) {
    await client.query(
      "insert into public.vacancy_template_skill (vacancy_template_id, skill_id, sort_order) values ($1::uuid, $2::uuid, $3)",
      [templateId, skillId, index],
    );
  }
}

export async function setTemplateActive(client, templateId, isActive) {
  const { rowCount } = await client.query(
    "update public.vacancy_template set is_active = $2 where vacancy_template_id = $1::uuid",
    [templateId, isActive],
  );
  return rowCount > 0;
}

/** A vacancy was created from the template (same transaction as the vacancy insert). */
export async function incrementTemplateUsage(client, templateId) {
  await client.query("update public.vacancy_template set usage_count = usage_count + 1 where vacancy_template_id = $1::uuid", [
    templateId,
  ]);
}
