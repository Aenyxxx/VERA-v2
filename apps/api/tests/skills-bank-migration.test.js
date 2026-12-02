// Decision 50 Part A, migration 20261206000000_v2_skills_bank.sql (static check): the four skills bank tables, their
// case-insensitive unique indexes, cascade / restrict rules, the named vacancy FK, RLS, and no seed rows.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const sql = readFileSync(path.join(root, "supabase/migrations/20261206000000_v2_skills_bank.sql"), "utf8").replace(/--.*$/gm, "");
const s = sql.replace(/\s+/g, " ");
const table = (name) => s.match(new RegExp(`create table if not exists public\\.${name} \\((.*?)\\);`))[1];

describe("migration 20261206000000_v2_skills_bank", () => {
  it("runs in one transaction and sorts after #19 (20261205010000)", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    expect(["20261205010000", "20261206000000"].sort()[1]).toBe("20261206000000");
  });

  it("skill_category and skill: names 1–60 / 1–100, unique ignoring case; a used category cannot be deleted", () => {
    expect(table("skill_category")).toContain("name text not null check (char_length(name) between 1 and 60)");
    expect(s).toContain("create unique index if not exists skill_category_name_key on public.skill_category (lower(name));");
    const skill = table("skill");
    expect(skill).toContain("name text not null check (char_length(name) between 1 and 100)");
    expect(skill).toContain("skill_category_id uuid not null references public.skill_category (skill_category_id) on delete restrict");
    expect(skill).toContain("is_active boolean not null default true");
    expect(skill).toContain("created_by uuid references public.user_account (user_account_id) on delete set null");
    expect(s).toContain("create unique index if not exists skill_name_key on public.skill (lower(name));");
  });

  it("skill_alias: unique wording ignoring case, deleted with its skill", () => {
    const alias = table("skill_alias");
    expect(alias).toContain("skill_id uuid not null references public.skill (skill_id) on delete cascade");
    expect(alias).toContain("alias text not null check (char_length(alias) between 1 and 100)");
    expect(s).toContain("create unique index if not exists skill_alias_alias_key on public.skill_alias (lower(alias));");
  });

  it("job_vacancy_skill: ordered links; a used skill cannot be deleted (named FK the API maps to 422)", () => {
    const link = table("job_vacancy_skill");
    expect(link).toContain("job_vacancy_id uuid not null references public.job_vacancy (job_vacancy_id) on delete cascade");
    expect(link).toContain(
      "skill_id uuid not null constraint job_vacancy_skill_skill_fk references public.skill (skill_id) on delete restrict",
    );
    expect(link).toContain("sort_order smallint not null default 0 check (sort_order >= 0)");
    expect(link).toContain("primary key (job_vacancy_id, skill_id)");
    expect(s).toContain("create index if not exists job_vacancy_skill_skill_idx on public.job_vacancy_skill (skill_id);");
  });

  it("RLS on all four (no policies), updated_at triggers, and no seed rows or Part B tables", () => {
    for (const name of ["skill_category", "skill", "skill_alias", "job_vacancy_skill"]) {
      expect(s).toContain(`alter table public.${name} enable row level security;`);
    }
    expect(s).not.toMatch(/create policy/i);
    expect(s).toContain("create trigger skill_set_updated_at before update on public.skill for each row execute function public.set_updated_at();");
    expect(s).not.toMatch(/insert into/i);
    expect(s).not.toMatch(/applicant_skill|unmapped_skill_term|audit_log/);
  });
});
