// Decision 59: a client company approves a vacancy before HR publishes it (owner, Dec 6, 2026).
// - The current state lives on job_vacancy (client_approval_status + requested / decided at / by): the publish guard,
//   Send, Approve and Request changes read and write one locked row.
// - Every round is one row of vacancy_approval_event, which is APPEND-ONLY: this file only inserts it (no update, no
//   delete anywhere in the API; a test proves it).
// - Lock order (DATABASE_SCHEMA §8): company → job_vacancy → applicant → application. Publish and Send lock the
//   company FOR SHARE, the flag change FOR NO KEY UPDATE; the two conflict, so a flag change and a publish / send of
//   the same company run one after the other.
import {
  ACCOUNT_STATUS,
  APPROVAL_EVENT_ACTION as EVENT,
  CLIENT_APPROVAL_STATUS as CA,
  NOTIFICATION_TYPE as N,
  ROLES,
  VACANCY_STATUS as V,
  WITHDRAWABLE_APPROVAL_STATUSES,
} from "@vera/shared";

import { pool } from "../db/pool.js";

import { notifyCompanyClients } from "./notify.js";

/**
 * Every job_vacancy column, classified. "counted": a draft save that changes it takes a pending or approved approval
 * back (withdraw reason "edited"), because the client approves it (it is on the client's page, or it decides who may
 * apply on the client's terms). "internal": agency settings and bookkeeping the client does not approve. A new
 * job_vacancy column fails the classification test until it is added here.
 */
export const JOB_VACANCY_COLUMN_CLASS = Object.freeze({
  job_vacancy_id: "internal",
  company_id: "counted", // a sent vacancy cannot move company at all (422); counted for safety
  job_title: "counted",
  job_description: "counted",
  key_responsibilities: "counted",
  required_skills: "counted", // written from the bank skills in order: covers the list and its order
  experience_requirement: "counted",
  min_years_experience: "internal", // unused since decision 11
  min_age: "counted",
  max_age: "counted",
  gender_requirement: "counted",
  min_education_level: "counted",
  min_height_cm: "counted",
  deployment_location: "counted", // decision 67: written from the cities (the snapshot also compares the cities)
  employment_type: "counted",
  slots_needed: "counted",
  shortlist_per_group: "internal", // generated from slots_needed
  application_cap: "internal",
  endorsement_count: "internal",
  matching_threshold: "internal",
  passing_score: "internal",
  status: "internal",
  posted_at: "internal",
  closed_at: "internal",
  filled_at: "internal",
  created_by: "internal",
  created_at: "internal",
  updated_at: "internal",
  pool_matched_at: "internal",
  pool_match_summary: "internal",
  job_role_id: "internal",
  created_from_template_id: "internal",
  reapply_wait_value: "internal",
  reapply_wait_unit: "internal",
  reapply_applies_to: "internal",
  reapply_counts_from: "internal",
  reapply_allow_early: "internal",
  reapply_rule_overridden: "internal",
  client_approval_status: "internal",
  client_approval_requested_at: "internal",
  client_approval_decided_at: "internal",
  client_approval_decided_by: "internal",
});

export const COUNTED_COLUMNS = Object.freeze(
  Object.entries(JOB_VACANCY_COLUMN_CLASS)
    .filter(([, kind]) => kind === "counted")
    .map(([column]) => column),
);

/** The vacancy's company, read WITHOUT a lock (publish / send then lock the company first, the vacancy second). */
export async function findVacancyCompanyId(client, vacancyId) {
  const { rows } = await client.query(`select company_id as "companyId" from public.job_vacancy where job_vacancy_id = $1`, [vacancyId]);
  return rows[0]?.companyId ?? null;
}

/** Publish and Send: the company row FOR SHARE (lock order company → job_vacancy). */
export async function lockCompanyShared(client, companyId) {
  const { rows } = await client.query(
    `select company_name as "companyName", requires_client_approval as "requiresClientApproval"
       from public.company where company_id = $1
        for share`,
    [companyId],
  );
  return rows[0] ?? null;
}

/** The flag change: the company row FOR NO KEY UPDATE (first; then the company's drafts). */
export async function lockCompanyForFlag(client, companyId) {
  const { rows } = await client.query(
    `select company_name as "companyName", requires_client_approval as "requiresClientApproval"
       from public.company where company_id = $1
        for no key update`,
    [companyId],
  );
  return rows[0] ?? null;
}

/**
 * Flag off: the company's DRAFTS whose approval is pending or approved, locked in id order (the company is already
 * locked). The state is re-checked under the row lock, so a decision that committed meanwhile is seen.
 */
