// Interview scheduling (PRD FR-INT-01/02/05; ROADMAP S13 simplified, decided Oct 8, 2026):
// HR schedules from the review sheet and the applicant is notified (decision 37: no confirmation, the interview is
// set at once and the meeting link shows); HR edits the time (also after it passed) or marks a no-show.
// Phase 4 (decision 20, FR-INT-03): the applicant may request a reschedule (max 2 requests, approved or declined);
// HR approves with a new time (new attempt, set at once) or declines. No reminders, no automatic expiry (ROADMAP §6).
// Lock order in every transaction (DATABASE_SCHEMA §8): job_vacancy → applicant → application. The attempt row
// is written only under its application's lock. No svc calls here. Status changes only through
// statusMachine.transition; HR is the history actor.
// Decision 53 (Google Calendar + Meet): with "Create a Google Meet link", Google is called BEFORE the transaction
// (failure → 502, nothing written; a transaction that fails afterwards deletes the new event or moves the patched one
// back). With HR's own link, the calendar event is created or updated AFTER the commit, best effort (owner change 1):
// own-link scheduling never fails because of Google. A no-show deletes the event after the drop commits.
// An approved reschedule moves the event to the new attempt; the rescheduled row keeps its calendar_event_id as history
// (owner): every cancel, sync and compare-and-set acts on live attempts only, and nothing looks an attempt up by event id.
// Work after the commit never fails the response (the data is committed): it is logged with ids and a short code.
import { APPLICATION_STATUS as A, INTERVIEW_STATUS as I, MEETING_LINK_SOURCE as LINK, NOTIFICATION_TYPE as N } from "@vera/shared";

