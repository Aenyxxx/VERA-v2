// SQL for applying and the applicant's status panel. Functions that write take the transaction client first.
import { APPLICATION_SOURCE, REQUEST_STATUS } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { BLOCKS_APPLYING_STATUSES, reapplyBlock, REAPPLY_SCOPES_PARAM } from "../../domain/eligibility.js";

/**
 * Profile fields for prescreen + the current resume and its stored extraction, or null before setup. Decision 46 /
 * A9: addressComplete (province, city, barangay and ZIP set) from applicant, since v_applicant_profile has no codes.
 * Decision 47: cityCode for the RANK-01 location condition.
 * Decision 44: sections = the current data version's match_sections (the confirmed data; for unedited data the stored
 * extraction's sections, byte for byte), else the extraction; dataVersionId is stored on the new application.
 */
export async function findApplicantForApply(userId, db = pool) {
  const { rows } = await db.query(
    `select p.applicant_id as "applicantId", p.age, p.gender, p.education_level as "educationLevel",
            p.height_cm::float as "heightCm", r.resume_id as "resumeId", coalesce(dv.match_sections, x.sections) as sections,
            a.current_data_version_id as "dataVersionId", a.city_code as "cityCode",
            (a.province_code is not null and a.city_code is not null and a.barangay_code is not null
             and a.zip_code is not null) as "addressComplete"
       from public.v_applicant_profile p
       join public.applicant a on a.applicant_id = p.applicant_id
       left join public.resume r on r.applicant_id = p.applicant_id and r.is_current
       left join public.resume_extraction x on x.resume_id = r.resume_id
       left join public.applicant_data_version dv on dv.data_version_id = a.current_data_version_id
      where p.user_account_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

/**
 * Matching inputs, prescreen conditions and threshold. Internal only: never returned to the applicant.
 * Decision 47: cityCodes = the deployment cities (empty = anywhere) for RANK-01.
 */
export async function findVacancyForApply(vacancyId, db = pool) {
  const { rows } = await db.query(
    `select v.job_title as "jobTitle", v.status, v.required_skills as "requiredSkills",
            v.experience_requirement as "experienceRequirement",
            v.min_age as "minAge", v.max_age as "maxAge", v.gender_requirement as "genderRequirement",
            v.min_education_level as "minEducationLevel", v.min_height_cm::float as "minHeightCm",
            v.matching_threshold::float as "matchingThreshold",
            array(select vc.city_code from public.job_vacancy_city vc
                        where vc.job_vacancy_id = v.job_vacancy_id order by vc.city_code) as "cityCodes"
       from public.job_vacancy v
      where v.job_vacancy_id = $1`,
    [vacancyId],
  );
  return rows[0] ?? null;
}

/** True when the vacancy's reapply rule blocks this user (RANK-06, decision 52; was the 1-year rule of BR-19). */
export async function isReapplyBlocked(vacancyId, userId, db = pool) {
  const { rows } = await db.query(
    `select ${reapplyBlock("$2", "$3")} as "blocked"
       from public.job_vacancy v
      where v.job_vacancy_id = $1`,
    [vacancyId, userId, REAPPLY_SCOPES_PARAM],
  );
  return rows[0]?.blocked ?? false;
}

/**
 * Decision 52: the applicant's unused early reapply at this vacancy's client is used by this application (one use,
 * the next application to that client). Same transaction as the application insert.
 */
export async function consumeReapplyException(client, { applicantId, vacancyId, applicationId }) {
  await client.query(
    `update public.reapply_exception
        set used_at = now(), used_application_id = $3::uuid
      where applicant_id = $1::uuid and used_at is null
        and company_id = (select company_id from public.job_vacancy where job_vacancy_id = $2::uuid)`,
    [applicantId, vacancyId, applicationId],
  );
}

/** The applicant's ongoing or hired application (BR-17), or null. Job title only: never the company. */
export async function findBlockingApplication(applicantId, db = pool) {
  const { rows } = await db.query(
    `select a.status, v.job_title as "jobTitle"
       from public.application a
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
      where a.applicant_id = $1 and a.status = any($2::public.application_status[])
      limit 1`,
    [applicantId, BLOCKS_APPLYING_STATUSES],
  );
  return rows[0] ?? null;
}

/**
 * Serializes applies of one applicant (two tabs, double click) so BR-17 and BR-19 are checked under a lock.
 * Lock order (DATABASE_SCHEMA §8): job_vacancy → applicant → application; take the vacancy lock first.
 */
export async function lockApplicant(client, applicantId) {
  await client.query("select 1 from public.applicant where applicant_id = $1 for update", [applicantId]);
}

export async function hasApplied(applicantId, vacancyId, db = pool) {
  const { rows } = await db.query(
    `select 1 from public.application where applicant_id = $1 and job_vacancy_id = $2`,
    [applicantId, vacancyId],
  );
  return rows.length > 0;
}

/**
 * New application row. The history trigger logs it with the applicant as actor (vera.actor_id). `source` is
 * `talent_pool` for an accepted job invitation (Phase 3), else `direct`.
 */
export async function insertApplication(
  client,
  { applicantId, vacancyId, resumeId, applicantType, status, reason, source = APPLICATION_SOURCE.DIRECT, dataVersionId = null },
) {
  const { rows } = await client.query(
    `insert into public.application (applicant_id, job_vacancy_id, resume_id, applicant_type, status, status_reason,
                                     application_source, data_version_id)
     values ($1, $2, $3, $4, $5, $6, $7::public.application_source, $8)
     returning application_id as "applicationId"`,
    [applicantId, vacancyId, resumeId, applicantType, status, reason, source, dataVersionId],
  );
  return rows[0].applicationId;
}

/** Decision 16: the given ids that are current supporting documents of this applicant (read under the applicant lock). */
export async function findCurrentDocumentIds(client, applicantId, documentIds) {
  const { rows } = await client.query(
    `select supporting_document_id as "documentId"
       from public.supporting_document
      where applicant_id = $1 and is_current and supporting_document_id = any($2::uuid[])`,
    [applicantId, documentIds],
  );
  return rows.map((row) => row.documentId);
}

/** Decision 16: records the documents attached when applying (application_document). */
export async function insertApplicationDocuments(client, applicationId, documentIds) {
  await client.query(
    `insert into public.application_document (application_id, supporting_document_id)
     select $1, unnest($2::uuid[])`,
    [applicationId, documentIds],
  );
}

/** svc /match result; matching_score is the value rounded once by storedMatchingScore (RANK-02). */
export async function insertMatchingResult(client, applicationId, { match, matchingScore, weights }) {
  await client.query(
    `insert into public.matching_result
       (application_id, matching_score, skills_score, experience_score, years_experience, matched_skills,
        missing_skills, skill_matches, experience_matches, warnings, weights, model_name)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      applicationId,
      matchingScore,
      match.scores?.skills ?? null,
      match.scores?.experience ?? null,
      match.yearsWorked ?? null,
      JSON.stringify(match.matchedSkills ?? []),
      JSON.stringify(match.missingSkills ?? []),
      JSON.stringify(match.skillMatches ?? []),
      JSON.stringify(match.experienceMatches ?? []),
      JSON.stringify(match.warnings ?? []),
      JSON.stringify(weights),
      match.modelName,
    ],
  );
}

/**
 * The applicant's applications for the status panel. Explicit columns: no company (CLAUDE.md rule 4),
 * no status_reason, and no matching numbers. nextDueAt = the earliest pending document request (FR-DOC-03).
 * Decision 37: interviews (37A) and the endorsement (37B) have no confirmation and no deadline any more, so neither
 * confirm_due_at nor action_due_at is read here, and there is no confirmation message for a pop-up.
 */
export async function listMyApplications(userId, db = pool) {
  const { rows } = await db.query(
    `select a.application_id as "applicationId", a.job_vacancy_id as "vacancyId", v.job_title as "jobTitle",
            a.applicant_type as "applicantType", a.status, a.applied_at as "appliedAt",
            a.status_changed_at as "statusChangedAt",
            (select min(q.due_at) from public.document_request q
              where q.application_id = a.application_id and q.status = $2) as "nextDueAt"
       from public.application a
       join public.applicant p on p.applicant_id = a.applicant_id
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
      where p.user_account_id = $1
      order by a.applied_at desc`,
    [userId, REQUEST_STATUS.PENDING],
  );
  return rows;
}
