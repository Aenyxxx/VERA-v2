// In-app notifications (docs/TRD.md §9). Written inside the business transaction so they commit with the
// status change. Decision 55 (v2): an applicant notice whose type has an active email_template is also queued for
// email (email_status 'pending', same insert, same transaction); the email worker (src/jobs/emailWorker.js) sends it.
// Staff notices stay in-app only ('not_required'). Messages never name the client company (CLAUDE.md rule 4).
import { ACCOUNT_STATUS, EMAIL_DETAIL_PLACEHOLDERS, NOTIFICATION_TYPE as N, ROLES, STAFF_ROLES } from "@vera/shared";

const manila = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
/** Deadlines always show date, time, and time zone (UI_GUIDELINES §7). */
const due = (date) => `${manila.format(new Date(date))} (Philippine time)`;

// Decision 32: the final interview line of the Notify notice ("Selected for endorsement" ends with it; old "Please
// confirm" messages have it before the deadline line). The details are normalized (trimmed, whitespace runs → one
// space); the stored final_interview_details keep HR's text as typed.
const FINAL_INTERVIEW_LABEL = "Final interview: ";
const CONFIRM_BY = "Please confirm on your dashboard by";
export const finalInterviewLine = (at, details) => `${FINAL_INTERVIEW_LABEL}${due(at)}. ${details.trim().replace(/\s+/g, " ")}`;

// Decision 53 (owner-approved wording): the interview notice, and so its email (decision 55 wraps the notice), carries
// the interviewer's name and the meeting link. The interviewer's email is never in a notice; a missing name reads
// "your interviewer". Without a link (never sent by the services since 53) the old dashboard sentence stays.
const withWhom = (interviewerName) => interviewerName?.trim() || "your interviewer";
const joinLine = (meetingLink) =>
  meetingLink ? `Join here: ${meetingLink} You can also find the link on your dashboard.` : "The meeting link is on your dashboard.";

