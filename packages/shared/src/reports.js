// Recruitment Reports (decision 57, panel p12; A15, A24, A34): the report types, groups and columns. ONE list, used by
// the API (the zod whitelist, the SQL map keys, the CSV header) and the web (the builder and the table).
// Cut line A24: no saved reports, no PDF export. Decision 64 (Deployed report only): a list of the deployed applicants
// (name, job title, client, deployed date) on screen, in its own CSV and in the print view (browser Save as PDF).

/** What a report counts (one whitelisted SQL each, apps/api/src/modules/reports/reports.repository.js). */
export const REPORT_TYPE = Object.freeze({
  ENDORSED: "endorsed", // endorsement items whose batch was sent in the range
  PROSPECT_POOL: "prospect_pool", // free, available pool entries of active, opted-in accounts, now (A8, A15)
  HIRES: "hires", // applications that became hired (Deployed) in the range
  APPLICATIONS: "applications", // applications made in the range (A34)
});

export const REPORT_TYPE_LABELS = Object.freeze({
  [REPORT_TYPE.ENDORSED]: "Endorsed applicants",
  [REPORT_TYPE.PROSPECT_POOL]: "Prospect pool",
  [REPORT_TYPE.HIRES]: "Deployed", // decision 37C: hired is shown as Deployed
  [REPORT_TYPE.APPLICATIONS]: "Applications",
});

/** Group by: each record falls into exactly one group, so the rows add up to the totals. */
export const REPORT_GROUP = Object.freeze({
  JOB_ROLE: "jobRole", // the vacancy's job role (decision 51)
  CLIENT: "client", // the vacancy's client company (staff only, rule 4)
  CITY: "city", // the applicant's city on the profile (decision 46)
  MONTH: "month", // the month of the event, Philippine time
});

export const REPORT_GROUP_LABELS = Object.freeze({
  [REPORT_GROUP.JOB_ROLE]: "Job role",
  [REPORT_GROUP.CLIENT]: "Client",
  [REPORT_GROUP.CITY]: "City / Municipality",
  [REPORT_GROUP.MONTH]: "Month",
});

/** Table / CSV columns, in display order. Job role and Client split the rows when they are not the group. */
export const REPORT_COLUMN = Object.freeze({
  JOB_ROLE: "jobRole",
  CLIENT: "client",
  ENDORSED: "endorsed",
  PROSPECT_POOL: "prospectPool",
  HIRED: "hired",
  AVG_FINAL: "avgFinal",
  APPLICATIONS: "applications",
});

export const REPORT_COLUMN_LABELS = Object.freeze({
  [REPORT_COLUMN.JOB_ROLE]: "Job role",
  [REPORT_COLUMN.CLIENT]: "Client",
  [REPORT_COLUMN.ENDORSED]: "Endorsed",
  [REPORT_COLUMN.PROSPECT_POOL]: "Prospect pool",
  [REPORT_COLUMN.HIRED]: "Deployed",
  [REPORT_COLUMN.AVG_FINAL]: "Avg final score",
  [REPORT_COLUMN.APPLICATIONS]: "Applications",
});

/** The columns that split the rows (dimensions), and the ones that only show a number (measures). */
export const REPORT_SPLIT_COLUMNS = Object.freeze([REPORT_COLUMN.JOB_ROLE, REPORT_COLUMN.CLIENT]);
export const REPORT_MEASURE_COLUMNS = Object.freeze([
  REPORT_COLUMN.ENDORSED,
  REPORT_COLUMN.PROSPECT_POOL,
  REPORT_COLUMN.HIRED,
  REPORT_COLUMN.AVG_FINAL,
  REPORT_COLUMN.APPLICATIONS,
]);

/** The measure each report type counts: its column is always shown, and the rows are ordered by it. */
export const REPORT_TYPE_MEASURE = Object.freeze({
  [REPORT_TYPE.ENDORSED]: REPORT_COLUMN.ENDORSED,
  [REPORT_TYPE.PROSPECT_POOL]: REPORT_COLUMN.PROSPECT_POOL,
  [REPORT_TYPE.HIRES]: REPORT_COLUMN.HIRED,
  [REPORT_TYPE.APPLICATIONS]: REPORT_COLUMN.APPLICATIONS,
});

export const REPORT_DEFAULTS = Object.freeze({
  type: REPORT_TYPE.ENDORSED,
  groupBy: REPORT_GROUP.JOB_ROLE,
  columns: Object.freeze([REPORT_COLUMN.ENDORSED, REPORT_COLUMN.PROSPECT_POOL, REPORT_COLUMN.HIRED, REPORT_COLUMN.AVG_FINAL]),
});

/** Filter value for "No job role" / "No city on profile" (jobRoleId=none, cityCode=none). */
export const REPORT_NONE = "none";

/** Labels of the empty groups (decision 57, Q34). */
export const NO_JOB_ROLE_LABEL = "No job role"; // vacancies made before decision 51
export const NO_CLIENT_LABEL = "No client"; // a pool entry whose applicant has no application row
export const NO_CITY_LABEL = "No city on profile"; // profiles made before decision 46

/** Decision 64: the Deployed list's columns (the API's field → the header on screen, in print and in its CSV). */
export const DEPLOYED_LIST_LABELS = Object.freeze({
  applicantName: "Applicant",
  jobTitle: "Job title",
  client: "Client",
  deployedOn: "Deployed on",
});

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A Philippine calendar day "2026-12-05" → "Dec 5, 2026" (plain text: no time zone involved). */
export function dayLabel(day) {
  const [year, month, date] = day.split("-");
  return `${MONTH_NAMES[Number(month) - 1]} ${Number(date)}, ${year}`;
}