export async function lockWithdrawableDrafts(client, companyId) {
  const { rows } = await client.query(
    `select job_vacancy_id as "vacancyId", company_id as "companyId", job_title as "jobTitle", status,
            client_approval_status as "clientApprovalStatus"
       from public.job_vacancy
      where company_id = $1 and status = $2::public.vacancy_status
        and client_approval_status = any($3::public.client_approval_status[])
      order by job_vacancy_id
        for update`,
    [companyId, V.DRAFT, WITHDRAWABLE_APPROVAL_STATUSES],
  );
  return rows;
}

/**
 * What the client approves, for the "edited" take-back: the counted columns plus the deployment cities (by code).
 * Read before and after a draft save in the same transaction; a difference takes the approval back.
 */
export async function approvalSnapshot(client, vacancyId) {
  const { rows } = await client.query(
    `select ${COUNTED_COLUMNS.map((column) => `v.${column}`).join(", ")},
            coalesce((select array_agg(c.city_code order by c.city_code) from public.job_vacancy_city c
                       where c.job_vacancy_id = v.job_vacancy_id), '{}') as "cities"
       from public.job_vacancy v
      where v.job_vacancy_id = $1`,
    [vacancyId],
  );
  return rows[0] ?? null;
}

export const sameSnapshot = (before, after) => JSON.stringify(before) === JSON.stringify(after);

/** True once the vacancy was ever sent (any approval event): its company may no longer change. */
export async function hasApprovalEvents(client, vacancyId) {
  const { rows } = await client.query(
    `select exists (select 1 from public.vacancy_approval_event where job_vacancy_id = $1) as "sent"`,
    [vacancyId],
  );
  return rows[0].sent;
}

/** Appends one event (the only statement that writes vacancy_approval_event). */
export async function insertApprovalEvent(client, { vacancyId, action, withdrawReason = null, comment = null, actorId }) {
  await client.query(
    `insert into public.vacancy_approval_event (job_vacancy_id, action, withdraw_reason, comment, actor_id)
     values ($1, $2, $3, $4, $5)`,
    [vacancyId, action, withdrawReason, comment, actorId],
  );
}

/**
 * Take-back (owner): a DRAFT whose approval is pending or approved → not_sent (dates cleared) + ONE withdrawn event
 * (actor = the HR user, the reason, no comment) + the in-app "taken back" notice to the company's clients. Any other
 * vacancy writes nothing. The caller holds the vacancy row lock.
 * @param {{ status: string, clientApprovalStatus: string, companyId: string, jobTitle: string }} vacancy as locked
 * @returns {Promise<boolean>} true when it took the vacancy back
 */
export async function withdrawApproval(client, vacancyId, vacancy, { actorId, reason }) {
  if (vacancy.status !== V.DRAFT || !WITHDRAWABLE_APPROVAL_STATUSES.includes(vacancy.clientApprovalStatus)) return false;
  const { rowCount } = await client.query(
    `update public.job_vacancy
        set client_approval_status = $2::public.client_approval_status, client_approval_requested_at = null,
            client_approval_decided_at = null, client_approval_decided_by = null
      where job_vacancy_id = $1 and status = $3::public.vacancy_status
        and client_approval_status = any($4::public.client_approval_status[])`,
    [vacancyId, CA.NOT_SENT, V.DRAFT, WITHDRAWABLE_APPROVAL_STATUSES],
  );
  if (rowCount !== 1) return false;
  await insertApprovalEvent(client, { vacancyId, action: EVENT.WITHDRAWN, withdrawReason: reason, actorId });
  await notifyCompanyClients(client, {
    companyId: vacancy.companyId,
    type: N.CLIENT_VACANCY_WITHDRAWN,
    vars: { jobTitle: vacancy.jobTitle },
    linkPath: "/client",
  });
  return true;
}

/** Active client accounts of a company (Send needs one; the company drawer shows the count). */
export async function countActiveClients(db, companyId) {
  const { rows } = await db.query(
    `select count(*)::int as "count"
       from public.company_user cu
       join public.user_account u on u.user_account_id = cu.user_account_id
      where cu.company_id = $1 and u.role = $2::public.user_role and u.account_status = $3`,
    [companyId, ROLES.CLIENT, ACCOUNT_STATUS.ACTIVE],
  );
  return rows[0].count;
}

/** HR's approval history of one vacancy, newest first, with the actor's name and role. */
export async function listApprovalEvents(vacancyId, db = pool) {
  const { rows } = await db.query(
    `select e.action, e.withdraw_reason as "withdrawReason", e.comment, e.created_at as "createdAt",
            u.full_name as "actorName", u.role as "actorRole"
       from public.vacancy_approval_event e
       left join public.user_account u on u.user_account_id = e.actor_id
      where e.job_vacancy_id = $1
      order by e.created_at desc, e.approval_event_id desc`,
    [vacancyId],
  );
  return rows;
}