const TEMPLATES = {
  [N.APPLICATION_SUBMITTED]: ({ jobTitle }) => ({
    title: "Application received",
    message: `Your application for ${jobTitle} was received. You are in line for document review.`,
  }),
  // Decision 17: both screening failures read "Not shortlisted" and say the profile is kept in the applicant pool,
  // which invites them when a new job fits (Phase 3).
  [N.PRESCREEN_FAILED]: ({ jobTitle, conditions }) => ({
    title: `Not shortlisted for ${jobTitle}`,
    message:
      `You do not meet this job's requirements: ${conditions.join(" ")} ` +
      "We keep your profile in our applicant pool and will invite you when a job fits. You can apply to other jobs.",
  }),
  [N.BELOW_THRESHOLD]: ({ jobTitle }) => ({
    title: `Not shortlisted for ${jobTitle}`,
    message:
      "Your resume did not match this job's requirements closely enough. " +
      "We keep your profile in our applicant pool and will invite you when a job fits. You can apply to other jobs.",
  }),
  [N.SHORTLISTED]: ({ jobTitle }) => ({
    title: `Under review: ${jobTitle}`,
    message: "You are on the shortlist. HR will review your resume and documents.",
  }),
  [N.SHORTLIST_DISPLACED]: ({ jobTitle }) => ({
    title: `Back in line for ${jobTitle}`,
    message: "Applicants with a closer match took the review slots for now. Your application is kept and can move up again.",
  }),
  [N.DOCUMENT_REQUESTED]: ({ jobTitle, documentLabel, reason, dueAt }) => ({
    title: `Document requested: ${documentLabel}`,
    message: `For your application for ${jobTitle}, please upload your ${documentLabel} by ${due(dueAt)}. Reason: ${reason}`,
  }),
  // Never the internal reason and never the company; dropped frees the applicant (BR-18).
  [N.APPLICATION_DROPPED]: ({ jobTitle }) => ({
    title: `Application closed: ${jobTitle}`,
    message: `Your application for ${jobTitle} has been closed. You can apply to other jobs.`,
  }),
  [N.HR_DOCUMENT_UPLOADED]: ({ applicantName, documentLabel, jobTitle }) => ({
    title: `Requested document uploaded: ${documentLabel}`,
    message: `${applicantName} uploaded the requested ${documentLabel} for ${jobTitle}. It is ready to verify.`,
  }),
  // Decision 37: set at once, nothing to confirm. Decision 53: the interviewer's name and the meeting link are in the
  // notice (S13 kept the link out only while it waited for the applicant's confirmation). Never the company.
  [N.INTERVIEW_SCHEDULED]: ({ jobTitle, scheduledAt, durationMinutes, interviewerName, meetingLink }) => ({
    title: `Interview scheduled: ${jobTitle}`,
    message:
      `Your online interview for ${jobTitle} is on ${due(scheduledAt)} (${durationMinutes} minutes) with ${withWhom(interviewerName)}. ` +
      joinLine(meetingLink),
  }),
  // Edit time or an approved reschedule (decision 37: set at once, nothing to confirm).
  [N.INTERVIEW_RESCHEDULED]: ({ jobTitle, scheduledAt, durationMinutes, interviewerName, meetingLink }) => ({
    title: `Interview time changed: ${jobTitle}`,
    message:
      `Your online interview for ${jobTitle} is now on ${due(scheduledAt)} (${durationMinutes} minutes) with ${withWhom(interviewerName)}. ` +
      `${joinLine(meetingLink)} If you can't attend at the new time, please contact Confiable Manpower.`,
  }),
  // S14: no score, no company, no reason; did_not_pass frees the applicant (BR-18). The same text after an
  // interview and after reused ratings (BR-21), so it never mentions the interview. Not "selected": S15's
  // not_selected status (BR-22) has its own wording.
  [N.EVALUATION_DID_NOT_PASS]: ({ jobTitle }) => ({
    title: `Application update: ${jobTitle}`,
    message:
      `Your application for ${jobTitle} was not successful this time. ` +
      "We keep your profile in our applicant pool. You can apply to other jobs.",
  }),
  [N.HR_INTERVIEW_CONFIRMED]: ({ applicantName, jobTitle, scheduledAt }) => ({
    title: `Interview confirmed: ${applicantName}`,
    message: `${applicantName} confirmed the online interview for ${jobTitle} on ${due(scheduledAt)}.`,
  }),
  // Phase 4 (decision 20): staff only, so the company may be named; the reason is the applicant's own words.
  [N.HR_RESCHEDULE_REQUESTED]: ({ applicantName, jobTitle, companyName, scheduledAt, reason }) => ({
    title: `Reschedule requested: ${applicantName}`,
    message:
      `${applicantName} asked to reschedule the interview for ${jobTitle} at ${companyName} on ${due(scheduledAt)}. ` +
      `Reason: "${reason.trim()}". Approve with a new time or decline in Interview Assessment.`,
  }),
  [N.RESCHEDULE_DECLINED]: ({ jobTitle, scheduledAt }) => ({
    title: `Reschedule request declined: ${jobTitle}`,
    message:
      `Your interview for ${jobTitle} stays on ${due(scheduledAt)}. If you can't attend, please contact Confiable Manpower.`,
  }),
  // S15 Notify (FR-END-03): fixed title; HR's editable body (checked for the company name by the API), then a fixed
  // deadline line the body can never change. Positive wording is allowed here: they passed the agency assessment.
  // Decision 32: HR's body, then the client's final interview (time + details), then the fixed deadline line.
  [N.PASSED_CONFIRM_ENDORSEMENT]: ({ jobTitle, message, finalInterviewAt, finalInterviewDetails, actionDueAt }) => ({
    title: `Please confirm: ${jobTitle}`,
    message: `${message.trim()} ${finalInterviewLine(finalInterviewAt, finalInterviewDetails)} ${CONFIRM_BY} ${due(actionDueAt)}.`,
  }),
  // Decision 37B / 39-3: the ONE notice of Notify (information only; the applicant is endorsed at once). HR's body
  // (checked for the company name), then the client's final interview. No separate "endorsed" or "scheduled" notice.
  [N.ENDORSEMENT_NOTICE]: ({ jobTitle, message, finalInterviewAt, finalInterviewDetails }) => ({
    title: `Selected for endorsement: ${jobTitle}`,
    message: `${message.trim()} ${finalInterviewLine(finalInterviewAt, finalInterviewDetails)}`,
  }),
  // Decision 39-3: HR removed the applicant at the final interview. Neutral; never HR's reason or the company (BR-18).
  [N.ENDORSEMENT_REMOVED]: ({ jobTitle }) => ({
    title: `Application closed: ${jobTitle}`,
    message: `Your application for ${jobTitle} is closed. You can apply to other jobs.`,
  }),
  // S15 close-out and S16 endorsement (BR-22, FR-END-06): one text for archive, fill, and "others were endorsed".
  // May say "passed" (they did); never "selected" or "hired".
  [N.MOVED_TO_STANDBY]: ({ jobTitle }) => ({
    title: `Kept in our applicant pool: ${jobTitle}`,
    message:
      `Your application for ${jobTitle} will not go forward to the employer. ` +
      "You passed the agency assessment, so we keep your profile in our applicant pool. You can apply to other jobs.",
  }),
  // S15 close-out (BR-22): neutral, no company block. Different from evaluation_did_not_pass ("Application update").
  [N.NOT_SELECTED]: ({ jobTitle }) => ({
    title: `Job closed: ${jobTitle}`,
    message:
      `The ${jobTitle} job is no longer open, so your application has ended. ` +
      "We keep your profile in our applicant pool. You can apply to other jobs.",
  }),
  // S16 (FR-END-05/07/08): never the company, never a score (rule 4). Endorsed and hired may sound positive; not hired
  // and training failed are neutral, free the applicant (BR-18), and end with "You can apply to other jobs".
  [N.ENDORSED]: ({ jobTitle }) => ({
    title: `Sent to the employer: ${jobTitle}`,
    message:
      `The agency sent your profile to the employer for ${jobTitle}. ` +
      "The employer makes the final hiring decision. We will tell you the result.",
  }),
  [N.HIRED]: ({ jobTitle }) => ({
    // Decision 37C: hired is shown as Deployed (the last client stage).
    title: `Deployed: ${jobTitle}`,
    message: `You are deployed for ${jobTitle}. The agency will contact you about the next steps.`,
  }),
  [N.NOT_HIRED]: ({ jobTitle }) => ({
    title: `Employer decision: ${jobTitle}`,
    message:
      `The employer did not continue with your application for ${jobTitle}. ` +
      "We keep your profile in our applicant pool. You can apply to other jobs.",
  }),
  // Phase 2 (decisions 14/15): the client's final interview and "For hiring". Job title, time and HR's details only:
  // never the company (the API refuses details that name it) and never a score.
  [N.FINAL_INTERVIEW_SCHEDULED]: ({ jobTitle, scheduledAt, details }) => ({
    title: `Final interview scheduled: ${jobTitle}`,
    message:
      `Your final interview for ${jobTitle} is on ${due(scheduledAt)}. ` +
      (details ? `${details.trim()} ` : "") +
      "If you can't attend, please contact Confiable Manpower. The employer makes the final hiring decision.",
  }),
  [N.FINAL_INTERVIEW_RESCHEDULED]: ({ jobTitle, scheduledAt, details }) => ({
    title: `Final interview time changed: ${jobTitle}`,
    message:
      `Your final interview for ${jobTitle} is now on ${due(scheduledAt)}. ` +
      (details ? `${details.trim()} ` : "") +
      "If you can't attend, please contact Confiable Manpower.",
  }),
  [N.FOR_HIRING]: ({ jobTitle }) => ({
    title: `For hiring: ${jobTitle}`,
    message:
      `You passed the employer's final interview for ${jobTitle}. ` +
      "The employer makes the final hiring decision. We will tell you the result.",
  }),
  // Decision 37C: the client stages. Job title only: never the company or a score.
  [N.FOR_TRAINING]: ({ jobTitle }) => ({
    title: `For training: ${jobTitle}`,
    message: `You passed the employer's final interview for ${jobTitle} and move on to training. The agency will contact you about the details.`,
  }),
  [N.FOR_REQUIREMENTS]: ({ jobTitle }) => ({
    title: `For requirements: ${jobTitle}`,
    message: `Your training for ${jobTitle} is complete. Next, prepare your pre-employment requirements; the agency will contact you about the details.`,
  }),
  [N.FOR_ORIENTATION]: ({ jobTitle }) => ({
    title: `For orientation: ${jobTitle}`,
    message: `Your requirements for ${jobTitle} are complete. Next is the orientation; the agency will contact you about the details.`,
  }),
  [N.TRAINING_FAILED]: ({ jobTitle }) => ({
    title: `Training update: ${jobTitle}`,
    message:
      `Your training for ${jobTitle} was not completed, so this placement has ended. ` +
      "We keep your profile in our applicant pool. You can apply to other jobs.",
  }),
  // S17 automatic rematch (BR-23): the applicant sees the job title and the deadline, never the company or a score.
  [N.REMATCH_OFFER]: ({ jobTitle, dueAt }) => ({
    title: `Another job for you: ${jobTitle}`,
    message:
      `The agency found another job that fits your profile: ${jobTitle}. ` +
      `Do you want the agency to endorse you for it? Please answer on your dashboard by ${due(dueAt)}. ` +
      "The employer makes the final hiring decision.",
  }),
  [N.REMATCH_OFFER_EXPIRED]: ({ jobTitle }) => ({
    title: `Job no longer available: ${jobTitle}`,
    message:
      `The ${jobTitle} job you were offered is no longer available. ` +
      "We keep your profile in our applicant pool. You can apply to other jobs.",
  }),
  [N.HR_REMATCH_OFFERED]: ({ applicantName, jobTitle, companyName }) => ({
    title: `Rematch offer: ${applicantName}`,
    message: `VERA offered ${applicantName} the ${jobTitle} job at ${companyName} after the client's rejection.`,
  }),
  [N.HR_REMATCH_ACCEPTED]: ({ applicantName, jobTitle, companyName }) => ({
    title: `Rematch accepted: ${applicantName}`,
    message: `${applicantName} accepted ${jobTitle} at ${companyName}. Notify them from the vacancy's Ranking tab to endorse them.`,
  }),
  [N.HR_REMATCH_DECLINED]: ({ applicantName, jobTitle, companyName }) => ({
    title: `Rematch declined: ${applicantName}`,
    message: `${applicantName} declined ${jobTitle} at ${companyName}. They stay in the applicant pool and are matched when a new job is published.`,
  }),
  // Phase 3 (decision 17): job invitations after a publish. The applicant sees the job title and the deadline only.
  [N.JOB_INVITATION]: ({ jobTitle, dueAt }) => ({
    title: `Job invitation: ${jobTitle}`,
    message:
      `The agency found a job that fits your profile: ${jobTitle}. Do you want to apply? ` +
      `Please answer on your dashboard by ${due(dueAt)}.`,
  }),
  [N.JOB_INVITATION_EXPIRED]: ({ jobTitle }) => ({
    title: `Job no longer available: ${jobTitle}`,
    message:
      `The ${jobTitle} job you were invited to is no longer available. ` +
      "We keep your profile in our applicant pool. You can apply to other jobs.",
  }),
  [N.HR_INVITATION_ACCEPTED]: ({ applicantName, jobTitle, companyName }) => ({
    title: `Invitation accepted: ${applicantName}`,
    message: `${applicantName} accepted the invitation to ${jobTitle} at ${companyName}. The application is in Resume Screening.`,
  }),
  [N.HR_INVITATION_DECLINED]: ({ applicantName, jobTitle, companyName }) => ({
    title: `Invitation declined: ${applicantName}`,
    message: `${applicantName} declined the invitation to ${jobTitle} at ${companyName}.`,
  }),
  [N.HR_POOL_MATCHING_FINISHED]: ({ jobTitle, invited, skipped, failed }) => ({
    title: `Pool matching finished: ${jobTitle}`,
    message: `${invited} invited, ${skipped} skipped, ${failed} failed.`,
  }),
  [N.HR_ENDORSEMENT_CONFIRMED]: ({ applicantName, jobTitle }) => ({
    title: `Endorsement confirmed: ${applicantName}`,
    message: `${applicantName} confirmed that they want to be endorsed for ${jobTitle}. They are ready for Endorsement Management.`,
  }),
  [N.HR_ENDORSEMENT_DECLINED]: ({ applicantName, jobTitle }) => ({
    title: `Endorsement declined: ${applicantName}`,
    message: `${applicantName} declined the endorsement for ${jobTitle}. You can notify the next passed applicant.`,
  }),
  // Decision 59: client approval of vacancies. The client notices go to the client company itself (rule 4 is about
  // applicants); they never mention applicants. The staff notices name the company and carry the client's comment
  // (≤ 1000 characters; notification.message is unbounded text).
  [N.CLIENT_VACANCY_SENT]: ({ jobTitle }) => ({
    title: `Vacancy to approve: ${jobTitle}`,
    message: `The agency prepared ${jobTitle} for you. Check it, then approve it or ask for changes.`,
  }),
  [N.CLIENT_VACANCY_WITHDRAWN]: ({ jobTitle }) => ({
    title: `Vacancy taken back: ${jobTitle}`,
    message: `The agency took back ${jobTitle}. It is no longer waiting for you.`,
  }),
  [N.HR_VACANCY_APPROVED]: ({ jobTitle, companyName, comment }) => ({
    title: `Client approved: ${jobTitle}`,
    message: `${companyName} approved ${jobTitle}. You can publish it now.${comment ? ` Comment: ${comment}` : ""}`,
  }),
  [N.HR_VACANCY_CHANGES_REQUESTED]: ({ jobTitle, companyName, comment }) => ({
    title: `Changes requested: ${jobTitle}`,
    message: `${companyName} asked for changes to ${jobTitle}: ${comment}`,
  }),
};

