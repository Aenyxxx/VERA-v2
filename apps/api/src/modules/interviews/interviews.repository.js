// SQL for interview scheduling (S13). HR queries may show the company and scores; the applicant query never does.
// Decision 53: the attempt also stores its Google Calendar event, where its link came from, and its reminders.
// Functions that write take the transaction client first. interview_schedule rows are only written while their
// application row is locked (DATABASE_SCHEMA §8), so they need no lock of their own.
import { ACCOUNT_STATUS, APPLICATION_STATUS as A, ENDORSEMENT_OUTCOME, INTERVIEW_STATUS as I, STAFF_ROLES } from "@vera/shared";

import { LIVE_INTERVIEW_STATUSES, OPEN_INTERVIEW_STATUSES } from "../../domain/interview.js";
import { pool } from "../../db/pool.js";

const OPEN = OPEN_INTERVIEW_STATUSES.map((s) => `'${s}'`).join(", ");
// Phase 4: lists also show an attempt whose reschedule request waits for HR (it must be answered from the list).
const LIVE = LIVE_INTERVIEW_STATUSES.map((s) => `'${s}'`).join(", ");
const IN_INTERVIEW = `'${A.INTERVIEW_SCHEDULED}', '${A.INTERVIEW_CONFIRMED}'`;

/** Active HR and admin accounts for the interviewer select. */
export async function listInterviewers(db = pool) {
  const { rows } = await db.query(
    `select user_account_id as "userId", coalesce(full_name, email) as "fullName", role
       from public.user_account
      where role = any($1::public.user_role[]) and account_status = $2
      order by coalesce(full_name, email)`,
    [STAFF_ROLES, ACCOUNT_STATUS.ACTIVE],
  );
  return rows;
}

/**
 * The active HR / admin interviewer, or null. Decision 53: fullName is the stored name only (null when none: the
 * notice then says "with your interviewer"); the email is used only as the calendar guest, never in a notice.
 */
export async function findActiveInterviewer(interviewerId, db = pool) {
  const { rows } = await db.query(
    `select 1 as "active", user_account_id as "userId", full_name as "fullName", email
       from public.user_account
      where user_account_id = $1 and role = any($2::public.user_role[]) and account_status = $3`,
    [interviewerId, STAFF_ROLES, ACCOUNT_STATUS.ACTIVE],
  );
  return rows[0] ?? null;
}

// Decision 53: the columns the Schedule interview page and the services read.
const CALENDAR_COLUMNS = `s.meeting_link_source as "meetingLinkSource", s.calendar_event_id as "calendarEventId",
            s.reminders_minutes as "remindersMinutes"`;

/** Open interview attempts for HR (combined list, both groups; FR-INT-01), incl. reschedule requests (Phase 4). */
export async function listInterviewsForHr({ vacancyId }, db = pool) {
  const { rows } = await db.query(
    `select s.interview_schedule_id as "interviewId", s.application_id as "applicationId",
            s.status, s.attempt_number as "attemptNumber", s.scheduled_at as "scheduledAt",
            s.duration_minutes as "durationMinutes", s.meeting_link as "meetingLink",
            s.confirm_due_at as "confirmDueAt", s.confirmed_at as "confirmedAt",
            s.interviewer_id as "interviewerId", coalesce(u.full_name, u.email) as "interviewerName",
            case when s.status = '${I.RESCHEDULE_REQUESTED}' then s.reschedule_reason end as "rescheduleReason",
            a.reschedule_requests as "rescheduleRequests",
            a.status as "applicationStatus", a.applicant_type as "applicantType",
            trim(concat_ws(' ', p.first_name, p.last_name)) as "applicantName", p.photo_path as "photoPath",
            m.matching_score::float as "matchingScore",
            v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", c.company_name as "companyName",
            ${CALENDAR_COLUMNS}
       from public.interview_schedule s
       join public.application a on a.application_id = s.application_id
       join public.applicant p on p.applicant_id = a.applicant_id
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
       join public.company c on c.company_id = v.company_id
       left join public.matching_result m on m.application_id = a.application_id
       left join public.user_account u on u.user_account_id = s.interviewer_id
      where s.status in (${LIVE}) and a.status in (${IN_INTERVIEW})
        and ($1::uuid is null or a.job_vacancy_id = $1::uuid)
      order by s.scheduled_at, a.application_id`,
    [vacancyId ?? null],
  );
  return rows;
}

