// Applicant emails (decision 55 core): Gmail SMTP with an App Password, sent through nodemailer (answer A7).
// Plain text only. The footer is always added by this code: the saved one (item 65, system_setting email_footer) or
// the default from @vera/shared. Applicants never see the client company (CLAUDE.md rule 4, answer A2): a template or
// footer with {client_name} is refused. Never log addresses or text.
import { EMAIL_DETAIL_PLACEHOLDERS, EMAIL_FOOTER, EMAIL_PLACEHOLDERS, emailFooterText } from "@vera/shared";
import { createTransport } from "nodemailer";

// The default footer lives in @vera/shared (decision 55 remainder: the template editor shows it); same text as before.
export { EMAIL_FOOTER };

/** Item 65: the system_setting key of the editable footer (a jsonb string; missing or blank = EMAIL_FOOTER). */
export const EMAIL_FOOTER_SETTING = "email_footer";

const SMTP_KEYS = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"];

/** The SMTP keys that are not set (names only), so the worker can say why it is off. */
export function missingSmtpKeys(env) {
  return SMTP_KEYS.filter((key) => !env[key]);
}

export function smtpConfigured(env) {
  return missingSmtpKeys(env).length === 0;
}

// Every placeholder renderEmail fills: the four of every type, then decision 73's detail placeholders.
const MERGE_FIELD = new RegExp(`\\{(${[...EMAIL_PLACEHOLDERS, ...Object.keys(EMAIL_DETAIL_PLACEHOLDERS)].join("|")})\\}`, "g");

/**
 * Fills a template's merge fields and adds the footer. The worker and both previews (the template editor, the
 * interview scheduling dialog) call this, so a preview is the email as sent.
 * Fields: {title} {message} {first_name} {link}, and decision 73's detail placeholders from `details` (notify.js
 * emailDetails). A missing value is left empty (never "undefined"). "Hello {first_name}," becomes "Hello," when the
 * name is unknown. The footer is added as it is (never filled); a missing or blank one is the default EMAIL_FOOTER.
 * @param {{ subject: string, body: string }} template
 * @param {{ title: string, message: string, firstName?: string|null, link: string, details?: Record<string, string|null> }} fields
 * @param {string|null} [footer] the saved footer (system_setting email_footer), or null
 */
export function renderEmail(template, { title, message, firstName, link, details = {} }, footer = null) {
  const footerText = emailFooterText(footer);
  if (`${template.subject}${template.body}${footerText}`.includes("{client_name}")) {
    throw new Error("Emails must never name the client company ({client_name}).");
  }
  const values = { ...details, first_name: firstName, title, message, link };
  // One pass, so text inside a value (e.g. a message that contains "{link}") is never replaced again.
  const fill = (text) =>
    text
      .replaceAll(" {first_name},", firstName ? " {first_name}," : ",")
      .replace(MERGE_FIELD, (_, key) => String(values[key] ?? ""));
  return { subject: fill(template.subject), text: `${fill(template.body).trimEnd()}\n\n--\n${footerText}\n` };
}

// Item 87: the worker holds one outbox row lock while it sends, so every SMTP wait is bounded (nodemailer's defaults
// are 2 min / 30 s / 10 min). The socket limit is 30 s, not shorter: a send cut off after Gmail accepted it is counted
// as not sent and goes out again on the next run.
export const SMTP_TIMEOUTS = Object.freeze({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 });

/**
 * The mail sender. `transport` is injectable for tests; by default it is the Gmail SMTP transport from env
 * (port 465 = implicit TLS, otherwise STARTTLS), with SMTP_TIMEOUTS.
 */
export function createMailer(env, transport = null) {
  const smtp =
    transport ??
    createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      ...SMTP_TIMEOUTS,
    });

  return {
    /**
     * Decision 53: `icalEvent` ({ method, content }) adds the calendar invite as the text/calendar part that Gmail
     * shows as an invite (file interview.ics). Without it the message is exactly as before.
     * @param {{ to: string, subject: string, text: string, icalEvent?: { method: string, content: string } }} email
     */
    send: ({ to, subject, text, icalEvent }) =>
      smtp.sendMail({
        from: env.MAIL_FROM,
        to,
        subject,
        text,
        ...(icalEvent ? { icalEvent: { method: icalEvent.method, filename: "interview.ics", content: icalEvent.content } } : {}),
      }),
  };
}
