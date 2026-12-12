// Applicant email templates (decision 55; Q29 settled in 53). The notice's wording stays in the API's notice texts
// (domain/notify.js TEMPLATES). Decision 73 (owner, Dec 12, 2026): HR and the admin may write the WHOLE email:
// {message} (the notice) is optional, and per-type detail placeholders (job title, interview time, …) are filled by
// the API when the email is sent. Applicants never see the client company (CLAUDE.md rule 4, answer A2).

/** The placeholders every template may use (filled by the API's renderEmail in one pass). */
export const EMAIL_PLACEHOLDERS = Object.freeze(["title", "message", "first_name", "link"]);

/**
 * "Restore default": the wrapper every type starts with (the same text the migration 20261204010000 seeded; a test
 * keeps them equal). The migration is never read at run time.
 */
export const DEFAULT_EMAIL_TEMPLATE = Object.freeze({
  subject: "{title}",
  body: "Hello {first_name},\n\n{message}\n\nSee it in VERA: {link}",
});

/**
 * The default footer added by the API under every email. Item 65: HR and the admin may replace it (system_setting
 * email_footer, one key, no migration); "Restore default" deletes that row, so this text applies again.
 */
export const EMAIL_FOOTER =
  "This is an automated message. Please do not reply to this email.\nConfiable Manpower Solutions Inc.";

export const EMAIL_SUBJECT_MAX = 200;
export const EMAIL_BODY_MAX = 5000;
export const EMAIL_FOOTER_MAX = 500;

/** The footer in use: the saved text (trimmed), or EMAIL_FOOTER when nothing usable is saved (missing or blank). */
export function emailFooterText(stored) {
  return typeof stored === "string" && stored.trim().length > 0 ? stored.trim() : EMAIL_FOOTER;
}

/** A readable name for each applicant notice type that can be emailed (the 27 seeded rows; USER_GUIDE §6.1). */
export const EMAIL_TYPE_LABELS = Object.freeze({
  application_submitted: "Application received",
  prescreen_failed: "Not shortlisted (prescreen)",
  below_threshold: "Not shortlisted (below the threshold)",
  shortlisted: "Under review (shortlisted)",
  shortlist_displaced: "Back in line (waiting pool)",
  document_requested: "Document requested",
  application_dropped: "Application closed (dropped)",
  interview_scheduled: "Interview scheduled",
  interview_rescheduled: "Interview time changed",
  reschedule_declined: "Reschedule request declined",
  evaluation_did_not_pass: "Did not pass",
  endorsement_notice: "Selected for endorsement",
  endorsement_removed: "Removed from the endorsement",
  moved_to_standby: "Kept in the applicant pool (standby)",
  not_selected: "Job closed (not selected)",
  final_interview_scheduled: "Final interview scheduled",
  final_interview_rescheduled: "Final interview time changed",
  for_training: "For training",
  for_requirements: "For requirements",
  for_orientation: "For orientation",
  hired: "Deployed",
  not_hired: "Employer decision (not hired)",
  training_failed: "Training update (failed)",
  rematch_offer: "Another job for you (rematch offer)",
  rematch_offer_expired: "Rematch offer no longer available",
  job_invitation: "Job invitation",
  job_invitation_expired: "Job invitation no longer available",
});

const INTERVIEW_TYPES = Object.freeze(["interview_scheduled", "interview_rescheduled", "reschedule_declined"]);
const FINAL_INTERVIEW_TYPES = Object.freeze(["endorsement_notice", "final_interview_scheduled", "final_interview_rescheduled"]);

/**
 * Decision 73: each detail placeholder and the email types that may use it: only values the email worker can read when
 * it sends (no migration), never the client company (rule 4). {interview_time} is the agency interview on the
 * interview types and the client's final interview on the final-interview types. The API fills them (notify.js
 * emailDetails); a value that is missing for one email (e.g. no deadline) is left empty.
 */
export const EMAIL_DETAIL_PLACEHOLDERS = Object.freeze({
  job_title: Object.freeze(Object.keys(EMAIL_TYPE_LABELS)),
  interview_time: Object.freeze([...INTERVIEW_TYPES, ...FINAL_INTERVIEW_TYPES]),
  meeting_link: INTERVIEW_TYPES,
  interviewer: INTERVIEW_TYPES,
  document_name: Object.freeze(["document_requested"]),
  response_deadline: Object.freeze(["document_requested", "job_invitation", "rematch_offer"]),
});

