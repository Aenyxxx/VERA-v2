import { formatExperience, formatYearMonth, isYearMonth, jobMonths, manilaYearMonth } from "@vera/shared";

/**
 * A job's period (decision 45): "Mar 2022 – Jun 2025 (3 yrs 4 mos)"; endMonth null = a current job ("Present");
 * "" = not filled in yet ("…"). Used by the Employment history card and HR's review sheet.
 */
export function periodText({ startMonth, endMonth }) {
  if (!isYearMonth(startMonth)) return "";
  const end = endMonth === null ? "Present" : formatYearMonth(endMonth) || "…";
  const months = jobMonths({ startMonth, endMonth }, manilaYearMonth());
  return `${formatYearMonth(startMonth)} – ${end}${months ? ` (${formatExperience(months)})` : ""}`;
}

export const DATES_NOT_FOUND = "Dates not found. Please add them.";

/**
 * Item 90: the period on a review card (Setup, Replace resume). A month VERA could not read ("") shows
 * DATES_NOT_FOUND instead of an empty line or "Jun 2023 – …"; saved jobs always have their months.
 */
export function reviewPeriodText(job) {
  const blank = !isYearMonth(job.startMonth) || (job.endMonth !== null && !isYearMonth(job.endMonth));
  return blank ? DATES_NOT_FOUND : periodText(job);
}
