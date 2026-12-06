// Decision 59: the client's "Approve job vacancies" page. EVERY statement here is scoped to the client's own company
// (v.company_id = the company from req.clientCompany, never from the request), and leaves out vacancies that were
// never sent or were taken back (not_sent) and archived ones (owner condition 5). Only client-visible columns are
// selected: no cap, threshold, passing score, weights, reapply rule, counts, applicants or pool.
import { APPROVAL_EVENT_ACTION as EVENT, CLIENT_APPROVAL_STATUS as CA, VACANCY_STATUS as V } from "@vera/shared";

import { pool } from "../../db/pool.js";

/** $1 = the client's company, $2 = not_sent, $3 = archived: the first three parameters of every list / detail query. */
const VISIBLE = `v.company_id = $1 and v.client_approval_status <> $2::public.client_approval_status
  and v.status <> $3::public.vacancy_status`;
const visibleParams = (companyId) => [companyId, CA.NOT_SENT, V.ARCHIVED];

/** One tab of the page, newest sent first. */
export async function listClientVacancies(companyId, approvalStatus, db = pool) {
  const { rows } = await db.query(
    `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", v.deployment_location as "deploymentLocation",
            v.slots_needed as "slotsNeeded", v.client_approval_status as "approvalStatus",
            v.client_approval_requested_at as "sentAt", v.client_approval_decided_at as "decidedAt"
       from public.job_vacancy v
      where ${VISIBLE} and v.client_approval_status = $4::public.client_approval_status
      order by v.client_approval_requested_at desc, v.job_vacancy_id`,
    [...visibleParams(companyId), approvalStatus],
  );
  return rows;
}

/** The three tab counts (the same visibility as the lists). */
export async function countClientTabs(companyId, db = pool) {
  const { rows } = await db.query(
    `select v.client_approval_status as "status", count(*)::int as "count"
       from public.job_vacancy v
      where ${VISIBLE}
      group by v.client_approval_status`,
    visibleParams(companyId),
  );
  return rows;
}

/**
 * One vacancy as the client sees it, or null (another company's, not sent, taken back or archived). latestComment =
 * the comment of the client's decision in the current round (none while it waits for them).
 */
export async function findClientVacancy(companyId, vacancyId, db = pool) {
  const { rows } = await db.query(
    `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", v.employment_type as "employmentType",
            v.deployment_location as "deploymentLocation", v.slots_needed as "slotsNeeded",
            v.job_description as "jobDescription", v.key_responsibilities as "keyResponsibilities",
            v.required_skills as "requiredSkills", v.experience_requirement as "experienceRequirement",
            v.min_age as "minAge", v.max_age as "maxAge", v.gender_requirement as "genderRequirement",
            v.min_education_level as "minEducationLevel", v.min_height_cm::float as "minHeightCm",
            v.client_approval_status as "approvalStatus", v.client_approval_requested_at as "sentAt",
            v.client_approval_decided_at as "decidedAt",
            (select e.comment from public.vacancy_approval_event e
              where e.job_vacancy_id = v.job_vacancy_id
                and e.action = any($5::text[])
                and e.created_at >= v.client_approval_requested_at
              order by e.created_at desc limit 1) as "latestComment"
       from public.job_vacancy v
      where ${VISIBLE} and v.job_vacancy_id = $4`,
    [...visibleParams(companyId), vacancyId, [EVENT.APPROVED, EVENT.CHANGES_REQUESTED]],
  );
  return rows[0] ?? null;
}

/** The client's decision: locks the vacancy row of THIS company only (lock order: job_vacancy only). */
export async function lockClientVacancy(client, companyId, vacancyId) {
  const { rows } = await client.query(
    `select v.job_title as "jobTitle", v.status, v.client_approval_status as "clientApprovalStatus"
       from public.job_vacancy v
      where v.job_vacancy_id = $1 and v.company_id = $2
      for update`,
    [vacancyId, companyId],
  );
  return rows[0] ?? null;
}

/** pending → approved / changes_requested (compare-and-set on draft + pending, this company only). */
export async function setClientDecision(client, { companyId, vacancyId, approvalStatus, userId }) {
  const { rowCount } = await client.query(
    `update public.job_vacancy
        set client_approval_status = $3::public.client_approval_status, client_approval_decided_at = now(),
            client_approval_decided_by = $4
      where job_vacancy_id = $1 and company_id = $2
        and status = $5::public.vacancy_status and client_approval_status = $6::public.client_approval_status`,
    [vacancyId, companyId, approvalStatus, userId, V.DRAFT, CA.PENDING],
  );
  return rowCount === 1;
}