/** What each placeholder stands for (the editor's help text). */
export const EMAIL_PLACEHOLDER_HELP = Object.freeze({
  title: "the notice title",
  message: "the notice (job, time, link)",
  first_name: "the applicant's first name",
  link: "the link to VERA",
  job_title: "the job title",
  interview_time: "the interview date and time (Philippine time)",
  meeting_link: "the meeting link",
  interviewer: "the interviewer's name",
  document_name: "the requested document",
  response_deadline: "the deadline to respond (Philippine time)",
});

/** Decision 73: the placeholders one email type may use: the four of every type, then its detail placeholders. */
export function emailPlaceholdersFor(key) {
  const details = Object.keys(EMAIL_DETAIL_PLACEHOLDERS).filter((name) => EMAIL_DETAIL_PLACEHOLDERS[name].includes(key));
  return [...EMAIL_PLACEHOLDERS, ...details];
}

/** Decision 73: the warning (not an error) for a template without {message}; the editor and its Save confirm show it. */
export const EMAIL_NO_MESSAGE_WARNING =
  "This email will not include the notice details (job, time, link). Applicants still see them in VERA.";

/** True when neither the subject nor the body contains {message} (the notice is left out of the email). */
export function emailLeavesOutNotice({ subject, body }) {
  return !(subject ?? "").includes("{message}") && !(body ?? "").includes("{message}");
}

const TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const FIELDS = [
  ["subject", EMAIL_SUBJECT_MAX, "subject"],
  ["body", EMAIL_BODY_MAX, "body"],
];

/** "{a}, {b} or {c}" */
const placeholderList = (names) => {
  const tokens = names.map((name) => `{${name}}`);
  return `${tokens.slice(0, -1).join(", ")} or ${tokens.at(-1)}`;
};

/** The message for a placeholder this email type may not use. */
function placeholderProblem(name, key, allowed) {
  if (name === "client_name") return "Emails never name the client company ({client_name}).";
  if (key && Object.hasOwn(EMAIL_DETAIL_PLACEHOLDERS, name)) return `{${name}} is not available in this email.`;
  return `Unknown placeholder {${name}}. Use ${placeholderList(allowed)}.`;
}

/**
 * The problems of a template draft, as [{ path, message }] (empty = it can be saved). Used by the API (authoritative)
 * and by the editor (inline): length, {client_name} (never the company), and placeholders this type may not use (each
 * named once). Decision 73: `key` is the email type (its detail placeholders are allowed; without a key only the four
 * of every type are); {message} is optional (emailLeavesOutNotice gives the warning).
 */
export function emailTemplateErrors({ subject, body }, key = null) {
  const errors = [];
  const allowed = emailPlaceholdersFor(key);
  const values = { subject: (subject ?? "").trim(), body: (body ?? "").trim() };
  for (const [path, max, word] of FIELDS) {
    const text = values[path];
    if (text.length === 0) errors.push({ path, message: `Enter the ${word}.` });
    else if (text.length > max) errors.push({ path, message: `Use at most ${max} characters in the ${word}.` });
    const refused = new Set();
    for (const [, name] of text.matchAll(TOKEN)) {
      if (!allowed.includes(name)) refused.add(name);
    }
    for (const name of refused) errors.push({ path, message: placeholderProblem(name, key, allowed) });
  }
  return errors;
}

/**
 * Item 65: the problems of a footer draft, as [{ path: "footer", message }] (empty = it can be saved). Used by the API
 * (authoritative) and by the editor. Plain text, 1–EMAIL_FOOTER_MAX characters after trimming, no placeholders (the
 * footer is the same under every email and is never filled), and never {client_name} (rule 4; system_setting has no
 * DB check, so this rule and renderEmail are the guards).
 */
export function emailFooterErrors(footer) {
  const errors = [];
  const text = (footer ?? "").trim();
  if (text.length === 0) errors.push({ path: "footer", message: "Enter the footer, or use Restore default." });
  else if (text.length > EMAIL_FOOTER_MAX) {
    errors.push({ path: "footer", message: `Use at most ${EMAIL_FOOTER_MAX} characters in the footer.` });
  }
  const names = new Set([...text.matchAll(TOKEN)].map(([, name]) => name));
  for (const name of names) {
    errors.push({
      path: "footer",
      message:
        name === "client_name"
          ? "Emails never name the client company ({client_name})."
          : `The footer is plain text: remove {${name}}.`,
    });
  }
  return errors;
}

/** Email log delivery states (decision 55): "expired" = failed with "expired before sending" (rows pending > 24 h). */
export const EMAIL_DELIVERY = Object.freeze({ PENDING: "pending", SENT: "sent", FAILED: "failed", EXPIRED: "expired" });
export const EMAIL_EXPIRED_ERROR = "expired before sending";
