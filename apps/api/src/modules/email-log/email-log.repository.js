// SQL for the email log (decision 55 remainder; HR and admin). Rows = applicant notices that were queued for email
// (pending, sent, failed). "Expired" = failed with "expired before sending" (the worker's 24-hour rule). Never the
// notice message or the client company (rule 4); the CSV leaves out the email address too (owner: data minimization).
// Dates are Philippine time. Parameterized SQL only.
import { EMAIL_EXPIRED_ERROR } from "@vera/shared";

import { pool } from "../../db/pool.js";

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

// $1 expired error text, $2 delivery, $3 from (date), $4 to (date), $5 vacancy, $6 application, $7 search
const FILTERED = `
  with log as (
    select n.notification_id, n.created_at, n.email_sent_at, n.title, n.email_attempts, n.email_error, n.application_id,
           case when n.email_status = 'failed' and n.email_error = $1::text then 'expired' else n.email_status::text end as delivery,
           trim(concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.suffix)) as applicant_name,
           u.email, a.job_vacancy_id, v.job_title
      from public.notification n
      join public.user_account u on u.user_account_id = n.user_account_id
      left join public.applicant p on p.user_account_id = n.user_account_id
      left join public.application a on a.application_id = n.application_id
      left join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
     where n.email_status in ('pending', 'sent', 'failed')
  )
  select %SELECT%
    from log
   where ($2::text is null or delivery = $2::text)
     and ($3::date is null or created_at >= ($3::date at time zone 'Asia/Manila'))
     and ($4::date is null or created_at < (($4::date + 1) at time zone 'Asia/Manila'))
     and ($5::uuid is null or job_vacancy_id = $5::uuid)
     and ($6::uuid is null or application_id = $6::uuid)
     and ($7::text is null or applicant_name ilike $7::text or email ilike $7::text)`;

/** The filtered query with its select list (a function replacement: no $ patterns are read in the text). */
const filtered = (select) => FILTERED.replace("%SELECT%", () => select);

function params({ status, from, to, vacancyId, applicationId, q }) {
  return [EMAIL_EXPIRED_ERROR, status ?? null, from ?? null, to ?? null, vacancyId ?? null, applicationId ?? null, q ? `%${escapeLike(q)}%` : null];
}

/** One page, newest first (then id), plus the total. The email is for the screen only. */
export async function listEmailLog(filters, { limit, offset }, db = pool) {
  const values = params(filters);
  const { rows } = await db.query(
    `${filtered(
      `notification_id as "notificationId", created_at as "createdAt", email_sent_at as "sentAt",
       applicant_name as "applicantName", email, job_title as "jobTitle", title, delivery,
       email_attempts as "attempts", email_error as "errorCode"`,
    )}
     order by created_at desc, notification_id
     limit $8 offset $9`,
    [...values, limit, offset],
  );
  const { rows: count } = await db.query(filtered("count(*)::int as total"), values);
  return { rows, total: count[0]?.total ?? 0 };
}

/**
 * The CSV rows (same filters, newest first, at most `limit`), times already in Philippine time. No email column
 * (owner), no message, no company.
 */
export async function listEmailLogForCsv(filters, limit, db = pool) {
  const { rows } = await db.query(
    `${filtered(
      `to_char(created_at at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI') as "created",
       to_char(email_sent_at at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI') as "sent",
       applicant_name as "applicantName", job_title as "jobTitle", title, delivery,
       email_attempts as "attempts", email_error as "errorCode"`,
    )}
     order by created_at desc, notification_id
     limit $8`,
    [...params(filters), limit],
  );
  return rows;
}