/**
 * Decision 55: the applicant notice types that `notify()` sends today, i.e. the 27 rows seeded into email_template by
 * migration #18 (20261204010000_v2_foundation.sql; a test keeps both lists equal). Staff (hr_*) types and types that
 * are no longer sent (endorsed, passed_confirm_endorsement, for_hiring) have no template, so they are never emailed.
 */
export const APPLICANT_EMAIL_TYPES = Object.freeze([
  N.APPLICATION_SUBMITTED,
  N.PRESCREEN_FAILED,
  N.BELOW_THRESHOLD,
  N.SHORTLISTED,
  N.SHORTLIST_DISPLACED,
  N.DOCUMENT_REQUESTED,
  N.APPLICATION_DROPPED,
  N.INTERVIEW_SCHEDULED,
  N.INTERVIEW_RESCHEDULED,
  N.RESCHEDULE_DECLINED,
  N.EVALUATION_DID_NOT_PASS,
  N.ENDORSEMENT_NOTICE,
  N.ENDORSEMENT_REMOVED,
  N.MOVED_TO_STANDBY,
  N.NOT_SELECTED,
  N.FINAL_INTERVIEW_SCHEDULED,
  N.FINAL_INTERVIEW_RESCHEDULED,
  N.FOR_TRAINING,
  N.FOR_REQUIREMENTS,
  N.FOR_ORIENTATION,
  N.HIRED,
  N.NOT_HIRED,
  N.TRAINING_FAILED,
  N.REMATCH_OFFER,
  N.REMATCH_OFFER_EXPIRED,
  N.JOB_INVITATION,
  N.JOB_INVITATION_EXPIRED,
]);

