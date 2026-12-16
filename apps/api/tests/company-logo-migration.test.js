// Item 82 (adviser revision 8 of 9; owner yes Dec 16, 2026): static checks of 20261206017000_v2_company_logo.sql, like
// photo-migration.test.js. It must hold exactly the approved list: company.logo_path (text, nullable, no default, no
// backfill) with its path check, and the PRIVATE logos bucket (1 MB; PNG, JPEG, WebP); nothing else.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const dir = path.join(import.meta.dirname, "../../../supabase/migrations");
const FILE = "20261206017000_v2_company_logo.sql";
const raw = readFileSync(path.join(dir, FILE), "utf8");
const sql = raw.replace(/--.*$/gm, "");
const squash = (text) => text.replace(/\s+/g, " ");

const COMPANY_ID = "55555555-5555-4555-8555-555555555555";
const FILE_ID = "aaaaaaaa-0000-4000-8000-000000000000";

describe("migration 20261206017000_v2_company_logo", () => {
  it("runs in one transaction, sorts after every other migration, and records the owner's yes", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    const files = readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
    expect(files.at(-1)).toBe(FILE);
    expect(files.at(-2)).toBe("20261206016000_v2_client_accounts.sql");
    expect(raw).toContain("approved by the owner on Dec 16, 2026");
  });

  it("adds company.logo_path only (text, nullable, no default, no backfill)", () => {
    expect(squash(sql)).toContain("alter table public.company add column if not exists logo_path text;");
    expect(sql.match(/add column/gi)).toHaveLength(1);
    expect(sql).not.toMatch(/logo_updated_at/);
    expect(sql).not.toMatch(/update public\.company/i);
    expect(sql).not.toMatch(/not null|default/i);
  });

  it("checks the path format <company_id>/<uuid>.png|jpg|webp (idempotent)", () => {
    const s = squash(sql);
    expect(s).toContain("if not exists (select 1 from pg_constraint where conname = 'company_logo_path_format')");
    expect(s).toContain(
      "check (logo_path is null or logo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\\.(png|jpg|webp)$')",
    );
    const pattern = new RegExp(s.match(/logo_path ~ '([^']+)'/)[1]);
    for (const ext of ["png", "jpg", "webp"]) expect(pattern.test(`${COMPANY_ID}/${FILE_ID}.${ext}`)).toBe(true);
    for (const ext of ["svg", "gif", "jpeg", "html", "PNG"]) expect(pattern.test(`${COMPANY_ID}/${FILE_ID}.${ext}`)).toBe(false);
    expect(pattern.test(`../x/${FILE_ID}.png`)).toBe(false);
    expect(pattern.test(`logos/${COMPANY_ID}/${FILE_ID}.png`)).toBe(false);
    expect(pattern.test(`${COMPANY_ID}/${FILE_ID}.png.svg`)).toBe(false);
  });

  it("creates the PRIVATE logos bucket: 1 MB, PNG, JPEG and WebP only (forced again if it already exists)", () => {
    const s = squash(sql);
    expect(s).toContain(
      "insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('logos', 'logos', false, 1048576, array['image/png', 'image/jpeg', 'image/webp'])",
    );
    expect(s).toContain(
      "on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;",
    );
    expect(sql).not.toMatch(/image\/svg/i);
    expect(sql).not.toMatch(/'photos'/);
  });

  it("touches nothing else: no view, trigger, function, policy, table, enum, drop or other table", () => {
    expect(sql).not.toMatch(/create (or replace )?(view|trigger|function|policy|table|type)/i);
    expect(sql).not.toMatch(/drop /i);
    expect(sql).not.toMatch(/alter table public\.(?!company\b)/i);
    expect(sql).not.toMatch(/grant |row level security/i);
  });
});
