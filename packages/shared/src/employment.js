// Employment history (v2 decision 45, p4): the reason-for-leaving list (A11), the limits, and the total experience and
// gaps. Shared by the API (validation, the HR review sheet) and the Employment history card (live while editing).
// Informational only: none of this is part of any score (MAT-03 is unchanged), so it has no VERA-ALGO block.
// Months are 'YYYY-MM' strings; a job's months are inclusive (Mar 2022 – Jun 2022 = 4 months).

/** A11, in this order. Only a current job (no end month) is "Still employed here". */
export const REASON_FOR_LEAVING = Object.freeze({
  STILL_EMPLOYED: "still_employed",
  END_OF_CONTRACT: "end_of_contract",
  BETTER_OPPORTUNITY: "better_opportunity",
  RESIGNED_PERSONAL: "resigned_personal",
  RELOCATION: "relocation",
  HEALTH: "health",
  COMPANY_CLOSED: "company_closed",
  OTHER: "other",
});

export const REASON_FOR_LEAVING_LABELS = Object.freeze({
  still_employed: "Still employed here",
  end_of_contract: "End of contract",
  better_opportunity: "Better opportunity",
  resigned_personal: "Resigned (personal reasons)",
  relocation: "Relocation",
  health: "Health reasons",
  company_closed: "Company closed / laid off",
  other: "Other",
});

/** The reasons a previous job (with an end month) may have: every A11 reason except "Still employed here". */
export const LEAVING_REASONS = Object.freeze(
  Object.values(REASON_FOR_LEAVING).filter((reason) => reason !== REASON_FOR_LEAVING.STILL_EMPLOYED),
);

export const EMPLOYMENT_SOURCE = Object.freeze({ RESUME: "resume", APPLICANT: "applicant" });

/** A gap of at least this many months between jobs gets the "Gap in your history" card. */
export const GAP_MIN_MONTHS = 2;

export const EMPLOYMENT_LIMITS = Object.freeze({
  jobs: 30,
  jobTitle: 100,
  employer: 150,
  duties: 2000,
  reasonDetail: 500,
  gapNote: 500,
});

const YEAR_MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const isYearMonth = (value) => typeof value === "string" && YEAR_MONTH.test(value);

/** 'YYYY-MM' → a month number (year × 12 + month − 1), so months can be subtracted. */
export function monthIndex(yearMonth) {
  const [, year, month] = YEAR_MONTH.exec(yearMonth);
  return Number(year) * 12 + Number(month) - 1;
}

/** A month number → 'YYYY-MM'. */
export function yearMonthOf(index) {
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** This month in Manila as 'YYYY-MM' (a current job runs to it; no month may be after it). */
export function manilaYearMonth(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit" })
    .format(date)
    .slice(0, 7);
}

/** 'YYYY-MM' → "Mar 2022". */
export function formatYearMonth(yearMonth) {
  if (!isYearMonth(yearMonth)) return "";
  const index = monthIndex(yearMonth);
  return `${MONTH_NAMES[index % 12]} ${Math.floor(index / 12)}`;
}

/** Months as "6 yrs 9 mos", "1 yr", "4 mos", "0 mos". */
export function formatExperience(months) {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [];
  if (years) parts.push(`${years} ${years === 1 ? "yr" : "yrs"}`);
  if (rest || !years) parts.push(`${rest} ${rest === 1 ? "mo" : "mos"}`);
  return parts.join(" ");
}

/** A job's own months, inclusive (a current job runs to `thisMonth`); 0 when the months are missing or reversed. */
export function jobMonths({ startMonth, endMonth }, thisMonth) {
  const end = endMonth ?? thisMonth;
  if (!isYearMonth(startMonth) || !isYearMonth(end)) return 0;
  return Math.max(0, monthIndex(end) - monthIndex(startMonth) + 1);
}

/**
 * Total experience and the gaps between jobs.
 * - Each job covers its start month to its end month (a current job: to `thisMonth`), both included.
 * - Overlapping or back-to-back jobs are merged first, so no month is counted twice.
 * - totalMonths = the months of the merged ranges.
 * - A gap = the months between two merged ranges, listed when ≥ GAP_MIN_MONTHS. The time after the last job is not a
 *   gap "between jobs".
 * Jobs with missing or reversed months are left out (the form shows its own message for them).
 * @param {{ startMonth: string, endMonth: string | null }[]} jobs
 * @param {string} thisMonth 'YYYY-MM'
 * @returns {{ totalMonths: number, jobCount: number, gaps: { start: string, end: string, months: number }[] }}
 */
export function employmentSummary(jobs, thisMonth) {
  const ranges = jobs
    .filter((job) => jobMonths(job, thisMonth) > 0)
    .map((job) => [monthIndex(job.startMonth), monthIndex(job.endMonth ?? thisMonth)])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged = [];
  for (const [start, end] of ranges) {
    const last = merged.at(-1);
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }

  const gaps = [];
  for (let i = 1; i < merged.length; i += 1) {
    const months = merged[i][0] - merged[i - 1][1] - 1;
    if (months >= GAP_MIN_MONTHS) {
      gaps.push({ start: yearMonthOf(merged[i - 1][1] + 1), end: yearMonthOf(merged[i][0] - 1), months });
    }
  }

  return {
    totalMonths: merged.reduce((total, [start, end]) => total + end - start + 1, 0),
    jobCount: jobs.length,
    gaps,
  };
}
