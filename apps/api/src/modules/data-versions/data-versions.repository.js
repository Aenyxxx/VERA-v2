// Applicant data versions (decision 44; migration 20261206011000_v2_applicant_data_versions.sql).
// Functions that write take the transaction client first.
import { APPLICATION_STATUS as A, VERIFICATION_STATUS } from "@vera/shared";

import { pool } from "../../db/pool.js";

/**
 * HR flags, computed (never stored), for an application alias `a` (columns applicant_id, application_id, resume_id,
 * applied_at). Shared by the screening rows, the review sheet and the Resume history page.
 * - changed after interview scheduled (A1): a version newer than the application's first interview schedule;
 * - new resume, needs verification (owner): a recompute switched the application to a resume uploaded after it applied,
 *   and HR has not verified it yet.
 */
export const changedAfterInterviewSql = (a) => `exists (
    select 1 from public.applicant_data_version dv
     where dv.applicant_id = ${a}.applicant_id
       and dv.created_at > (select min(s.created_at) from public.interview_schedule s where s.application_id = ${a}.application_id))`;
export const newResumeToVerifySql = (a) => `exists (
    select 1 from public.resume nr
     where nr.resume_id = ${a}.resume_id and nr.uploaded_at > ${a}.applied_at
       and nr.verification_status = '${VERIFICATION_STATUS.PENDING}')`;
/** The applicant's latest change after v1 (screening "Last changed"): { at, kind } as two columns. */
export const lastChangeSql = (a) => `
    (select dv.created_at from public.applicant_data_version dv
      where dv.applicant_id = ${a}.applicant_id and dv.version_number > 1
      order by dv.version_number desc limit 1) as "lastChangeAt",
    (select dv.kind from public.applicant_data_version dv
      where dv.applicant_id = ${a}.applicant_id and dv.version_number > 1
      order by dv.version_number desc limit 1) as "lastChangeKind"`;

const VERSION_COLUMNS = `v.data_version_id as "dataVersionId", v.applicant_id as "applicantId",
  v.version_number as "versionNumber", v.kind, v.resume_id as "resumeId", v.snapshot,
  v.match_sections as "matchSections", v.changed_fields as "changedFields", v.created_at as "createdAt"`;

/** The applicant's current version (applicant.current_data_version_id), or null. */
export async function findCurrentVersion(db, applicantId) {
  const { rows } = await db.query(
    `select ${VERSION_COLUMNS}
       from public.applicant a
       join public.applicant_data_version v on v.data_version_id = a.current_data_version_id
      where a.applicant_id = $1`,
    [applicantId],
  );
  return rows[0] ?? null;
}

/** applicant.current_data_version_id (read under the applicant lock to catch a save from another tab). */
export async function findCurrentVersionId(db, applicantId) {
  const { rows } = await db.query(
    `select current_data_version_id as "dataVersionId" from public.applicant where applicant_id = $1`,
    [applicantId],
  );
  return rows[0]?.dataVersionId ?? null;
}

/** Every version of the applicant, oldest first (HR's Resume history). */
export async function listVersions(applicantId, db = pool) {
  const { rows } = await db.query(
    `select ${VERSION_COLUMNS}, r.original_filename as "fileName"
       from public.applicant_data_version v
       join public.resume r on r.resume_id = v.resume_id
      where v.applicant_id = $1
      order by v.version_number`,
    [applicantId],
  );
  return rows;
}

/** The profile card as a snapshot stores it (birthdate as text, height as a number). */
export async function readProfileCard(db, applicantId) {
  const { rows } = await db.query(
    `select first_name as "firstName", middle_name as "middleName", last_name as "lastName", suffix,
            contact_number as "contactNumber", to_char(birthdate, 'YYYY-MM-DD') as "birthdate", gender,
            height_cm::float as "heightCm", address_line as "addressLine", barangay, city, province,
            zip_code as "zipCode", province_code as "provinceCode", city_code as "cityCode",
            barangay_code as "barangayCode", education_level as "educationLevel"
       from public.applicant where applicant_id = $1`,
    [applicantId],
  );
  return rows[0] ?? null;
}

