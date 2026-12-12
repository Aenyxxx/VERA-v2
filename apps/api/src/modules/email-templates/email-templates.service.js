// Decision 55 remainder (A14 HR and admin; A20; A2 / rule 4; Q29): Settings → Email templates.
// The notice wording stays in domain/notify.js TEMPLATES. Decision 73: HR and the admin write the whole email; {message}
// (the notice) is optional, and each type has its own detail placeholders. Rules: @vera/shared emailTemplateErrors
// (length, only the type's placeholders, never {client_name}; the database check refuses {client_name} too). The
// footer is added by renderEmail.
// Every change writes one audit_log row (area email_template, entity = the type).
// Item 65: the footer is editable (one system_setting key, email_footer; no row = the default EMAIL_FOOTER). Rules:
// @vera/shared emailFooterErrors (plain text, 1–500, never {client_name}); its changes are audited in the same area
// (entity "email_footer"). Restore default deletes the footer row, but writes the default text back into a template
// (a template row must stay: without it the email is off).
import {
  AUDIT_ACTION,
  AUDIT_AREA,
  DEFAULT_EMAIL_TEMPLATE,
  EMAIL_FOOTER,
  EMAIL_TYPE_LABELS,
  emailFooterErrors,
  emailFooterText,
  emailTemplateErrors,
  NOTIFICATION_TYPE as N,
} from "@vera/shared";

import { env } from "../../config/env.js";
import { withTransaction } from "../../db/tx.js";
import { APPLICANT_EMAIL_TYPES, emailDetails, messageFor } from "../../domain/notify.js";
import { notFound, validationError } from "../../lib/errors.js";
import { EMAIL_FOOTER_SETTING, renderEmail } from "../../lib/mailer.js";
import { insertAuditRows } from "../competencies/competencies.repository.js";

import {
  countPending,
  deleteFooter,
  listTemplates,
  lockFooter,
  lockTemplate,
  readFooter,
  setTemplateActive,
  updateTemplate,
  upsertFooter,
} from "./email-templates.repository.js";

/**
 * Sample values for the preview: every variable the 27 applicant notices use (never a company; applicant notices have
 * no company variable). Fixed dates, so the preview text is stable.
 */
export const SAMPLE_VARS = Object.freeze({
  jobTitle: "Cashier",
  conditions: ["Age must be at least 18."],
  documentLabel: "Diploma",
  reason: "Please upload a clearer copy.",
  dueAt: "2026-12-10T09:00:00.000Z",
  scheduledAt: "2026-12-09T01:00:00.000Z",
  durationMinutes: 30,
  interviewerName: "Ana Reyes",
  meetingLink: "https://meet.google.com/abc-defg-hij",
  details: "Bring a valid ID to the client's office.",
  message: "You passed the agency assessment, and we would like to endorse you to the employer.",
  finalInterviewAt: "2026-12-12T02:00:00.000Z",
  finalInterviewDetails: "Bring a valid ID to the client's office.",
});
const SAMPLE_FIRST_NAME = "Juan";

/**
 * The link each sample email gets: the link_path notify() is given for that type (screening.service.js sends
 * document_requested to /applicant/documents; every other applicant notice uses the default /applicant).
 */
export const SAMPLE_LINK_PATH = Object.freeze({ [N.DOCUMENT_REQUESTED]: "/applicant/documents" });

const isDefault = (t) => t.subject === DEFAULT_EMAIL_TEMPLATE.subject && t.body === DEFAULT_EMAIL_TEMPLATE.body;
const view = (t) => ({ ...t, label: EMAIL_TYPE_LABELS[t.templateKey] ?? t.templateKey, isDefault: isDefault(t) });

function assertKnownType(key) {
  if (!APPLICANT_EMAIL_TYPES.includes(key)) throw notFound("Email template not found.");
}

/** A 400 naming every problem (details: [{ path, message }]); nothing when the list is empty. */
function throwIfErrors(errors) {
  if (errors.length > 0) throw validationError(errors.map((e) => e.message).join(" "), errors);
}

/** The draft, trimmed, or a 400 naming every problem (decision 73: the placeholders of this type). */
function checkedDraft({ subject, body }, key) {
  const draft = { subject: subject.trim(), body: body.trim() };
  throwIfErrors(emailTemplateErrors(draft, key));
  return draft;
}

/** Decision 73: the type's detail placeholders filled from the samples, by the same emailDetails the worker uses. */
function sampleDetails(key) {
  return emailDetails(key, { ...SAMPLE_VARS, interviewAt: SAMPLE_VARS.scheduledAt, documentName: SAMPLE_VARS.documentLabel });
}

/** The footer draft, trimmed, or a 400 naming every problem. */
function checkedFooter(footer) {
  throwIfErrors(emailFooterErrors(footer));
  return footer.trim();
}

/** GET /api/admin/email-templates: the 27 applicant types in their notify.js order. */
export async function getTemplates() {
  const rows = await listTemplates(APPLICANT_EMAIL_TYPES);
  const byKey = new Map(rows.map((row) => [row.templateKey, row]));
  return APPLICANT_EMAIL_TYPES.filter((key) => byKey.has(key)).map((key) => view(byKey.get(key)));
}

