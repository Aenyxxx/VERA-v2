// Item 82 (owner, Dec 16, 2026): static checks of supabase/scripts/reset-all-for-final-test.sql (the owner runs it in the
// SQL Editor; Claude never does). SQL cannot delete Storage files, so the script refuses to run while a file is left in
// ANY private bucket. The logos bucket joins that guard: the company rows are emptied, so their logo files must go too.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const raw = readFileSync(path.join(root, "supabase/scripts/reset-all-for-final-test.sql"), "utf8");
const header = raw.slice(0, raw.indexOf("begin;"));
const body = raw.slice(raw.indexOf("begin;"));
const BUCKETS = ["resumes", "documents", "photos", "logos", "endorsements"];

/** Every bucket id the migrations create: the first value of each storage.buckets insert row. */
function migrationBuckets() {
  const dir = path.join(root, "supabase/migrations");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .flatMap((name) => {
      const sql = readFileSync(path.join(dir, name), "utf8").replace(/--.*$/gm, "");
      const insert = sql.match(/insert into storage\.buckets[\s\S]*?on conflict/i)?.[0] ?? "";
      return [...insert.matchAll(/\(\s*'([a-z]+)',\s*'\1'/g)].map(([, id]) => id);
    })
    .sort();
}

describe("reset-all-for-final-test.sql: the Storage guard (item 82: logos)", () => {
  it("the guard lists the five private buckets, logos included", () => {
    expect(body).toContain("c_buckets constant text[] := array['resumes', 'documents', 'photos', 'logos', 'endorsements'];");
  });

  it("every bucket a migration creates is in the guard (a new bucket cannot be forgotten)", () => {
    expect(migrationBuckets()).toEqual([...BUCKETS].sort());
  });

  it("the guard counts the files in those buckets and refuses BEFORE any delete, naming logos", () => {
    const guard = "select count(*) into v_count from storage.objects where bucket_id = any (c_buckets);";
    expect(body).toContain(guard);
    expect(body).toContain(
      "raise exception 'Empty the resumes, documents, photos, logos and endorsements buckets in the dashboard first (% files left). Nothing changed.', v_count;",
    );
    expect(body.indexOf(guard)).toBeLessThan(body.indexOf("delete from"));
    expect(body.indexOf(guard)).toBeLessThan(body.indexOf("execute format('delete from"));
  });

  it("the header tells the owner to empty all five buckets and expects five rows afterwards", () => {
    expect(header).toContain("empty these five buckets");
    expect(header).toContain("The script refuses to run while any file is left in these five buckets.");
    for (const bucket of BUCKETS) expect(header).toMatch(new RegExp(`--\\s+Storage -> ${bucket}\\b`));
    expect(header).toContain("--   -- buckets kept, no files left (5 rows, files = 0)");
    expect(header).toContain("--   - the storage bucket definitions (resumes, documents, endorsements, photos, logos);");
    expect(raw).not.toMatch(/four buckets|4 rows, files/);
  });

  it("company is emptied (logo_path goes with its rows); the script never deletes Storage rows or buckets itself", () => {
    expect(body).toMatch(/^\s+'company',\s*$/m);
    expect(raw).not.toMatch(/delete from storage\./i);
    expect(raw).not.toMatch(/update storage\./i);
    expect(raw).not.toMatch(/logo_path/i);
  });
});