/** The employment history and gap notes as a snapshot stores them (decision 45). */
export async function readEmploymentForSnapshot(db, applicantId) {
  const [{ rows: employment }, { rows: gapNotes }] = await Promise.all([
    db.query(
      `select job_title as "jobTitle", employer, to_char(start_month, 'YYYY-MM') as "startMonth",
              to_char(end_month, 'YYYY-MM') as "endMonth", reason_for_leaving as "reasonForLeaving",
              reason_detail as "reasonDetail", duties
         from public.employment_history where applicant_id = $1 order by sort_order, start_month desc`,
      [applicantId],
    ),
    db.query(
      `select to_char(gap_start, 'YYYY-MM') as "gapStart", to_char(gap_end, 'YYYY-MM') as "gapEnd", note
         from public.employment_gap_note where applicant_id = $1 order by gap_start`,
      [applicantId],
    ),
  ]);
  return { employment, gapNotes };
}

/** The current resume with its stored sections (the text matching starts from) and OCR confidence (decision 43). */
export async function readCurrentResume(db, applicantId) {
  const { rows } = await db.query(
    `select r.resume_id as "resumeId", r.original_filename as "fileName", coalesce(x.sections, '{}'::jsonb) as sections,
            x.ocr_confidence as "ocr"
       from public.resume r
       left join public.resume_extraction x on x.resume_id = r.resume_id
      where r.applicant_id = $1 and r.is_current`,
    [applicantId],
  );
  return rows[0] ?? null;
}

export async function insertVersion(client, v) {
  const { rows } = await client.query(
    `insert into public.applicant_data_version
       (applicant_id, version_number, kind, resume_id, snapshot, match_sections, changed_fields, created_by)
     values ($1, $2, $3::public.data_version_kind, $4, $5, $6, $7, $8)
     returning data_version_id as "dataVersionId", created_at as "createdAt"`,
    [v.applicantId, v.versionNumber, v.kind, v.resumeId, JSON.stringify(v.snapshot), JSON.stringify(v.matchSections),
      JSON.stringify(v.changedFields), v.createdBy],
  );
  await client.query(`update public.applicant set current_data_version_id = $2 where applicant_id = $1`, [
    v.applicantId,
    rows[0].dataVersionId,
  ]);
  return rows[0];
}

/**
 * The applicant's ongoing application that a recompute may change (A1: waiting_pool or shortlisted; BR-17 allows one
 * ongoing application), with what /match needs: the job text, the threshold and the stored weights.
 */
export async function findRecomputableApplication(applicantId, db = pool) {
  const { rows } = await db.query(
    `select a.application_id as "applicationId", a.job_vacancy_id as "vacancyId", a.status,
            a.applicant_type as "applicantType", v.job_title as "jobTitle", v.required_skills as "requiredSkills",
            v.experience_requirement as "experienceRequirement", v.matching_threshold::float as "matchingThreshold",
            m.weights
       from public.application a
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
       left join public.matching_result m on m.application_id = a.application_id
      where a.applicant_id = $1 and a.status = any($2::public.application_status[])
      order by a.applied_at desc
      limit 1`,
    [applicantId, [A.WAITING_POOL, A.SHORTLISTED]],
  );
  return rows[0] ?? null;
}

/** The application row under its lock (lock order: job_vacancy → applicant → application). */
export async function lockApplicationForRecompute(client, applicationId) {
  const { rows } = await client.query(
    `select a.application_id as "applicationId", a.status, a.applicant_type as "applicantType",
            a.job_vacancy_id as "vacancyId", a.applicant_id as "applicantId", a.verification_started_at as "verificationStartedAt",
            p.user_account_id as "userId"
       from public.application a
       join public.applicant p on p.applicant_id = a.applicant_id
      where a.application_id = $1
      for update of a`,
    [applicationId],
  );
  return rows[0] ?? null;
}

