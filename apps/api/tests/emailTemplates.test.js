// Decision 55 remainder: Settings → Email templates API (A14 HR and admin; A2 / rule 4; Q29: a template only wraps
// the in-app notice). An in-memory email_template table answers the module's SQL; audit_log rows are captured.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { DEFAULT_EMAIL_TEMPLATE, EMAIL_FOOTER, EMAIL_TYPE_LABELS, emailPlaceholdersFor } = await import("@vera/shared");
const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { APPLICANT_EMAIL_TYPES } = await import("../src/domain/notify.js");
const { env } = await import("../src/config/env.js");
const { app } = await import("../src/app.js");

let role;
let rows; // template_key → { subject, body, isActive, updatedBy }
let audit; // captured audit_log rows
let pending; // notification_type → pending email count
let txSqls;
let footerRow; // item 65: the system_setting email_footer row → { footer, updatedBy }, or null (no row: the default)
let upserts; // item 65: the params of each footer upsert

async function answer(sql, params = []) {
  const q = sql.replace(/\s+/g, " ").trim();
  if (q.includes("from public.user_account") && q.includes("where user_account_id = $1")) return { rows: [account({ role })] };
  // item 65: the footer (always by its key)
  if (q.includes("from public.system_setting")) expect(params[0]).toBe("email_footer");
  if (q.includes("from public.system_setting s left join public.user_account u on u.user_account_id = s.updated_by")) {
    return {
      rows: footerRow
        ? [{ footer: footerRow.footer, updatedAt: "2026-12-06T03:00:00.000Z", updatedByName: footerRow.updatedBy ? "Ana Reyes" : null }]
        : [],
    };
  }
  if (q.includes("from public.system_setting where setting_key = $1 for update")) return { rows: footerRow ? [{ footer: footerRow.footer }] : [] };
  if (q.startsWith("insert into public.system_setting")) {
    expect(params[0]).toBe("email_footer");
    expect(q).toContain("values ($1, to_jsonb($2::text), $3, $4::uuid) on conflict (setting_key) do update");
    upserts.push(params);
    footerRow = { footer: params[1], updatedBy: params[3] };
    return { rows: [], rowCount: 1 };
  }
  if (q === "delete from public.system_setting where setting_key = $1") {
    expect(params[0]).toBe("email_footer");
    footerRow = null;
    return { rows: [], rowCount: 1 };
  }
  if (q.includes("from public.email_template t left join public.user_account u")) {
    return {
      rows: params[0]
        .filter((key) => rows[key])
        .reverse() // the API must order them itself
        .map((key) => ({ templateKey: key, ...pick(rows[key]), updatedAt: "2026-12-05T01:00:00.000Z", updatedByName: rows[key].updatedBy ? "Ana Reyes" : null })),
    };
  }
  if (q.includes("from public.email_template t where t.template_key = $1 for update")) {
    const row = rows[params[0]];
    return { rows: row ? [{ templateKey: params[0], ...pick(row), updatedAt: "2026-12-05T01:00:00.000Z" }] : [] };
  }
  if (q.startsWith("update public.email_template set subject = $2, body = $3")) {
    Object.assign(rows[params[0]], { subject: params[1], body: params[2], updatedBy: params[3] });
    return { rows: [], rowCount: 1 };
  }
  if (q.startsWith("update public.email_template set is_active = $2")) {
    Object.assign(rows[params[0]], { isActive: params[1], updatedBy: params[2] });
    return { rows: [], rowCount: 1 };
  }
  if (q.includes("from public.notification where notification_type = $1 and email_status = 'pending'")) {
    return { rows: [{ pending: pending[params[0]] ?? 0 }] };
  }
  if (q.startsWith("insert into public.audit_log")) {
    const [area, actorId, entityIds, actions, befores, afters] = params;
    actions.forEach((action, k) =>
      audit.push({ area, actorId, entityId: entityIds[k], action, before: JSON.parse(befores[k]), after: JSON.parse(afters[k]) }),
    );
    return { rows: [], rowCount: actions.length };
  }
  throw new Error(`unexpected SQL: ${q.slice(0, 120)}`);
}
const pick = ({ subject, body, isActive }) => ({ subject, body, isActive });

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  rows = Object.fromEntries(APPLICANT_EMAIL_TYPES.map((key) => [key, { ...DEFAULT_EMAIL_TEMPLATE, isActive: true, updatedBy: null }]));
  audit = [];
  pending = {};
  txSqls = [];
  footerRow = null;
  upserts = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(answer);
  txClient.query.mockImplementation(async (sql, params) => {
    txSqls.push(sql.replace(/\s+/g, " ").trim());
    return answer(sql, params);
  });
});

