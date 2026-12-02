// Interview scheduling (PRD FR-INT-01/02/05; ROADMAP S13 simplified, decided Oct 8, 2026):
// HR schedules from the review sheet and the applicant is notified (decision 37: no confirmation, the interview is
// set at once and the meeting link shows); HR edits the time (also after it passed) or marks a no-show.
// Phase 4 (decision 20, FR-INT-03): the applicant may request a reschedule (max 2 requests, approved or declined);
// HR approves with a new time (new attempt, set at once) or declines. No reminders, no automatic expiry (ROADMAP §6).
// Lock order in every transaction (DATABASE_SCHEMA §8): job_vacancy → applicant → application. The attempt row
// is written only under its application's lock. No svc calls here. Status changes only through
// statusMachine.transition; HR is the history actor.
import { APPLICATION_STATUS as A, INTERVIEW_STATUS as I, NOTIFICATION_TYPE as N } from "@vera/shared";

import { withTransaction } from "../../db/tx.js";
import {
  assertCanRequestReschedule,
  assertOpen,
  assertRescheduleRequested,
  noShowOutcome,
  rescheduleRequestsLeft,
  statusAfterDecline,
} from "../../domain/interview.js";
import { notify, notifyStaff } from "../../domain/notify.js";
import { reusedRatingsSource } from "../../domain/reuse.js";
import { transition } from "../../domain/statusMachine.js";
import { isFullyVerified } from "../../domain/verification.js";
import { businessRule, conflict, notFound } from "../../lib/errors.js";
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
  findInterview,
  insertInterview,
  isActiveInterviewer,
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

// ---------------------------------------------------------------- read

/** GET /api/admin/interviewers */
export async function getInterviewers() {
  return listInterviewers();
}

