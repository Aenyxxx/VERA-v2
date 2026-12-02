// SQL for HR's early reapply (decision 52). Writes take the transaction client first. HR only: company names appear
// here, never in anything the applicant sees (rule 4).
import { REAPPLY_SCOPE, REAPPLY_SCOPE_STATUSES } from "@vera/shared";

import { pool } from "../../db/pool.js";

const FINISHED = REAPPLY_SCOPE_STATUSES[REAPPLY_SCOPE.ALL_PREVIOUS]; // every finished outcome (failed or neutral)

export async function applicantExists(applicantId, db = pool) {
  const { rows } = await db.query("select 1 from public.applicant where applicant_id = $1::uuid", [applicantId]);
  return rows.length > 0;
}

/** The clients where the applicant has a finished application, each with those applications (for RANK-06's date). */
export async function listApplicantClients(applicantId, db = pool) {
  const { rows } = await db.query(
    `select v.company_id as "companyId", c.company_name as "companyName",
            json_agg(json_build_object('status', a.status, 'appliedAt', a.applied_at,
                                       'statusChangedAt', a.status_changed_at)) as "applications"
       from public.application a
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
       join public.company c on c.company_id = v.company_id
      where a.applicant_id = $1::uuid and a.status = any($2::public.application_status[])
      group by v.company_id, c.company_name
      order by lower(c.company_name)`,
    [applicantId, FINISHED],
  );
  return rows;
}

/** The applicant's unused early reapplies (one per client at most). */
export async function listPendingExceptions(applicantId, db = pool) {
  const { rows } = await db.query(
    `select company_id as "companyId", reason, granted_at as "grantedAt"
       from public.reapply_exception
      where applicant_id = $1::uuid and used_at is null`,
    [applicantId],
  );
  return rows;
}

export async function hasFinishedApplicationAt(client, applicantId, companyId) {
  const { rows } = await client.query(
    `select 1
       from public.application a
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
      where a.applicant_id = $1::uuid and v.company_id = $2::uuid and a.status = any($3::public.application_status[])
      limit 1`,
    [applicantId, companyId, FINISHED],
  );
  return rows.length > 0;
}

export async function insertReapplyException(client, { applicantId, companyId, reason, grantedBy }) {
  const { rows } = await client.query(
    `insert into public.reapply_exception (applicant_id, company_id, reason, granted_by)
     values ($1::uuid, $2::uuid, $3, $4::uuid)
     returning reapply_exception_id as "exceptionId", granted_at as "grantedAt"`,
    [applicantId, companyId, reason, grantedBy],
  );
  return rows[0];
}
