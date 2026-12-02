#!/usr/bin/env node
/**
 * VERA PSGC build (decision 46; A10: whole Philippines, NCR = "Metro Manila")
 *
 * Turns PSA's PSGC publication datafile (saved from Excel as "CSV UTF-8") into the JSON the API serves for the address
 * dropdowns: apps/api/data/psgc/{provinces,cities,barangays,meta}.json (committed; the raw CSV is not).
 *
 *   - Provinces: the PSGC provinces, plus "Metro Manila" (synthetic code 1300000000: every NCR city and Pateros) and the
 *     BARMM "Special Geographic Area" as one province-level entry, "Special Geographic Area (BARMM)".
 *   - Cities / municipalities: each with provinceCode. PSGC codes highly urbanized and other independent cities outside
 *     any province; they are placed under their GEOGRAPHIC province from scripts/psgc-independent-cities.json (VERA's
 *     mapping, reviewed by the owner). The build stops and lists any city it cannot place.
 *   - Barangays: grouped by city / municipality. Manila's sub-municipalities (Tondo I, Binondo, …) are not cities;
 *     their barangays go under the City of Manila, labelled with the district ("Barangay 105 (Tondo I)").
 *
 * Usage (from the repo root):
 *   node scripts/build-psgc.mjs                                   -> reads scripts/psgc-source/PSGC-3Q-2026.csv
 *   node scripts/build-psgc.mjs <file.csv> --source "PSGC 3Q 2026"
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const args = process.argv.slice(2);
const sourceIndex = args.indexOf("--source");
const SOURCE_LABEL = sourceIndex >= 0 ? args[sourceIndex + 1] : "PSA PSGC 3Q 2026 (published 30 Sep 2026)";
const csvArg = args.find((a, i) => !a.startsWith("--") && (sourceIndex < 0 || i !== sourceIndex + 1));
const CSV_FILE = path.resolve(ROOT, csvArg ?? "scripts/psgc-source/PSGC-3Q-2026.csv");
const INDEPENDENT_FILE = path.join(ROOT, "scripts/psgc-independent-cities.json");
const OUT_DIR = path.join(ROOT, "apps/api/data/psgc");

const METRO_MANILA = { code: "1300000000", name: "Metro Manila" };
const SGA_NAME = "Special Geographic Area (BARMM)";

function fail(message, list = []) {
  console.error(`\nbuild-psgc: ${message}`);
  for (const line of list) console.error(`  ${line}`);
  process.exit(1);
}

/** RFC 4180 CSV (quotes, doubled quotes, CRLF); a UTF-8 BOM is dropped. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) rows.push([...row, cell]);
  return rows;
}

const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true });
const clean = (name) => String(name ?? "").replace(/\s+/g, " ").trim();
// A name may carry a PSA footnote marker glued to its end ("City of Lucenaa/" = Lucena + note a/); names with a slash
// inside ("Bitan-o/Dalipay") keep it.
// Every change is recorded; the build expects exactly one (the 3Q 2026 file's only marker) and stops otherwise, so a
// new PSA file is checked by hand before a real name loses a character.
const FOOTNOTE = /(?<=[A-Za-z])[a-z]\/$/;
const EXPECTED_FOOTNOTE_FIXES = [["City of Lucenaa/", "City of Lucena"]];
const footnoteFixes = [];
function placeName(raw) {
  const name = clean(raw);
  if (!FOOTNOTE.test(name)) return name;
  const fixed = name.replace(FOOTNOTE, "");
  footnoteFixes.push([name, fixed]);
  return fixed;
}

// ---------------------------------------------------------------- read

if (!existsSync(CSV_FILE)) {
  fail(`no CSV at ${path.relative(ROOT, CSV_FILE)}. Save the PSGC sheet of the PSA datafile as "CSV UTF-8 (Comma delimited)" there.`);
}
const rows = parseCsv(readFileSync(CSV_FILE, "utf8"));

// The header row is found by its titles (PSA adds title lines above it).
const headerIndex = rows.findIndex((r) => r.some((c) => /psgc/i.test(c)) && r.some((c) => /geographic level/i.test(c)));
if (headerIndex < 0) fail('no header row with a "PSGC" and a "Geographic Level" column.');
const header = rows[headerIndex].map((c) => clean(c).toLowerCase());
const col = {
  code: header.findIndex((c) => /10-digit psgc|^psgc$|psgc code/.test(c)),
  name: header.findIndex((c) => c === "name"),
  level: header.findIndex((c) => c.includes("geographic level")),
};
if (Object.values(col).some((i) => i < 0)) fail(`missing columns in the header: ${rows[headerIndex].join(" | ")}`);

const units = [];
const codes = new Set();
const duplicates = [];
const levelCounts = {};
const skipped = [];
for (const r of rows.slice(headerIndex + 1)) {
  const code = clean(r[col.code]);
  if (!code) continue;
  // Only real units: footnote rows (e.g. the PSA note about Lucena City) have a sentence in the code cell.
  if (!/^[0-9]{10}$/.test(code)) {
    skipped.push(code.slice(0, 60));
    continue;
  }
  if (codes.has(code)) duplicates.push(code);
  codes.add(code);
  const level = clean(r[col.level]);
  levelCounts[level] = (levelCounts[level] ?? 0) + 1;
  units.push({ code, name: placeName(r[col.name]), level });
}
if (duplicates.length) fail("duplicate codes:", duplicates.slice(0, 20));

console.log("build-psgc: names changed by the footnote-marker rule:");
for (const [from, to] of footnoteFixes) console.log(`  "${from}" → "${to}"`);
if (JSON.stringify(footnoteFixes) !== JSON.stringify(EXPECTED_FOOTNOTE_FIXES)) {
  fail(
    `expected exactly ${EXPECTED_FOOTNOTE_FIXES.length} change(s), ${EXPECTED_FOOTNOTE_FIXES.map(([f, t]) => `"${f}" → "${t}"`).join(", ")}; ` +
      `got ${footnoteFixes.length}. Check the names above by hand and update EXPECTED_FOOTNOTE_FIXES.`,
  );
}

// ---------------------------------------------------------------- provinces

const provinces = units.filter((u) => u.level === "Prov").map(({ code, name }) => ({ code, name }));
const provinceByKey = new Map(provinces.map((p) => [p.code.slice(0, 5), p]));
provinces.push(METRO_MANILA);

const sga = units.find((u) => /special geographic area/i.test(u.name) && u.code.endsWith("00000"));
if (sga) {
  const entry = { code: sga.code, name: SGA_NAME };
  provinces.push(entry);
  provinceByKey.set(sga.code.slice(0, 5), entry);
}

// ---------------------------------------------------------------- cities / municipalities

const independent = existsSync(INDEPENDENT_FILE) ? JSON.parse(readFileSync(INDEPENDENT_FILE, "utf8")) : {};
const provinceCodes = new Set(provinces.map((p) => p.code));
const cities = [];
const unplaced = [];
for (const u of units.filter((x) => x.level === "City" || x.level === "Mun")) {
  let provinceCode = null;
  if (u.code.startsWith("13")) provinceCode = METRO_MANILA.code; // NCR (A10)
  else if (independent[u.code]) provinceCode = independent[u.code].province;
  else provinceCode = provinceByKey.get(u.code.slice(0, 5))?.code ?? null;

  if (!provinceCode) unplaced.push(`${u.code}  ${u.name}`);
  else if (!provinceCodes.has(provinceCode)) unplaced.push(`${u.code}  ${u.name}  → unknown province ${provinceCode} in the map`);
  else cities.push({ code: u.code, name: u.name, provinceCode });
}
if (unplaced.length) {
  fail(
    `${unplaced.length} cities / municipalities have no province. Add each to scripts/psgc-independent-cities.json as ` +
      `"<city code>": { "name": "<name>", "province": "<geographic province code>" }:`,
    unplaced,
  );
}

// ---------------------------------------------------------------- barangays

const ownerByPrefix = new Map(); // 7-digit prefix → { cityCode, district }
const cityCodes = new Set(cities.map((c) => c.code));
for (const c of cities) ownerByPrefix.set(c.code.slice(0, 7), { cityCode: c.code, district: null });
for (const u of units.filter((x) => x.level === "SubMun")) {
  const parent = `${u.code.slice(0, 5)}00000`; // e.g. Tondo I 1380601000 → City of Manila 1380600000
  if (!cityCodes.has(parent)) fail(`sub-municipality ${u.code} ${u.name} has no parent city ${parent}.`);
  ownerByPrefix.set(u.code.slice(0, 7), { cityCode: parent, district: u.name });
}

const barangays = {};
const orphans = [];
let barangayCount = 0;
for (const u of units.filter((x) => x.level === "Bgy")) {
  const owner = ownerByPrefix.get(u.code.slice(0, 7));
  if (!owner) {
    orphans.push(`${u.code}  ${u.name}`);
    continue;
  }
  const name = owner.district ? `${u.name} (${owner.district})` : u.name;
  (barangays[owner.cityCode] ??= []).push({ code: u.code, name });
  barangayCount++;
}
if (orphans.length) fail(`${orphans.length} barangays have no city / municipality:`, orphans.slice(0, 30));

// ---------------------------------------------------------------- write

provinces.sort(byName);
cities.sort(byName);
const barangayOut = {};
for (const cityCode of Object.keys(barangays).sort()) {
  barangayOut[cityCode] = barangays[cityCode].sort(byName).map((b) => [b.code, b.name]);
}
const missingBarangays = cities.filter((c) => !barangayOut[c.code]).map((c) => `${c.code}  ${c.name}`);

const meta = {
  source: SOURCE_LABEL,
  sourceFile: path.basename(CSV_FILE),
  builtAt: new Date().toISOString().slice(0, 10),
  rules: [
    "NCR = one province-level entry, Metro Manila (1300000000)",
    "independent cities under their geographic province (scripts/psgc-independent-cities.json)",
    `BARMM Special Geographic Area = one province-level entry, ${SGA_NAME}`,
    "Manila sub-municipality barangays under the City of Manila, labelled with the district",
  ],
  counts: { provinces: provinces.length, cities: cities.length, barangays: barangayCount },
};

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(path.join(OUT_DIR, "provinces.json"), `${JSON.stringify(provinces)}\n`);
writeFileSync(path.join(OUT_DIR, "cities.json"), `${JSON.stringify(cities)}\n`);
writeFileSync(path.join(OUT_DIR, "barangays.json"), `${JSON.stringify(barangayOut)}\n`);
writeFileSync(path.join(OUT_DIR, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

console.log(`build-psgc: ${meta.source}`);
console.log(`  levels in the file: ${JSON.stringify(levelCounts)}`);
if (skipped.length) console.log(`  skipped ${skipped.length} row(s) whose code is not 10 digits:`, skipped);
console.log(`  wrote ${provinces.length} provinces, ${cities.length} cities / municipalities, ${barangayCount} barangays`);
if (missingBarangays.length) console.log(`  note: ${missingBarangays.length} cities / municipalities have no barangay rows:`, missingBarangays);
