// Decision 57: the report in the URL. The builder writes these params on Run report; the page reads them back, so a
// reload or a shared link shows the same report. Unknown values fall back to the defaults (the page never sends a
// request the API would refuse). Dates are Philippine calendar days (YYYY-MM-DD).
import { REPORT_COLUMN, REPORT_DEFAULTS, REPORT_GROUP, REPORT_NONE, REPORT_TYPE } from "@vera/shared";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PSGC = /^\d{10}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today in the Philippines, YYYY-MM-DD. */
export function manilaToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);
}

/** A real calendar date (2026-02-30 is not). */
function isDay(text) {
  if (!DAY.test(text ?? "")) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/**
 * Decision 64: All time starts on this fixed day. VERA's first record is newer (the first migration is Oct 6, 2026), and
 * it is before Jan 1, 2026, so All time never equals This year (both would show as pressed). The API has no minimum date
 * and no maximum span (reports.schemas.js), so the real From and To are sent and shown.
 */
export const ALL_TIME_FROM = "2025-01-01";

/** Decision 40-4's Week / Month / Year, now date-range presets (Philippine time, up to today); decision 64: All time. */
export const PRESETS = [
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "year", label: "This year" },
  { key: "all", label: "All time" },
];

/**
 * { from, to } of a preset: this week = Monday → today; this month = the 1st → today; this year = Jan 1 → today;
 * all time = ALL_TIME_FROM → today.
 */
export function presetRange(key, now = new Date()) {
  const to = manilaToday(now);
  if (key === "all") return { from: ALL_TIME_FROM, to };
  if (key === "year") return { from: `${to.slice(0, 4)}-01-01`, to };
  if (key === "week") {
    const day = new Date(`${to}T00:00:00Z`);
    const sinceMonday = (day.getUTCDay() + 6) % 7; // Sunday = 6 days since Monday
    day.setUTCDate(day.getUTCDate() - sinceMonday);
    return { from: day.toISOString().slice(0, 10), to };
  }
  return { from: `${to.slice(0, 8)}01`, to };
}

/** The preset whose range equals from / to (shown as pressed), or null. */
export function activePreset({ from, to }, now = new Date()) {
  return PRESETS.find(({ key }) => {
    const range = presetRange(key, now);
    return range.from === from && range.to === to;
  })?.key ?? null;
}

/** The report from the URL, every value checked; the default report = Endorsed, this month, by job role. */
export function readReport(params, now = new Date()) {
  const pick = (key, ok) => (ok(params.get(key)) ? params.get(key) : "");
  const type = Object.values(REPORT_TYPE).includes(params.get("type")) ? params.get("type") : REPORT_DEFAULTS.type;
  const groupBy = Object.values(REPORT_GROUP).includes(params.get("groupBy")) ? params.get("groupBy") : REPORT_DEFAULTS.groupBy;
  let from = params.get("from");
  let to = params.get("to");
  if (!isDay(from) || !isDay(to) || from > to) ({ from, to } = presetRange("month", now));
  const columns = params.has("columns")
    ? [...new Set(params.get("columns").split(",").filter((c) => Object.values(REPORT_COLUMN).includes(c)))]
    : [...REPORT_DEFAULTS.columns];
  return {
    type,
    from,
    to,
    companyId: pick("companyId", (v) => UUID.test(v ?? "")),
    jobRoleId: pick("jobRoleId", (v) => v === REPORT_NONE || UUID.test(v ?? "")),
    provinceCode: pick("provinceCode", (v) => PSGC.test(v ?? "")), // the builder's city list only; never sent to the API
    cityCode: pick("cityCode", (v) => v === REPORT_NONE || PSGC.test(v ?? "")),
    groupBy,
    columns,
  };
}

/** The URL params of a report (empty filters left out; columns always written, so "none ticked" survives). */
export function reportSearchParams(report) {
  const params = new URLSearchParams();
  for (const key of ["type", "from", "to", "companyId", "jobRoleId", "provinceCode", "cityCode", "groupBy"]) {
    if (report[key]) params.set(key, report[key]);
  }
  params.set("columns", report.columns.join(","));
  return params;
}

/** The API query string: the same report without the builder-only province. */
export function reportQueryString(report) {
  const params = reportSearchParams(report);
  params.delete("provinceCode");
  return params.toString();
}

/** "2026-12" → "Dec 2026". */
export function monthLabel(month) {
  const [year, m] = month.split("-");
  return `${MONTHS[Number(m) - 1]} ${year}`;
}

/** "Dec 1 to Dec 6, 2026" (one year) or "Dec 28, 2025 to Jan 2, 2026". */
export function rangeLabel(from, to) {
  const part = (day) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${part(from)} to ${part(to)}, ${to.slice(0, 4)}`;
  return `${part(from)}, ${from.slice(0, 4)} to ${part(to)}, ${to.slice(0, 4)}`;
}
