// SQL for the Application board (decision 58; HR side, read-only). Two queries: the vacancies the board can show, and
// every application of one vacancy with what its card needs. Only constants from @vera/shared are written into the text;
// every value is a $n parameter (rule 9).
import { APPLICATION_STATUS, ENDORSEMENT_OUTCOME, REQUEST_STATUS } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { LIVE_INTERVIEW_STATUSES } from "../../domain/interview.js";
import { changedAfterInterviewSql, newResumeToVerifySql } from "../data-versions/data-versions.repository.js";

const LIVE = LIVE_INTERVIEW_STATUSES.map((s) => `'${s}'`).join(", ");

/**
 * Vacancies in the given statuses, newest first (posted_at, then id), with the client and the Deployed count.
 * The service filters by client and picks the default (the newest open one).
 */
export async function listBoardVacancies(statuses, db = pool) {
  const { rows } = await db.query(
    `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", v.company_id as "companyId",
            c.company_name as "companyName", v.status, v.slots_needed as "slotsNeeded",
            (select count(*)::int from public.application h
              where h.job_vacancy_id = v.job_vacancy_id and h.status = '${APPLICATION_STATUS.HIRED}') as "hiredCount"
       from public.job_vacancy v
       join public.company c on c.company_id = v.company_id
      where v.status = any($1::public.vacancy_status[])
      order by v.posted_at desc nulls last, v.job_vacancy_id desc`,
    [statuses],
  );
  return rows;
}

/**
 * Every application of one vacancy with its card fields: name and photo path (never email, phone, address or reasons),
 * scores, the document summary (as Resume Screening), the open interview attempt, the endorsement item, and the
 * decision 44 flags. Ordered by matching score (highest first), then applied time and id.
 */
export async function listBoardCards(vacancyId, db = pool) {
  const { rows } = await db.query(
    `select a.application_id as "applicationId", a.applicant_type as "applicantType", a.status,
            a.applied_at as "appliedAt",
            trim(concat_ws(' ', p.first_name, p.last_name)) as "applicantName", p.photo_path as "photoPath",
            p.city_code as "cityCode",
            m.matching_score::float as "matchingScore", fe.final_score::float as "finalScore",
            (select r.verification_status from public.resume r where r.resume_id = a.resume_id) as "resumeStatus",
            (select coalesce(array_agg(d.verification_status::text), '{}') from public.supporting_document d
              where d.applicant_id = a.applicant_id and d.is_current) as "documentStatuses",
            (select count(*)::int from public.document_request q
              where q.application_id = a.application_id and q.status = '${REQUEST_STATUS.PENDING}') as "pendingRequests",
            exists (select 1 from public.final_evaluation x
                     join public.application o on o.application_id = x.application_id
                    where o.applicant_id = a.applicant_id and o.application_id <> a.application_id) as "ratingsOnFile",
            ${changedAfterInterviewSql("a")} as "changedAfterInterview",
            ${newResumeToVerifySql("a")} as "newResumeToVerify",
            s.interview_schedule_id as "interviewId", s.status as "interviewStatus",
            s.scheduled_at as "interviewAt", s.confirm_due_at as "interviewConfirmDueAt",
            i.endorsement_item_id as "itemId", i.outcome as "itemOutcome"
       from public.application a
       join public.applicant p on p.applicant_id = a.applicant_id
       left join public.matching_result m on m.application_id = a.application_id
       left join public.final_evaluation fe on fe.application_id = a.application_id
       left join lateral (
             select s.interview_schedule_id, s.status, s.scheduled_at, s.confirm_due_at
               from public.interview_schedule s
              where s.application_id = a.application_id and s.status in (${LIVE})
              order by s.attempt_number desc
              limit 1) s on true
       left join lateral (
             select i.endorsement_item_id, i.outcome
               from public.endorsement_item i
              where i.application_id = a.application_id
              order by (i.outcome = '${ENDORSEMENT_OUTCOME.PENDING}') desc, i.endorsement_item_id
              limit 1) i on true
      where a.job_vacancy_id = $1
      order by m.matching_score desc nulls last, a.applied_at, a.application_id`,
    [vacancyId],
  );
  return rows;
}
