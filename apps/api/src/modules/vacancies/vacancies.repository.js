// SQL for vacancies. Functions that write take the transaction client first.
import { APPLICATION_STATUS as A, CLIENT_APPROVAL_STATUS } from "@vera/shared";

import { pool } from "../../db/pool.js";

// The application cap counts qualified applications only: rejected ones (prescreen failed, below threshold)
// never use it up (PRD FR-APP-07, decided Oct 7, 2026). Same count for apply (S11) and reopen (FR-VAC-07).
export const NOT_COUNTED_FOR_CAP = [A.PRESCREEN_FAILED, A.BELOW_THRESHOLD];
const QUALIFIED_COUNT = `(select count(*)::int from public.application a
                           where a.job_vacancy_id = v.job_vacancy_id
                             and a.status <> all($2::public.application_status[]))`;

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

// job_vacancy.min_years_experience is no longer read or written (decision 11, Oct 13, 2026: experience score =
// relevance only). The column keeps its default 0 until the final cleanup migration drops it.
// Decision 52: the vacancy's reapply rule as one object (overridden = HR's own rule, else copied from the client).
const REAPPLY_RULE_FIELDS = `'waitValue', v.reapply_wait_value, 'waitUnit', v.reapply_wait_unit,
  'appliesTo', v.reapply_applies_to, 'countsFrom', v.reapply_counts_from, 'allowEarly', v.reapply_allow_early`;
const REAPPLY_JSON = `json_build_object(${REAPPLY_RULE_FIELDS}, 'overridden', v.reapply_rule_overridden)`;

const VACANCY_COLUMNS = `
  v.job_vacancy_id as "vacancyId", v.company_id as "companyId", c.company_name as "companyName",
  v.job_title as "jobTitle", v.job_description as "jobDescription",
  v.key_responsibilities as "keyResponsibilities", v.required_skills as "requiredSkills",
  v.experience_requirement as "experienceRequirement",
  v.min_age as "minAge", v.max_age as "maxAge", v.gender_requirement as "genderRequirement",
  v.min_education_level as "minEducationLevel", v.min_height_cm::float as "minHeightCm",
  v.deployment_location as "deploymentLocation", v.employment_type as "employmentType",
  v.slots_needed as "slotsNeeded", v.shortlist_per_group as "shortlistPerGroup",
  v.application_cap as "applicationCap", v.endorsement_count as "endorsementCount",
  v.matching_threshold::float as "matchingThreshold", v.passing_score::float as "passingScore",
  v.status, v.posted_at as "postedAt", v.closed_at as "closedAt", v.created_at as "createdAt",
  v.updated_at as "updatedAt", v.job_role_id as "jobRoleId", jr.name as "jobRoleName",
  v.created_from_template_id as "createdFromTemplateId",
  ${REAPPLY_JSON} as "reapply",
  c.requires_client_approval as "requiresClientApproval", v.client_approval_status as "clientApprovalStatus",
  v.client_approval_requested_at as "clientApprovalRequestedAt", v.client_approval_decided_at as "clientApprovalDecidedAt"`;

/**
 * Form defaults: the system_setting values (rule 10: settings live in the DB, not in code) and, decision 54 (Q32),
 * the Competency Profile's default section weights. The form pre-fills them for a vacancy started blank; a template's
 * or past posting's weights come first; the vacancy then keeps its own (job_section_weight).
 */
export async function findVacancyDefaults(db = pool) {
  const { rows } = await db.query(
    `select setting_key as "key", setting_value as "value"
       from public.system_setting
      where setting_key in ('default_matching_threshold', 'default_cap_multiplier')`,
  );
  const value = (key, fallback) => Number(rows.find((r) => r.key === key)?.value ?? fallback);
  const { rows: sectionWeights } = await db.query(
    `select section_code as "sectionCode", default_weight::float as "weight"
       from public.competency_section
      order by sort_order`,
  );
  return {
    matchingThreshold: value("default_matching_threshold", 40),
    capMultiplier: value("default_cap_multiplier", 8),
    sectionWeights,
  };
}

