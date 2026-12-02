// Decision 52: how a reapply rule reads in tables and badges.
import { REAPPLY_COUNTS_FROM, REAPPLY_SCOPE_LABELS, reapplyWaitLabel } from "@vera/shared";

/** "1 year after the result" / "6 months after applying". */
export function waitText(rule) {
  return `${reapplyWaitLabel(rule)} after ${rule.countsFrom === REAPPLY_COUNTS_FROM.APPLICATION_DATE ? "applying" : "the result"}`;
}

/** "1 year after the result · Any failed result (…) · early reapply off". */
export function ruleSummary(rule) {
  return `${waitText(rule)} · ${REAPPLY_SCOPE_LABELS[rule.appliesTo]} · early reapply ${rule.allowEarly ? "allowed" : "off"}`;
}

/** The rule values a form edits, from a stored rule (or the empty defaults). */
export const ruleValues = (rule) => ({
  waitValue: rule?.waitValue ?? 1,
  waitUnit: rule?.waitUnit ?? "year",
  appliesTo: rule?.appliesTo ?? "any_failed",
  countsFrom: rule?.countsFrom ?? "result_date",
  allowEarly: rule?.allowEarly ?? false,
});
