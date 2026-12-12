// Decision 57 (panel p12; A15, A24, A34): Recruitment Reports. Runs the four report queries with the same filters and
// group, merges them by group, and computes the totals, the tiles and the chart. Read-only: nothing is stored (no
// saved reports, A24). The CSV export has the same numbers as the screen (lib/csv.js: BOM, quoting, formula guard).
// Decision 64: the Deployed list (names) and its own CSV; the report and its CSV above never contain applicant data.
import {
  dayLabel,
  DEPLOYED_LIST_LABELS,
  NO_CITY_LABEL,
  NO_CLIENT_LABEL,
  NO_JOB_ROLE_LABEL,
  REPORT_COLUMN as C,
  REPORT_COLUMN_LABELS,
  REPORT_GROUP as G,
  REPORT_GROUP_LABELS,
  REPORT_MEASURE_COLUMNS,
  REPORT_SPLIT_COLUMNS,
  REPORT_TYPE as T,
  REPORT_TYPE_MEASURE,
} from "@vera/shared";

import { toCsv } from "../../lib/csv.js";

import { countReport, listDeployed } from "./reports.repository.js";

// The id field of each group key (rows are merged on these) and the label field shown for it.
const KEY_ID = { [G.JOB_ROLE]: "jobRoleId", [G.CLIENT]: "companyId", [G.CITY]: "cityCode", [G.MONTH]: "month" };
const KEY_LABEL = { [G.JOB_ROLE]: "jobRole", [G.CLIENT]: "client", [G.CITY]: "city", [G.MONTH]: "month" };
const EMPTY_LABEL = { [G.JOB_ROLE]: NO_JOB_ROLE_LABEL, [G.CLIENT]: NO_CLIENT_LABEL, [G.CITY]: NO_CITY_LABEL };
const COUNTS = [C.ENDORSED, C.PROSPECT_POOL, C.HIRED, C.APPLICATIONS];

/** The group keys: the group first, then each ticked split column (Job role, Client) that is not the group. */
export function groupKeys({ groupBy, columns }) {
  return [groupBy, ...REPORT_SPLIT_COLUMNS.filter((col) => col !== groupBy && columns.includes(col))];
}

/** The measures shown: the type's own measure always, then the ticked ones, in display order. */
export function shownMeasures({ type, columns }) {
  return REPORT_MEASURE_COLUMNS.filter((col) => col === REPORT_TYPE_MEASURE[type] || columns.includes(col));
}

/** Average of the scored items in exact hundredths, rounded once half-up (A22: 2 dp); null when none has a score. */
export function averageFinal(cents, scored) {
  return scored > 0 ? Math.round(cents / scored) / 100 : null;
}

/** Deployed as a whole percent of endorsed, half-up (integer arithmetic); may exceed 100; null when none endorsed. */
export function percentOfEndorsed(hired, endorsed) {
  return endorsed > 0 ? Math.round((hired * 100) / endorsed) : null;
}

/** Merges the four result sets into one row per group (every measure, 0 when a set has no row for it). */
function mergeRows(keys, sets) {
  const rows = new Map();
  for (const [measure, set] of Object.entries(sets)) {
    for (const r of set) {
      const id = JSON.stringify(keys.map((key) => r[KEY_ID[key]] ?? null));
      if (!rows.has(id)) {
        const row = { endorsed: 0, prospectPool: 0, hired: 0, applications: 0, scored: 0, finalCents: 0 };
        for (const key of keys) {
          row[KEY_ID[key]] = r[KEY_ID[key]] ?? null;
          row[KEY_LABEL[key]] = r[KEY_LABEL[key]] ?? null;
        }
        rows.set(id, row);
      }
      const row = rows.get(id);
      row[measure] += r.count;
      if (measure === C.ENDORSED) {
        row.scored += r.scored;
        row.finalCents += Number(r.finalCents);
      }
    }
  }
  return [...rows.values()];
}

/** Compares two rows on one key's label; an empty group ("No job role" …) sorts last. */
function compareLabel(a, b, key) {
  const x = a[KEY_LABEL[key]];
  const y = b[KEY_LABEL[key]];
  if (x === y) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return x.localeCompare(y);
}

/** Rows ordered: Month by date; otherwise by the type's measure (highest first), then by the labels. */
function sortRows(rows, keys, measure) {
  const byLabels = (a, b) => {
    for (const key of keys) {
      const diff = compareLabel(a, b, key);
      if (diff !== 0) return diff;
    }
    return 0;
  };
  if (keys[0] === G.MONTH) return rows.sort(byLabels);
  return rows.sort((a, b) => b[measure] - a[measure] || byLabels(a, b));
}

/** The public row: the group fields, every count, and the average (no cents). */
function present(row, keys) {
  const out = {};
  for (const key of keys) {
    out[KEY_ID[key]] = row[KEY_ID[key]];
    out[KEY_LABEL[key]] = row[KEY_LABEL[key]];
  }
  for (const measure of COUNTS) out[measure] = row[measure];
  out.avgFinal = averageFinal(row.finalCents, row.scored);
  return out;
}

