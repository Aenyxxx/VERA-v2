// Employment history and gap notes (decision 45; migration 20261206010000_v2_employment_history.sql).
// Months are stored as the first day of the month (date) and leave the API as 'YYYY-MM'.
import { pool } from "../../db/pool.js";

const JOB_COLUMNS = `employment_id as "employmentId", job_title as "jobTitle", employer,
  to_char(start_month, 'YYYY-MM') as "startMonth", to_char(end_month, 'YYYY-MM') as "endMonth",
  reason_for_leaving as "reasonForLeaving", reason_detail as "reasonDetail", duties, source`;

const firstOfMonth = (yearMonth) => (yearMonth ? `${yearMonth}-01` : null);

/** The applicant's jobs, in the saved order. */
export async function listJobs(applicantId, db = pool) {
  const { rows } = await db.query(
    `select ${JOB_COLUMNS} from public.employment_history where applicant_id = $1 order by sort_order, start_month desc`,
    [applicantId],
  );
  return rows;
}

export async function listGapNotes(applicantId, db = pool) {
  const { rows } = await db.query(
    `select to_char(gap_start, 'YYYY-MM') as "gapStart", to_char(gap_end, 'YYYY-MM') as "gapEnd", note
       from public.employment_gap_note where applicant_id = $1 order by gap_start`,
    [applicantId],
  );
  return rows;
}

/** The ids of the applicant's jobs, locked for the save. */
export async function lockJobIds(client, applicantId) {
  const { rows } = await client.query(
    `select employment_id as "employmentId" from public.employment_history where applicant_id = $1 for update`,
    [applicantId],
  );
  return rows.map((row) => row.employmentId);
}

export async function deleteJobsExcept(client, applicantId, keepIds) {
  await client.query(
    `delete from public.employment_history where applicant_id = $1 and not (employment_id = any($2::uuid[]))`,
    [applicantId, keepIds],
  );
}

/** Updates a kept job; its source (resume / applicant) stays as it was. */
export async function updateJob(client, applicantId, job, sortOrder) {
  await client.query(
    `update public.employment_history
        set job_title = $3, employer = $4, start_month = $5::date, end_month = $6::date, reason_for_leaving = $7,
            reason_detail = $8, duties = $9, sort_order = $10
      where employment_id = $1 and applicant_id = $2`,
    [job.employmentId, applicantId, job.jobTitle, job.employer, firstOfMonth(job.startMonth), firstOfMonth(job.endMonth),
      job.reasonForLeaving ?? null, job.reasonDetail ?? null, job.duties ?? null, sortOrder],
  );
}

/** Inserts a job; source 'applicant' when added on My Profile, 'resume' when pre-filled at Setup. */
export async function insertJob(client, applicantId, job, sortOrder, source) {
  await client.query(
    `insert into public.employment_history
       (applicant_id, job_title, employer, start_month, end_month, reason_for_leaving, reason_detail, duties, source, sort_order)
     values ($1, $2, $3, $4::date, $5::date, $6, $7, $8, $9, $10)`,
    [applicantId, job.jobTitle, job.employer, firstOfMonth(job.startMonth), firstOfMonth(job.endMonth),
      job.reasonForLeaving ?? null, job.reasonDetail ?? null, job.duties ?? null, source, sortOrder],
  );
}

/** Replaces the applicant's gap notes. */
export async function replaceGapNotes(client, applicantId, notes) {
  await client.query(`delete from public.employment_gap_note where applicant_id = $1`, [applicantId]);
  for (const note of notes) {
    await client.query(
      `insert into public.employment_gap_note (applicant_id, gap_start, gap_end, note) values ($1, $2::date, $3::date, $4)`,
      [applicantId, firstOfMonth(note.gapStart), firstOfMonth(note.gapEnd), note.note],
    );
  }
}
