// Decision 55 remainder (A14 HR and admin; A20; A2 / rule 4; Q29): Settings → Email templates.
// A template only WRAPS the in-app notice ({title} {message} {first_name} {link}); the notice wording stays in
// domain/notify.js TEMPLATES. Rules: @vera/shared emailTemplateErrors (length, known placeholders only, {message}
// required, never {client_name}; the database check refuses {client_name} too). The footer is added by renderEmail and
// is never editable. Every change writes one audit_log row (area email_template, entity = the type).
import {
  AUDIT_ACTION,
  AUDIT_AREA,
  DEFAULT_EMAIL_TEMPLATE,
  EMAIL_TYPE_LABELS,
  emailTemplateErrors,
} from "@vera/shared";

import { env } from "../../config/env.js";
import { withTransaction } from "../../db/tx.js";
import { APPLICANT_EMAIL_TYPES, messageFor } from "../../domain/notify.js";
import { notFound, validationError } from "../../lib/errors.js";
import { renderEmail } from "../../lib/mailer.js";
import { insertAuditRows } from "../competencies/competencies.repository.js";

import { countPending, listTemplates, lockTemplate, setTemplateActive, updateTemplate } from "./email-templates.repository.js";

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

const isDefault = (t) => t.subject === DEFAULT_EMAIL_TEMPLATE.subject && t.body === DEFAULT_EMAIL_TEMPLATE.body;
const view = (t) => ({ ...t, label: EMAIL_TYPE_LABELS[t.templateKey] ?? t.templateKey, isDefault: isDefault(t) });

function assertKnownType(key) {
  if (!APPLICANT_EMAIL_TYPES.includes(key)) throw notFound("Email template not found.");
}

/** The draft, trimmed, or a 400 naming every problem (details: [{ path, message }]). */
function checkedDraft({ subject, body }) {
  const draft = { subject: subject.trim(), body: body.trim() };
  const errors = emailTemplateErrors(draft);
  if (errors.length > 0) throw validationError(errors.map((e) => e.message).join(" "), errors);
  return draft;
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
  return writeText(actorId, key, checkedDraft(body), AUDIT_ACTION.TEMPLATE_UPDATED);
}

/** POST /api/admin/email-templates/:key/reset: back to DEFAULT_EMAIL_TEMPLATE (@vera/shared). */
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
 * POST /api/admin/email-templates/:key/preview { subject, body }: the unsaved draft around this type's real notice
 * (sample values), through the same renderEmail the worker uses, footer included. Read-only.
 */
export function previewTemplate(key, body) {
  assertKnownType(key);
  const draft = checkedDraft(body);
  const notice = messageFor(key, SAMPLE_VARS);
  return renderEmail(draft, { ...notice, firstName: SAMPLE_FIRST_NAME, link: `${env.WEB_ORIGIN}/applicant` });
}