import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import {
  assertCanRequestReschedule,
  assertOpen,
  assertRescheduleRequested,
  noShowOutcome,
  rescheduleRequestsLeft,
  statusAfterDecline,
} from "../../domain/interview.js";
import { emailDetails, messageFor, notify, notifyStaff } from "../../domain/notify.js";
import { reusedRatingsSource } from "../../domain/reuse.js";
import { transition } from "../../domain/statusMachine.js";
import { isFullyVerified } from "../../domain/verification.js";
import { commitUnknown } from "../../lib/connectionErrors.js";
import { businessRule, conflict, notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { renderEmail, smtpConfigured } from "../../lib/mailer.js";
import { readCalendarSettings } from "../calendar/calendar.service.js";
import { createMeetEvent, deleteEvents, revertEvent, syncOwnLinkEvent, updateMeetEvent } from "../calendar/calendarSync.js";
import { withPhotoUrls } from "../photos/photos.service.js";
import { dropApplication } from "../screening/screening.service.js";
import {
  findApplicationForHr,
  findApplicationResume,
  listApplicationRequests,
  listCurrentDocumentsForHr,
  lockApplication,
} from "../screening/screening.repository.js";
import { lockVacancy } from "../vacancies/vacancies.repository.js";

import {
  countRescheduleRequest,
  findActiveInterviewer,
  findEmailTemplate,
  findInterview,
  findInterviewForHr,
  findSavedAttempt,
  insertInterview,
  listInterviewers,
  listInterviewsForHr,
  listMyFinalInterviews,
  listMyInterviews,
  markRescheduleRequested,
  readMaxReschedules,
  setInterviewStatus,
  updateInterview,
} from "./interviews.repository.js";

const notActiveInterviewer = () => businessRule("Choose an active HR or admin account as the interviewer.");
// Decision 53: the attempt's event changed between the first read and the lock (an own-link sync after a commit).
const calendarChanged = () => conflict("The calendar was just updated for this interview. Reload and try again.");

/**
 * Schedule's rules (FR-SCR-06 fully verified, BR-21 no ratings on file). Run read-only before Google (decision 53: a
 * refused request never creates a Meet event) and again under the locks (the values that count).
 */
async function assertSchedulable(db, applicantId, applicationId) {
  // One transaction client: sequential queries, never Promise.all.
  const resume = await findApplicationResume(applicationId, db); // decision 16
  const documents = await listCurrentDocumentsForHr(applicantId, db);
  const requests = await listApplicationRequests(applicationId, db);
  const reusable = await reusedRatingsSource(db, applicantId, applicationId);
  if (!isFullyVerified({ resume, documents, requests })) {
    throw businessRule("Verify the resume and every document before scheduling the interview.");
  }
  if (reusable) {
    throw businessRule("This applicant has ratings on file. Compute the final score with the reused ratings instead.");
  }
}

/** Work after the commit (decision 53): best effort; a failure is logged with ids and a short code only. */
async function afterCommit(link, interviewId) {
  try {
    await link.afterCommit(interviewId);
  } catch (error) {
    logger.warn({ interviewId, code: error.code ?? "AFTER_COMMIT_FAILED" }, "interview saved; calendar follow-up failed");
  }
}

/**
 * Item 87: every value a save writes on the attempt that can be compared (findSavedAttempt reads it back after a lost
 * COMMIT answer). confirm_due_at is the time; calendar_synced_at and updated_at are now() and cannot be compared.
 */
const writtenBy = ({ interviewerId, scheduledAt, durationMinutes, reminders }, link) => ({
  interviewerId,
  scheduledAt,
  durationMinutes,
  meetingLink: link.columns.meetingLink,
  calendarEventId: link.columns.calendarEventId,
  meetingLinkSource: link.columns.meetingLinkSource,
  reminders: reminders ?? [],
});

/**
 * Item 87: an edit that writes the same values the attempt already has (only calendar_synced_at / updated_at and the
 * notice would differ): after a lost COMMIT answer a read cannot tell whether it was saved.
 */
const sameAsBefore = (attempt, written) =>
  attempt.interviewerId === written.interviewerId &&
  new Date(attempt.scheduledAt).getTime() === new Date(written.scheduledAt).getTime() &&
  attempt.durationMinutes === written.durationMinutes &&
  (attempt.meetingLink ?? null) === (written.meetingLink ?? null) &&
  (attempt.calendarEventId ?? null) === (written.calendarEventId ?? null) &&
  attempt.meetingLinkSource === written.meetingLinkSource &&
  JSON.stringify(attempt.remindersMinutes ?? []) === JSON.stringify(written.reminders);

/**
 * Item 87: a failed save. Its COMMIT answer was lost (commitUnknown) → the calendar step is never undone (the saved
 * attempt may use the event); a read decides: the attempt as saved, or null (the event is kept, ids are logged and the
 * 503 says to check whether it was saved). Any other failure → undone as before (link.onFail) and null.
 */
async function settleFailedSave(error, link, readSaved, ids) {
  if (!commitUnknown(error)) {
    await link.onFail();
    return null;
  }
  const saved = await readSaved().catch(() => null);
  if (!saved) logger.warn({ ...ids, code: "INTERVIEW_SAVE_UNKNOWN" }, "interview save unknown: calendar step kept");
  return saved;
}

/** The interviewer, read before Google is called (422 first, so no event is made for a refused request). */
async function activeInterviewer(interviewerId, db) {
  const interviewer = await findActiveInterviewer(interviewerId, db);
  if (!interviewer) throw notActiveInterviewer();
  return interviewer;
}

// ---------------------------------------------------------------- read

/** GET /api/admin/interviewers */
export async function getInterviewers() {
  return listInterviewers();
}

/** GET /api/admin/interviews?vacancyId= */
export async function getInterviewsForHr(query) {
  return withPhotoUrls(await listInterviewsForHr(query)); // decision 48: avatar photos
}

/** GET /api/admin/interviews/:id — the Schedule interview page in Edit time / Approve mode (decision 53). */
export async function getInterviewForHr(interviewId) {
  const row = await findInterviewForHr(interviewId);
  if (!row) throw notFound("Interview not found.");
  return row;
}

/**
 * GET /api/applicant/interviews — job title only; the meeting link; reschedule requests left (Phase 4). Decision 37:
 * also the client's final interview (kind "final": time and HR's details, never the company).
 */
export async function getMyInterviews(userId) {
  const rows = await listMyInterviews(userId);
  const setting = await readMaxReschedules();
  const agency = rows.map(({ rescheduleRequests, ...row }) => ({ ...row, kind: "agency", requestsLeft: rescheduleRequestsLeft(rescheduleRequests, setting) }));
  const final = (await listMyFinalInterviews(userId)).map((row) => ({ ...row, kind: "final" }));
  return [...agency, ...final].sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt));
}

// ---------------------------------------------------------------- decision 53: the meeting link

const MEET_LINK_PLACEHOLDER = "(the Google Meet link, created when you schedule)";

/** The notice vars of interview_scheduled / interview_rescheduled (the email repeats the notice, decision 55). */
const noticeVars = (jobTitle, { scheduledAt, durationMinutes }, interviewer, meetingLink) => ({
  jobTitle,
  scheduledAt,
  durationMinutes,
  interviewerName: interviewer?.fullName ?? null,
  meetingLink,
});