// Decision 40-3: a status filter shows that status; no filter shows every status except archived.
const STATUS_FILTER = `(($2::public.vacancy_status is null and v.status <> $3::public.vacancy_status)
                         or v.status = $2::public.vacancy_status)`;

/**
 * FR-VAC-05 list: search on title or company, optional status (none = all but archived, decision 40-3), newest
 * first, with applicant counts per stage and the number still with the client.
 * @param {{ search: string, status?: string, page: number, pageSize: number, stages: Record<string, string[]>,
 *   archivedStatus: string }} q
 */
export async function listVacancies({ search, status, page, pageSize, stages, archivedStatus }, db = pool) {
  const pattern = `%${escapeLike(search)}%`;
  const filter = [pattern, status ?? null, archivedStatus];
  const params = [...filter, pageSize, (page - 1) * pageSize, stages.screening, stages.interview, stages.passed, stages.hired, stages.withClient];
  const [{ rows }, { rows: totals }] = await Promise.all([
    db.query(
      `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", v.company_id as "companyId",
              c.company_name as "companyName", v.status, v.slots_needed as "slotsNeeded",
              v.application_cap as "applicationCap", v.posted_at as "postedAt", v.updated_at as "updatedAt",
              c.requires_client_approval as "requiresClientApproval", v.client_approval_status as "clientApprovalStatus",
              count(a.application_id)::int as "total",
              (count(a.application_id) filter (where a.status = any($6::public.application_status[])))::int as "screening",
              (count(a.application_id) filter (where a.status = any($7::public.application_status[])))::int as "interview",
              (count(a.application_id) filter (where a.status = any($8::public.application_status[])))::int as "passed",
              (count(a.application_id) filter (where a.status = any($9::public.application_status[])))::int as "hired",
              (count(a.application_id) filter (where a.status = any($10::public.application_status[])))::int as "withClient"
         from public.job_vacancy v
         join public.company c on c.company_id = v.company_id
         left join public.application a on a.job_vacancy_id = v.job_vacancy_id
        where (v.job_title ilike $1 or c.company_name ilike $1)
          and ${STATUS_FILTER}
        group by v.job_vacancy_id, c.company_name, c.requires_client_approval
        order by v.updated_at desc
        limit $4 offset $5`,
      params,
    ),
    db.query(
      `select count(*)::int as total
         from public.job_vacancy v
         join public.company c on c.company_id = v.company_id
        where (v.job_title ilike $1 or c.company_name ilike $1)
          and ${STATUS_FILTER}`,
      filter,
    ),
  ]);
  return { rows, total: totals[0].total };
}

export async function findVacancy(vacancyId, db = pool) {
  const { rows } = await db.query(
    `select ${VACANCY_COLUMNS},
            ${QUALIFIED_COUNT} as "applicationCount"
       from public.job_vacancy v
       join public.company c on c.company_id = v.company_id
       left join public.job_role jr on jr.job_role_id = v.job_role_id
      where v.job_vacancy_id = $1`,
    [vacancyId, NOT_COUNTED_FOR_CAP],
  );
  return rows[0] ?? null;
}

/** Every Competency Profile section with its items and this vacancy's weight (null when not set yet). */
export async function findVacancySectionWeights(vacancyId, db = pool) {
  const { rows } = await db.query(
    `select s.section_code as "sectionCode", s.section_name as "sectionName", w.weight::float as "weight",
            coalesce(
              (select array_agg(c.competency_name order by c.sort_order)
                 from public.competency c
                where c.section_id = s.competency_section_id and c.is_active),
              '{}'
            ) as "items"
       from public.competency_section s
       left join public.job_section_weight w
         on w.competency_section_id = s.competency_section_id and w.job_vacancy_id = $1
      order by s.sort_order`,
    [vacancyId],
  );
  return rows;
}