const call = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const writes = () => txSqls.filter((q) => /^(insert|update|delete)/.test(q));
const INTERVIEW = "interview_scheduled";

// ---------------------------------------------------------------- list

describe("GET /api/admin/email-templates", () => {
  it("the 27 applicant types in notify.js order, each with its label, text, Active and isDefault", async () => {
    rows[INTERVIEW] = { subject: "VERA: {title}", body: "Hi {first_name},\n{message}\n{link}", isActive: false, updatedBy: USER_ID };
    const res = await call("get", "/api/admin/email-templates");
    expect(res.status).toBe(200);
    expect(res.body.data.map((t) => t.templateKey)).toEqual(APPLICANT_EMAIL_TYPES);
    expect(res.body.data[0]).toEqual({
      templateKey: "application_submitted",
      label: "Application received",
      ...DEFAULT_EMAIL_TEMPLATE,
      isActive: true,
      isDefault: true,
      updatedAt: "2026-12-05T01:00:00.000Z",
      updatedByName: null,
    });
    expect(res.body.data.find((t) => t.templateKey === INTERVIEW)).toMatchObject({
      label: EMAIL_TYPE_LABELS[INTERVIEW],
      isActive: false,
      isDefault: false,
      updatedByName: "Ana Reyes",
    });
  });

  it("a type missing from the table is left out (never invented)", async () => {
    delete rows.hired;
    const keys = (await call("get", "/api/admin/email-templates")).body.data.map((t) => t.templateKey);
    expect(keys).toHaveLength(26);
    expect(keys).not.toContain("hired");
  });
});

// ---------------------------------------------------------------- roles (A14)