/**
 * Decides the link of a new or changed attempt and calls Google first when it is a Meet link.
 * `current` = the attempt being changed (null when scheduling). Returns the columns to write, what to undo when the
 * transaction fails (`onFail`), and what to do after the commit (`afterCommit(interviewId)`).
 */
async function prepareLink(current, input, details) {
  if (input.linkMode === LINK.GOOGLE_MEET) {
    const keepsMeet = current?.meetingLinkSource === LINK.GOOGLE_MEET && current.calendarEventId;
    if (keepsMeet) {
      const result = await updateMeetEvent(current.calendarEventId, details); // 502 → nothing written
      return {
        columns: { meetingLink: result.meetLink ?? current.meetingLink, meetingLinkSource: LINK.GOOGLE_MEET, calendarEventId: result.eventId, calendarSynced: true },
        onFail: () => (result.created ? deleteEvents([result.eventId]) : revertEvent(current.calendarEventId, previousDetails(current, details))),
        afterCommit: async () => {},
      };
    }
    const created = await createMeetEvent(details); // 502 → nothing written
    return {
      columns: { meetingLink: created.meetLink, meetingLinkSource: LINK.GOOGLE_MEET, calendarEventId: created.eventId, calendarSynced: true },
      onFail: () => deleteEvents([created.eventId]),
      // An own-link event replaced by the Meet event. Skipped when there was none (deleteEvents ignores null ids).
      afterCommit: () => deleteEvents([current?.calendarEventId]),
    };
  }
  // Own link: nothing is sent to Google before the commit (owner change 1).
  const replacesMeet = current?.meetingLinkSource === LINK.GOOGLE_MEET;
  const eventId = replacesMeet ? null : (current?.calendarEventId ?? null);
  return {
    columns: { meetingLink: input.meetingLink, meetingLinkSource: LINK.MANUAL, calendarEventId: eventId, calendarSynced: false },
    onFail: async () => {},
    afterCommit: async (interviewId) => {
      if (replacesMeet) await deleteEvents([current.calendarEventId]); // the Meet event goes; a plain event replaces it
      await syncOwnLinkEvent({ interviewId, eventId, details: { ...details, link: input.meetingLink } });
    },
  };
}

const previousDetails = (current, details) => ({
  ...details,
  scheduledAt: current.scheduledAt,
  durationMinutes: current.durationMinutes,
  reminders: current.remindersMinutes,
  interviewerEmail: current.interviewerEmail,
});

const eventDetails = ({ applicantName, jobTitle }, input, interviewer) => ({
  applicantName,
  jobTitle,
  scheduledAt: input.scheduledAt,
  durationMinutes: input.durationMinutes,
  link: input.meetingLink ?? null,
  reminders: input.reminders,
  interviewerEmail: interviewer.email,
});

// ---------------------------------------------------------------- write

/**
 * POST /api/admin/interviews { applicationId, scheduledAt, durationMinutes, interviewerId, linkMode, meetingLink?,
 * reminders } (FR-INT-02). Re-checked under the locks: still shortlisted, fully verified (FR-SCR-06), and no ratings
 * on file (BR-21: those applicants get Compute final score instead and are never interviewed again).
 * Decision 37: the attempt is set at once (`confirmed`, application interview_confirmed); the applicant is notified only.
 * confirm_due_at (NOT NULL) = the interview time: there is no confirmation deadline any more.
 */