/** GET /api/admin/interviews?vacancyId= */
export async function getInterviewsForHr(query) {
  return withPhotoUrls(await listInterviewsForHr(query)); // decision 48: avatar photos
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

// ---------------------------------------------------------------- write

/**
 * POST /api/admin/interviews { applicationId, scheduledAt, durationMinutes, meetingLink, interviewerId } (FR-INT-02).
 * Re-checked under the locks: still shortlisted, fully verified (FR-SCR-06), and no ratings on file (BR-21: those
 * applicants get Compute final score instead and are never interviewed again).
 * Decision 37: the attempt is set at once (`confirmed`, application interview_confirmed); the applicant is notified only.
 * confirm_due_at (NOT NULL) = the interview time: there is no confirmation deadline any more.
 */
export async function scheduleInterview(hrId, { applicationId, scheduledAt, durationMinutes, meetingLink, interviewerId }) {
  const app = await findApplicationForHr(applicationId);
  if (!app) throw notFound("Application not found.");
  try {
    return await withTransaction(hrId, async (client) => {
      await lockVacancy(client, app.vacancyId); // 1. job_vacancy (the shortlist refresh locks it too)
      const locked = await lockApplication(client, applicationId); // 3. application (no applicant row needed)
      if (!locked || locked.status !== A.SHORTLISTED) {
        throw conflict("Only a shortlisted application can be scheduled. Refresh the page.");
      }

      // One transaction client: sequential queries, never Promise.all.
      const resume = await findApplicationResume(applicationId, client); // decision 16
      const documents = await listCurrentDocumentsForHr(locked.applicantId, client);
      const requests = await listApplicationRequests(applicationId, client);
      const reusable = await reusedRatingsSource(client, locked.applicantId, applicationId);
      if (!isFullyVerified({ resume, documents, requests })) {
        throw businessRule("Verify the resume and every document before scheduling the interview.");
      }
      if (reusable) {
        throw businessRule("This applicant has ratings on file. Compute the final score with the reused ratings instead.");
      }
      if (!(await isActiveInterviewer(interviewerId, client))) throw notActiveInterviewer();

      const interview = await insertInterview(client, {
        applicationId,
        interviewerId,
        scheduledAt,
        durationMinutes,
        meetingLink,
        status: I.CONFIRMED,
        confirmDueAt: scheduledAt,
        hrId,
      });
      await transition(client, locked, A.INTERVIEW_CONFIRMED, "Interview scheduled"); // HR is the history actor (vera.actor_id)
      await notify(client, {
        userId: app.userId,
        type: N.INTERVIEW_SCHEDULED,
        applicationId,
        vars: { jobTitle: app.jobTitle, scheduledAt, durationMinutes },
      });
      return { ...interview, applicationId, applicationStatus: A.INTERVIEW_CONFIRMED };
    });
  } catch (error) {
    // Last line of defense for a double submit: one open attempt per application (DB index). Any other unique
    // violation is a real error and stays a 500.
    if (error.code === "23505" && error.constraint === "interview_one_open_per_application") {
      throw conflict("This application already has an interview. Refresh the page.");
    }
    throw error;
  }
}

/**
 * PATCH /api/admin/interviews/:id — HR edits the open attempt in place, also after its time passed (decision 37:
 * HR reschedules on its own; never counts as a request). The status stays; confirm_due_at follows the new time.
 */
export async function editInterview(hrId, interviewId, { scheduledAt, durationMinutes, meetingLink, interviewerId }) {
  const found = await findInterview(interviewId);
  if (!found) throw notFound("Interview not found.");
  return withTransaction(hrId, async (client) => {
    await lockVacancy(client, found.vacancyId); // 1. job_vacancy
    const locked = await lockApplication(client, found.applicationId); // 3. application
    const attempt = await findInterview(interviewId, client); // re-read under the application lock
    assertOpen(attempt, locked);
    if (!(await isActiveInterviewer(interviewerId, client))) throw notActiveInterviewer();

    const updated = await updateInterview(client, interviewId, { interviewerId, scheduledAt, durationMinutes, meetingLink, confirmDueAt: scheduledAt });
    if (!updated) throw conflict("This interview is no longer open. Refresh the page.");
    await notify(client, {
      userId: found.userId,
      type: N.INTERVIEW_RESCHEDULED,
      applicationId: found.applicationId,
      vars: { jobTitle: found.jobTitle, scheduledAt, durationMinutes },
    });
    return updated;
  });
}

// Decision 37: POST /api/applicant/interviews/:id/confirm is removed (no applicant confirmation; the route → 404).

/**
 * POST /api/admin/interviews/:id/no-show — FR-INT-05 simplified: HR marks it, nothing expires by itself.
 * Uses the S12 drop service (same locks, notification, refill, and HR attribution): the check below runs under
 * its locks, re-checks the attempt (a confirm that won the lock → 409) and closes the attempt.
 */
export async function markNoShow(hrId, interviewId) {
  const found = await findInterview(interviewId);
  if (!found) throw notFound("Interview not found.");
  let interviewStatus;
  const result = await dropApplication(hrId, found.applicationId, null, async (client, locked) => {
    const attempt = await findInterview(interviewId, client); // re-read under the application lock
    const { attemptStatus, drop } = noShowOutcome(attempt, locked);
    if (!(await setInterviewStatus(client, interviewId, attempt.status, attemptStatus))) {
      throw conflict("This interview was changed by someone else. Refresh and try again.");
    }
    interviewStatus = attemptStatus;
    return drop;
  });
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
 * POST /api/admin/interviews/:id/reschedule/approve { scheduledAt, durationMinutes, meetingLink, interviewerId }.
 * The waiting attempt becomes `rescheduled` and a new attempt (number + 1) is set at once (decision 37: `confirmed`,
 * the applicant is notified only). An old interview_scheduled application moves to interview_confirmed.
 */
export async function approveReschedule(hrId, interviewId, { scheduledAt, durationMinutes, meetingLink, interviewerId }) {
  const found = await findInterview(interviewId);
  if (!found) throw notFound("Interview not found.");
  try {
    return await withTransaction(hrId, async (client) => {
      await lockVacancy(client, found.vacancyId); // 1. job_vacancy
      const locked = await lockApplication(client, found.applicationId); // 3. application
      const attempt = await findInterview(interviewId, client); // re-read under the application lock
      assertRescheduleRequested(attempt);
      if (!(await isActiveInterviewer(interviewerId, client))) throw notActiveInterviewer();

      if (!(await setInterviewStatus(client, interviewId, I.RESCHEDULE_REQUESTED, I.RESCHEDULED))) {
        throw conflict("This interview was changed by someone else. Refresh and try again.");
      }
      const next = await insertInterview(client, {
        applicationId: found.applicationId,
        interviewerId,
        scheduledAt,
        durationMinutes,
        meetingLink,
        status: I.CONFIRMED,
        confirmDueAt: scheduledAt,
        hrId,
        attemptNumber: attempt.attemptNumber + 1,
      });
      if (locked.status === A.INTERVIEW_SCHEDULED) {
        await transition(client, locked, A.INTERVIEW_CONFIRMED, "Reschedule approved"); // old rows only (decision 37)
      }
      await notify(client, {
        userId: found.userId,
        type: N.INTERVIEW_RESCHEDULED,
        applicationId: found.applicationId,
        vars: { jobTitle: found.jobTitle, scheduledAt, durationMinutes },
      });
      return { ...next, applicationId: found.applicationId, applicationStatus: A.INTERVIEW_CONFIRMED };
    });
  } catch (error) {
    if (error.code === "23505" && error.constraint === "interview_one_open_per_application") {
      throw conflict("This application already has an open interview. Refresh the page.");
    }
    throw error;
  }
}

/**
 * POST /api/admin/interviews/:id/reschedule/decline: the time stays; the attempt goes back to awaiting confirmation
 * or confirmed, matching its application. The request still counts.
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
