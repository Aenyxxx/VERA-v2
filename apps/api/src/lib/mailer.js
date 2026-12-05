// Applicant emails (decision 55 core): Gmail SMTP with an App Password, sent through nodemailer (answer A7).
// Plain text only. The footer is always added by this code (never editable). Applicants never see the client
// company (CLAUDE.md rule 4, answer A2): a template with {client_name} is refused. Never log addresses or text.
import { EMAIL_FOOTER } from "@vera/shared";
import { createTransport } from "nodemailer";

// The fixed footer lives in @vera/shared (decision 55 remainder: the template editor shows it); same text as before.
export { EMAIL_FOOTER };

const SMTP_KEYS = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"];

/** The SMTP keys that are not set (names only), so the worker can say why it is off. */
export function missingSmtpKeys(env) {
  return SMTP_KEYS.filter((key) => !env[key]);
}

export function smtpConfigured(env) {
  return missingSmtpKeys(env).length === 0;
}

/**
 * Fills a template's merge fields and adds the fixed footer.
 * Fields: {title} {message} {first_name} {link}. "Hello {first_name}," becomes "Hello," when the name is unknown.
 * @param {{ subject: string, body: string }} template
 * @param {{ title: string, message: string, firstName?: string|null, link: string }} fields
 */
export function renderEmail(template, { title, message, firstName, link }) {
  if (`${template.subject}${template.body}`.includes("{client_name}")) {
    throw new Error("Email templates must never name the client company ({client_name}).");
  }
  const values = { first_name: firstName ?? "", title, message, link };
  // One pass, so text inside a value (e.g. a message that contains "{link}") is never replaced again.
  const fill = (text) =>
    text
      .replaceAll(" {first_name},", firstName ? " {first_name}," : ",")
      .replace(/\{(first_name|title|message|link)\}/g, (_, key) => values[key]);
  return { subject: fill(template.subject), text: `${fill(template.body).trimEnd()}\n\n--\n${EMAIL_FOOTER}\n` };
}

/**
 * The mail sender. `transport` is injectable for tests; by default it is the Gmail SMTP transport from env
 * (port 465 = implicit TLS, otherwise STARTTLS).
 */
export function createMailer(env, transport = null) {
  const smtp =
    transport ??
    createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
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
