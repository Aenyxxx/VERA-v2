// Decisions 57 and 64: the report table's shape, shared by Recruitment Reports and its print view. The group keys and
// the shown measures are built as the API builds them (reports.service.js groupKeys / shownMeasures).
import {
  NO_CITY_LABEL,
  NO_CLIENT_LABEL,
  NO_JOB_ROLE_LABEL,
  REPORT_COLUMN as C,
  REPORT_COLUMN_LABELS,
  REPORT_GROUP as G,
  REPORT_GROUP_LABELS,
  REPORT_MEASURE_COLUMNS,
  REPORT_SPLIT_COLUMNS,
  REPORT_TYPE_MEASURE,
} from "@vera/shared";

import { monthLabel } from "./params";

// The group fields of a row (the API's names) and the label of an empty group.
export const LABEL_FIELD = { [G.JOB_ROLE]: "jobRole", [G.CLIENT]: "client", [G.CITY]: "city", [G.MONTH]: "month" };
export const EMPTY_LABEL = { [G.JOB_ROLE]: NO_JOB_ROLE_LABEL, [G.CLIENT]: NO_CLIENT_LABEL, [G.CITY]: NO_CITY_LABEL };

export const scoreText = (value) => (value === null || value === undefined ? "—" : value.toFixed(2));

/** The group keys (the group, then each ticked split column) and the shown measures, as the API builds them. */
export function reportLayout({ type, groupBy, columns }) {
  const keys = [groupBy, ...REPORT_SPLIT_COLUMNS.filter((col) => col !== groupBy && columns.includes(col))];
  const measures = REPORT_MEASURE_COLUMNS.filter((col) => col === REPORT_TYPE_MEASURE[type] || columns.includes(col));
  return { keys, measures };
}

/** The header of a group key: the group's name for the group, the column's name for a split column. */
export const keyHeader = (key, groupBy) => (key === groupBy ? REPORT_GROUP_LABELS[key] : REPORT_COLUMN_LABELS[key]);

/** The text of a group cell, or null for an empty group (the caller shows EMPTY_LABEL); Month as "Dec 2026". */
export function keyText(row, key) {
  const value = row[LABEL_FIELD[key]];
  if (value === null || value === undefined) return null;
  return key === G.MONTH ? monthLabel(value) : value;
}

/** A measure cell: counts as is, the average with 2 decimals or —. */
export const measureText = (row, measure) => (measure === C.AVG_FINAL ? scoreText(row[measure]) : row[measure]);

/** The Total row under the table, keyed by column id (the first key column says "Total"). */
export function reportTotals({ keys, measures }, totals) {
  return { [keys[0]]: "Total", ...Object.fromEntries(measures.map((m) => [m, measureText(totals, m)])) };
}