/**
 * Row lock for status changes, edits, applying, screening actions, and drops (the shortlist refresh locks the
 * same row). Lock order (DATABASE_SCHEMA §8): company → job_vacancy → applicant → application; decision 59: only
 * publish, Send for approval and the client-approval flag lock the company (first); everyone else starts here.
 * Decision 59: also returns the company, title and approval state (the take-back and the publish guard use them).
 */
export async function lockVacancy(client, vacancyId) {
  const { rows } = await client.query(
    `select status, slots_needed as "slotsNeeded", application_cap as "applicationCap", posted_at as "postedAt",
            company_id as "companyId", job_title as "jobTitle", client_approval_status as "clientApprovalStatus",
            ${QUALIFIED_COUNT} as "applicationCount"
       from public.job_vacancy v
      where v.job_vacancy_id = $1
      for update`,
    [vacancyId, NOT_COUNTED_FOR_CAP],
  );
  return rows[0] ?? null;
}

const FULL_PARAMS = (v) => [
  v.companyId, v.jobTitle, v.jobDescription, v.keyResponsibilities, v.requiredSkills, v.experienceRequirement,
  v.minAge, v.maxAge, v.genderRequirement, v.minEducationLevel, v.minHeightCm,
  v.deploymentLocation, v.employmentType, v.slotsNeeded, v.applicationCap, v.endorsementCount,
  v.matchingThreshold, v.passingScore, v.jobRoleId,
];

/**
 * New vacancies always start as drafts (status default). Returns job_vacancy_id. Decision 51: with the job role and
 * the template it started from (null = blank or a past posting).
 */
export async function insertVacancy(client, v, createdBy) {
  const { rows } = await client.query(
    `insert into public.job_vacancy
       (company_id, job_title, job_description, key_responsibilities, required_skills, experience_requirement,
        min_age, max_age, gender_requirement, min_education_level, min_height_cm,
        deployment_location, employment_type, slots_needed, application_cap, endorsement_count,
        matching_threshold, passing_score, job_role_id, created_from_template_id, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
     returning job_vacancy_id as "vacancyId"`,
    [...FULL_PARAMS(v), v.createdFromTemplateId ?? null, createdBy],
  );
  return rows[0].vacancyId;
}

/** Draft edit: every field (decision 51: the job role too; never the template it started from). */
export async function updateVacancyFull(client, vacancyId, v) {
  await client.query(
    `update public.job_vacancy
        set company_id = $2, job_title = $3, job_description = $4, key_responsibilities = $5,
            required_skills = $6, experience_requirement = $7, min_age = $8,
            max_age = $9, gender_requirement = $10, min_education_level = $11, min_height_cm = $12,
            deployment_location = $13, employment_type = $14, slots_needed = $15, application_cap = $16,
            endorsement_count = $17, matching_threshold = $18, passing_score = $19, job_role_id = $20
      where job_vacancy_id = $1`,
    [vacancyId, ...FULL_PARAMS(v)],
  );
}

/**
 * Published edit: posting text and the application cap only (PRD FR-VAC-03). Decision 67: never deployment_location
 * (it follows the cities, which are locked after publishing).
 */
export async function updatePostingText(client, vacancyId, v) {
  await client.query(
    `update public.job_vacancy
        set job_title = $2, job_description = $3, key_responsibilities = $4, employment_type = $5, application_cap = $6
      where job_vacancy_id = $1`,
    [vacancyId, v.jobTitle, v.jobDescription, v.keyResponsibilities, v.employmentType, v.applicationCap],
  );
}

/**
 * Decision 50 Part A: the chosen skills (by id) with their names, whether they are active, and whether this vacancy
 * already uses them (a draft may keep a skill that was deactivated after it was picked).
 */