/** A recompute replaces the stored matching result (RANK-02 reads it). */
export async function replaceMatchingResult(client, applicationId, { match, matchingScore, weights }) {
  await client.query(
    `insert into public.matching_result
       (application_id, matching_score, skills_score, experience_score, years_experience, matched_skills,
        missing_skills, skill_matches, experience_matches, warnings, weights, model_name)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (application_id) do update
        set matching_score = excluded.matching_score, skills_score = excluded.skills_score,
            experience_score = excluded.experience_score, years_experience = excluded.years_experience,
            matched_skills = excluded.matched_skills, missing_skills = excluded.missing_skills,
            skill_matches = excluded.skill_matches, experience_matches = excluded.experience_matches,
            warnings = excluded.warnings, weights = excluded.weights, model_name = excluded.model_name,
            computed_at = now()`,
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

/** The application's version; a new resume file also becomes the application's resume (owner, decision 44). */
export async function linkApplicationToVersion(client, applicationId, { dataVersionId, resumeId = null }) {
  await client.query(
    `update public.application set data_version_id = $2, resume_id = coalesce($3, resume_id) where application_id = $1`,
    [applicationId, dataVersionId, resumeId],
  );
}

/** The application as the Resume history page needs it (HR only). */
export async function findApplicationForHistory(applicationId, db = pool) {
  const { rows } = await db.query(
    `select a.application_id as "applicationId", a.applicant_id as "applicantId", a.job_vacancy_id as "vacancyId",
            a.status, a.applied_at as "appliedAt", v.job_title as "jobTitle",
            trim(concat_ws(' ', p.first_name, p.last_name)) as "applicantName",
            m.matching_score::float as "matchingScore", m.computed_at as "matchingComputedAt",
            dv.version_number as "matchedVersionNumber", dv.created_at as "matchedVersionAt",
            ${changedAfterInterviewSql("a")} as "changedAfterInterview",
            ${newResumeToVerifySql("a")} as "newResumeToVerify"
       from public.application a
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
       join public.applicant p on p.applicant_id = a.applicant_id
       left join public.matching_result m on m.application_id = a.application_id
       left join public.applicant_data_version dv on dv.data_version_id = a.data_version_id
      where a.application_id = $1`,
    [applicationId],
  );
  return rows[0] ?? null;
}

/** A resume file of the applicant (Download v1 / latest): the path stays on the server. */
export async function findApplicantResumeFile(applicantId, resumeId, db = pool) {
  const { rows } = await db.query(
    `select file_path as "filePath" from public.resume where resume_id = $1 and applicant_id = $2`,
    [resumeId, applicantId],
  );
  return rows[0] ?? null;
}

// ---------------------------------------------------------------- decision 50 Part B (MAT-06)

/** applicant_skill = the bank skills of this (skill-mapping) version; rebuilt, never retroactive. */
export async function replaceApplicantSkills(client, applicantId, dataVersionId, skillIds) {
  await client.query(`delete from public.applicant_skill where applicant_id = $1`, [applicantId]);
  if (skillIds.length === 0) return;
  await client.query(
    `insert into public.applicant_skill (applicant_id, skill_id, data_version_id)
     select $1, unnest($2::uuid[]), $3
     on conflict do nothing`,
    [applicantId, skillIds, dataVersionId],
  );
}

/**
 * One unmapped term seen in a version: a new row, or last_seen moved on; occurrences + 1 only when the term is new for
 * this applicant (not in their previous version). A term HR had mapped that shows up unmapped again (its alias was
 * removed) goes back to "new"; an ignored term stays ignored.
 */
export async function recordUnmappedTerm(client, { term, display, newForApplicant }) {
  await client.query(
    `insert into public.unmapped_skill_term (term, display_term) values ($1, $2)
     on conflict (term) do update
        set last_seen_at = now(),
            occurrences = public.unmapped_skill_term.occurrences + $3::int,
            status = case when public.unmapped_skill_term.status = 'mapped' then 'new' else public.unmapped_skill_term.status end,
            mapped_skill_id = case when public.unmapped_skill_term.status = 'mapped' then null
                                   else public.unmapped_skill_term.mapped_skill_id end`,
    [term, display.slice(0, 100), newForApplicant ? 1 : 0],
  );
}
