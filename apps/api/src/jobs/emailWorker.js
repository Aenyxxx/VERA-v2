// Email outbox worker (decision 55 core). notify() queues applicant notices as email_status 'pending'; this worker
// sends them over Gmail SMTP. Each email is its own short transaction (owner, Dec 2, 2026):
//   begin → lock ONE pending row (for update of n skip locked) → send → mark it → commit
// so a later failure or rollback can never re-send an email that was already delivered, and no connection is held
// across many SMTP calls. Up to 20 emails per run, one run every 15 s, only when JOBS_ENABLED=true and SMTP is set.
// Logs never hold addresses, names or text: only counts, notification ids and short error codes (rule 9).
// A database failure (e.g. the pooler's EAUTHTIMEOUT / 08006) is logged and the run ends; the row's transaction rolls
// back, so no attempt is counted, and the next run (15 s later) tries again. One window stays: if the email went out
// but the mark / COMMIT then failed, the row is still pending and is sent again (at-least-once delivery).
// Decision 53: an interview email carries the calendar invite (.ics, METHOD:REQUEST) and a close-out email the CANCEL,
// looked up at send time by the row's application_id + notification_type (Q30; no column on notification).
// Decision 73: a template that uses detail placeholders ({job_title} {interview_time} …) gets their values read at send
// time (the current state); a lookup error retries the email like a send error.
import {
  applicantInviteText,
  DOCUMENT_TYPE_LABELS,
  EMAIL_DETAIL_PLACEHOLDERS,
  EMAIL_EXPIRED_ERROR,
  ENDORSEMENT_OUTCOME,
  INTERVIEW_STATUS as I,
  INVITATION_KIND,
  NOTIFICATION_TYPE as N,
} from "@vera/shared";

import { LIVE_INTERVIEW_STATUSES } from "../domain/interview.js";
import { emailDetails } from "../domain/notify.js";
import { isConnectionProblem } from "../lib/connectionErrors.js";
import { dbErrorInfo } from "../lib/dbErrorInfo.js";
import { addressOf, buildInvite, ICS_METHOD } from "../lib/ics.js";
import { createMailer, missingSmtpKeys, renderEmail } from "../lib/mailer.js";

export const BATCH_SIZE = 20;
export const MAX_ATTEMPTS = 3;
export const MAX_AGE_MS = 24 * 60 * 60 * 1000; // owner: older pending rows are not sent ("expired before sending")
export const INTERVAL_MS = 15_000;

// The oldest pending row not yet tried in this run ($1). The template is left-joined: no active template → not sent.
// Item 65: the saved footer (system_setting email_footer = mailer EMAIL_FOOTER_SETTING) is read with every email, in its
// own transaction (no cache: a save applies to the next email sent); null (no row) → renderEmail adds the default.
export const NEXT_PENDING_SQL = `
  select n.notification_id, n.title, n.message, n.link_path, n.email_attempts, n.created_at,
         n.notification_type, n.application_id,
         u.email, a.first_name, t.subject, t.body,
         (select s.setting_value #>> '{}' from public.system_setting s where s.setting_key = 'email_footer') as footer
    from public.notification n
    join public.user_account u on u.user_account_id = n.user_account_id
    left join public.applicant a on a.user_account_id = n.user_account_id
    left join public.email_template t on t.template_key = n.notification_type and t.is_active
   where n.email_status = 'pending'
     and not (n.notification_id = any($1::uuid[]))
   order by n.created_at
   limit 1
   for update of n skip locked`;

// ---------------------------------------------------------------- decision 53: the calendar invite (.ics)

/** The notices that carry the invite (REQUEST); their count gives the SEQUENCE. */
export const INTERVIEW_NOTICE_TYPES = Object.freeze([N.INTERVIEW_SCHEDULED, N.INTERVIEW_RESCHEDULED]);

/**
 * The application's latest interview attempt (job title only: never the company, rule 4), how many interview notices
 * came before / after this row (ordered by created_at, then id), whether an earlier interview email was sent, and the
 * inviteWithNotice setting. Read in the row's own transaction (read-only).
 */
