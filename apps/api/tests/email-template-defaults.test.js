// Decision 55 remainder: the template defaults and rules in @vera/shared. "Reset to default" restores
// DEFAULT_EMAIL_TEMPLATE, which must equal what migration 20261204010000 seeded; the labels cover exactly the 27 seeded
// applicant types (= notify.js APPLICANT_EMAIL_TYPES); emailTemplateErrors is the rule the API and the editor share.
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  DEFAULT_EMAIL_TEMPLATE,
  EMAIL_FOOTER,
  EMAIL_PLACEHOLDERS,
  EMAIL_TYPE_LABELS,
  emailTemplateErrors,
} from "@vera/shared";
import { describe, expect, it } from "vitest";

import { APPLICANT_EMAIL_TYPES } from "../src/domain/notify.js";
import { EMAIL_FOOTER as MAILER_FOOTER } from "../src/lib/mailer.js";

const root = path.join(import.meta.dirname, "../../..");
const seedSql = readFileSync(path.join(root, "supabase/migrations/20261204010000_v2_foundation.sql"), "utf8");

describe("the default template = the migration's seed", () => {
  it("subject and body (the SQL E'' escapes read as newlines)", () => {
    const [, subject, body] = seedSql.match(/select key, '([^']*)', E'([^']*)'/);
    expect({ subject, body: body.replaceAll("\\n", "\n") }).toEqual(DEFAULT_EMAIL_TEMPLATE);
    expect(DEFAULT_EMAIL_TEMPLATE).toEqual({ subject: "{title}", body: "Hello {first_name},\n\n{message}\n\nSee it in VERA: {link}" });
  });

  it("the 27 seeded types = APPLICANT_EMAIL_TYPES = the labelled types", () => {
    const block = seedSql.match(/unnest\(array\[([\s\S]*?)\]\)/)[1];
    const seeded = [...block.matchAll(/'([a-z_]+)'/g)].map(([, key]) => key);
    expect(seeded).toHaveLength(27);
    expect([...seeded].sort()).toEqual([...APPLICANT_EMAIL_TYPES].sort());
    expect(Object.keys(EMAIL_TYPE_LABELS).sort()).toEqual([...APPLICANT_EMAIL_TYPES].sort());
    for (const label of Object.values(EMAIL_TYPE_LABELS)) expect(label.length).toBeGreaterThan(3);
  });

  it("the footer text is unchanged by the move to @vera/shared (the mailer re-exports the same string)", () => {
    expect(EMAIL_FOOTER).toBe("This is an automated message. Please do not reply to this email.\nConfiable Manpower Solutions Inc.");
    expect(MAILER_FOOTER).toBe(EMAIL_FOOTER);
  });

  it("the four placeholders, and the default passes every rule", () => {
    expect(EMAIL_PLACEHOLDERS).toEqual(["title", "message", "first_name", "link"]);
    expect(emailTemplateErrors(DEFAULT_EMAIL_TEMPLATE)).toEqual([]);
  });
});

describe("emailTemplateErrors (the rule the API enforces and the editor shows)", () => {
  const ok = { subject: "Update: {title}", body: "Hi {first_name},\n{message}\n{link}" };

  it("a subject and body using only the four placeholders, with {message} in the body, is fine", () => {
    expect(emailTemplateErrors(ok)).toEqual([]);
  });

  it("an unknown placeholder is named (once per name, on the field it is in)", () => {
    expect(emailTemplateErrors({ subject: "{job_title} {job_title}", body: "{message} {date}" })).toEqual([
      { path: "subject", message: "Unknown placeholder {job_title}. Use {title}, {message}, {first_name} or {link}." },
      { path: "body", message: "Unknown placeholder {date}. Use {title}, {message}, {first_name} or {link}." },
    ]);
  });

  it("{client_name} is refused anywhere (rule 4, A2)", () => {
    expect(emailTemplateErrors({ subject: "{title} at {client_name}", body: ok.body })).toEqual([
      { path: "subject", message: "Emails never name the client company ({client_name})." },
    ]);
    expect(emailTemplateErrors({ subject: ok.subject, body: `${ok.body} {client_name}` })).toEqual([
      { path: "body", message: "Emails never name the client company ({client_name})." },
    ]);
  });

  it("a body without {message} is refused (the notice would be dropped); the subject need not have it", () => {
    expect(emailTemplateErrors({ subject: "{title}", body: "Hello {first_name}, see {link}" })).toEqual([
      { path: "body", message: "The body must contain {message}, the notice itself." },
    ]);
  });

  it("lengths: subject 1–200, body 1–5000 after trimming", () => {
    expect(emailTemplateErrors({ subject: "   ", body: ok.body })).toEqual([{ path: "subject", message: "Enter the subject." }]);
    expect(emailTemplateErrors({ subject: "x".repeat(201), body: ok.body })).toEqual([
      { path: "subject", message: "Use at most 200 characters in the subject." },
    ]);
    expect(emailTemplateErrors({ subject: "x".repeat(200), body: ok.body })).toEqual([]);
    expect(emailTemplateErrors({ subject: ok.subject, body: "" })).toEqual([{ path: "body", message: "Enter the body." }]);
    expect(emailTemplateErrors({ subject: ok.subject, body: `{message}${"x".repeat(4992)}` })).toEqual([
      { path: "body", message: "Use at most 5000 characters in the body." },
    ]);
  });

  it("braces that are not a placeholder ({ a b }, {}, {1x}) are plain text", () => {
    expect(emailTemplateErrors({ subject: "{title} {}", body: "{message} { see } {1x}" })).toEqual([]);
  });
});
