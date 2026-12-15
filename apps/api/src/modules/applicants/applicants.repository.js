// SQL for Applicant Management (S18, PRD FR-ADM-02; decision 74: the page is gone, the list feeds the board's "Not
// applied to a job" list and its "Other jobs" search, and check-s18 / check-p3; item 80: also User Management's
// "Applicant accounts" tab). HR only: may show the company.
// Current application = the ongoing or hired one (unique by application_one_ongoing_per_applicant), else the latest
// by updated_at. Any $n used twice in one statement carries the same explicit cast. Decision 39-4: the account
// status (+ HR's reason) per row and the queries of the account deactivation; functions that write take the
// transaction client first.
import {
  APPLICATION_OUTCOME,
  BLOCKS_APPLYING_STATUSES,
  BOARD_VACANCY_STATUSES,
  ENDORSEMENT_OUTCOME,
  INTERVIEW_STATUS as I,
} from "@vera/shared";

import { pool } from "../../db/pool.js";
import { LIVE_INTERVIEW_STATUSES } from "../../domain/interview.js";
import { freePoolEntry } from "../../domain/pool.js";

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

// $1 search pattern · $2 BLOCKS_APPLYING_STATUSES · $3 status set of the chosen tile (or null) · $4 applicant-pool filter
// · $5 skill (decision 50 Part B: the skill is in the applicant's applicant_skill, or null) · $6 the vacancy statuses
// the board lists (BOARD_VACANCY_STATUSES) · $7 "Not applied to a job" (decision 74: no application on such a vacancy)
// · $8 account status (item 80: active / inactive, or null) · $9 has an application (item 80: true = any application, so
// the current application is filled; false = never applied; null = no filter).
// Decision 74: among finished applications the current one is on a listed vacancy first, so its vacancyId opens the
// board whenever the applicant has a card there (the ongoing / hired first rule, and so every tile filter, is unchanged).
const FROM_WHERE = `
  with cur as (
    select distinct on (a.applicant_id)
           a.applicant_id, a.application_id, a.status, a.updated_at, a.job_vacancy_id, v.status as vacancy_status,
           v.job_title, c.company_name
      from public.application a
      join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
      join public.company c on c.company_id = v.company_id
     order by a.applicant_id, (a.status = any($2::public.application_status[])) desc, (v.status = any($6::public.vacancy_status[])) desc, a.updated_at desc, a.application_id desc
  )
  select %COLUMNS%
    from public.applicant p
    join public.user_account u on u.user_account_id = p.user_account_id
    left join cur on cur.applicant_id = p.applicant_id
   where (concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.suffix) ilike $1 or u.email ilike $1)
     and ($3::public.application_status[] is null or cur.status = any($3::public.application_status[]))
     and (not $4::boolean or exists (select 1 from public.talent_pool tp
                                      where tp.applicant_id = p.applicant_id and ${freePoolEntry("tp", "$2")}))
     and ($5::uuid is null or exists (select 1 from public.applicant_skill x
                                        where x.applicant_id = p.applicant_id and x.skill_id = $5::uuid))
     and (not $7::boolean or not exists (select 1 from public.application n
                                           join public.job_vacancy nv on nv.job_vacancy_id = n.job_vacancy_id
                                          where n.applicant_id = p.applicant_id
                                            and nv.status = any($6::public.vacancy_status[])))
     and ($8::public.account_status is null or u.account_status = $8::public.account_status)
     and ($9::boolean is null or (cur.application_id is not null) = $9::boolean)`;

const COLUMNS = `p.applicant_id as "applicantId",
         trim(concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.suffix)) as "applicantName",
         p.photo_path as "photoPath", -- decision 48: signed into photoUrl by the service, never returned
         u.email, cur.application_id as "applicationId", cur.status, cur.job_title as "jobTitle",
         cur.job_vacancy_id as "vacancyId", cur.vacancy_status as "vacancyStatus", -- decision 74: Other jobs → the board
         cur.company_name as "companyName", coalesce(cur.updated_at, p.updated_at) as "lastUpdate",
         u.account_status as "accountStatus", u.deactivation_reason as "deactivationReason"`; // reason: null while active