export const INVITE_SQL = `
  select s.status, s.scheduled_at as "scheduledAt", s.duration_minutes as "durationMinutes",
         s.meeting_link as "meetingLink", s.reminders_minutes as "reminders", v.job_title as "jobTitle",
         (select count(*)::int from public.notification p
           where p.application_id = $1::uuid and p.notification_type = any($2::text[])
             and (p.created_at, p.notification_id) < ($3::timestamptz, $4::uuid)) as "before",
         (select count(*)::int from public.notification p
           where p.application_id = $1::uuid and p.notification_type = any($2::text[])
             and (p.created_at, p.notification_id) > ($3::timestamptz, $4::uuid)) as "after",
         exists (select 1 from public.notification p
           where p.application_id = $1::uuid and p.notification_type = any($2::text[]) and p.email_status = 'sent'
             and (p.created_at, p.notification_id) < ($3::timestamptz, $4::uuid)) as "inviteSent",
         coalesce((select (setting_value ->> 'inviteWithNotice')::boolean from public.system_setting
                    where setting_key = 'calendar_settings'), true) as "inviteWithNotice"
    from public.interview_schedule s
    join public.application a on a.application_id = s.application_id
    join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
   where s.application_id = $1::uuid
   order by s.attempt_number desc
   limit 1`;

/** Only these rows look an invite up (every other email runs no extra query). */
export function mayCarryInvite(row, organizer) {
  const type = row.notification_type;
  return Boolean(organizer && row.application_id && (INTERVIEW_NOTICE_TYPES.includes(type) || type === N.NOT_SELECTED));
}

/**
 * The invite for one pending email, or null (Q30, decided in 53's plan):
 * - interview_scheduled / interview_rescheduled → REQUEST, only when this row is the application's NEWEST interview
 *   notice and the latest attempt is still live; a newer notice carries the current invite instead, and a cancelled /
 *   no-show / completed attempt gets none. UID = interview-{applicationId}@vera; SEQUENCE = interview notices before it.
 * - not_selected (the close-out cancelled a live interview) → CANCEL, only when an earlier interview email was SENT;
 *   SEQUENCE = all interview notices (one above the last REQUEST).
 * - inviteWithNotice off, any other type, no application or no organizer → null.
 */
export async function findInviteFor(client, row, { organizer, now }) {
  if (!mayCarryInvite(row, organizer)) return null;
  const isRequest = INTERVIEW_NOTICE_TYPES.includes(row.notification_type);
  const isCancel = row.notification_type === N.NOT_SELECTED;

  const { rows } = await client.query(INVITE_SQL, [row.application_id, INTERVIEW_NOTICE_TYPES, row.created_at, row.notification_id]);
  const attempt = rows[0];
  if (!attempt?.inviteWithNotice) return null;

  let method = null;
  if (isRequest && attempt.after === 0 && LIVE_INTERVIEW_STATUSES.includes(attempt.status)) method = ICS_METHOD.REQUEST;
  if (isCancel && attempt.status === I.CANCELLED && attempt.inviteSent) method = ICS_METHOD.CANCEL;
  if (!method) return null;

  const content = buildInvite({
    method,
    applicationId: row.application_id,
    sequence: attempt.before,
    start: attempt.scheduledAt,
    durationMinutes: attempt.durationMinutes,
    ...applicantInviteText({ jobTitle: attempt.jobTitle, link: attempt.meetingLink }),
    link: attempt.meetingLink,
    organizer,
    attendee: row.email,
    reminders: attempt.reminders ?? [],
    now,
  });
  return { method, content };
}

/**
 * Decision 53 (owner): the invite is optional, the email is not. The lookup runs inside a savepoint; if it fails, the
 * savepoint is rolled back, the email goes WITHOUT an invite, and only { notificationId, code } is logged.
 */