export async function findSkillsForVacancy(db, skillIds, vacancyId = null) {
  const { rows } = await db.query(
    `select s.skill_id as "skillId", s.name, s.is_active as "isActive",
            exists (select 1 from public.job_vacancy_skill j
                     where j.job_vacancy_id = $2::uuid and j.skill_id = s.skill_id) as linked
       from public.skill s
      where s.skill_id = any($1::uuid[])`,
    [skillIds, vacancyId],
  );
  return rows;
}

/** The vacancy's bank skills in their order ([] for a vacancy made before the bank). */
export async function listVacancySkills(vacancyId, db = pool) {
  const { rows } = await db.query(
    `select s.skill_id as "skillId", s.name, s.is_active as "isActive"
       from public.job_vacancy_skill j
       join public.skill s on s.skill_id = j.skill_id
      where j.job_vacancy_id = $1
      order by j.sort_order`,
    [vacancyId],
  );
  return rows;
}

/** Replace the vacancy's bank skills, keeping the chosen order. */
export async function replaceVacancySkills(client, vacancyId, skillIds) {
  await client.query("delete from public.job_vacancy_skill where job_vacancy_id = $1", [vacancyId]);
  for (const [index, skillId] of skillIds.entries()) {
    await client.query(
      "insert into public.job_vacancy_skill (job_vacancy_id, skill_id, sort_order) values ($1, $2::uuid, $3)",
      [vacancyId, skillId, index],
    );
  }
}

/** Decision 52: the vacancy's reapply rule (copied from the client or HR's override), written with the vacancy. */
export async function setVacancyReapplyRule(client, vacancyId, r) {
  await client.query(
    `update public.job_vacancy
        set reapply_wait_value = $2, reapply_wait_unit = $3::public.reapply_wait_unit,
            reapply_applies_to = $4::public.reapply_scope, reapply_counts_from = $5::public.reapply_counts_from,
            reapply_allow_early = $6, reapply_rule_overridden = $7
      where job_vacancy_id = $1`,
    [vacancyId, r.waitValue, r.waitUnit, r.appliesTo, r.countsFrom, r.allowEarly, r.overridden],
  );
}

/** Decision 47: the vacancy's deployment cities by province, then city ([] = anywhere). */
export async function listVacancyCities(vacancyId, db = pool) {
  const { rows } = await db.query(
    `select city_code as "cityCode", city_name as "cityName", province_code as "provinceCode", province_name as "provinceName"
       from public.job_vacancy_city
      where job_vacancy_id = $1
      order by province_name, city_name`,
    [vacancyId],
  );
  return rows;
}

/** Decision 47: replace the vacancy's deployment cities (codes and the PSGC names). */
export async function replaceVacancyCities(client, vacancyId, cities) {
  await client.query("delete from public.job_vacancy_city where job_vacancy_id = $1", [vacancyId]);
  for (const c of cities) {
    await client.query(
      `insert into public.job_vacancy_city (job_vacancy_id, city_code, city_name, province_code, province_name)
       values ($1, $2, $3, $4, $5)`,
      [vacancyId, c.cityCode, c.cityName, c.provinceCode, c.provinceName],
    );
  }
}

/** Replace the section weights; the deferred trigger checks total = 0 or 100 at commit. */
export async function replaceSectionWeights(client, vacancyId, sectionWeights) {
  await client.query("delete from public.job_section_weight where job_vacancy_id = $1", [vacancyId]);
  for (const { sectionCode, weight } of sectionWeights) {
    await client.query(
      `insert into public.job_section_weight (job_vacancy_id, competency_section_id, weight)
       select $1, competency_section_id, $3 from public.competency_section where section_code = $2`,
      [vacancyId, sectionCode, weight],
    );
  }
}

export async function sectionWeightTotal(client, vacancyId) {
  const { rows } = await client.query(
    `select coalesce(sum(weight), 0)::float as "total", count(*)::int as "count"
       from public.job_section_weight where job_vacancy_id = $1`,
    [vacancyId],
  );
  return rows[0];
}

