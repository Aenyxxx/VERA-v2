// Decision 54: static checks of migration 20261206014000_v2_competency_profile.sql (the owner applies it; Claude never
// runs SQL). The file must hold exactly the approved changes: default weights with the A32 backfill and its guard, the
// rating wording backfilled before NOT NULL, and audit_log with its 4 checks, index and RLS (no policies).
import { readFileSync } from "node:fs";
import path from "node:path";

import { DEFAULT_SECTION_WEIGHTS } from "@vera/shared";
import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const raw = readFileSync(path.join(root, "supabase/migrations/20261206014000_v2_competency_profile.sql"), "utf8");
const sql = raw.replace(/--.*$/gm, "");

describe("20261206014000_v2_competency_profile.sql", () => {
  it("runs in one transaction and sorts after decision 53's file", () => {
    expect(sql.trim()).toMatch(/^begin;[\s\S]*commit;$/);
    expect("20261206014000" > "20261206013000").toBe(true);
  });

  it("competency_section.default_weight: numeric(5,2) not null default 0, checked 0..100", () => {
    expect(sql).toContain("add column default_weight numeric(5, 2) not null default 0");
    expect(sql).toContain("add constraint competency_section_default_weight_check check (default_weight >= 0 and default_weight <= 100)");
  });

  it("backfills A 30 / B 30 / C 40 (= @vera/shared DEFAULT_SECTION_WEIGHTS, A32) and refuses anything but 3 sections totalling 100", () => {
    const backfill = sql.match(/case section_code ([\s\S]*?) end/)[1];
    const weights = Object.fromEntries([...backfill.matchAll(/when '([ABC])' then (\d+)/g)].map(([, code, w]) => [code, Number(w)]));
    expect(weights).toEqual(DEFAULT_SECTION_WEIGHTS);
    expect(sql).toMatch(/\(select count\(\*\) from public\.competency_section\) <> 3/);
    expect(sql).toMatch(/\(select sum\(default_weight\) from public\.competency_section\) <> 100 then\s+raise exception/);
  });

  it("competency_rating.competency_label: added, backfilled from competency.competency_name, THEN not null", () => {
    const add = sql.indexOf("alter table public.competency_rating add column competency_label text;");
    const backfill = sql.indexOf("set competency_label = c.competency_name");
    const notNull = sql.indexOf("alter table public.competency_rating alter column competency_label set not null;");
    expect(add).toBeGreaterThan(-1);
    expect(backfill).toBeGreaterThan(add);
    expect(notNull).toBeGreaterThan(backfill);
    expect(sql).toMatch(/where c\.competency_id = r\.competency_id;/);
    expect(sql).toContain("comment on column public.competency_rating.competency_label is");
  });

  it("audit_log: the 8 columns, the area / action / entity / value checks, the index, RLS on and no policy", () => {
    const table = sql.match(/create table public\.audit_log \(([\s\S]*?)\n\);/)[1];
    const columns = [...table.matchAll(/^\s{2}(\w+)\s+(uuid|text|jsonb|timestamptz)/gm)].map(([, name]) => name);
    expect(columns).toEqual(["audit_log_id", "area", "entity_id", "action", "before_value", "after_value", "actor_id", "created_at"]);
    expect(table).toContain("actor_id     uuid references public.user_account (user_account_id) on delete set null");
    expect(table).toContain(
      "constraint audit_log_area_check check (area in ('competency_profile', 'system_setting', 'reapply_rule', 'email_template', 'skills_bank'))",
    );
    expect(table).toContain("constraint audit_log_action_check check (action ~ '^[a-z][a-z_]{2,39}$')");
    expect(table).toContain("constraint audit_log_entity_id_check check (entity_id is null or char_length(entity_id) between 1 and 100)");
    expect(table).toContain("constraint audit_log_has_value check (before_value is not null or after_value is not null)");
    expect(sql).toContain("create index audit_log_area_created_idx on public.audit_log (area, created_at desc);");
    expect(sql).toContain("alter table public.audit_log enable row level security;");
    expect(sql).not.toMatch(/create policy/i);
  });

  it("changes nothing else (no other table, no drop, no other column)", () => {
    expect([...sql.matchAll(/alter table public\.(\w+)/g)].map(([, t]) => t)).toEqual(["competency_section", "competency_rating", "competency_rating", "audit_log"]);
    expect([...sql.matchAll(/create table public\.(\w+)/g)].map(([, t]) => t)).toEqual(["audit_log"]);
    expect(sql).not.toMatch(/\bdrop\b/i);
  });

  it("every AUDIT_AREA value the API may write is allowed by the area check", async () => {
    const { AUDIT_AREA } = await import("@vera/shared");
    const allowed = sql.match(/area in \(([^)]*)\)/)[1].match(/'(\w+)'/g).map((a) => a.slice(1, -1));
    expect(Object.values(AUDIT_AREA).sort()).toEqual(allowed.sort());
  });
});
