// Decision 47, migration 20261206007000_v2_vacancy_cities.sql (static check): job_vacancy_city with PSGC code checks,
// cascade with the vacancy, the city_code index, RLS, no backfill.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const sql = readFileSync(path.join(root, "supabase/migrations/20261206007000_v2_vacancy_cities.sql"), "utf8").replace(/--.*$/gm, "");
const s = sql.replace(/\s+/g, " ");
const table = s.match(/create table if not exists public\.job_vacancy_city \((.*?)\);/)[1];

describe("migration 20261206007000_v2_vacancy_cities", () => {
  it("runs in one transaction and sorts after job roles / templates (20261206005000)", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    expect(["20261206007000", "20261206005000"].sort()[1]).toBe("20261206007000");
  });

  it("job_vacancy_city: deleted with its vacancy, 10-digit PSGC codes, names, one row per city", () => {
    expect(table).toContain("job_vacancy_id uuid not null references public.job_vacancy (job_vacancy_id) on delete cascade");
    expect(table).toContain("city_code text not null check (city_code ~ '^[0-9]{10}$')");
    expect(table).toContain("province_code text not null check (province_code ~ '^[0-9]{10}$')");
    expect(table).toContain("city_name text not null check (char_length(city_name) between 1 and 200)");
    expect(table).toContain("province_name text not null check (char_length(province_name) between 1 and 200)");
    expect(table).toContain("primary key (job_vacancy_id, city_code)");
  });

  it("indexes city_code, turns RLS on (no policies), and writes no rows", () => {
    expect(s).toContain("create index if not exists job_vacancy_city_city_code_idx on public.job_vacancy_city (city_code);");
    expect(s).toContain("alter table public.job_vacancy_city enable row level security;");
    expect(s).not.toMatch(/create policy|insert into|update public/i);
  });
});
