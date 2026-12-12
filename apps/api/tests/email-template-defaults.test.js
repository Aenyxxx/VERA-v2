// Decision 55 remainder: the template defaults and rules in @vera/shared. "Restore default" writes
// DEFAULT_EMAIL_TEMPLATE, which must equal what migration 20261204010000 seeded; the labels cover exactly the 27 seeded
// applicant types (= notify.js APPLICANT_EMAIL_TYPES); emailTemplateErrors is the rule the API and the editor share.
// Item 65: the footer rule (emailFooterErrors), the footer in use (emailFooterText), and the proof that its
// system_setting key needs no migration.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  DEFAULT_EMAIL_TEMPLATE,
  EMAIL_FOOTER,
  EMAIL_FOOTER_MAX,
  EMAIL_PLACEHOLDERS,
  EMAIL_TYPE_LABELS,
  emailFooterErrors,
  emailFooterText,
  emailTemplateErrors,
} from "@vera/shared";
import { describe, expect, it } from "vitest";

import { APPLICANT_EMAIL_TYPES } from "../src/domain/notify.js";
import { EMAIL_FOOTER_SETTING, EMAIL_FOOTER as MAILER_FOOTER } from "../src/lib/mailer.js";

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

// ---------------------------------------------------------------- item 65: the editable footer

describe("emailFooterErrors (the footer rule the API enforces and the editor shows)", () => {
  it("plain multi-line text is fine, and so is the default", () => {
    expect(emailFooterErrors("Confiable Manpower Solutions Inc.\nBulacan office · Mon–Sat")).toEqual([]);
    expect(emailFooterErrors(EMAIL_FOOTER)).toEqual([]);
  });

  it("lengths: 1–500 after trimming", () => {
    expect(emailFooterErrors("  \n ")).toEqual([{ path: "footer", message: "Enter the footer, or use Restore default." }]);
    expect(emailFooterErrors(undefined)).toEqual([{ path: "footer", message: "Enter the footer, or use Restore default." }]);
    expect(emailFooterErrors("x".repeat(501))).toEqual([{ path: "footer", message: "Use at most 500 characters in the footer." }]);
    expect(emailFooterErrors(` ${"x".repeat(500)} `)).toEqual([]);
    expect(EMAIL_FOOTER_MAX).toBe(500);
  });

  it("{client_name} is refused (rule 4), with the templates' own message", () => {
    expect(emailFooterErrors("Sent for {client_name}")).toEqual([
      { path: "footer", message: "Emails never name the client company ({client_name})." },
    ]);
  });

  it("no placeholders at all: {link}, {first_name} or any {word} is named once", () => {
    expect(emailFooterErrors("Open {link} or {link}, {first_name}")).toEqual([
      { path: "footer", message: "The footer is plain text: remove {link}." },
      { path: "footer", message: "The footer is plain text: remove {first_name}." },
    ]);
  });

  it("braces that are not a placeholder ({ a b }, {}, {1x}) are plain text", () => {
    expect(emailFooterErrors("Office hours { 8–5 } {} {1x}")).toEqual([]);
  });
});

describe("emailFooterText (the footer in use)", () => {
  it("the saved text, trimmed", () => {
    expect(emailFooterText("  Confiable Manpower\nBulacan \n")).toBe("Confiable Manpower\nBulacan");
  });

  it.each([null, undefined, "", "   ", 7, { text: "x" }])("%j → the default EMAIL_FOOTER", (stored) => {
    expect(emailFooterText(stored)).toBe(EMAIL_FOOTER);
  });
});

describe("the footer key needs no migration (item 65)", () => {
  const migrationsDir = path.join(root, "supabase/migrations");
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql"));
  const sql = Object.fromEntries(files.map((f) => [f, readFileSync(path.join(migrationsDir, f), "utf8")]));

  it("system_setting has a free text key and a jsonb value, with no check constraint", () => {
    const table = sql["20261006000000_initial_schema.sql"].match(/create table public\.system_setting \(([\s\S]*?)\n\);/)[1];
    expect(table).toMatch(/setting_key\s+text primary key/);
    expect(table).toMatch(/setting_value\s+jsonb not null/);
    expect(table).not.toMatch(/check|references public\.system_setting/i);
  });

  it("no migration alters system_setting (only RLS on) or puts a trigger on it", () => {
    for (const [file, text] of Object.entries(sql)) {
      const alters = [...text.matchAll(/alter table (?:public\.)?system_setting\s+([^;]*);/gi)].map(([, rest]) => rest.trim());
      for (const rest of alters) expect(`${file}: ${rest}`).toBe(`${file}: enable row level security`);
      expect(text).not.toMatch(/on (?:public\.)?system_setting\b(?!\s*\()/i);
    }
  });

  it("the key is email_footer (emailWorker.test.js checks the worker's SQL reads this key)", () => {
    expect(EMAIL_FOOTER_SETTING).toBe("email_footer");
  });
});