/**
 * One page of applicants with their current application, and the total.
 * @param {{ search: string, statuses: string[]|null, poolOnly: boolean, skillId?: string|null, notApplied?: boolean,
 *           accountStatus?: string|null, hasApplication?: boolean|null, page: number, pageSize: number }} query
 */
export async function listApplicants(
  { search, statuses, poolOnly, skillId = null, notApplied = false, accountStatus = null, hasApplication = null, page, pageSize },
  db = pool,
) {
  const filters = [
    `%${escapeLike(search)}%`, BLOCKS_APPLYING_STATUSES, statuses, poolOnly, skillId, BOARD_VACANCY_STATUSES, notApplied,
    accountStatus, hasApplication,
  ];
  const [{ rows }, { rows: totals }] = await Promise.all([
    db.query(
      `${FROM_WHERE.replace("%COLUMNS%", COLUMNS)}
        order by "lastUpdate" desc, p.applicant_id
        limit $10 offset $11`,
      [...filters, pageSize, (page - 1) * pageSize],
    ),
    db.query(FROM_WHERE.replace("%COLUMNS%", "count(*)::int as total"), filters),
  ]);
  return { rows, total: totals[0].total };
}

// ---------------------------------------------------------------- account status (decision 39-4)

/** The applicant's account (user id and status), or null for an unknown applicant. */
export async function findApplicantAccount(applicantId, db = pool) {
  const { rows } = await db.query(
    `select p.applicant_id as "applicantId", p.user_account_id as "userId", u.account_status as "accountStatus"
       from public.applicant p
       join public.user_account u on u.user_account_id = p.user_account_id
      where p.applicant_id = $1::uuid`,
    [applicantId],
  );
  return rows[0] ?? null;
}

/** The applicant's ongoing application (BR-17: at most one) with its vacancy, or null. Hired (Deployed) is not ongoing. */
export async function findOngoingApplication(applicantId, db = pool) {
  const { rows } = await db.query(
    `select application_id as "applicationId", job_vacancy_id as "vacancyId", status
       from public.application
      where applicant_id = $1::uuid and status = any($2::public.application_status[])`,
    [applicantId, APPLICATION_OUTCOME.ONGOING],
  );
  return rows[0] ?? null;
}

/** The applicant's active pool entry (one at most: talent_pool_one_active_entry), read under the applicant lock. */
export async function findActivePoolEntry(client, applicantId) {
  const { rows } = await client.query(
    `select talent_pool_id as "talentPoolId", availability
       from public.talent_pool
      where applicant_id = $1::uuid and removed_at is null`,
    [applicantId],
  );
  return rows[0] ?? null;
}

/**
 * The application's live interview attempts → cancelled (the same rule as the close-out). Decision 53: returns the
 * calendar event ids of the cancelled attempts (the caller deletes them after the commit).
 */
export async function cancelLiveInterviews(client, applicationId) {
  const { rows } = await client.query(
    `update public.interview_schedule set status = $2::public.interview_status, updated_at = now()
      where application_id = $1::uuid and status = any($3::public.interview_status[])
      returning calendar_event_id as "calendarEventId"`,
    [applicationId, I.CANCELLED, LIVE_INTERVIEW_STATUSES],
  );
  return rows.map((row) => row.calendarEventId).filter(Boolean);
}

/** With the client: the item keeps outcome pending with HR's marker (like the close-out's "vacancy filled"). */
export async function markItemDeactivated(client, applicationId) {
  await client.query(
    `update public.endorsement_item set outcome_remarks = $2::text
      where application_id = $1::uuid and outcome = $3::public.endorsement_outcome`,
    [applicationId, "Account deactivated", ENDORSEMENT_OUTCOME.PENDING],
  );
}
