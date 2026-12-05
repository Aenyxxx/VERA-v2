// Decision 55 remainder: the email log's SQL is only run against mocks in emailLog.test.js, which cannot catch a column
// that does not exist. This static test reads the repository's SQL, takes every alias.column it names (n = notification,
// u = user_account, p = applicant, a = application, v = job_vacancy) and checks each column is created by a migration
// (create table … or alter table … add column).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const migrationsDir = path.join(root, "supabase/migrations");
const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .map((f) => readFileSync(path.join(migrationsDir, f), "utf8").replace(/--.*$/gm, ""))
  .join("\n");
const repository = readFileSync(path.join(root, "apps/api/src/modules/email-log/email-log.repository.js"), "utf8");

const ALIASES = { n: "notification", u: "user_account", p: "applicant", a: "application", v: "job_vacancy" };

/** Columns of a table: the lines of its create table block plus every "add column" on it. */
function columnsOf(table) {
  const columns = new Set();
  const create = migrations.match(new RegExp(`create table (?:if not exists )?public\\.${table} \\(([\\s\\S]*?)\\n\\);`));
  for (const line of (create?.[1] ?? "").split("\n")) {
    const name = line.trim().match(/^([a-z_]+)\s/)?.[1];
    if (name && !["constraint", "primary", "unique", "check", "foreign"].includes(name)) columns.add(name);
  }
  const adds = new RegExp(`alter table (?:only )?public\\.${table}\\s+add column (?:if not exists )?([a-z_]+)`, "g");
  for (const [, name] of migrations.matchAll(adds)) columns.add(name);
  return columns;
}

describe("every column the email-log SQL names exists in the migrations", () => {
  const used = [...new Set([...repository.matchAll(/\b([nupav])\.([a-z_]+)\b/g)].map(([, alias, column]) => `${alias}.${column}`))];

  it("finds the columns it should (the test reads the real SQL)", () => {
    expect(used).toEqual(
      expect.arrayContaining(["n.email_status", "n.email_error", "n.email_attempts", "p.middle_name", "p.suffix", "u.email", "v.job_title"]),
    );
  });

  it.each(used)("%s", (ref) => {
    const [alias, column] = ref.split(".");
    expect(columnsOf(ALIASES[alias])).toContain(column);
  });
});