/** One live attempt for the Schedule interview page (Edit time / Approve; decision 53), same columns as the list. */
export async function findInterviewForHr(interviewId, db = pool) {
  const { rows } = await db.query(
    `select s.interview_schedule_id as "interviewId", s.application_id as "applicationId",
            s.status, s.attempt_number as "attemptNumber", s.scheduled_at as "scheduledAt",
            s.duration_minutes as "durationMinutes", s.meeting_link as "meetingLink",
            s.interviewer_id as "interviewerId", coalesce(u.full_name, u.email) as "interviewerName",
            case when s.status = '${I.RESCHEDULE_REQUESTED}' then s.reschedule_reason end as "rescheduleReason",
            a.reschedule_requests as "rescheduleRequests", a.status as "applicationStatus",
            trim(concat_ws(' ', p.first_name, p.last_name)) as "applicantName",
            v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", c.company_name as "companyName",
            ${CALENDAR_COLUMNS}
       from public.interview_schedule s
       join public.application a on a.application_id = s.application_id
       join public.applicant p on p.applicant_id = a.applicant_id
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
       join public.company c on c.company_id = v.company_id
       left join public.user_account u on u.user_account_id = s.interviewer_id
      where s.interview_schedule_id = $1 and s.status in (${LIVE}) and a.status in (${IN_INTERVIEW})`,
    [interviewId],
  );
  return rows[0] ?? null;
}

/** The active email template of a notice type (decision 55), for the email preview; null when none is active. */
export async function findEmailTemplate(type, db = pool) {
  const { rows } = await db.query(
    "select subject, body from public.email_template where template_key = $1 and is_active",
    [type],
  );
  return rows[0] ?? null;
}

/**
 * The applicant's open interviews. Explicit columns: job title only, never the company, scores, or status_reason
 * (CLAUDE.md rule 4). The meeting link is shown for a set (`confirmed`) attempt: decision 37, right after scheduling.
 */
export async function listMyInterviews(userId, db = pool) {
  const { rows } = await db.query(
    `select s.interview_schedule_id as "interviewId", s.application_id as "applicationId",
            v.job_title as "jobTitle", s.status, s.scheduled_at as "scheduledAt",
            s.duration_minutes as "durationMinutes", u.full_name as "interviewerName",
            a.reschedule_requests as "rescheduleRequests",
            case when s.status = '${I.CONFIRMED}' then s.meeting_link end as "meetingLink"
       from public.interview_schedule s
       join public.application a on a.application_id = s.application_id
       join public.applicant p on p.applicant_id = a.applicant_id
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
       left join public.user_account u on u.user_account_id = s.interviewer_id
      where p.user_account_id = $1 and s.status in (${LIVE}) and a.status in (${IN_INTERVIEW})
      order by s.scheduled_at`,
    [userId],
  );
  return rows;
}

/**
 * Decision 37: the applicant's final interview with the client (Upcoming interviews), while the application waits for
 * it and the client has not decided. Explicit columns: job title, time, HR's details (refused at write time when they
 * name the company); never the company, a score, or status_reason (CLAUDE.md rule 4).
 */
export async function listMyFinalInterviews(userId, db = pool) {
  const { rows } = await db.query(
    `select i.application_id as "applicationId", v.job_title as "jobTitle",
            i.client_interview_at as "scheduledAt", i.final_interview_details as "details"
       from public.endorsement_item i
       join public.application a on a.application_id = i.application_id
       join public.applicant p on p.applicant_id = a.applicant_id
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
      where p.user_account_id = $1 and a.status = $2::public.application_status
        and i.outcome = $3::public.endorsement_outcome and i.client_interview_at is not null
      order by i.client_interview_at`,
    [userId, A.FINAL_INTERVIEW_SCHEDULED, ENDORSEMENT_OUTCOME.PENDING],
  );
  return rows;
}