describe("roles", () => {
  it("applicant → 403 on every route; nothing read or written", async () => {
    role = "applicant";
    const body = { ...DEFAULT_EMAIL_TEMPLATE };
    expect((await call("get", "/api/admin/email-templates")).status).toBe(403);
    expect((await call("put", `/api/admin/email-templates/${INTERVIEW}`).send(body)).status).toBe(403);
    expect((await call("post", `/api/admin/email-templates/${INTERVIEW}/reset`).send({})).status).toBe(403);
    expect((await call("patch", `/api/admin/email-templates/${INTERVIEW}/status`).send({ isActive: false })).status).toBe(403);
    expect((await call("post", `/api/admin/email-templates/${INTERVIEW}/preview`).send(body)).status).toBe(403);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each(["hr", "admin"])("%s edits (200)", async (r) => {
    role = r;
    const res = await call("put", `/api/admin/email-templates/${INTERVIEW}`).send({ subject: "VERA: {title}", body: DEFAULT_EMAIL_TEMPLATE.body });
    expect(res.status).toBe(200);
    expect(rows[INTERVIEW].subject).toBe("VERA: {title}");
  });

  // item 65: the footer routes have the same roles
  it.each(["applicant", "client"])("%s → 403 on every footer route; nothing read or written", async (r) => {
    role = r;
    footerRow = { footer: "Saved footer", updatedBy: USER_ID };
    expect((await call("get", "/api/admin/email-footer")).status).toBe(403);
    expect((await call("put", "/api/admin/email-footer").send({ footer: "New footer" })).status).toBe(403);
    expect((await call("post", "/api/admin/email-footer/reset").send({})).status).toBe(403);
    expect(withTransaction).not.toHaveBeenCalled();
    expect(pool.query.mock.calls.some(([sql]) => /system_setting/.test(sql))).toBe(false);
    expect(footerRow).toEqual({ footer: "Saved footer", updatedBy: USER_ID });
  });

  it.each(["hr", "admin"])("%s reads, saves and restores the footer (200)", async (r) => {
    role = r;
    expect((await call("get", "/api/admin/email-footer")).status).toBe(200);
    expect((await call("put", "/api/admin/email-footer").send({ footer: "New footer" })).status).toBe(200);
    expect(footerRow).toEqual({ footer: "New footer", updatedBy: USER_ID });
    expect((await call("post", "/api/admin/email-footer/reset").send({})).status).toBe(200);
    expect(footerRow).toBeNull();
  });
});

// ---------------------------------------------------------------- save

describe("PUT /api/admin/email-templates/:key", () => {
  const draft = { subject: "  VERA update: {title}  ", body: "Hi {first_name},\n\n{message}\n\nOpen VERA: {link}\n" };

  it("saves the trimmed text, sets updated_by, and writes one audit row with the exact before / after", async () => {
    const res = await call("put", `/api/admin/email-templates/${INTERVIEW}`).send(draft);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ templateKey: INTERVIEW, subject: "VERA update: {title}", isDefault: false, changed: true });
    expect(rows[INTERVIEW]).toMatchObject({ subject: "VERA update: {title}", body: "Hi {first_name},\n\n{message}\n\nOpen VERA: {link}", updatedBy: USER_ID });
    expect(audit).toEqual([
      {
        area: "email_template",
        actorId: USER_ID,
        entityId: INTERVIEW,
        action: "template_updated",
        before: { ...DEFAULT_EMAIL_TEMPLATE },
        after: { subject: "VERA update: {title}", body: "Hi {first_name},\n\n{message}\n\nOpen VERA: {link}" },
      },
    ]);
    // the row is locked before it is written
    expect(txSqls[0]).toContain("for update");
    expect(withTransaction.mock.calls[0][0]).toBe(USER_ID);
  });

  it("no change → 200 with changed false, nothing written", async () => {
    const res = await call("put", `/api/admin/email-templates/${INTERVIEW}`).send({ ...DEFAULT_EMAIL_TEMPLATE });
    expect(res.status).toBe(200);
    expect(res.body.data.changed).toBe(false);
    expect(writes()).toEqual([]);
    expect(audit).toEqual([]);
  });

  // Decision 73: {job_title} is now a placeholder of every type, so the unknown one is {date}, and the message lists the
  // type's own placeholders; "a body without {message}" is no longer refused (it saves, test below) and its case
  // becomes a detail placeholder of another type.
  it.each([
    [
      "an unknown placeholder",
      { subject: "{title} on {date}", body: DEFAULT_EMAIL_TEMPLATE.body },
      "subject",
      "Unknown placeholder {date}. Use {title}, {message}, {first_name}, {link}, {job_title}, {interview_time}, {meeting_link} or {interviewer}.",
    ],
    ["{client_name} (rule 4)", { subject: "{title}", body: "{message} at {client_name}" }, "body", "Emails never name the client company ({client_name})."],
    ["a detail placeholder of another type", { subject: "{title}", body: "{message} Bring {document_name}." }, "body", "{document_name} is not available in this email."],
    ["an empty subject", { subject: " ", body: DEFAULT_EMAIL_TEMPLATE.body }, "subject", "Enter the subject."],
    ["a subject over 200", { subject: "x".repeat(201), body: DEFAULT_EMAIL_TEMPLATE.body }, "subject", "Use at most 200 characters in the subject."],
    ["a body over 5000", { subject: "{title}", body: `{message}${"x".repeat(4992)}` }, "body", "Use at most 5000 characters in the body."],
  ])("%s → 400 VALIDATION_ERROR naming it; nothing written", async (_label, body, field, message) => {
    const res = await call("put", `/api/admin/email-templates/${INTERVIEW}`).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details).toContainEqual({ path: field, message });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
  });

  it("decision 73: the whole email without {message}, with the type's own placeholders, saves (a warning in the editor, not an error)", async () => {
    const whole = {
      subject: "Your interview for {job_title}",
      body: "Hi {first_name},\n\nYour interview is on {interview_time} with {interviewer}.\nJoin: {meeting_link}\n\n{link}",
    };
    const res = await call("put", `/api/admin/email-templates/${INTERVIEW}`).send(whole);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ ...whole, isDefault: false, changed: true });
    expect(rows[INTERVIEW]).toMatchObject({ ...whole, updatedBy: USER_ID });
    expect(audit).toEqual([expect.objectContaining({ entityId: INTERVIEW, action: "template_updated", after: whole })]);
  });

  it("decision 73: the same detail placeholder is checked per type ({meeting_link} on 'hired' → 400, nothing written)", async () => {
    const res = await call("put", "/api/admin/email-templates/hired").send({ subject: "{job_title}", body: "Hi. {meeting_link}" });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ path: "body", message: "{meeting_link} is not available in this email." }]);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("an unknown type (a staff notice, or nonsense) → 404; a malformed key → 400", async () => {
    expect((await call("put", "/api/admin/email-templates/hr_reschedule_requested").send({ ...DEFAULT_EMAIL_TEMPLATE })).status).toBe(404);
    expect((await call("put", "/api/admin/email-templates/Not-A-Key").send({ ...DEFAULT_EMAIL_TEMPLATE })).status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a known type whose row is missing → 404, nothing written", async () => {
    delete rows[INTERVIEW];
    expect((await call("put", `/api/admin/email-templates/${INTERVIEW}`).send({ subject: "VERA: {title}", body: DEFAULT_EMAIL_TEMPLATE.body })).status).toBe(404);
    expect(writes()).toEqual([]);
  });
});

