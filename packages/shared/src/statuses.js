// Status and type values. Each object mirrors a SQL enum in
// supabase/migrations/20261006000000_initial_schema.sql (checked by apps/api/tests/shared-enums.test.js).

export const APPLICATION_STATUS = Object.freeze({
  PRESCREEN_FAILED: "prescreen_failed",
  BELOW_THRESHOLD: "below_threshold",
  WAITING_POOL: "waiting_pool",
  SHORTLISTED: "shortlisted",
  INTERVIEW_SCHEDULED: "interview_scheduled",
  INTERVIEW_CONFIRMED: "interview_confirmed",
  DID_NOT_PASS: "did_not_pass",
  PASSED: "passed",
  PASSED_AWAITING_CONFIRMATION: "passed_awaiting_confirmation",
  FOR_ENDORSEMENT: "for_endorsement",
  ENDORSED: "endorsed",
  HIRED: "hired",
  NOT_HIRED: "not_hired",
  TRAINING_FAILED: "training_failed",
  STANDBY: "standby",
  TERMINATED: "terminated",
  DROPPED: "dropped",
  ARCHIVED: "archived",
  NOT_SELECTED: "not_selected", // added in 20261008000000: vacancy filled/archived while waiting or shortlisted
  FINAL_INTERVIEW_SCHEDULED: "final_interview_scheduled", // 20261019000000 (decision 14): the client's final interview
  FOR_HIRING: "for_hiring", // 20261019000000 (decision 15); old rows only since decision 37C (the stages replace it)
  // 20261024000000 (decision 37C): the client-outcome stages after the final interview, in this order; Deployed = hired
  FOR_TRAINING: "for_training",
  FOR_REQUIREMENTS: "for_requirements",
  FOR_ORIENTATION: "for_orientation",
});

/** Statuses that block resume replacement and count as "in progress" (SQL is_active_application_status). */
export const ACTIVE_APPLICATION_STATUSES = Object.freeze([
  APPLICATION_STATUS.WAITING_POOL,
  APPLICATION_STATUS.SHORTLISTED,
  APPLICATION_STATUS.INTERVIEW_SCHEDULED,
  APPLICATION_STATUS.INTERVIEW_CONFIRMED,
  APPLICATION_STATUS.PASSED,
  APPLICATION_STATUS.PASSED_AWAITING_CONFIRMATION,
  APPLICATION_STATUS.FOR_ENDORSEMENT,
  APPLICATION_STATUS.ENDORSED,
  APPLICATION_STATUS.FINAL_INTERVIEW_SCHEDULED, // Phase 2 (20261019010000)
  APPLICATION_STATUS.FOR_HIRING, // Phase 2 (20261019010000)
  APPLICATION_STATUS.FOR_TRAINING, // decision 37C (20261024010000)
  APPLICATION_STATUS.FOR_REQUIREMENTS,
  APPLICATION_STATUS.FOR_ORIENTATION,
]);

/**
 * Sent to the client, decision pending (Phase 2, decisions 14/15; decision 37C adds the three stages): endorsed, final
 * interview scheduled, for hiring (old rows), for training, for requirements, for orientation.
 * One list for the close-out at fill, the archive guard, endorsement commitments, and the dashboard.
 */
export const WITH_CLIENT_STATUSES = Object.freeze([
  APPLICATION_STATUS.ENDORSED,
  APPLICATION_STATUS.FINAL_INTERVIEW_SCHEDULED,
  APPLICATION_STATUS.FOR_HIRING,
  APPLICATION_STATUS.FOR_TRAINING,
  APPLICATION_STATUS.FOR_REQUIREMENTS,
  APPLICATION_STATUS.FOR_ORIENTATION,
]);

/**
 * Decision 37C: the fixed client-outcome order shown as the stage tracker. Deployed is `hired` (it fills the vacancy,
 * as before). Not hired is allowed at every stage before Deployed; Training failed only at For training.
 */