/**
 * One attempt with what the services need to lock and notify. Read before the transaction to find the rows to
 * lock, then read again with the transaction client after the application lock (the values that count).
 */
export async function findInterview(interviewId, db = pool) {
  const { rows } = await db.query(
    `select s.interview_schedule_id as "interviewId", s.application_id as "applicationId", s.status,
            s.scheduled_at as "scheduledAt", s.confirm_due_at as "confirmDueAt", s.attempt_number as "attemptNumber",
            s.duration_minutes as "durationMinutes", a.reschedule_requests as "rescheduleRequests",
            a.job_vacancy_id as "vacancyId", a.applicant_id as "applicantId",
            p.user_account_id as "userId", trim(concat_ws(' ', p.first_name, p.last_name)) as "applicantName",
            v.job_title as "jobTitle", c.company_name as "companyName", a.status as "applicationStatus",
            s.meeting_link as "meetingLink", iu.email as "interviewerEmail", s.interviewer_id as "interviewerId", ${CALENDAR_COLUMNS}
       from public.interview_schedule s
       join public.application a on a.application_id = s.application_id
       join public.applicant p on p.applicant_id = a.applicant_id
       join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
       join public.company c on c.company_id = v.company_id
       left join public.user_account iu on iu.user_account_id = s.interviewer_id
      where s.interview_schedule_id = $1`,
    [interviewId],
  );
  return rows[0] ?? null;
}

/**
 * Decision 37: new attempts are inserted `confirmed` (set at once, confirmed_at stays null: the applicant never
 * confirmed). confirm_due_at is NOT NULL and gets the interview time; it is no confirmation deadline any more.
 * Decision 53: the event id, the link's source (manual / google_meet), calendar_synced_at (now when the event was
 * written before the transaction) and the reminders ($10–$13).
 */
export async function insertInterview(
  client,
  {
    applicationId,
    interviewerId,
    scheduledAt,
    durationMinutes,
    meetingLink,
    status,
    confirmDueAt,
    hrId,
    attemptNumber = 1,
    calendarEventId = null,
    meetingLinkSource = "manual",
    calendarSynced = false,
    reminders = [],
  },
) {
  const { rows } = await client.query(
    `insert into public.interview_schedule
       (application_id, interviewer_id, scheduled_at, duration_minutes, meeting_link, confirm_due_at, created_by, attempt_number,
        status, calendar_event_id, meeting_link_source, calendar_synced_at, reminders_minutes)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::public.interview_status, $10, $11,
             case when $12::boolean then now() end, $13::smallint[])
     returning interview_schedule_id as "interviewId", status, attempt_number as "attemptNumber",
               scheduled_at as "scheduledAt", confirm_due_at as "confirmDueAt", meeting_link as "meetingLink",
               meeting_link_source as "meetingLinkSource"`,
    [
      applicationId, interviewerId, scheduledAt, durationMinutes, meetingLink, confirmDueAt, hrId, attemptNumber, status,
      calendarEventId, meetingLinkSource, calendarSynced, reminders,
    ],
  );
  return rows[0];
}

/**
 * Item 87: the attempt as a save wrote it, when its COMMIT answer was lost: found by id (an edit) or by application +
 * attempt number (a new attempt), and only when it holds exactly every value the save writes: interviewer, time,
 * confirm_due_at (= the time), length, link, event, link source and reminders. Not comparable: calendar_synced_at and
 * updated_at (now() at the save); an edit that changes nothing else is answered "unknown" by the caller. The columns
 * insertInterview returns (an edit drops attemptNumber). null = not saved (or saved differently).
 */
