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
import { applicantInviteText, EMAIL_EXPIRED_ERROR, INTERVIEW_STATUS as I, NOTIFICATION_TYPE as N } from "@vera/shared";

import { LIVE_INTERVIEW_STATUSES } from "../domain/interview.js";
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

/** A short, PII-free error for email_error: the nodemailer code and SMTP reply code only, never the message. */
export function shortError(error) {
  return [error?.code, error?.responseCode].filter(Boolean).join(" ").slice(0, 40) || "SEND_FAILED";
}

async function mark(client, id, fields) {
  const sets = Object.keys(fields).map((column, i) => `${column} = $${i + 2}`);
  await client.query(`update public.notification set ${sets.join(", ")} where notification_id = $1`, [id, ...Object.values(fields)]);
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
      const invite = await lookUpInvite(client, row, { organizer, now, logger });
      try {
        const email = renderEmail(
          { subject: row.subject, body: row.body },
          { title: row.title, message: row.message, firstName: row.first_name, link: `${origin}${row.link_path ?? "/applicant"}` },
          row.footer,
        );
        await mailer.send({ to: row.email, ...email, ...(invite ? { icalEvent: invite } : {}) });
        await mark(client, row.notification_id, { email_status: "sent", email_sent_at: now, email_attempts: attempts, email_error: null });
        outcome = "sent";
      } catch (error) {
        const status = attempts >= MAX_ATTEMPTS ? "failed" : "pending";
        await mark(client, row.notification_id, { email_status: status, email_attempts: attempts, email_error: shortError(error) });
        logger?.warn({ notificationId: row.notification_id, code: shortError(error), attempts }, "email not sent");
        outcome = status === "failed" ? "failed" : "retry";
      }
    }
    await client.query("COMMIT");
    return outcome;
  } catch (error) {
    failed = error;
    await client.query("ROLLBACK").catch(() => {
      broken = true; // a ROLLBACK that fails means the connection is gone
    });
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