export async function scheduleInterview(hrId, input) {
  const { applicationId, scheduledAt, durationMinutes, interviewerId, reminders } = input;
  const app = await findApplicationForHr(applicationId);
  if (!app) throw notFound("Application not found.");
  if (app.status !== A.SHORTLISTED) throw conflict("Only a shortlisted application can be scheduled. Refresh the page.");
  await assertSchedulable(pool, app.applicantId, applicationId); // read-only, before Google (re-checked below)
  const interviewer = await activeInterviewer(interviewerId);
  const applicantName = [app.firstName, app.lastName].filter(Boolean).join(" ");
  const link = await prepareLink(null, input, eventDetails({ applicantName, jobTitle: app.jobTitle }, input, interviewer));

  let interview;
  try {
    interview = await withTransaction(hrId, async (client) => {
      await lockVacancy(client, app.vacancyId); // 1. job_vacancy (the shortlist refresh locks it too)
      const locked = await lockApplication(client, applicationId); // 3. application (no applicant row needed)
      if (!locked || locked.status !== A.SHORTLISTED) {
        throw conflict("Only a shortlisted application can be scheduled. Refresh the page.");
      }
      await assertSchedulable(client, locked.applicantId, applicationId);
      if (!(await findActiveInterviewer(interviewerId, client))) throw notActiveInterviewer();

      const row = await insertInterview(client, {
        applicationId,
        interviewerId,
        scheduledAt,
        durationMinutes,
        status: I.CONFIRMED,
        confirmDueAt: scheduledAt,
        hrId,
        reminders,
        ...link.columns,
      });
      await transition(client, locked, A.INTERVIEW_CONFIRMED, "Interview scheduled"); // HR is the history actor (vera.actor_id)
      await notify(client, {
        userId: app.userId,
        type: N.INTERVIEW_SCHEDULED,
        applicationId,
        vars: noticeVars(app.jobTitle, input, interviewer, link.columns.meetingLink),
      });
      return { ...row, applicationId, applicationStatus: A.INTERVIEW_CONFIRMED };
    });
  } catch (error) {
    // decision 53: no orphan Meet event in the agency calendar (item 87: unless the COMMIT answer was lost)
    const saved = await settleFailedSave(error, link, () => findSavedAttempt({ applicationId, attemptNumber: 1 }, writtenBy(input, link)), {
      applicationId,
    });
    if (!saved) {
      // Last line of defense for a double submit: one open attempt per application (DB index). Any other unique
      // violation is a real error and stays a 500.
      if (error.code === "23505" && error.constraint === "interview_one_open_per_application") {
        throw conflict("This application already has an interview. Refresh the page.");
      }
      throw error;
    }
    interview = { ...saved, applicationId, applicationStatus: A.INTERVIEW_CONFIRMED }; // as the transaction returns it
  }
  await afterCommit(link, interview.interviewId);
  return interview;
}

/**
 * PATCH /api/admin/interviews/:id — HR edits the open attempt in place, also after its time passed (decision 37:
 * HR reschedules on its own; never counts as a request). The status stays; confirm_due_at follows the new time.
 */
export async function editInterview(hrId, interviewId, input) {
  const { scheduledAt, durationMinutes, interviewerId, reminders } = input;
  const found = await findInterview(interviewId);
  if (!found) throw notFound("Interview not found.");
  assertOpen(found, { status: found.applicationStatus }); // the same check as under the locks, before Google
  const interviewer = await activeInterviewer(interviewerId);
  const link = await prepareLink(found, input, eventDetails(found, input, interviewer));

  let updated;
  try {
    updated = await withTransaction(hrId, async (client) => {
      await lockVacancy(client, found.vacancyId); // 1. job_vacancy
      const locked = await lockApplication(client, found.applicationId); // 3. application
      const attempt = await findInterview(interviewId, client); // re-read under the application lock
      assertOpen(attempt, locked);
      if (attempt.calendarEventId !== found.calendarEventId) throw calendarChanged();
      if (!(await findActiveInterviewer(interviewerId, client))) throw notActiveInterviewer();

      const row = await updateInterview(client, interviewId, {
        interviewerId,
        scheduledAt,
        durationMinutes,
        confirmDueAt: scheduledAt,
        reminders,
        ...link.columns,
      });
      if (!row) throw conflict("This interview is no longer open. Refresh the page.");
      await notify(client, {
        userId: found.userId,
        type: N.INTERVIEW_RESCHEDULED,
        applicationId: found.applicationId,
        vars: noticeVars(found.jobTitle, input, interviewer, link.columns.meetingLink),
      });
      return row;
    });
  } catch (error) {
    const written = writtenBy(input, link);
    // nothing comparable changed → a read cannot tell → unknown (503 "check if it was saved")
    const readSaved = sameAsBefore(found, written) ? async () => null : () => findSavedAttempt({ interviewId }, written);
    const saved = await settleFailedSave(error, link, readSaved, { interviewId });
    if (!saved) throw error;
    const { attemptNumber: _attempt, ...row } = saved; // the columns updateInterview returns
    updated = row;
  }
  await afterCommit(link, interviewId);
  return updated;
}

// Decision 37: POST /api/applicant/interviews/:id/confirm is removed (no applicant confirmation; the route → 404).

/**
 * POST /api/admin/interviews/:id/no-show — FR-INT-05 simplified: HR marks it, nothing expires by itself.
 * Uses the S12 drop service (same locks, notification, refill, and HR attribution): the check below runs under
 * its locks, re-checks the attempt (a confirm that won the lock → 409) and closes the attempt.
 * Decision 53: the calendar event is deleted after the drop commits (best effort; a Google failure changes nothing).
 */