export const CLIENT_STAGES = Object.freeze([
  APPLICATION_STATUS.FINAL_INTERVIEW_SCHEDULED,
  APPLICATION_STATUS.FOR_TRAINING,
  APPLICATION_STATUS.FOR_REQUIREMENTS,
  APPLICATION_STATUS.FOR_ORIENTATION,
  APPLICATION_STATUS.HIRED,
]);

/** Decision 37C: the next stage HR may move an applicant to with "advance" (Deployed is the hired outcome). */
export const NEXT_CLIENT_STAGE = Object.freeze({
  [APPLICATION_STATUS.FINAL_INTERVIEW_SCHEDULED]: APPLICATION_STATUS.FOR_TRAINING, // Proceed
  [APPLICATION_STATUS.FOR_TRAINING]: APPLICATION_STATUS.FOR_REQUIREMENTS, // training passed
  [APPLICATION_STATUS.FOR_REQUIREMENTS]: APPLICATION_STATUS.FOR_ORIENTATION, // requirements complete
});

// Item 92: PACKET_STATUSES (decision 33) removed with the endorsement packet; the score sheet PDF (every evaluated
// application) replaces it.

/**
 * What each final or in-progress status means for applying again (PRD BR-17..BR-19, decided Oct 7, 2026).
 * - ongoing: blocks applying (one ongoing application at a time)
 * - hired (Deployed): blocks applying (decision 37C: training failed now comes before Deployed, so there is no exit)
 * - failed: frees the applicant AND blocks every vacancy of that company (the agency or client assessed and
 *   rejected them, or they did not follow through)
 * - neutral: frees the applicant, no company block (never assessed, not selected, or their own decision)
 */
export const APPLICATION_OUTCOME = Object.freeze({
  ONGOING: ACTIVE_APPLICATION_STATUSES,
  HIRED: Object.freeze([APPLICATION_STATUS.HIRED]),
  FAILED: Object.freeze([
    APPLICATION_STATUS.DID_NOT_PASS,
    APPLICATION_STATUS.NOT_HIRED,
    APPLICATION_STATUS.TRAINING_FAILED,
    APPLICATION_STATUS.DROPPED,
  ]),
  NEUTRAL: Object.freeze([
    APPLICATION_STATUS.PRESCREEN_FAILED,
    APPLICATION_STATUS.BELOW_THRESHOLD,
    APPLICATION_STATUS.NOT_SELECTED,
    APPLICATION_STATUS.STANDBY,
    APPLICATION_STATUS.ARCHIVED,
    APPLICATION_STATUS.TERMINATED,
  ]),
});

/** Statuses that stop the applicant from applying anywhere (ongoing + hired; DB index application_one_ongoing_per_applicant). */
export const BLOCKS_APPLYING_STATUSES = Object.freeze([...APPLICATION_OUTCOME.ONGOING, ...APPLICATION_OUTCOME.HIRED]);

export const VACANCY_STATUS = Object.freeze({
  DRAFT: "draft",
  OPEN: "open",
  CLOSED: "closed",
  ENDORSING: "endorsing",
  FILLED: "filled",
  ARCHIVED: "archived",
});

export const VERIFICATION_STATUS = Object.freeze({
  PENDING: "pending",
  VERIFIED: "verified",
  REJECTED: "rejected",
  REUPLOAD_REQUESTED: "reupload_requested",
});

export const REQUEST_STATUS = Object.freeze({
  PENDING: "pending",
  FULFILLED: "fulfilled",
  EXPIRED: "expired",
  CANCELLED: "cancelled",
});

export const INTERVIEW_STATUS = Object.freeze({
  PENDING_CONFIRMATION: "pending_confirmation",
  CONFIRMED: "confirmed",
  RESCHEDULE_REQUESTED: "reschedule_requested",
  RESCHEDULED: "rescheduled",
  COMPLETED: "completed",
  NO_SHOW: "no_show",
  EXPIRED: "expired",
  CANCELLED: "cancelled",
});

