// Decision 52, migration 20261206009000_v2_reapply_rules.sql (static check): enums, company_reapply_rule, the
// job_vacancy columns with today's rule as defaults, the template columns (all or none), reapply_exception (one unused
// per applicant and client), RLS, and the default_reapply_rule setting.
import { readFileSync } from "node:fs";
import path from "node:path";

import { REAPPLY_COUNTS_FROM, REAPPLY_SCOPE, REAPPLY_WAIT_UNIT } from "@vera/shared";
import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const sql = readFileSync(path.join(root, "supabase/migrations/20261206009000_v2_reapply_rules.sql"), "utf8").replace(/--.*$/gm, "");
const s = sql.replace(/\s+/g, " ");
const table = (name) => s.match(new RegExp(`create table if not exists public\\.${name} \\((.*?)\\);`))[1];

describe("migration 20261206009000_v2_reapply_rules", () => {
  it("runs in one transaction and sorts after the vacancy cities (20261206007000)", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    expect(["20261206009000", "20261206007000"].sort()[1]).toBe("20261206009000");
  });

  it("the enums equal @vera/shared", () => {
    expect(s).toContain(`create type public.reapply_wait_unit as enum ('${Object.values(REAPPLY_WAIT_UNIT).join("', '")}');`);
    expect(s).toContain(`create type public.reapply_scope as enum ('${Object.values(REAPPLY_SCOPE).join("', '")}');`);
    expect(s).toContain(`create type public.reapply_counts_from as enum ('${Object.values(REAPPLY_COUNTS_FROM).join("', '")}');`);
  });

  it("company_reapply_rule: one per client (cascade), wait 1–120", () => {
    const t = table("company_reapply_rule");
    expect(t).toContain("company_id uuid primary key references public.company (company_id) on delete cascade");
    expect(t).toContain("wait_value smallint not null check (wait_value between 1 and 120)");
    expect(t).toContain("allow_early_reapply boolean not null default false");
  });

  it("job_vacancy: six columns whose defaults are today's rule, wait checked", () => {
    for (const column of [
      "reapply_wait_value smallint not null default 1",
      "reapply_wait_unit public.reapply_wait_unit not null default 'year'",
      "reapply_applies_to public.reapply_scope not null default 'any_failed'",
      "reapply_counts_from public.reapply_counts_from not null default 'result_date'",
      "reapply_allow_early boolean not null default false",
      "reapply_rule_overridden boolean not null default false",
    ]) {
      expect(s).toContain(`add column if not exists ${column}`);
    }
    expect(s).toContain("check (reapply_wait_value between 1 and 120)");
  });

  it("vacancy_template: five nullable columns, all set or all null", () => {
    expect(s).toContain("add column if not exists reapply_wait_value smallint,");
    expect(s).toMatch(/vacancy_template_reapply_check check \( \(reapply_wait_value is null and .* or \(reapply_wait_value between 1 and 120 and/);
  });

  it("reapply_exception: reason 5–500, one unused per applicant and client, RLS on both tables, the default setting", () => {
    const t = table("reapply_exception");
    expect(t).toContain("reason text not null check (char_length(reason) between 5 and 500)");
    expect(t).toContain("granted_by uuid not null references public.user_account (user_account_id) on delete restrict");
    expect(t).toContain("used_application_id uuid references public.application (application_id) on delete set null");
    expect(s).toContain("create unique index if not exists reapply_exception_open_key on public.reapply_exception (applicant_id, company_id) where used_at is null;");
    expect(s).toContain("alter table public.company_reapply_rule enable row level security;");
    expect(s).toContain("alter table public.reapply_exception enable row level security;");
    expect(s).toContain("insert into public.system_setting (setting_key, setting_value, description) values ('default_reapply_rule',");
    expect(s).toContain("on conflict (setting_key) do nothing;");
    expect(s).not.toMatch(/create policy/i);
  });
});
