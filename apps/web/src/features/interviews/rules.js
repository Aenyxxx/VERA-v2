import { INTERVIEW_STATUS } from "@vera/shared";

// Mirrors apps/api/src/domain/interview.js so buttons are only enabled when the API would allow the action.
// The API re-checks under its locks; a race still answers 409, shown to the user.

const passed = (iso, now) => new Date(iso).getTime() <= now.getTime();

/**
 * Mark no-show (FR-INT-05 simplified): a set interview (`confirmed`, every interview since decision 37) → once the
 * interview time passed. pending_confirmation exists only on old rows (before decision 37): once their old
 * confirmation deadline or the interview time passed.
 * @returns {{ allowed: boolean, reason: string|null }} reason explains a disabled button
 */
export function noShowState(interview, now = new Date()) {
  if (interview.status === INTERVIEW_STATUS.RESCHEDULE_REQUESTED) return { allowed: false, reason: "Answer the reschedule request first" };
  if (interview.status === INTERVIEW_STATUS.PENDING_CONFIRMATION) {
    return passed(interview.confirmDueAt, now) || passed(interview.scheduledAt, now)
      ? { allowed: true, reason: null }
      : { allowed: false, reason: "Available after the confirmation deadline" };
  }
  if (interview.status === INTERVIEW_STATUS.CONFIRMED) {
    return passed(interview.scheduledAt, now)
      ? { allowed: true, reason: null }
      : { allowed: false, reason: "Available after the interview time" };
  }
  return { allowed: false, reason: "This interview is closed" };
}

/**
 * Consequence text for Mark no-show: closed, company blocked for this applicant (BR-19), slot refilled. Used by
 * Interview Assessment and the Application board (decision 58), so both confirms say the same.
 * @param {{ status: string, jobTitle: string, companyName: string }} interview
 */
export function noShowDescription(interview) {
  const why =
    interview.status === INTERVIEW_STATUS.CONFIRMED
      ? "The applicant did not attend the interview." // decision 37: set at once, never confirmed by the applicant
      : "The applicant did not confirm the interview by the deadline."; // old rows only
  return `${why} Their application for ${interview.jobTitle} is closed, they can no longer apply to ${interview.companyName}'s jobs, and the next applicant in line moves up automatically.`;
}

/**
 * Evaluate (FR-INT-06, S14): only a confirmed interview whose start time has passed. Mirrors the API's check
 * (scheduled_at <= now() under the locks), which stays the real guard.
 * @returns {{ allowed: boolean, reason: string|null }}
 */
export function evaluateState(interview, now = new Date()) {
  if (interview.status === INTERVIEW_STATUS.RESCHEDULE_REQUESTED) return { allowed: false, reason: "Answer the reschedule request first" };
  if (interview.status === INTERVIEW_STATUS.PENDING_CONFIRMATION) {
    return { allowed: false, reason: "Old unconfirmed interview: mark a no-show" }; // old rows only (decision 37)
  }
  if (interview.status === INTERVIEW_STATUS.CONFIRMED) {
    return passed(interview.scheduledAt, now)
      ? { allowed: true, reason: null }
      : { allowed: false, reason: "Available after the interview time" };
  }
  return { allowed: false, reason: "This interview is closed" };
}