/** Title and message for a notification type (also returned to the applicant right after applying). */
export function messageFor(type, vars) {
  return TEMPLATES[type](vars);
}

/** Decision 73: on these types {interview_time} is the client's final interview, not the agency interview. */
export const FINAL_INTERVIEW_EMAIL_TYPES = Object.freeze([N.ENDORSEMENT_NOTICE, N.FINAL_INTERVIEW_SCHEDULED, N.FINAL_INTERVIEW_RESCHEDULED]);

/**
 * Decision 73: the detail placeholders of one applicant email, only those EMAIL_DETAIL_PLACEHOLDERS (@vera/shared)
 * allows for this type. Times read like the notices ("… (Philippine time)"). A missing value is null, which renderEmail
 * leaves empty. Never the client company (rule 4): the inputs are the job title, the times, the meeting link, the
 * interviewer's name and the document label. The email worker reads them when it sends; the previews pass samples.
 */
export function emailDetails(type, { jobTitle, interviewAt, finalInterviewAt, meetingLink, interviewerName, documentName, dueAt } = {}) {
  const time = FINAL_INTERVIEW_EMAIL_TYPES.includes(type) ? finalInterviewAt : interviewAt;
  const all = {
    job_title: jobTitle || null,
    interview_time: time ? due(time) : null,
    meeting_link: meetingLink || null,
    interviewer: interviewerName?.trim() || null,
    document_name: documentName || null,
    response_deadline: dueAt ? due(dueAt) : null,
  };
  return Object.fromEntries(Object.entries(all).filter(([name]) => EMAIL_DETAIL_PLACEHOLDERS[name].includes(type)));
}

