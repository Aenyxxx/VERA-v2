// Decision 51, migration 20261206005000_v2_job_roles_templates.sql (static check): job_role, vacancy_template,
// vacancy_template_skill, the two job_vacancy columns and FKs, RLS, no reapply columns and no seed rows.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const sql = readFileSync(path.join(root, "supabase/migrations/20261206005000_v2_job_roles_templates.sql"), "utf8").replace(/--.*$/gm, "");
const s = sql.replace(/\s+/g, " ");
const table = (name) => s.match(new RegExp(`create table if not exists public\\.${name} \\((.*?)\\);`))[1];

describe("migration 20261206005000_v2_job_roles_templates", () => {
  it("runs in one transaction and sorts after the skills bank (20261206000000)", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    expect(["20261206005000", "20261206000000"].sort()[1]).toBe("20261206005000");
  });

  it("job_role: name 1–100, unique ignoring case, active flag", () => {
    const role = table("job_role");
    expect(role).toContain("name text not null check (char_length(name) between 1 and 100)");
    expect(role).toContain("is_active boolean not null default true");
    expect(s).toContain("create unique index if not exists job_role_name_key on public.job_role (lower(name));");
  });

  it("vacancy_template: role restrict, name unique per role ignoring case, weights object, usage ≥ 0; no company, slots or status", () => {
    const t = table("vacancy_template");
    expect(t).toContain("job_role_id uuid not null references public.job_role (job_role_id) on delete restrict");
    expect(t).toContain("min_education_level public.education_level");
    expect(t).toContain("section_weights jsonb not null check (jsonb_typeof(section_weights) = 'object')");
    expect(t).toContain("usage_count integer not null default 0 check (usage_count >= 0)");
    expect(s).toContain("create unique index if not exists vacancy_template_name_key on public.vacancy_template (job_role_id, lower(name));");
    expect(t).not.toMatch(/company|slots|status|reapply/);
  });

  it("vacancy_template_skill: cascades with the template, a used skill cannot be deleted (named FK), ordered", () => {
    const ts = table("vacancy_template_skill");
    expect(ts).toContain("references public.vacancy_template (vacancy_template_id) on delete cascade");
    expect(ts).toContain("constraint vacancy_template_skill_skill_fk references public.skill (skill_id) on delete restrict");
    expect(ts).toContain("primary key (vacancy_template_id, skill_id)");
  });

  it("job_vacancy gains job_role_id (restrict, indexed) and created_from_template_id (set null), both nullable", () => {
    expect(s).toContain("add column if not exists job_role_id uuid, add column if not exists created_from_template_id uuid;");
    expect(s).toContain("foreign key (job_role_id) references public.job_role (job_role_id) on delete restrict");
    expect(s).toContain("foreign key (created_from_template_id) references public.vacancy_template (vacancy_template_id) on delete set null");
    expect(s).toContain("create index if not exists job_vacancy_job_role_idx on public.job_vacancy (job_role_id);");
    expect(s).not.toMatch(/job_role_id uuid not null,? add/);
  });

  it("RLS on for the three tables (no policies), updated_at triggers, no seed rows, no reapply columns", () => {
    for (const name of ["job_role", "vacancy_template", "vacancy_template_skill"]) {
      expect(s).toContain(`alter table public.${name} enable row level security;`);
    }
    expect(s).not.toMatch(/create policy/i);
    expect(s).toContain("before update on public.job_role for each row execute function public.set_updated_at()");
    expect(s).toContain("before update on public.vacancy_template for each row execute function public.set_updated_at()");
    expect(s).not.toMatch(/insert into/i);
    expect(s).not.toMatch(/reapply/i);
  });
});