// ---------------------------------------------------------------- reset

describe("POST /api/admin/email-templates/:key/reset", () => {
  it("restores DEFAULT_EMAIL_TEMPLATE (@vera/shared) with a template_reset audit row", async () => {
    rows[INTERVIEW] = { subject: "Old {title}", body: "Old {message}", isActive: true, updatedBy: null };
    const res = await call("post", `/api/admin/email-templates/${INTERVIEW}/reset`).send({});
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ ...DEFAULT_EMAIL_TEMPLATE, isDefault: true, changed: true });
    expect(rows[INTERVIEW]).toMatchObject({ ...DEFAULT_EMAIL_TEMPLATE, isActive: true });
    expect(audit).toEqual([
      expect.objectContaining({ entityId: INTERVIEW, action: "template_reset", before: { subject: "Old {title}", body: "Old {message}" }, after: { ...DEFAULT_EMAIL_TEMPLATE } }),
    ]);
  });

  it("already the default → nothing written", async () => {
    const res = await call("post", `/api/admin/email-templates/${INTERVIEW}/reset`).send({});
    expect(res.body.data.changed).toBe(false);
    expect(writes()).toEqual([]);
  });
});

// ---------------------------------------------------------------- on / off

describe("PATCH /api/admin/email-templates/:key/status", () => {
  it("Off: is_active false, the count of pending emails that will not be sent, a template_turned_off audit row", async () => {
    pending[INTERVIEW] = 3;
    const res = await call("patch", `/api/admin/email-templates/${INTERVIEW}/status`).send({ isActive: false });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ templateKey: INTERVIEW, isActive: false, changed: true, pendingNotSent: 3 });
    expect(rows[INTERVIEW]).toMatchObject({ isActive: false, updatedBy: USER_ID });
    expect(audit).toEqual([expect.objectContaining({ entityId: INTERVIEW, action: "template_turned_off", before: { isActive: true }, after: { isActive: false } })]);
    // the count is read in the same transaction, after the lock
    const lockAt = txSqls.findIndex((q) => q.includes("for update"));
    const countAt = txSqls.findIndex((q) => q.includes("email_status = 'pending'"));
    expect(countAt).toBeGreaterThan(lockAt);
  });

  it("On: pendingNotSent 0, template_turned_on; the same state → nothing written", async () => {
    rows[INTERVIEW].isActive = false;
    const on = await call("patch", `/api/admin/email-templates/${INTERVIEW}/status`).send({ isActive: true });
    expect(on.body.data).toMatchObject({ isActive: true, pendingNotSent: 0, changed: true });
    expect(audit.map((r) => r.action)).toEqual(["template_turned_on"]);
    txSqls = [];
    const again = await call("patch", `/api/admin/email-templates/${INTERVIEW}/status`).send({ isActive: true });
    expect(again.body.data.changed).toBe(false);
    expect(writes()).toEqual([]);
  });

  it("a missing or non-boolean isActive → 400", async () => {
    expect((await call("patch", `/api/admin/email-templates/${INTERVIEW}/status`).send({})).status).toBe(400);
    expect((await call("patch", `/api/admin/email-templates/${INTERVIEW}/status`).send({ isActive: "no" })).status).toBe(400);
  });
});

// ---------------------------------------------------------------- preview