export async function markNoShow(hrId, interviewId) {
  const found = await findInterview(interviewId);
  if (!found) throw notFound("Interview not found.");
  let interviewStatus;
  let eventId = null;
  const result = await dropApplication(hrId, found.applicationId, null, async (client, locked) => {
    const attempt = await findInterview(interviewId, client); // re-read under the application lock
    const { attemptStatus, drop } = noShowOutcome(attempt, locked);
    if (!(await setInterviewStatus(client, interviewId, attempt.status, attemptStatus))) {
      throw conflict("This interview was changed by someone else. Refresh and try again.");
    }
    interviewStatus = attemptStatus;
    eventId = attempt.calendarEventId;
    return drop;
  });
  await deleteEvents([eventId]); // best effort, never throws; no event → no Google call
  return { interviewId, interviewStatus, ...result };
}

// ---------------------------------------------------------------- Phase 4: reschedule requests (decision 20)

/**
 * POST /api/applicant/interviews/:id/reschedule-request { reason } (FR-INT-03). Not their interview → 404. The attempt
 * waits for HR as reschedule_requested; the application status does not move. Every request counts (max 2).
 */
export async function requestReschedule(userId, interviewId, { reason }) {
  const found = await findInterview(interviewId);
  if (!found || found.userId !== userId) throw notFound("Interview not found.");
  const setting = await readMaxReschedules();
  return withTransaction(userId, async (client) => {
    await lockVacancy(client, found.vacancyId); // 1. job_vacancy
    const locked = await lockApplication(client, found.applicationId); // 3. application
    const attempt = await findInterview(interviewId, client); // re-read under the application lock
    assertCanRequestReschedule(attempt, locked, { used: attempt.rescheduleRequests, setting });

    if (!(await markRescheduleRequested(client, interviewId, attempt.status, reason))) {
      throw conflict("This interview was changed by someone else. Refresh and try again.");
    }
    const used = await countRescheduleRequest(client, found.applicationId);
    await notifyStaff(client, {
      type: N.HR_RESCHEDULE_REQUESTED,
      applicationId: found.applicationId,
      vars: {
        applicantName: found.applicantName,
        jobTitle: found.jobTitle,
        companyName: found.companyName,
        scheduledAt: attempt.scheduledAt,
        reason,
      },
      linkPath: "/admin/interviews",
    });
    return { interviewId, status: I.RESCHEDULE_REQUESTED, requestsLeft: rescheduleRequestsLeft(used, setting) };
  });
}

/**
 * POST /api/admin/interviews/:id/reschedule/approve { scheduledAt, durationMinutes, interviewerId, linkMode,
 * meetingLink?, reminders }. The waiting attempt becomes `rescheduled` and a new attempt (number + 1) is set at once
 * (decision 37: `confirmed`, the applicant is notified only). An old interview_scheduled application moves to
 * interview_confirmed. Decision 53: the event moves to the new time and the new attempt; the rescheduled row keeps
 * its calendar_event_id as history (owner) and is never synced or cancelled again (not live).
 */