export const ENDORSEMENT_STATUS = Object.freeze({
  DRAFT: "draft",
  SENT: "sent",
});

export const ENDORSEMENT_OUTCOME = Object.freeze({
  PENDING: "pending",
  HIRED: "hired",
  NOT_HIRED: "not_hired",
});

export const TRAINING_STATUS = Object.freeze({
  PENDING: "pending",
  PASSED: "passed",
  FAILED: "failed",
});

export const POOL_REASON = Object.freeze({
  DID_NOT_PASS: "did_not_pass",
  STANDBY: "standby",
  NOT_HIRED: "not_hired",
  TRAINING_FAILED: "training_failed",
  NOT_SELECTED: "not_selected", // added in 20261008000000
  // Phase 3 (20261020000000, decisions 17/18): screening failures and drops are kept in the pool ("Waiting" tab)
  PRESCREEN_FAILED: "prescreen_failed",
  BELOW_THRESHOLD: "below_threshold",
  DROPPED: "dropped",
});

/**
 * Applicant Pool tabs (decision 18). ONE definition for the API filter, the web tabs, and the tests; together they
 * cover every pool reason exactly once. "Waiting" = never reached the client (screening up to the agency interview)
 * plus standby; "Returned by Client" = failed on the client side (manuscript: "Applicant Pool – Returned by Client").
 */
export const POOL_TABS = Object.freeze({
  waiting: Object.freeze({
    label: "Waiting",
    reasons: Object.freeze([
      POOL_REASON.PRESCREEN_FAILED,
      POOL_REASON.BELOW_THRESHOLD,
      POOL_REASON.NOT_SELECTED,
      POOL_REASON.DROPPED,
      POOL_REASON.DID_NOT_PASS,
      POOL_REASON.STANDBY,
    ]),
  }),
  client: Object.freeze({
    label: "Returned by Client",
    reasons: Object.freeze([POOL_REASON.NOT_HIRED, POOL_REASON.TRAINING_FAILED]),
  }),
});

export const POOL_AVAILABILITY = Object.freeze({
  AVAILABLE: "available",
  INVITED: "invited",
  REAPPLIED: "reapplied",
  UNAVAILABLE: "unavailable",
});

/** pool_invitation.kind (20261020010000): one table, two kinds; at most one pending row of either kind per pool entry. */
export const INVITATION_KIND = Object.freeze({
  REMATCH_OFFER: "rematch_offer", // S17: after not_hired; accept → for_endorsement (source rematch)
  JOB_INVITATION: "job_invitation", // Phase 3: after a publish; accept → waiting_pool (source talent_pool)
});

export const INVITATION_STATUS = Object.freeze({
  PENDING: "pending",
  ACCEPTED: "accepted",
  DECLINED: "declined",
  EXPIRED: "expired",
});

export const EMAIL_STATUS = Object.freeze({
  NOT_REQUIRED: "not_required",
  PENDING: "pending",
  SENT: "sent",
  FAILED: "failed",
});

export const APPLICANT_TYPE = Object.freeze({
  FIRST_TIME: "first_time",
  EXPERIENCED: "experienced",
});

export const APPLICATION_SOURCE = Object.freeze({
  DIRECT: "direct",
  TALENT_POOL: "talent_pool",
  REMATCH: "rematch", // added in 20261010000000 (S15): accepted rematch offer (S17); never occupies a shortlist slot
});

export const GENDER = Object.freeze({
  MALE: "male",
  FEMALE: "female",
});

export const GENDER_REQUIREMENT = Object.freeze({
  ANY: "any",
  MALE: "male",
  FEMALE: "female",
});

/** Lowest to highest, same order as the SQL enum, so index comparisons work. */
export const EDUCATION_LEVELS = Object.freeze([
  "elementary",
  "junior_high",
  "senior_high",
  "vocational",
  "college_undergraduate",
  "college_graduate",
  "postgraduate",
]);
