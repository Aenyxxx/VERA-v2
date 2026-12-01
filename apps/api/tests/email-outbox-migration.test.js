// Decision 55 core, migration #18 (static check, like competency-rubric.test.js): the email_template table, its
// checks and RLS, notification.email_attempts, and a seed that equals APPLICANT_EMAIL_TYPES exactly.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { APPLICANT_EMAIL_TYPES } from "../src/domain/notify.js";

const root = path.join(import.meta.dirname, "../../..");
const sql = readFileSync(path.join(root, "supabase/migrations/20261204010000_v2_foundation.sql"), "utf8").replace(/--.*$/gm, "");
const squash = (text) => text.replace(/\s+/g, " ");

describe("migration #18 v2_foundation", () => {
  it("runs in one transaction", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
  });

  it("creates email_template with the approved columns, checks and FK action", () => {
    const table = squash(sql.match(/create table if not exists public\.email_template \(([\s\S]*?)\n\);/)[1]);
    expect(table).toContain("template_key text primary key");
    expect(table).toContain("subject text not null check (char_length(subject) between 1 and 200)");
    expect(table).toContain("body text not null check (char_length(body) between 1 and 5000)");
    expect(table).toContain("is_active boolean not null default true");
    expect(table).toContain("updated_by uuid references public.user_account (user_account_id) on delete set null");
    expect(table).toContain("updated_at timestamptz not null default now()");
    expect(table).toContain(
      "constraint email_template_no_client_name check (position('{client_name}' in subject) = 0 and position('{client_name}' in body) = 0)",
    );
  });

  it("turns RLS on (no policies: only the API reads it, rule 6) and keeps updated_at current", () => {
    expect(sql).toMatch(/alter table public\.email_template enable row level security;/);
    expect(sql).not.toMatch(/create policy/i);
    expect(squash(sql)).toContain(
      "create trigger email_template_set_updated_at before update on public.email_template for each row execute function public.set_updated_at();",
    );
  });

  it("adds notification.email_attempts smallint not null default 0 with a 0–10 check", () => {
    expect(squash(sql)).toContain("alter table public.notification add column if not exists email_attempts smallint not null default 0;");
    expect(squash(sql)).toContain("add constraint notification_email_attempts_range check (email_attempts between 0 and 10);");
  });

  it("seeds exactly the applicant types: subject {title}, the greeting + {message} + link body, never a staff type", () => {
    const seed = sql.match(/insert into public\.email_template[\s\S]*?on conflict \(template_key\) do nothing;/)[0];
    const keys = [...seed.matchAll(/'([a-z_]+)'/g)].map(([, key]) => key);
    expect([...keys].sort()).toEqual([...APPLICANT_EMAIL_TYPES].sort());
    expect(keys.filter((key) => key.startsWith("hr_"))).toEqual([]);
    expect(seed).toContain("select key, '{title}', E'Hello {first_name},\\n\\n{message}\\n\\nSee it in VERA: {link}'");
    expect(seed).not.toContain("{client_name}");
  });

  it("changes nothing else: no enum, bucket, setting or other table", () => {
    expect(sql).not.toMatch(/create type|alter type|storage\.buckets|system_setting|audit_log/i);
    expect([...sql.matchAll(/create table/gi)]).toHaveLength(1);
  });
});