export async function setApplicationCap(client, vacancyId, applicationCap) {
  await client.query("update public.job_vacancy set application_cap = $2 where job_vacancy_id = $1", [vacancyId, applicationCap]);
}

/**
 * Decision 59: Send for approval (the caller holds the company and vacancy locks and checked the state): pending,
 * sent now, no decision.
 */
export async function markApprovalPending(client, vacancyId) {
  await client.query(
    `update public.job_vacancy
        set client_approval_status = $2::public.client_approval_status, client_approval_requested_at = now(),
            client_approval_decided_at = null, client_approval_decided_by = null
      where job_vacancy_id = $1`,
    [vacancyId, CLIENT_APPROVAL_STATUS.PENDING],
  );
}

/**
 * Status change with its timestamp: posted_at on first publish, closed_at on close. Decision 59: the only writer of
 * job_vacancy.status (a test lists its callers); a publish reaches it only through changeVacancyStatus (guarded) or
 * seed:demo (guarded).
 */
export async function setVacancyStatus(client, vacancyId, status, { posted = false, closed = false } = {}) {
  await client.query(
    `update public.job_vacancy
        set status = $2,
            posted_at = case when $3 then coalesce(posted_at, now()) else posted_at end,
            closed_at = case when $4 then now() else closed_at end
      where job_vacancy_id = $1`,
    [vacancyId, status, posted, closed],
  );
}

/**
 * Decision 51: the chosen job role, whether it is active, and whether this vacancy already has it (a draft keeps a role
 * deactivated after it was chosen). Null when the role does not exist.
 */
export async function findJobRoleForVacancy(db, jobRoleId, vacancyId = null) {
  const { rows } = await db.query(
    `select r.is_active as "isActive",
            exists (select 1 from public.job_vacancy v
                     where v.job_vacancy_id = $2::uuid and v.job_role_id = r.job_role_id) as linked
       from public.job_role r
      where r.job_role_id = $1::uuid`,
    [jobRoleId, vacancyId],
  );
  return rows[0] ?? null;
}

/**
 * Decision 51 (p14 "Past postings"): up to 50 earlier (non-draft) vacancies, newest first, whose title or company
 * contains the search. For HR's list only: the copy (findVacancyCopy) never carries the company, slots or status.
 */
export async function listPastPostings({ search, draftStatus }, db = pool) {
  const { rows } = await db.query(
    `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", c.company_name as "companyName",
            v.deployment_location as "deploymentLocation", v.slots_needed as "slotsNeeded", v.status,
            v.posted_at as "postedAt", v.closed_at as "closedAt"
       from public.job_vacancy v
       join public.company c on c.company_id = v.company_id
      where v.status <> $2::public.vacancy_status
        and ($1::text is null or v.job_title ilike $1 or c.company_name ilike $1)
      order by coalesce(v.posted_at, v.created_at) desc
      limit 50`,
    [search ? `%${escapeLike(search)}%` : null, draftStatus],
  );
  return rows;
}

/**
 * Decision 51: what a past posting copies into a new vacancy: the job role (only while active), title, posting text,
 * experience and minimum education. Never the company, slots, status or any screening setting. Decision 52: its
 * reapply rule only when HR overrode it there (a copied client rule is not copied: the new client's rule applies).
 */
export async function findVacancyCopy(vacancyId, db = pool) {
  const { rows } = await db.query(
    `select case when r.is_active then v.job_role_id end as "jobRoleId", v.job_title as "jobTitle",
            v.job_description as "jobDescription", v.key_responsibilities as "keyResponsibilities",
            v.experience_requirement as "experienceRequirement", v.min_education_level as "minEducationLevel",
            case when v.reapply_rule_overridden then json_build_object(${REAPPLY_RULE_FIELDS}) end as "reapply"
       from public.job_vacancy v
       left join public.job_role r on r.job_role_id = v.job_role_id
      where v.job_vacancy_id = $1::uuid`,
    [vacancyId],
  );
  return rows[0] ?? null;
}
