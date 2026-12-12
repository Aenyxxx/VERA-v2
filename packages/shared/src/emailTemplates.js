// Applicant email templates (decision 55; Q29 settled in 53). A template only WRAPS the in-app notice: the notice's
// wording stays in the API's notice texts (domain/notify.js TEMPLATES); the template decides the subject and the text
// around the notice. Applicants never see the client company (CLAUDE.md rule 4, answer A2).

/** The only placeholders a template may use (filled by the API's renderEmail in one pass). */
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

const TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const FIELDS = [
  ["subject", EMAIL_SUBJECT_MAX, "subject"],
  ["body", EMAIL_BODY_MAX, "body"],
];

/**
 * The problems of a template draft, as [{ path, message }] (empty = it can be saved). Used by the API (authoritative)
 * and by the editor (inline): length, {client_name} (never the company), unknown placeholders (each named once), and a
 * body that does not contain {message} (the notice would be dropped).
 */
export function emailTemplateErrors({ subject, body }) {
  const errors = [];
  const values = { subject: (subject ?? "").trim(), body: (body ?? "").trim() };
  for (const [path, max, word] of FIELDS) {
    const text = values[path];
    if (text.length === 0) errors.push({ path, message: `Enter the ${word}.` });
    else if (text.length > max) errors.push({ path, message: `Use at most ${max} characters in the ${word}.` });
    const unknown = new Set();
    for (const [, name] of text.matchAll(TOKEN)) {
      if (name === "client_name") unknown.add("client_name");
      else if (!EMAIL_PLACEHOLDERS.includes(name)) unknown.add(name);
    }
    for (const name of unknown) {
      errors.push({
        path,
        message:
          name === "client_name"
            ? "Emails never name the client company ({client_name})."
            : `Unknown placeholder {${name}}. Use {title}, {message}, {first_name} or {link}.`,
      });
    }
  }
  if (values.body.length > 0 && !values.body.includes("{message}")) {
    errors.push({ path: "body", message: "The body must contain {message}, the notice itself." });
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