async function lookUpInvite(client, row, { organizer, now, logger }) {
  if (!mayCarryInvite(row, organizer)) return null;
  await client.query("savepoint invite_lookup");
  try {
    const invite = await findInviteFor(client, row, { organizer, now });
    await client.query("release savepoint invite_lookup");
    return invite;
  } catch (error) {
    await client.query("rollback to savepoint invite_lookup");
    logger?.warn({ notificationId: row.notification_id, code: error?.code ?? "INVITE_LOOKUP_FAILED" }, "email sent without the calendar invite");
    return null;
  }
}

// ---------------------------------------------------------------- decision 73: the detail placeholders

/** email_error of an attempt whose detail lookup failed (shown as the code in the Email log). */
export const DETAILS_LOOKUP_FAILED = "DETAILS_LOOKUP_FAILED";

/** The invitation notices have no application_id: their job and deadline come from the applicant's pool_invitation. */
export const INVITATION_KIND_OF = Object.freeze({
  [N.JOB_INVITATION]: INVITATION_KIND.JOB_INVITATION,
  [N.JOB_INVITATION_EXPIRED]: INVITATION_KIND.JOB_INVITATION,
  [N.REMATCH_OFFER]: INVITATION_KIND.REMATCH_OFFER,
  [N.REMATCH_OFFER_EXPIRED]: INVITATION_KIND.REMATCH_OFFER,
});

/**
 * Every value a detail placeholder can use, for one notification ($1), read at send time (owner: the current state).
 * Job title only from job_vacancy: never a company column (rule 4). The application's latest interview attempt and its
 * interviewer's name; its endorsement item's final interview time (one item, picked like the board's: the pending one
 * first, board.repository.js); its latest document request up to this notice (same transaction = same created_at).
 * Each alias names one table (email-details-columns.test.js checks every alias.column against the migrations). Without an application ($2 = the invitation kind): the applicant's latest
 * pool_invitation of that kind up to this notice. A missing row gives nulls (the value is left empty).
 */
export const EMAIL_DETAILS_SQL = `
  select coalesce(v.job_title, pv.job_title) as "jobTitle",
         s.scheduled_at as "interviewAt", s.meeting_link as "meetingLink", iu.full_name as "interviewerName",
         ei.client_interview_at as "finalInterviewAt",
         r.document_type as "documentType", coalesce(r.due_at, pi.due_at) as "dueAt"
    from public.notification n
    left join public.application a on a.application_id = n.application_id
    left join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
    left join lateral (select s.scheduled_at, s.meeting_link, s.interviewer_id from public.interview_schedule s
                        where s.application_id = n.application_id
                        order by s.attempt_number desc limit 1) s on true
    left join public.user_account iu on iu.user_account_id = s.interviewer_id
    left join lateral (select ei.client_interview_at from public.endorsement_item ei
                        where ei.application_id = n.application_id
                        order by (ei.outcome = '${ENDORSEMENT_OUTCOME.PENDING}') desc, ei.endorsement_item_id
                        limit 1) ei on true
    left join lateral (select r.document_type, r.due_at from public.document_request r
                        where r.application_id = n.application_id and r.created_at <= n.created_at
                        order by r.created_at desc limit 1) r on true
    left join lateral (select pi.job_vacancy_id, pi.due_at from public.pool_invitation pi
                         join public.talent_pool tp on tp.talent_pool_id = pi.talent_pool_id
                         join public.applicant ap on ap.applicant_id = tp.applicant_id
                        where n.application_id is null and pi.kind = $2::public.invitation_kind
                          and ap.user_account_id = n.user_account_id and pi.invited_at <= n.created_at
                        order by pi.invited_at desc limit 1) pi on true
    left join public.job_vacancy pv on pv.job_vacancy_id = pi.job_vacancy_id
   where n.notification_id = $1::uuid`;

const DETAIL_TOKEN = new RegExp(`\\{(${Object.keys(EMAIL_DETAIL_PLACEHOLDERS).join("|")})\\}`);

/** Only a template that uses a detail placeholder looks them up (the default templates run no extra query). */
export function usesDetails(row) {
  return DETAIL_TOKEN.test(`${row.subject}\n${row.body}`);
}