describe("POST /api/admin/email-templates/:key/preview", () => {
  it("the draft around the type's real notice (sample values) through renderEmail, footer included; nothing written", async () => {
    const res = await call("post", `/api/admin/email-templates/${INTERVIEW}/preview`).send({ subject: "VERA: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}" });
    expect(res.status).toBe(200);
    expect(res.body.data.subject).toBe("VERA: Interview scheduled: Cashier");
    expect(res.body.data.text).toMatch(/^Hi Juan,\n\n.*Ana Reyes.*https:\/\/meet\.google\.com\/abc-defg-hij/s);
    expect(res.body.data.text).toContain(`${env.WEB_ORIGIN}/applicant`);
    expect(res.body.data.text.trimEnd().endsWith(EMAIL_FOOTER)).toBe(true);
    expect(res.body.data.text.endsWith(`\n\n--\n${EMAIL_FOOTER}\n`)).toBe(true); // no footer saved → the default
    expect(withTransaction).not.toHaveBeenCalled();
    expect(pool.query.mock.calls.some(([sql]) => /email_template/.test(sql))).toBe(false); // the draft, not the stored row
  });

  it.each(APPLICANT_EMAIL_TYPES)("%s renders with no gap, no leftover placeholder and never a company", async (key) => {
    const res = await call("post", `/api/admin/email-templates/${key}/preview`).send({ ...DEFAULT_EMAIL_TEMPLATE });
    expect(res.status).toBe(200);
    const all = `${res.body.data.subject}\n${res.body.data.text}`;
    expect(all).not.toMatch(/undefined|null|NaN|Invalid Date|\{[a-z_]+\}/);
    expect(all).not.toMatch(/Kabayan|ClayGo|company/i);
    expect(res.body.data.text.trimEnd().endsWith(EMAIL_FOOTER)).toBe(true);
  });

  // Decision 73: the type's detail placeholders are filled with the same sample values, through the worker's emailDetails.
  it.each(APPLICANT_EMAIL_TYPES)("%s with every placeholder of its own and no {message}: all filled, never a company", async (key) => {
    const own = emailPlaceholdersFor(key).filter((name) => name !== "message");
    const res = await call("post", `/api/admin/email-templates/${key}/preview`).send({
      subject: "{job_title}",
      body: own.map((name) => `${name}=[{${name}}]`).join("\n"),
    });
    expect(res.status).toBe(200);
    expect(res.body.data.subject).toBe("Cashier");
    const all = `${res.body.data.subject}\n${res.body.data.text}`;
    expect(all).not.toMatch(/undefined|null|NaN|Invalid Date|\{[a-z_]+\}|=\[\]/);
    expect(all).not.toMatch(/Kabayan|ClayGo|company/i);
  });

  it("decision 73: the interview preview, exactly (sample time in Philippine time, interviewer, link)", async () => {
    const res = await call("post", `/api/admin/email-templates/${INTERVIEW}/preview`).send({
      subject: "Interview: {job_title}",
      body: "Hi {first_name}, {interview_time} with {interviewer}. Join: {meeting_link}",
    });
    expect(res.body.data).toEqual({
      subject: "Interview: Cashier",
      text: `Hi Juan, Dec 9, 2026, 9:00 AM (Philippine time) with Ana Reyes. Join: https://meet.google.com/abc-defg-hij\n\n--\n${EMAIL_FOOTER}\n`,
    });
    const final = await call("post", "/api/admin/email-templates/final_interview_scheduled/preview").send({ subject: "{title}", body: "{interview_time}" });
    expect(final.body.data.text.startsWith("Dec 12, 2026, 10:00 AM (Philippine time)\n")).toBe(true); // the final interview's sample
    const doc = await call("post", "/api/admin/email-templates/document_requested/preview").send({ subject: "{title}", body: "{document_name} by {response_deadline}" });
    expect(doc.body.data.text.startsWith("Diploma by Dec 10, 2026, 5:00 PM (Philippine time)\n")).toBe(true);
  });

  it("decision 73: a detail placeholder the type does not have → 400 on the preview too", async () => {
    const res = await call("post", "/api/admin/email-templates/hired/preview").send({ subject: "{title}", body: "{message} {interview_time}" });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ path: "body", message: "{interview_time} is not available in this email." }]);
  });

  it("an invalid draft → 400 like the save (e.g. {client_name})", async () => {
    const res = await call("post", `/api/admin/email-templates/${INTERVIEW}/preview`).send({ subject: "{client_name}", body: "{message}" });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path: "subject", message: "Emails never name the client company ({client_name})." });
  });

  // item 65: the preview is the email as sent: the saved footer, or the footer editor's draft; the type's own link
  it("the saved footer ends the preview, exactly as the worker adds it", async () => {
    footerRow = { footer: "Confiable Manpower Solutions Inc.\nBulacan office", updatedBy: USER_ID };
    const res = await call("post", "/api/admin/email-templates/application_submitted/preview").send({ ...DEFAULT_EMAIL_TEMPLATE });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      subject: "Application received",
      text:
        "Hello Juan,\n\nYour application for Cashier was received. You are in line for document review.\n\n" +
        `See it in VERA: ${env.WEB_ORIGIN}/applicant\n\n--\nConfiable Manpower Solutions Inc.\nBulacan office\n`,
    });
  });

  it("a footer draft (trimmed) replaces the saved one; nothing is written", async () => {
    footerRow = { footer: "Saved footer", updatedBy: USER_ID };
    const res = await call("post", "/api/admin/email-templates/application_submitted/preview").send({ ...DEFAULT_EMAIL_TEMPLATE, footer: "  Draft footer\nline 2 " });
    expect(res.status).toBe(200);
    expect(res.body.data.text.endsWith("\n\n--\nDraft footer\nline 2\n")).toBe(true);
    expect(res.body.data.text).not.toContain("Saved footer");
    expect(withTransaction).not.toHaveBeenCalled();
    expect(footerRow).toEqual({ footer: "Saved footer", updatedBy: USER_ID });
  });

  it("a footer draft is checked like the save: {client_name} or {link} → 400 naming it (with the template's own problems)", async () => {
    // Decision 73: "no notice" alone is valid now, so the template's own problem is a detail placeholder of another type.
    const res = await call("post", `/api/admin/email-templates/${INTERVIEW}/preview`).send({ subject: "{title}", body: "no notice {document_name}", footer: "For {client_name} at {link}" });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([
      { path: "body", message: "{document_name} is not available in this email." },
      { path: "footer", message: "Emails never name the client company ({client_name})." },
      { path: "footer", message: "The footer is plain text: remove {link}." },
    ]);
  });

  it("document_requested links to My Documents, like the real notice (screening.service.js); others to /applicant", async () => {
    const doc = await call("post", "/api/admin/email-templates/document_requested/preview").send({ ...DEFAULT_EMAIL_TEMPLATE });
    expect(doc.body.data.text).toContain(`See it in VERA: ${env.WEB_ORIGIN}/applicant/documents\n`);
    const hired = await call("post", "/api/admin/email-templates/hired/preview").send({ ...DEFAULT_EMAIL_TEMPLATE });
    expect(hired.body.data.text).toContain(`See it in VERA: ${env.WEB_ORIGIN}/applicant\n`);
  });
});

