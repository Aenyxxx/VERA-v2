// SQL for the competency score sheet (decision 56; HR and admin only, A16: the client's name may show). Read-only.
// Stored rows only: no score is computed here. pg returns numeric as strings, so the service converts them.
import { INTERVIEW_STATUS } from "@vera/shared";

import { pool } from "../../db/pool.js";

/**
 * The application with its stored evaluation and matching, the applicant's account email and photo path, and the
 * first interview of THIS application (min created_at, the same expression as changedAfterInterviewSql).
 * fe.* is null when the application has no evaluation yet. Item 92: the application's own resume (application.resume_id,
 * the file the stored matching score was computed from; rule 5): its storage path and type, for the PDF only (the
 * JSON page never returns them).
 */
export async function findSheetApplication(applicationId, db = pool) {
  const { rows } = await db.query(
    `select a.application_id as "applicationId", a.applicant_id as "applicantId", a.job_vacancy_id as "vacancyId",
            a.status, u.email, p.photo_path as "photoPath",
            v.job_title as "jobTitle", c.company_name as "companyName",
            fe.application_id as "evaluatedApplicationId",
            fe.matching_score as "matchingScore", fe.interview_score as "interviewScore",
            fe.final_score as "finalScore", fe.passing_score as "passingScore", fe.passed,
            fe.section_scores as "sectionScores", fe.ratings_source_application_id as "sourceApplicationId",
            fe.computed_at as "evaluatedAt",
            m.matched_skills as "matchedSkills",
            (select min(s.created_at) from public.interview_schedule s
              where s.application_id = a.application_id) as "firstInterviewAt",
            sv.job_title as "sourceJobTitle", sc.company_name as "sourceCompanyName",
            r.file_path as "resumePath", r.mime_type as "resumeMimeType"
       from public.application a
       join public.applicant p on p.applicant_id = a.applicant_id
       join public.user_account u on u.user_account_id = p.user_account_id
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
       join public.company c on c.company_id = v.company_id
       left join public.final_evaluation fe on fe.application_id = a.application_id
       left join public.matching_result m on m.application_id = a.application_id
       left join public.application src on src.application_id = fe.ratings_source_application_id
       left join public.job_vacancy sv on sv.job_vacancy_id = src.job_vacancy_id
       left join public.company sc on sc.company_id = sv.company_id
       left join public.resume r on r.resume_id = a.resume_id
      where a.application_id = $1::uuid`,
    [applicationId],
  );
  return rows[0] ?? null;
}

const VERSION_COLUMNS = `version_number as "versionNumber", snapshot, created_at as "createdAt"`;

/**
 * Owner, audit M8: the applicant's latest data version at or before the cutoff; when none is that old (e.g. a pre-44
 * applicant whose backfilled v1 is newer than the interview), the earliest version, flagged `afterCutoff`.
 * Null only when the applicant has no version at all.
 */
export async function findSheetVersion(applicantId, cutoff, db = pool) {
  const atOrBefore = await db.query(
    `select ${VERSION_COLUMNS} from public.applicant_data_version
      where applicant_id = $1::uuid and created_at <= $2::timestamptz
      order by version_number desc
      limit 1`,
    [applicantId, cutoff],
  );
  if (atOrBefore.rows[0]) return { ...atOrBefore.rows[0], afterCutoff: false };

  const earliest = await db.query(
    `select ${VERSION_COLUMNS} from public.applicant_data_version
      where applicant_id = $1::uuid
      order by version_number
      limit 1`,
    [applicantId],
  );
  return earliest.rows[0] ? { ...earliest.rows[0], afterCutoff: true } : null;
}

/** The ratings source's interview (its latest completed attempt) and its interviewer, or null. */
export async function findSourceInterview(sourceApplicationId, db = pool) {
  const { rows } = await db.query(
    `select s.scheduled_at as "scheduledAt", u.full_name as "interviewerName"
       from public.interview_schedule s
       left join public.user_account u on u.user_account_id = s.interviewer_id
      where s.application_id = $1::uuid and s.status = $2::public.interview_status
      order by s.attempt_number desc
      limit 1`,
    [sourceApplicationId, INTERVIEW_STATUS.COMPLETED],
  );
  return rows[0] ?? null;
}