/** Writes subject + body (a save or a reset) with its audit row; no change = nothing written. */
async function writeText(actorId, key, next, action) {
  return withTransaction(actorId, async (client) => {
    const current = await lockTemplate(client, key);
    if (!current) throw notFound("Email template not found.");
    if (current.subject === next.subject && current.body === next.body) return { ...view(current), changed: false };
    await updateTemplate(client, key, next, actorId);
    await insertAuditRows(client, {
      area: AUDIT_AREA.EMAIL_TEMPLATE,
      actorId,
      rows: [{ entityId: key, action, before: { subject: current.subject, body: current.body }, after: next }],
    });
    return { ...view({ ...current, ...next }), changed: true };
  });
}

/** PUT /api/admin/email-templates/:key { subject, body } */
export async function saveTemplate(actorId, key, body) {
  assertKnownType(key);
  return writeText(actorId, key, checkedDraft(body, key), AUDIT_ACTION.TEMPLATE_UPDATED);
}

/**
 * POST /api/admin/email-templates/:key/reset (Restore default): writes DEFAULT_EMAIL_TEMPLATE (@vera/shared) back. The
 * row is kept (and its Active / Off), because no row means notify() queues no email of this type.
 */
export async function resetTemplate(actorId, key) {
  assertKnownType(key);
  return writeText(actorId, key, { ...DEFAULT_EMAIL_TEMPLATE }, AUDIT_ACTION.TEMPLATE_RESET);
}

/**
 * PATCH /api/admin/email-templates/:key/status { isActive }. Off: notify() queues no new email of this type, and the
 * emails already pending are not sent (the worker marks them not_required at its next run); the response says how many.
 */
export async function setTemplateStatus(actorId, key, { isActive }) {
  assertKnownType(key);
  return withTransaction(actorId, async (client) => {
    const current = await lockTemplate(client, key);
    if (!current) throw notFound("Email template not found.");
    if (current.isActive === isActive) return { ...view(current), changed: false, pendingNotSent: 0 };
    await setTemplateActive(client, key, isActive, actorId);
    const pendingNotSent = isActive ? 0 : await countPending(client, key);
    await insertAuditRows(client, {
      area: AUDIT_AREA.EMAIL_TEMPLATE,
      actorId,
      rows: [
        {
          entityId: key,
          action: isActive ? AUDIT_ACTION.TEMPLATE_TURNED_ON : AUDIT_ACTION.TEMPLATE_TURNED_OFF,
          before: { isActive: current.isActive },
          after: { isActive },
        },
      ],
    });
    return { ...view({ ...current, isActive }), changed: true, pendingNotSent };
  });
}

/**
 * POST /api/admin/email-templates/:key/preview { subject, body, footer? }: the unsaved draft around this type's real
 * notice (sample values, the type's own link and detail placeholders), through the same renderEmail the worker uses.
 * Footer: the draft one when given (the footer editor), else the saved one (default when none). Every problem of both
 * drafts → one 400. Read-only.
 */
export async function previewTemplate(key, { subject, body, footer }) {
  assertKnownType(key);
  const draft = { subject: subject.trim(), body: body.trim() };
  throwIfErrors([...emailTemplateErrors(draft, key), ...(footer === undefined ? [] : emailFooterErrors(footer))]);
  const usedFooter = footer === undefined ? ((await readFooter())?.footer ?? null) : footer.trim();
  const notice = messageFor(key, SAMPLE_VARS);
  const link = `${env.WEB_ORIGIN}${SAMPLE_LINK_PATH[key] ?? "/applicant"}`;
  return renderEmail(draft, { ...notice, firstName: SAMPLE_FIRST_NAME, link, details: sampleDetails(key) }, usedFooter);
}

// ---------------------------------------------------------------- item 65: the footer

/** The footer in use, whether it is the default, and who saved it (null / null when the default applies). */
function footerView(saved) {
  const footer = emailFooterText(saved?.footer);
  return { footer, isDefault: footer === EMAIL_FOOTER, updatedAt: saved?.updatedAt ?? null, updatedByName: saved?.updatedByName ?? null };
}

const footerAudit = (client, actorId, action, before, after) =>
  insertAuditRows(client, {
    area: AUDIT_AREA.EMAIL_TEMPLATE,
    actorId,
    rows: [{ entityId: EMAIL_FOOTER_SETTING, action, before: { footer: before }, after: { footer: after } }],
  });

/** GET /api/admin/email-footer */
export async function getFooter() {
  return footerView(await readFooter());
}

/** PUT /api/admin/email-footer { footer }: saves the trimmed text with a footer_updated audit row; no change = nothing written. */
export async function saveFooter(actorId, { footer }) {
  const next = checkedFooter(footer);
  return withTransaction(actorId, async (client) => {
    const current = emailFooterText(await lockFooter(client));
    if (current === next) return { ...footerView(await readFooter(client)), changed: false };
    await upsertFooter(client, next, actorId);
    await footerAudit(client, actorId, AUDIT_ACTION.FOOTER_UPDATED, current, next);
    return { ...footerView(await readFooter(client)), changed: true };
  });
}

/**
 * POST /api/admin/email-footer/reset (Restore default): deletes the saved footer, so the default from code applies,
 * with a footer_reset audit row. Already the default text = nothing written.
 */
export async function resetFooter(actorId) {
  return withTransaction(actorId, async (client) => {
    const current = emailFooterText(await lockFooter(client));
    if (current === EMAIL_FOOTER) return { ...footerView(await readFooter(client)), changed: false };
    await deleteFooter(client);
    await footerAudit(client, actorId, AUDIT_ACTION.FOOTER_RESET, current, EMAIL_FOOTER);
    return { ...footerView(null), changed: true };
  });
}
