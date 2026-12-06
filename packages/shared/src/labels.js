// Display labels and badge tones (docs/UI_GUIDELINES.md §4.1, applicant wording from docs/APP_FLOW.md §6).
// Components read labels from here and never hard-code them.
// `next` = the applicant's next action (APP_FLOW §6), null when there is nothing to do. Every final status except
// hired says "You can apply to other jobs" (BR-18).
// Tones: success | warning | error | info | interview | neutral.

import { ROLES } from "./roles.js";
import {
  APPLICATION_STATUS as A,
  VACANCY_STATUS as V,
  VERIFICATION_STATUS,
  INTERVIEW_STATUS as I,
  REQUEST_STATUS,
  APPLICANT_TYPE,
} from "./statuses.js";
import { DOCUMENT_TYPE as D } from "./documents.js";

export const APPLICATION_STATUS_LABELS = Object.freeze({
  // Decision 17a: both screening failures read "Not shortlisted" for the applicant; they are kept in the pool.
  [A.PRESCREEN_FAILED]: { hr: "Prescreen failed", applicant: "Not shortlisted", tone: "neutral", next: "You can apply to other jobs" },
  [A.BELOW_THRESHOLD]: { hr: "Below threshold", applicant: "Not shortlisted", tone: "neutral", next: "You can apply to other jobs" },
  [A.WAITING_POOL]: { hr: "Waiting pool", applicant: "Application received", tone: "neutral", next: null },
  // Shown with the due date while a document request is pending; otherwise SHORTLISTED_IDLE_NEXT (APP_FLOW §6).
  [A.SHORTLISTED]: { hr: "Screening", applicant: "Under review", tone: "info", next: "Upload requested documents" },
  // Decision 37: no applicant confirmation. interview_confirmed = the interview is set (every new interview);
  // interview_scheduled exists only on old rows (awaiting a confirmation that can no longer be given).
  [A.INTERVIEW_SCHEDULED]: { hr: "For interview", applicant: "Interview scheduled", tone: "warning", next: "Attend online interview" },
  [A.INTERVIEW_CONFIRMED]: { hr: "For interview", applicant: "Interview scheduled", tone: "interview", next: "Attend online interview" },
  [A.DID_NOT_PASS]: { hr: "Did not pass", applicant: "Not selected (kept in applicant pool)", tone: "error", next: "You can apply to other jobs" },
  [A.PASSED]: { hr: "Passed", applicant: "Under final review", tone: "success", next: null },
  // Old rows only (decision 37B: Notify goes straight to for_endorsement); nothing left for the applicant to do.
  [A.PASSED_AWAITING_CONFIRMATION]: { hr: "Awaiting confirmation", applicant: "Passed — for endorsement", tone: "warning", next: "Wait for agency update" },
  [A.FOR_ENDORSEMENT]: { hr: "For endorsement", applicant: "For client interview", tone: "info", next: "Wait for agency update" },
  [A.ENDORSED]: { hr: "Endorsed", applicant: "For client interview", tone: "info", next: "Wait for agency update" },
  // The post-hiring details form is cut (ROADMAP cut #2, decided Oct 10): the agency contacts the hired applicant.
  // Decision 37C: hired is the last client stage, shown as Deployed.
  [A.HIRED]: { hr: "Deployed", applicant: "Deployed", tone: "success", next: "Wait for the agency to contact you about the next steps" },
  [A.NOT_HIRED]: { hr: "Not hired", applicant: "Kept in applicant pool", tone: "error", next: "You can apply to other jobs" },
  [A.TRAINING_FAILED]: { hr: "Training failed", applicant: "Kept in applicant pool", tone: "error", next: "You can apply to other jobs" },
  [A.STANDBY]: { hr: "Standby", applicant: "Kept in applicant pool", tone: "neutral", next: "You can apply to other jobs" },
  [A.TERMINATED]: { hr: "Terminated", applicant: "Closed (you continued with another job)", tone: "neutral", next: "You can apply to other jobs" },
  [A.DROPPED]: { hr: "Dropped", applicant: "Closed (no response)", tone: "neutral", next: "You can apply to other jobs" },
  // Decision 39-3: HR removed the applicant at the final interview (older rows: removed before the endorsement, decision
  // 37B, or the applicant declined). Neutral and the same wording as the "Application closed" notice.
  [A.ARCHIVED]: { hr: "Archived", applicant: "Application closed", tone: "neutral", next: "You can apply to other jobs" },
  [A.NOT_SELECTED]: { hr: "Not selected", applicant: "Not selected (kept in applicant pool)", tone: "neutral", next: "You can apply to other jobs" },
  // Decisions 14/15: after endorsement the client's final interview, then "For hiring" before the hiring decision.
  [A.FINAL_INTERVIEW_SCHEDULED]: {
    hr: "Final interview",
    applicant: "Final interview scheduled",
    tone: "interview",
    next: "Attend the final interview (see your notifications for the date)",
  },
  [A.FOR_HIRING]: { hr: "For hiring", applicant: "For hiring", tone: "info", next: "Wait for agency update" }, // old rows
  // Decision 37C: the client stages after the final interview (then Deployed).
  [A.FOR_TRAINING]: { hr: "For training", applicant: "For training", tone: "info", next: "Wait for agency update" },
  [A.FOR_REQUIREMENTS]: { hr: "For requirements", applicant: "For requirements", tone: "info", next: "Wait for agency update" },
  [A.FOR_ORIENTATION]: { hr: "For orientation", applicant: "For orientation", tone: "info", next: "Wait for agency update" },
});

