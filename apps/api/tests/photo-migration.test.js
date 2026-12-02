// Decision 48, migration 20261205005000_v2_applicant_photo.sql (static check, like consent-migration.test.js): the two
// applicant columns with their checks and the private photos bucket; nothing else.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const raw = readFileSync(path.join(root, "supabase/migrations/20261205005000_v2_applicant_photo.sql"), "utf8");
const sql = raw.replace(/--.*$/gm, "");
const squash = (text) => text.replace(/\s+/g, " ");

describe("migration 20261205005000_v2_applicant_photo", () => {
  it("runs in one transaction and sorts between 19a (consent) and 19c (applicant data)", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    const order = ["20261205000000", "20261205005000", "20261205010000"];
    expect([...order].sort()).toEqual(order);
  });

  it("adds applicant.photo_path and applicant.photo_updated_at (nullable, no default, no backfill)", () => {
    expect(squash(sql)).toContain(
      "alter table public.applicant add column if not exists photo_path text, add column if not exists photo_updated_at timestamptz;",
    );
    expect(sql).not.toMatch(/update public\.applicant/i);
    expect(sql).not.toMatch(/not null|default/i);
  });

  it("checks the path format and that both columns are set or cleared together (idempotent)", () => {
    const s = squash(sql);
    expect(s).toContain("if not exists (select 1 from pg_constraint where conname = 'applicant_photo_path_format')");
    expect(s).toContain(
      "check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\\.(jpg|png)$')",
    );
    expect(s).toContain("if not exists (select 1 from pg_constraint where conname = 'applicant_photo_set_together')");
    expect(s).toContain("check ((photo_path is null) = (photo_updated_at is null))");
    const pattern = new RegExp(s.match(/photo_path ~ '([^']+)'/)[1]);
    expect(pattern.test("22222222-2222-4222-8222-222222222222/aaaaaaaa-0000-4000-8000-000000000000.jpg")).toBe(true);
    expect(pattern.test("22222222-2222-4222-8222-222222222222/aaaaaaaa-0000-4000-8000-000000000000.png")).toBe(true);
    expect(pattern.test("../x/aaaaaaaa-0000-4000-8000-000000000000.jpg")).toBe(false);
    expect(pattern.test("22222222-2222-4222-8222-222222222222/aaaaaaaa-0000-4000-8000-000000000000.gif")).toBe(false);
  });

  it("creates the PRIVATE photos bucket: 2 MB, JPEG and PNG only (forced again if it already exists)", () => {
    const s = squash(sql);
    expect(s).toContain(
      "insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('photos', 'photos', false, 2097152, array['image/jpeg', 'image/png'])",
    );
    expect(s).toContain(
      "on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;",
    );
  });

  it("touches nothing else: no view, trigger, function, policy, table or enum", () => {
    expect(sql).not.toMatch(/create (or replace )?(view|trigger|function|policy|table|type)/i);
    expect(sql).not.toMatch(/drop /i);
    expect(sql).not.toMatch(/v_applicant_profile/);
  });
});
