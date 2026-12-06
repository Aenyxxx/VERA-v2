// Static column checks (decisions 55, 57): mocked repository tests cannot catch a column that does not exist, so the
// *-columns tests read the repository's SQL and check every alias.column against the migrations. This helper reads
// the columns of a table from every migration file: its create table block plus every "add column" of every alter
// table on it (one alter table may add several columns, e.g. decision 46's province_code, city_code, …).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const repoRoot = path.join(import.meta.dirname, "../../../..");

const migrationsDir = path.join(repoRoot, "supabase/migrations");
const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(path.join(migrationsDir, f), "utf8").replace(/--.*$/gm, "")) // drop SQL comments
  .join("\n");

/**
 * Columns of a table in the migrations.
 * @param {string} table e.g. "company"
 * @returns {Set<string>}
 */
export function columnsOf(table) {
  const columns = new Set();
  const create = migrations.match(new RegExp(`create table (?:if not exists )?public\\.${table} \\(([\\s\\S]*?)\\n\\);`));
  for (const line of (create?.[1] ?? "").split("\n")) {
    const name = line.trim().match(/^([a-z_]+)\s/)?.[1];
    if (name && !["constraint", "primary", "unique", "check", "foreign"].includes(name)) columns.add(name);
  }
  const alters = new RegExp(`alter table (?:only )?public\\.${table}\\s([^;]*);`, "g");
  for (const [, body] of migrations.matchAll(alters)) {
    for (const [, name] of body.matchAll(/add column (?:if not exists )?([a-z_]+)/g)) columns.add(name);
  }
  return columns;
}

/**
 * Every distinct alias.column a source file names, for the given aliases.
 * @param {string} relativePath repository file, from the repo root
 * @param {string[]} aliases e.g. ["n", "u", "p"]
 */
export function aliasColumnsIn(relativePath, aliases) {
  return aliasColumnsInText(readFileSync(path.join(repoRoot, relativePath), "utf8"), aliases);
}

/**
 * Every distinct alias.column a SQL text names, for the given aliases (decision 58: the SQL a repository really sends,
 * with the fragments it embeds from other files).
 * @param {string} text
 * @param {string[]} aliases
 */
export function aliasColumnsInText(text, aliases) {
  const pattern = new RegExp(`\\b(${aliases.join("|")})\\.([a-z_]+)\\b`, "g");
  return [...new Set([...text.matchAll(pattern)].map(([, alias, column]) => `${alias}.${column}`))];
}