/** Shortlisted applicant with no pending document request (APP_FLOW §6). */
export const SHORTLISTED_IDLE_NEXT = "Wait for the agency to review your application";

/** Why HR dropped an application (FR-SCR-05 simplified: HR drops manually; the applicant never sees the reason). */
export const DROP_REASON_LABELS = Object.freeze({
  failed_verification: "Failed document verification",
  no_response: "No response by the deadline",
  other: "Other",
});

/** Document request states (FR-SCR-04, FR-DOC-03). */
export const REQUEST_STATUS_LABELS = Object.freeze({
  [REQUEST_STATUS.PENDING]: { label: "Pending", tone: "warning" },
  [REQUEST_STATUS.FULFILLED]: { label: "Uploaded", tone: "success" },
  [REQUEST_STATUS.EXPIRED]: { label: "Expired", tone: "error" },
  [REQUEST_STATUS.CANCELLED]: { label: "Withdrawn", tone: "neutral" },
});

export const VERIFICATION_STATUS_LABELS = Object.freeze({
  [VERIFICATION_STATUS.PENDING]: { label: "For verification", tone: "warning" },
  [VERIFICATION_STATUS.VERIFIED]: { label: "Verified", tone: "success" },
  [VERIFICATION_STATUS.REJECTED]: { label: "Rejected", tone: "error" },
  [VERIFICATION_STATUS.REUPLOAD_REQUESTED]: { label: "Reupload required", tone: "warning" },
});

export const VACANCY_STATUS_LABELS = Object.freeze({
  [V.DRAFT]: { label: "Draft", tone: "neutral" },
  [V.OPEN]: { label: "Active", tone: "success" },
  [V.CLOSED]: { label: "Closed", tone: "neutral" },
  [V.ENDORSING]: { label: "Endorsing", tone: "info" },
  [V.FILLED]: { label: "Filled", tone: "success" },
  [V.ARCHIVED]: { label: "Archived", tone: "neutral" },
});

export const INTERVIEW_STATUS_LABELS = Object.freeze({
  [I.PENDING_CONFIRMATION]: { label: "Awaiting confirmation", tone: "warning" },
  [I.CONFIRMED]: { label: "Scheduled", tone: "info" },
  [I.RESCHEDULE_REQUESTED]: { label: "Reschedule requested", tone: "warning" },
  [I.RESCHEDULED]: { label: "Rescheduled", tone: "neutral" },
  [I.COMPLETED]: { label: "Completed", tone: "success" },
  [I.NO_SHOW]: { label: "No-show", tone: "error" },
  [I.EXPIRED]: { label: "Expired", tone: "error" },
  [I.CANCELLED]: { label: "Cancelled", tone: "neutral" },
});

export const ROLE_LABELS = Object.freeze({
  [ROLES.ADMIN]: "Admin",
  [ROLES.HR]: "HR",
  [ROLES.APPLICANT]: "Applicant",
  [ROLES.CLIENT]: "Client", // decision 59
});

export const APPLICANT_TYPE_LABELS = Object.freeze({
  [APPLICANT_TYPE.FIRST_TIME]: "First-time",
  [APPLICANT_TYPE.EXPERIENCED]: "Experienced",
});

export const EDUCATION_LEVEL_LABELS = Object.freeze({
  elementary: "Elementary",
  junior_high: "Junior high school",
  senior_high: "Senior high school",
  vocational: "Vocational",
  college_undergraduate: "College undergraduate",
  college_graduate: "College graduate",
  postgraduate: "Postgraduate",
});

export const DOCUMENT_TYPE_LABELS = Object.freeze({
  [D.RESUME]: "Resume",
  [D.TRANSCRIPT_OF_RECORDS]: "Transcript of records",
  [D.DIPLOMA]: "Diploma",
  [D.NBI_CLEARANCE]: "NBI clearance",
  [D.POLICE_CLEARANCE]: "Police clearance",
  [D.BARANGAY_CLEARANCE]: "Barangay clearance",
  [D.VALID_ID]: "Valid ID",
  [D.BIRTH_CERTIFICATE]: "Birth certificate",
  [D.CERTIFICATE]: "Certificate",
  [D.MEDICAL_CERTIFICATE]: "Medical certificate",
  [D.OTHER]: "Other",
});