/**
 * Inserts one notification for a user. Decision 55: email_status is 'pending' (the email worker sends it) only when
 * the user is an applicant and the type has an active email_template; otherwise 'not_required'. Decided in the same
 * insert, so the email is queued in the same transaction as the status change.
 * @param {import("pg").PoolClient} client inside withTransaction
 * @param {{ userId: string, type: string, applicationId?: string|null, vars: object, linkPath?: string }} input
 */
export async function notify(
  client,
  { userId, type, applicationId = null, vars, linkPath = "/applicant", requiresAction = false },
) {
  const { title, message } = messageFor(type, vars);
  await client.query(
    `insert into public.notification
       (user_account_id, application_id, notification_type, title, message, link_path, requires_action, email_status)
     values ($1, $2, $3, $4, $5, $6, $7,
       case
         when exists (select 1 from public.user_account u where u.user_account_id = $1 and u.role = 'applicant')
          and exists (select 1 from public.email_template t where t.template_key = $3 and t.is_active)
         then 'pending'::public.email_status
         else 'not_required'::public.email_status
       end)`,
    [userId, applicationId, type, title, message, linkPath, requiresAction],
  );
  return { title, message };
}

/** The same notification for every active HR and admin account (TRD §9 "all active HR + admin"). */
export async function notifyStaff(client, { type, applicationId = null, vars, linkPath }) {
  const { title, message } = messageFor(type, vars);
  await client.query(
    `insert into public.notification (user_account_id, application_id, notification_type, title, message, link_path)
     select user_account_id, $3, $4, $5, $6, $7
       from public.user_account
      where role = any($1::public.user_role[]) and account_status = $2`,
    [STAFF_ROLES, ACCOUNT_STATUS.ACTIVE, applicationId, type, title, message, linkPath],
  );
}

/**
 * Decision 59: the same notification for every active client account of one company (company_user + role client).
 * In-app only: email_status stays 'not_required' (the decision 55 outbox is for applicants).
 */
export async function notifyCompanyClients(client, { companyId, type, vars, linkPath }) {
  const { title, message } = messageFor(type, vars);
  await client.query(
    `insert into public.notification (user_account_id, notification_type, title, message, link_path)
     select u.user_account_id, $4, $5, $6, $7
       from public.company_user cu
       join public.user_account u on u.user_account_id = cu.user_account_id
      where cu.company_id = $1 and u.role = $2::public.user_role and u.account_status = $3`,
    [companyId, ROLES.CLIENT, ACCOUNT_STATUS.ACTIVE, type, title, message, linkPath],
  );
}
