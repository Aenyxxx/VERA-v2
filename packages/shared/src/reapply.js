// Decision 52 (p9; A3): reapply rules. Replaces the fixed 1-year company block (decision 5).
import { APPLICATION_OUTCOME, APPLICATION_STATUS } from "./statuses.js";

export const REAPPLY_WAIT_UNIT = Object.freeze({ MONTH: "month", YEAR: "year" });
export const REAPPLY_SCOPE = Object.freeze({
  ANY_FAILED: "any_failed",
  NOT_HIRED_OR_TRAINING_FAILED: "not_hired_or_training_failed",
  NOT_HIRED: "not_hired",
  ALL_PREVIOUS: "all_previous",
});
export const REAPPLY_COUNTS_FROM = Object.freeze({ RESULT_DATE: "result_date", APPLICATION_DATE: "application_date" });
export const REAPPLY_WAIT_MAX = 120;

/**
 * Which earlier applications at the client count for each scope (RANK-06). any_failed = today's set (decision 5);
 * all_previous = every finished application, failed or neutral (owner, Dec 2, 2026). Ongoing and hired ones already
 * block applying anywhere (BR-17).
 */
export const REAPPLY_SCOPE_STATUSES = Object.freeze({
  [REAPPLY_SCOPE.ANY_FAILED]: APPLICATION_OUTCOME.FAILED,
  [REAPPLY_SCOPE.NOT_HIRED_OR_TRAINING_FAILED]: Object.freeze([APPLICATION_STATUS.NOT_HIRED, APPLICATION_STATUS.TRAINING_FAILED]),
  [REAPPLY_SCOPE.NOT_HIRED]: Object.freeze([APPLICATION_STATUS.NOT_HIRED]),
  [REAPPLY_SCOPE.ALL_PREVIOUS]: Object.freeze([...APPLICATION_OUTCOME.FAILED, ...APPLICATION_OUTCOME.NEUTRAL]),
});

/** The default rule (= the system_setting row the migration inserts); used only if that row is missing. */
export const DEFAULT_REAPPLY_RULE = Object.freeze({
  waitValue: 1,
  waitUnit: REAPPLY_WAIT_UNIT.YEAR,
  appliesTo: REAPPLY_SCOPE.ANY_FAILED,
  countsFrom: REAPPLY_COUNTS_FROM.RESULT_DATE,
  allowEarly: false,
});

export const REAPPLY_SCOPE_LABELS = Object.freeze({
  [REAPPLY_SCOPE.ANY_FAILED]: "Any failed result (did not pass, not hired, training failed, dropped)",
  [REAPPLY_SCOPE.NOT_HIRED_OR_TRAINING_FAILED]: "Not hired or training failed",
  [REAPPLY_SCOPE.NOT_HIRED]: "Not hired only",
  [REAPPLY_SCOPE.ALL_PREVIOUS]: "Any earlier application (finished)",
});
export const REAPPLY_COUNTS_FROM_LABELS = Object.freeze({
  [REAPPLY_COUNTS_FROM.RESULT_DATE]: "The result date",
  [REAPPLY_COUNTS_FROM.APPLICATION_DATE]: "The application date",
});

/** "1 year", "6 months". */
export function reapplyWaitLabel({ waitValue, waitUnit }) {
  return `${waitValue} ${waitUnit}${waitValue === 1 ? "" : "s"}`;
}