/** The detail placeholders of one pending email (notify.js emailDetails keeps only those its type may use). */
export async function findDetailsFor(client, row) {
  const type = row.notification_type;
  const { rows } = await client.query(EMAIL_DETAILS_SQL, [row.notification_id, INVITATION_KIND_OF[type] ?? null]);
  const found = rows[0] ?? {};
  return emailDetails(type, {
    jobTitle: found.jobTitle,
    interviewAt: found.interviewAt,
    finalInterviewAt: found.finalInterviewAt,
    meetingLink: found.meetingLink,
    interviewerName: found.interviewerName,
    documentName: found.documentType ? DOCUMENT_TYPE_LABELS[found.documentType] : null,
    dueAt: found.dueAt,
  });
}

/**
 * Decision 73 (owner): the lookup runs inside a savepoint. A query error rolls the savepoint back and returns null: the
 * email is NOT sent and the attempt counts like a send error (pending again, failed after MAX_ATTEMPTS). Only
 * { notificationId, code } is logged. No detail placeholder in the template → {} without a query.
 */
async function lookUpDetails(client, row, { logger }) {
  if (!usesDetails(row)) return {};
  await client.query("savepoint details_lookup");
  try {
    const details = await findDetailsFor(client, row);
    await client.query("release savepoint details_lookup");
    return details;
  } catch (error) {
    await client.query("rollback to savepoint details_lookup");
    logger?.warn({ notificationId: row.notification_id, code: error?.code ?? DETAILS_LOOKUP_FAILED }, "email not sent: details lookup failed");
    return null;
  }
}

/** A short, PII-free error for email_error: the nodemailer code and SMTP reply code only, never the message. */
export function shortError(error) {
  return [error?.code, error?.responseCode].filter(Boolean).join(" ").slice(0, 40) || "SEND_FAILED";
}

async function mark(client, id, fields) {
  const sets = Object.keys(fields).map((column, i) => `${column} = $${i + 2}`);
  await client.query(`update public.notification set ${sets.join(", ")} where notification_id = $1`, [id, ...Object.values(fields)]);
}

/** A failed attempt (a send error, or decision 73's details lookup): pending again, failed after MAX_ATTEMPTS. */
async function markNotSent(client, id, attempts, code) {
  const status = attempts >= MAX_ATTEMPTS ? "failed" : "pending";
  await mark(client, id, { email_status: status, email_attempts: attempts, email_error: code });
  return status === "failed" ? "failed" : "retry";
}

/**
 * Sends at most one email in its own transaction. Returns "sent" | "retry" | "failed" | "expired" | "skipped",
 * null when nothing is pending, or "error" when the database step failed (that row's transaction is rolled back, or
 * no connection was made). It never throws.
 */
