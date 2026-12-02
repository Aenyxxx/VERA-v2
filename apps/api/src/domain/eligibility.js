// Who may apply where (PRD BR-17..BR-19, decided Oct 7, 2026; reapply rules: v2 decision 52, which supersedes decision 5).
// - One ongoing application at a time; hired blocks applying until training_failed (BR-17).
// - RANK-06 (decision 52): an earlier finished application at a client blocks that client's vacancies for the wait of
//   the VACANCY's reapply rule (copied from the client's rule or the default when the vacancy was saved; HR may
//   override it). Every vacancy made before decision 52 has the column defaults = the old rule: 1 year from the
//   result date (application.status_changed_at; failed statuses are final, so it is when the application failed) for
//   any failed result (did_not_pass, not_hired, training_failed, dropped). HR may allow one early reapply per client.
//   Applicants are never told which company or why: blocked vacancies are hidden from the job list and answer 404
//   like a closed job (CLAUDE.md rule 4).
import { APPLICATION_OUTCOME, BLOCKS_APPLYING_STATUSES, REAPPLY_COUNTS_FROM, REAPPLY_SCOPE_STATUSES, REAPPLY_WAIT_UNIT } from "@vera/shared";

export const FAILED_STATUSES = APPLICATION_OUTCOME.FAILED;
export { BLOCKS_APPLYING_STATUSES };

/** The scope → statuses map, passed to every query as ONE jsonb parameter (the reapplyBlock `scopesParam`). */
export const REAPPLY_SCOPES_PARAM = JSON.stringify(REAPPLY_SCOPE_STATUSES);

// VERA-ALGO[RANK-06] BEGIN Reapply rule: an earlier application at the client blocks its vacancies for the rule's wait
// Rule: blocked(V) = ∃ earlier application a at V.company: a.status ∈ scope(V.applies_to) ∧ from(a) > now − wait(V), from = result date | application date; never while V allows early reapply and an unused exception exists   Ref: docs/ALGORITHM.md §4 RANK-06
/**
 * SQL condition: the vacancy aliased `v` is blocked for this user by its reapply rule (v.reapply_*). ONE rule for
 * apply, the job list / counts / detail, pool matching and the invitation accept (RANK-05), and the rematch scan and
 * accept (RANK-04). Only job_vacancy.company_id is compared; no company table, no company columns.
 * Written in the same direction as the old 1-year rule (from > now − wait), so the defaults give exactly v1's answer.
 * @param {string} userParam placeholder (or column) holding the user_account_id, e.g. "$5"
 * @param {string} scopesParam placeholder holding REAPPLY_SCOPES_PARAM, e.g. "$6"
 */
export function reapplyBlock(userParam, scopesParam) {
  return `exists (
      select 1
        from public.application fa
        join public.applicant fp on fp.applicant_id = fa.applicant_id
        join public.job_vacancy fv on fv.job_vacancy_id = fa.job_vacancy_id
       where fp.user_account_id = ${userParam}
         and fv.company_id = v.company_id
         and fa.status::text = any(array(select jsonb_array_elements_text(${scopesParam}::jsonb -> v.reapply_applies_to::text)))
         and (case v.reapply_counts_from when 'application_date' then fa.applied_at else fa.status_changed_at end)
             > now() - (case v.reapply_wait_unit when 'month' then make_interval(months => v.reapply_wait_value)
                                                 else make_interval(years => v.reapply_wait_value) end)
         and not (v.reapply_allow_early and exists (
               select 1 from public.reapply_exception re
                where re.applicant_id = fp.applicant_id and re.company_id = v.company_id and re.used_at is null)))`;
}

/** The opposite of reapplyBlock: used to leave blocked vacancies out of the applicant job list and detail. */
export function notReapplyBlocked(userParam, scopesParam) {
  return `not ${reapplyBlock(userParam, scopesParam)}`;
}

/** The rule's wait in months (a year = 12 months, as in Postgres intervals). */
const waitMonths = (rule) => (rule.waitUnit === REAPPLY_WAIT_UNIT.MONTH ? rule.waitValue : rule.waitValue * 12);

/**
 * date ± months the way Postgres adds an interval in UTC: the day is kept, or clamped to the last day of a shorter
 * month (Mar 31 − 1 month = Feb 28 / 29; Feb 29 + 1 year = Feb 28), the time of day is kept.
 */
export function shiftMonths(date, months) {
  const d = new Date(date);
  const total = d.getUTCMonth() + months;
  const year = d.getUTCFullYear() + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()),
  );
}

/** The date the wait counts from: the result (status change) or the application date. */
export const reapplyFrom = (application, rule) =>
  new Date(rule.countsFrom === REAPPLY_COUNTS_FROM.APPLICATION_DATE ? application.appliedAt : application.statusChangedAt);

/** One earlier application under one rule (the same test as the SQL, without the exception). */
export function blocksReapply(application, rule, now = new Date()) {
  return (
    REAPPLY_SCOPE_STATUSES[rule.appliesTo].includes(application.status) &&
    reapplyFrom(application, rule) > shiftMonths(now, -waitMonths(rule))
  );
}

/**
 * When the applicant can apply to the client again under `rule` (HR only, the early reapply dialog): the latest
 * from + wait among the applications that still block, or null when none blocks now.
 * @param {{ status: string, appliedAt: string|Date, statusChangedAt: string|Date }[]} applications at the client
 */
export function reapplyOpensOn(applications, rule, now = new Date()) {
  const ends = applications
    .filter((a) => blocksReapply(a, rule, now))
    .map((a) => shiftMonths(reapplyFrom(a, rule), waitMonths(rule)).getTime());
  return ends.length > 0 ? new Date(Math.max(...ends)) : null;
}
// VERA-ALGO[RANK-06] END
