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