export async function processOne({ pool, mailer, origin, now, tried, logger, organizer = null }) {
  let client;
  try {
    client = await pool.connect();
  } catch (error) {
    logger?.error(dbErrorInfo(error), "email worker: database error"); // no row was read: the outbox is unchanged
    return "error";
  }
  // pg-pool removes its own 'error' listener while a client is checked out; without this one, a connection lost during
  // the SMTP send would be an uncaught 'error' event and stop the whole API.
  let failed;
  let broken = false; // the connection itself is lost: it is closed at release instead of going back to the pool
  const onClientError = (error) => {
    broken = true;
    logger?.error(dbErrorInfo(error), "email worker: connection lost");
  };
  client.on("error", onClientError);
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(NEXT_PENDING_SQL, [tried]);
    const row = rows[0];
    if (!row) {
      await client.query("COMMIT");
      return null;
    }
    tried.push(row.notification_id);

    let outcome;
    if (!row.subject) {
      await mark(client, row.notification_id, { email_status: "not_required" }); // template removed or inactive
      outcome = "skipped";
    } else if (now.getTime() - new Date(row.created_at).getTime() > MAX_AGE_MS) {
      await mark(client, row.notification_id, { email_status: "failed", email_error: EMAIL_EXPIRED_ERROR }); // the log shows "Expired"
      outcome = "expired";
    } else {
      const attempts = row.email_attempts + 1;
      const details = await lookUpDetails(client, row, { logger }); // decision 73: null = the lookup failed
      if (!details) {
        outcome = await markNotSent(client, row.notification_id, attempts, DETAILS_LOOKUP_FAILED);
      } else {
        const invite = await lookUpInvite(client, row, { organizer, now, logger });
        try {
          const email = renderEmail(
            { subject: row.subject, body: row.body },
            { title: row.title, message: row.message, firstName: row.first_name, link: `${origin}${row.link_path ?? "/applicant"}`, details },
            row.footer,
          );
          await mailer.send({ to: row.email, ...email, ...(invite ? { icalEvent: invite } : {}) });
          await mark(client, row.notification_id, { email_status: "sent", email_sent_at: now, email_attempts: attempts, email_error: null });
          outcome = "sent";
        } catch (error) {
          outcome = await markNotSent(client, row.notification_id, attempts, shortError(error));
          logger?.warn({ notificationId: row.notification_id, code: shortError(error), attempts }, "email not sent");
        }
      }
    }
    await client.query("COMMIT");
    return outcome;
  } catch (error) {
    failed = error;
    if (isConnectionProblem(error)) {
      broken = true; // item 87: the socket is dead or stuck behind a timed-out query; no ROLLBACK (the server rolls back)
    } else {
      await client.query("ROLLBACK").catch(() => {
        broken = true; // a ROLLBACK that fails means the connection is gone
      });
    }
    logger?.error(dbErrorInfo(error), "email worker: database error");
    return "error";
  } finally {
    client.removeListener("error", onClientError);
    // A healthy connection (the ROLLBACK worked) is reused; a broken one is closed (release with an error).
    client.release(broken ? (failed ?? new Error("connection lost")) : undefined);
  }
}

/** One run: up to BATCH_SIZE emails, each in its own transaction; stops early when nothing is pending or on a DB error. */
export async function runEmailBatch({ pool, mailer, origin, now = new Date(), logger, organizer = null }) {
  const counts = { sent: 0, retry: 0, failed: 0, expired: 0, skipped: 0, error: 0 };
  const tried = [];
  for (let i = 0; i < BATCH_SIZE; i += 1) {
    const outcome = await processOne({ pool, mailer, origin, now, tried, logger, organizer });
    if (outcome === null) break;
    counts[outcome] += 1;
    if (outcome === "error") break;
  }
  return counts;
}

/**
 * Starts the worker: off (null) unless JOBS_ENABLED is true and every SMTP key is set (the warning names the missing
 * keys, never values). Runs never overlap. A run that fails is logged and never rejects (setInterval would drop the
 * promise and Node would stop the API); the next run starts as usual. Returns { stop, tick } for tests and shutdown.
 */
export function startEmailWorker({ env, pool, logger, mailer = null, setIntervalFn = setInterval, clearIntervalFn = clearInterval }) {
  if (!env.JOBS_ENABLED) return null;
  const missing = missingSmtpKeys(env);
  if (missing.length > 0) {
    logger.warn({ missing }, "email worker is off: SMTP settings are missing");
    return null;
  }
  const sender = mailer ?? createMailer(env);
  let running = false;

  async function tick() {
    if (running) return;
    running = true;
    try {
      const counts = await runEmailBatch({ pool, mailer: sender, origin: env.WEB_ORIGIN, logger, organizer: addressOf(env.MAIL_FROM) });
      if (Object.values(counts).some((n) => n > 0)) logger.info(counts, "email worker run");
    } catch (error) {
      logger.error(dbErrorInfo(error), "email worker run failed; trying again on the next run");
    } finally {
      running = false;
    }
  }

  const timer = setIntervalFn(tick, INTERVAL_MS);
  timer?.unref?.();
  logger.info("email worker started");
  return { tick, stop: () => clearIntervalFn(timer) };
}