export async function findSavedAttempt(
  { interviewId = null, applicationId = null, attemptNumber = null },
  { interviewerId, scheduledAt, durationMinutes, meetingLink, calendarEventId = null, meetingLinkSource, reminders = [] },
  db = pool,
) {
  const { rows } = await db.query(
    `select interview_schedule_id as "interviewId", status, attempt_number as "attemptNumber",
            scheduled_at as "scheduledAt", confirm_due_at as "confirmDueAt", meeting_link as "meetingLink",
            meeting_link_source as "meetingLinkSource"
       from public.interview_schedule
      where (interview_schedule_id = $1::uuid or ($1::uuid is null and application_id = $2::uuid and attempt_number = $3::int))
        and status in (${OPEN})
        and interviewer_id = $4::uuid and scheduled_at = $5::timestamptz and confirm_due_at = $5::timestamptz
        and duration_minutes = $6::int
        and meeting_link is not distinct from $7::text and calendar_event_id is not distinct from $8::text
        and meeting_link_source = $9 and reminders_minutes = $10::smallint[]`,
    [interviewId, applicationId, attemptNumber, interviewerId, scheduledAt, durationMinutes, meetingLink, calendarEventId, meetingLinkSource, reminders],
  );
  return rows[0] ?? null;
}

/**
 * HR edits the open attempt in place (attempt_number unchanged); confirm_due_at follows the new time (decision 37).
 * Decision 53: the event id, the link's source, calendar_synced_at (now, or kept when only the commit follows) and
 * the reminders ($7–$10).
 */
export async function updateInterview(
  client,
  interviewId,
  { interviewerId, scheduledAt, durationMinutes, meetingLink, confirmDueAt, calendarEventId = null, meetingLinkSource = "manual", calendarSynced = false, reminders = [] },
) {
  const { rows } = await client.query(
    `update public.interview_schedule
        set interviewer_id = $2, scheduled_at = $3, duration_minutes = $4, meeting_link = $5,
            confirm_due_at = $6, calendar_event_id = $7, meeting_link_source = $8,
            calendar_synced_at = case when $9::boolean then now() else calendar_synced_at end,
            reminders_minutes = $10::smallint[], updated_at = now()
      where interview_schedule_id = $1 and status in (${OPEN})
      returning interview_schedule_id as "interviewId", status, scheduled_at as "scheduledAt",
                confirm_due_at as "confirmDueAt", meeting_link as "meetingLink", meeting_link_source as "meetingLinkSource"`,
    [interviewId, interviewerId, scheduledAt, durationMinutes, meetingLink, confirmDueAt, calendarEventId, meetingLinkSource, calendarSynced, reminders],
  );
  return rows[0] ?? null;
}

/**
 * Moves an attempt from `from` to `to` (stale-read safe like statusMachine.transition).
 * $3 appears twice, so every status parameter is cast explicitly: Postgres must deduce ONE type per parameter
 * ("inconsistent types deduced for parameter $3" otherwise).
 */
export async function setInterviewStatus(client, interviewId, from, to) {
  const { rowCount } = await client.query(
    `update public.interview_schedule
        set status = $3::public.interview_status, updated_at = now(),
            confirmed_at = case when $3::public.interview_status = '${I.CONFIRMED}' then now() else confirmed_at end
      where interview_schedule_id = $1 and status = $2::public.interview_status`,
    [interviewId, from, to],
  );
  return rowCount === 1;
}

// ---------------------------------------------------------------- Phase 4: reschedule requests (decision 20)

/** system_setting max_reschedules (default 2); capped by the domain rule. */
export async function readMaxReschedules(db = pool) {
  const { rows } = await db.query(
    "select setting_value as \"value\" from public.system_setting where setting_key = 'max_reschedules'",
  );
  const value = Number(rows[0]?.value ?? 2);
  return Number.isFinite(value) ? value : 2;
}

/** The applicant's request: open attempt → reschedule_requested with the reason (stale-read safe). */
export async function markRescheduleRequested(client, interviewId, from, reason) {
  const { rowCount } = await client.query(
    `update public.interview_schedule
        set status = $3::public.interview_status, reschedule_reason = $4, updated_at = now()
      where interview_schedule_id = $1 and status = $2::public.interview_status`,
    [interviewId, from, I.RESCHEDULE_REQUESTED, reason],
  );
  return rowCount === 1;
}

/** Counts the request on the application (approved or declined: both count, decision 20). Returns the new count. */
export async function countRescheduleRequest(client, applicationId) {
  const { rows } = await client.query(
    `update public.application set reschedule_requests = reschedule_requests + 1
      where application_id = $1
      returning reschedule_requests as "rescheduleRequests"`,
    [applicationId],
  );
  return rows[0].rescheduleRequests;
}