// ---------------------------------------------------------------- item 65: the footer

describe("GET /api/admin/email-footer", () => {
  it("no saved footer → the default text, isDefault, no editor", async () => {
    const res = await call("get", "/api/admin/email-footer");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ footer: EMAIL_FOOTER, isDefault: true, updatedAt: null, updatedByName: null });
  });

  it("a saved footer → its text, who saved it and when", async () => {
    footerRow = { footer: "Confiable Manpower Solutions Inc.", updatedBy: USER_ID };
    const res = await call("get", "/api/admin/email-footer");
    expect(res.body.data).toEqual({
      footer: "Confiable Manpower Solutions Inc.",
      isDefault: false,
      updatedAt: "2026-12-06T03:00:00.000Z",
      updatedByName: "Ana Reyes",
    });
  });
});

describe("PUT /api/admin/email-footer", () => {
  it("saves the trimmed text (creating the key), sets updated_by, and writes one exact audit row", async () => {
    const res = await call("put", "/api/admin/email-footer").send({ footer: "  Confiable Manpower Solutions Inc.\nBulacan office \n" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      footer: "Confiable Manpower Solutions Inc.\nBulacan office",
      isDefault: false,
      updatedAt: "2026-12-06T03:00:00.000Z",
      updatedByName: "Ana Reyes",
      changed: true,
    });
    expect(upserts).toEqual([
      ["email_footer", "Confiable Manpower Solutions Inc.\nBulacan office", "Item 65: footer under every applicant email; no row = the default text", USER_ID],
    ]);
    expect(audit).toEqual([
      {
        area: "email_template",
        actorId: USER_ID,
        entityId: "email_footer",
        action: "footer_updated",
        before: { footer: EMAIL_FOOTER },
        after: { footer: "Confiable Manpower Solutions Inc.\nBulacan office" },
      },
    ]);
    expect(txSqls[0]).toContain("for update"); // the row (when there is one) is locked before it is written
    expect(withTransaction.mock.calls[0][0]).toBe(USER_ID);
  });

  it("a second save: before = the saved text", async () => {
    footerRow = { footer: "Old footer", updatedBy: null };
    await call("put", "/api/admin/email-footer").send({ footer: "New footer" });
    expect(audit).toEqual([expect.objectContaining({ action: "footer_updated", before: { footer: "Old footer" }, after: { footer: "New footer" } })]);
  });

  it.each([
    ["the text in use", { footerRow: { footer: "Same footer", updatedBy: USER_ID }, footer: " Same footer " }],
    ["the default while none is saved", { footerRow: null, footer: EMAIL_FOOTER }],
  ])("no change (%s) → 200 with changed false, nothing written", async (_label, { footerRow: saved, footer }) => {
    footerRow = saved;
    const res = await call("put", "/api/admin/email-footer").send({ footer });
    expect(res.status).toBe(200);
    expect(res.body.data.changed).toBe(false);
    expect(writes()).toEqual([]);
    expect(audit).toEqual([]);
  });

  it.each([
    ["empty", "  \n ", "Enter the footer, or use Restore default."],
    ["over 500", "x".repeat(501), "Use at most 500 characters in the footer."],
    ["{client_name} (rule 4)", "Sent for {client_name}", "Emails never name the client company ({client_name})."],
    ["a placeholder", "Open {link}", "The footer is plain text: remove {link}."],
  ])("%s → 400 VALIDATION_ERROR naming it; nothing written", async (_label, footer, message) => {
    const res = await call("put", "/api/admin/email-footer").send({ footer });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details).toContainEqual({ path: "footer", message });
    expect(withTransaction).not.toHaveBeenCalled();
    expect(footerRow).toBeNull();
    expect(audit).toEqual([]);
  });

  it("a missing or non-text footer → 400", async () => {
    expect((await call("put", "/api/admin/email-footer").send({})).status).toBe(400);
    expect((await call("put", "/api/admin/email-footer").send({ footer: 5 })).status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/email-footer/reset (Restore default)", () => {
  it("deletes the saved footer (the code default applies) with one exact footer_reset audit row", async () => {
    footerRow = { footer: "Old footer", updatedBy: USER_ID };
    const res = await call("post", "/api/admin/email-footer/reset").send({});
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ footer: EMAIL_FOOTER, isDefault: true, updatedAt: null, updatedByName: null, changed: true });
    expect(footerRow).toBeNull();
    expect(writes()).toEqual(["delete from public.system_setting where setting_key = $1", expect.stringMatching(/^insert into public\.audit_log/)]);
    expect(audit).toEqual([
      { area: "email_template", actorId: USER_ID, entityId: "email_footer", action: "footer_reset", before: { footer: "Old footer" }, after: { footer: EMAIL_FOOTER } },
    ]);
    expect(txSqls[0]).toContain("for update");
  });

  it.each([
    ["no footer saved", null],
    ["the saved text is the default", { footer: EMAIL_FOOTER, updatedBy: USER_ID }],
  ])("already the default (%s) → changed false, nothing written", async (_label, saved) => {
    footerRow = saved;
    const res = await call("post", "/api/admin/email-footer/reset").send({});
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ footer: EMAIL_FOOTER, isDefault: true, changed: false });
    expect(writes()).toEqual([]);
    expect(audit).toEqual([]);
  });

  it("the email templates' Restore default still writes the default text and keeps the row (deleting it would turn the email off)", async () => {
    rows[INTERVIEW] = { subject: "Old {title}", body: "Old {message}", isActive: false, updatedBy: null };
    await call("post", `/api/admin/email-templates/${INTERVIEW}/reset`).send({});
    expect(rows[INTERVIEW]).toMatchObject({ ...DEFAULT_EMAIL_TEMPLATE, isActive: false });
    expect(writes().some((q) => q.startsWith("delete"))).toBe(false);
  });
});