/** GET /api/admin/reports → { tiles, chart, rows, totals } */
export async function runReport(query) {
  const keys = groupKeys(query);
  const shown = shownMeasures(query);
  const roleOnly = [G.JOB_ROLE];
  const [endorsed, prospectPool, hired, applications, chartEndorsed, chartPool] = await Promise.all([
    countReport(T.ENDORSED, query, keys),
    countReport(T.PROSPECT_POOL, query, keys),
    countReport(T.HIRES, query, keys),
    countReport(T.APPLICATIONS, query, keys),
    countReport(T.ENDORSED, query, roleOnly),
    countReport(T.PROSPECT_POOL, query, roleOnly),
  ]);

  const merged = mergeRows(keys, { endorsed, prospectPool, hired, applications });

  // Totals over EVERY group (each record is in exactly one), so they equal the tiles; the average from the sums.
  const sum = (field) => merged.reduce((total, row) => total + row[field], 0);
  const totals = {
    endorsed: sum(C.ENDORSED),
    prospectPool: sum(C.PROSPECT_POOL),
    hired: sum(C.HIRED),
    applications: sum(C.APPLICATIONS),
    avgFinal: averageFinal(sum("finalCents"), sum("scored")),
  };

  // A row is listed when a shown measure has something (Avg final counts as shown endorsed items).
  const counted = shown.map((measure) => (measure === C.AVG_FINAL ? C.ENDORSED : measure));
  const listed = merged.filter((row) => counted.some((measure) => row[measure] > 0));
  const rows = sortRows(listed, keys, REPORT_TYPE_MEASURE[query.type]).map((row) => present(row, keys));

  const chart = mergeRows(roleOnly, { endorsed: chartEndorsed, prospectPool: chartPool })
    .sort((a, b) => b.endorsed + b.prospectPool - (a.endorsed + a.prospectPool) || compareLabel(a, b, G.JOB_ROLE))
    .map(({ jobRoleId, jobRole, endorsed: e, prospectPool: p }) => ({ jobRoleId, jobRole, endorsed: e, prospectPool: p }));

  const tiles = {
    endorsed: totals.endorsed,
    prospectPool: totals.prospectPool,
    hired: totals.hired,
    hiredPercent: percentOfEndorsed(totals.hired, totals.endorsed),
    avgFinal: totals.avgFinal,
  };
  return { tiles, chart, rows, totals };
}

/** The text of one group cell: the label, or the empty group's name; Month as YYYY-MM. */
function keyText(row, key) {
  return row[KEY_LABEL[key]] ?? EMPTY_LABEL[key] ?? "";
}

/** A measure cell: counts as numbers, the average with 2 decimals (empty when none). */
function measureText(value, measure) {
  if (measure !== C.AVG_FINAL) return value;
  return value === null ? "" : value.toFixed(2);
}

/** GET /api/admin/reports/export.csv → { fileName, csv }: the table on the screen, then a Total row. */
export async function exportReport(query) {
  const { rows, totals } = await runReport(query);
  const keys = groupKeys(query);
  const shown = shownMeasures(query);
  const header = [
    ...keys.map((key) => (key === query.groupBy ? REPORT_GROUP_LABELS[key] : REPORT_COLUMN_LABELS[key])),
    ...shown.map((measure) => REPORT_COLUMN_LABELS[measure]),
  ];
  const body = rows.map((row) => [...keys.map((key) => keyText(row, key)), ...shown.map((m) => measureText(row[m], m))]);
  const total = ["Total", ...keys.slice(1).map(() => ""), ...shown.map((m) => measureText(totals[m], m))];
  return {
    fileName: `vera-report-${query.type}-${query.from}-to-${query.to}.csv`,
    csv: toCsv(header, [...body, total]),
  };
}

/**
 * GET /api/admin/reports/deployed → { rows, total } (decision 64): every deployed applicant of the report's range and
 * filters (type, group and columns do not apply), so total = the Deployed tile for the same filters. No cap.
 */
export async function deployedList(query) {
  const rows = await listDeployed(query);
  return { rows, total: rows.length };
}

/** GET /api/admin/reports/deployed.csv → { fileName, csv }: every row of the list, the day as "Dec 5, 2026". */
export async function exportDeployed(query) {
  const rows = await listDeployed(query);
  const fields = Object.keys(DEPLOYED_LIST_LABELS);
  return {
    fileName: `vera-deployed-applicants-${query.from}-to-${query.to}.csv`,
    csv: toCsv(
      fields.map((field) => DEPLOYED_LIST_LABELS[field]),
      rows.map((row) => fields.map((field) => (field === "deployedOn" ? dayLabel(row.deployedOn) : row[field]))),
    ),
  };
}