export async function approveReschedule(hrId, interviewId, input) {
  const { scheduledAt, durationMinutes, interviewerId, reminders } = input;
  const found = await findInterview(interviewId);
  if (!found) throw notFound("Interview not found.");
  assertRescheduleRequested(found); // the same check as under the locks, before Google
  const interviewer = await activeInterviewer(interviewerId);
  const link = await prepareLink(found, input, eventDetails(found, input, interviewer));

  let next;
  try {
    next = await withTransaction(hrId, async (client) => {
      await lockVacancy(client, found.vacancyId); // 1. job_vacancy
      const locked = await lockApplication(client, found.applicationId); // 3. application
      const attempt = await findInterview(interviewId, client); // re-read under the application lock
      assertRescheduleRequested(attempt);
      if (attempt.calendarEventId !== found.calendarEventId) throw calendarChanged();
      if (!(await findActiveInterviewer(interviewerId, client))) throw notActiveInterviewer();

      if (!(await setInterviewStatus(client, interviewId, I.RESCHEDULE_REQUESTED, I.RESCHEDULED))) {
        throw conflict("This interview was changed by someone else. Refresh and try again.");
      }
      const row = await insertInterview(client, {
        applicationId: found.applicationId,
        interviewerId,
        scheduledAt,
        durationMinutes,
        status: I.CONFIRMED,
        confirmDueAt: scheduledAt,
        hrId,
        attemptNumber: attempt.attemptNumber + 1,
        reminders,
        ...link.columns,
      });
      if (locked.status === A.INTERVIEW_SCHEDULED) {
        await transition(client, locked, A.INTERVIEW_CONFIRMED, "Reschedule approved"); // old rows only (decision 37)
      }
      await notify(client, {
        userId: found.userId,
        type: N.INTERVIEW_RESCHEDULED,
        applicationId: found.applicationId,
        vars: noticeVars(found.jobTitle, input, interviewer, link.columns.meetingLink),
      });
      return { ...row, applicationId: found.applicationId, applicationStatus: A.INTERVIEW_CONFIRMED };
    });
  } catch (error) {
    const saved = await settleFailedSave(
      error,
      link,
      () => findSavedAttempt({ applicationId: found.applicationId, attemptNumber: found.attemptNumber + 1 }, writtenBy(input, link)),
      { interviewId },
    );
    if (!saved) {
      if (error.code === "23505" && error.constraint === "interview_one_open_per_application") {
        throw conflict("This application already has an open interview. Refresh the page.");
      }
      throw error;
    }
    next = { ...saved, applicationId: found.applicationId, applicationStatus: A.INTERVIEW_CONFIRMED };
  }
  await afterCommit(link, next.interviewId);
  return next;
}

/**
 * POST /api/admin/interviews/:id/reschedule/decline: the time stays; the attempt goes back to awaiting confirmation
 * or confirmed, matching its application. The request still counts. Decision 53: no Google call (the time stays).
 */
export async function declineReschedule(hrId, interviewId) {
  const found = await findInterview(interviewId);
  if (!found) throw notFound("Interview not found.");
  return withTransaction(hrId, async (client) => {
    await lockVacancy(client, found.vacancyId); // 1. job_vacancy
    const locked = await lockApplication(client, found.applicationId); // 3. application
    const attempt = await findInterview(interviewId, client); // re-read under the application lock
    assertRescheduleRequested(attempt);
    const back = statusAfterDecline(locked);

    if (!(await setInterviewStatus(client, interviewId, I.RESCHEDULE_REQUESTED, back))) {
      throw conflict("This interview was changed by someone else. Refresh and try again.");
    }
    await notify(client, {
      userId: found.userId,
      type: N.RESCHEDULE_DECLINED,
      applicationId: found.applicationId,
      vars: { jobTitle: found.jobTitle, scheduledAt: attempt.scheduledAt },
    });
    return { interviewId, status: back, applicationStatus: locked.status };
  });
}

// ---------------------------------------------------------------- decision 53: the email preview

/**
 * POST /api/admin/interviews/email-preview — the exact email the applicant will get (Q29: the notice wrapped by the
 * active email_template; the JS TEMPLATES are the one source of wording). Read-only. A Meet link that does not exist
 * yet shows as a placeholder. Never the client company (rule 4). Decision 73: the template's detail placeholders
 * ({job_title} {interview_time} {meeting_link} {interviewer}) are filled from the form, like the worker fills them.
 */
export async function previewInterviewEmail({ mode, applicationId, scheduledAt, durationMinutes, interviewerId, linkMode, meetingLink }) {
  const app = await findApplicationForHr(applicationId);
  if (!app) throw notFound("Application not found.");
  const interviewer = interviewerId ? await findActiveInterviewer(interviewerId) : null;
  const type = mode === "schedule" ? N.INTERVIEW_SCHEDULED : N.INTERVIEW_RESCHEDULED;
  const link = linkMode === LINK.GOOGLE_MEET ? MEET_LINK_PLACEHOLDER : meetingLink || "(your meeting link)";
  const vars = noticeVars(app.jobTitle, { scheduledAt: scheduledAt ?? new Date().toISOString(), durationMinutes }, interviewer, link);
  const notice = messageFor(type, vars);
  const template = await findEmailTemplate(type);
  const settings = await readCalendarSettings();
  const emailEnabled = env.JOBS_ENABLED && smtpConfigured(env);
  if (!template) return { emailEnabled, active: false, subject: null, text: null, attachInvite: false, notice };
  const details = emailDetails(type, { ...vars, interviewAt: vars.scheduledAt });
  const email = renderEmail(template, { ...notice, firstName: app.firstName, link: `${env.WEB_ORIGIN}/applicant`, details });
  return { emailEnabled, active: true, ...email, attachInvite: settings.inviteWithNotice, notice };
}
