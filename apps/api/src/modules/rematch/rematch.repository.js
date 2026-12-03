// SQL for the automatic rematch (S17, PRD BR-23). The offer is a pool_invitation row (migration 20261011000000).
// HR queries may show the company and scores; the applicant query never does. Functions that write take the
// transaction client first. Any $n used twice in one statement carries the same explicit cast.
import {
  ACCOUNT_STATUS,
  APPLICATION_SOURCE,
  APPLICATION_STATUS as A,
  INVITATION_STATUS as IS,
  POOL_AVAILABILITY,
  POOL_TABS,
  VACANCY_STATUS as V,
} from "@vera/shared";

import { pool } from "../../db/pool.js";
import { BLOCKS_APPLYING_STATUSES, reapplyBlock, REAPPLY_SCOPES_PARAM } from "../../domain/eligibility.js";
import { freePoolEntry } from "../../domain/pool.js";
import { ENDORSEMENT_COMMITTED } from "../ranking/ranking.repository.js";

const num = (value) => (value == null ? null : Number(value));

/** The not_hired application the rematch starts from, its original interview, and the applicant's active pool entry. */
export async function findRematchSource(applicationId, db = pool) {
  const { rows } = await db.query(
    `select a.application_id as "applicationId", a.status, a.applicant_id as "applicantId",
            a.applicant_type as "applicantType", p.user_account_id as "userId",
            trim(concat_ws(' ', p.first_name, p.last_name)) as "applicantName",
            fe.ratings_source_application_id as "ratingsSourceApplicationId", a.job_vacancy_id as "vacancyId",
            tp.talent_pool_id as "talentPoolId", tp.source_application_id as "poolSourceApplicationId",
            u.account_status as "accountStatus"
       from public.application a
       join public.applicant p on p.applicant_id = a.applicant_id
       join public.user_account u on u.user_account_id = p.user_account_id
       left join public.final_evaluation fe on fe.application_id = a.application_id
       left join public.talent_pool tp on tp.applicant_id = a.applicant_id and tp.removed_at is null
      where a.application_id = $1::uuid`,
    [applicationId],
  );
  return rows[0] ?? null;
}

/** The applicant's ongoing or hired application (BR-17), or null. */
export async function findBlocking(applicantId, db = pool) {
  const { rows } = await db.query(
    `select application_id from public.application
      where applicant_id = $1::uuid and status = any($2::public.application_status[]) limit 1`,
    [applicantId, BLOCKS_APPLYING_STATUSES],
  );
  return rows[0] ?? null;
}

/** The pending offer of a pool entry, or null (read under the applicant lock in the offer transaction). */
export async function findPendingOffer(talentPoolId, db = pool) {
  const { rows } = await db.query(
    `select pool_invitation_id as "offerId" from public.pool_invitation
      where talent_pool_id = $1::uuid and status = $2::public.invitation_status`,
    [talentPoolId, IS.PENDING],
  );
  return rows[0] ?? null;
}

/**
 * Open vacancies the applicant may be rematched to (BR-23): open; not blocked by the vacancy's reapply rule (RANK-06,
 * decision 52; with the default rule it covers the not_hired company for 1 year); endorsement not full (notified + confirmed + endorsed <
 * endorsement count); never applied there (BR-14); never offered from this pool entry (declined / expired skipped).
 * Prescreen and matching inputs included (internal only); decision 47: cityCodes for the RANK-01 location condition.
 */
export async function listRematchVacancies({ applicantId, userId, talentPoolId }, db = pool) {
  const { rows } = await db.query(
    `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", c.company_name as "companyName",
            v.required_skills as "requiredSkills", v.experience_requirement as "experienceRequirement",
            v.min_age as "minAge", v.max_age as "maxAge",
            v.gender_requirement as "genderRequirement", v.min_education_level as "minEducationLevel",
            v.min_height_cm::float as "minHeightCm", v.matching_threshold::float as "matchingThreshold",
            v.passing_score::float as "passingScore",
            array(select vc.city_code from public.job_vacancy_city vc
                        where vc.job_vacancy_id = v.job_vacancy_id order by vc.city_code) as "cityCodes"
       from public.job_vacancy v
       join public.company c on c.company_id = v.company_id
      where v.status = $1::public.vacancy_status
        and not ${reapplyBlock("$2", "$3")}
        and (select count(*) from public.application e
              where e.job_vacancy_id = v.job_vacancy_id and e.status = any($4::public.application_status[])) < v.endorsement_count
        and not exists (select 1 from public.application o where o.job_vacancy_id = v.job_vacancy_id and o.applicant_id = $5::uuid)
        and not exists (select 1 from public.pool_invitation pi
                         where pi.job_vacancy_id = v.job_vacancy_id and pi.talent_pool_id = $6::uuid)
      order by v.job_vacancy_id`,
    [V.OPEN, userId, REAPPLY_SCOPES_PARAM, ENDORSEMENT_COMMITTED, applicantId, talentPoolId],
  );
  return rows;
}

/** The offer row (pending). Numbers and the svc matching result are stored for the accept. */
export async function insertOffer(client, o) {
  const { rows } = await client.query(
    `insert into public.pool_invitation
       (talent_pool_id, job_vacancy_id, status, invited_by, due_at, applicant_type, matching, matching_score,
        section_scores, interview_score, final_score, ratings_source_application_id)
     values ($1::uuid, $2::uuid, $3::public.invitation_status, null, $4::timestamptz, $5::public.applicant_type,
             $6::jsonb, $7::numeric, $8::jsonb, $9::numeric, $10::numeric, $11::uuid)
     returning pool_invitation_id as "offerId", due_at as "dueAt"`,
    [
      o.talentPoolId, o.vacancyId, IS.PENDING, o.dueAt, o.applicantType, JSON.stringify(o.matching), o.matchingScore,
      JSON.stringify(o.sectionScores), o.interviewScore, o.finalScore, o.ratingsSourceApplicationId,
    ],
  );
  return rows[0];
}

export async function setPoolAvailability(client, talentPoolId, availability) {
  await client.query(
    `update public.talent_pool set availability = $2::public.pool_availability
      where talent_pool_id = $1::uuid and removed_at is null`,
    [talentPoolId, availability],
  );
}

/** One offer with everything the answer needs (read before the transaction, then again under the locks). */
export async function findOffer(offerId, db = pool) {
  const { rows } = await db.query(
    `select pi.pool_invitation_id as "offerId", pi.status, pi.kind, pi.talent_pool_id as "talentPoolId",
            pi.job_vacancy_id as "vacancyId", pi.due_at as "dueAt", pi.applicant_type as "applicantType",
            pi.matching, pi.matching_score as "matchingScore", pi.section_scores as "sectionScores",
            pi.interview_score as "interviewScore", pi.final_score as "finalScore",
            pi.ratings_source_application_id as "ratingsSourceApplicationId",
            tp.applicant_id as "applicantId", (tp.removed_at is null) as "poolActive", p.user_account_id as "userId",
            trim(concat_ws(' ', p.first_name, p.last_name)) as "applicantName",
            v.job_title as "jobTitle", c.company_name as "companyName", v.passing_score as "passingScore",
            v.endorsement_count as "endorsementCount"
       from public.pool_invitation pi
       join public.talent_pool tp on tp.talent_pool_id = pi.talent_pool_id
       join public.applicant p on p.applicant_id = tp.applicant_id
       join public.job_vacancy v on v.job_vacancy_id = pi.job_vacancy_id
       join public.company c on c.company_id = v.company_id
      where pi.pool_invitation_id = $1::uuid`,
    [offerId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    ...row,
    matchingScore: num(row.matchingScore),
    interviewScore: num(row.interviewScore),
    finalScore: num(row.finalScore),
    passingScore: num(row.passingScore),
  };
}

/** Compare-and-set on the offer status (written only under the applicant lock). */
export async function setOfferStatus(client, offerId, from, to, applicationId = null) {
  const { rowCount } = await client.query(
    `update public.pool_invitation
        set status = $3::public.invitation_status, responded_at = now(),
            application_id = coalesce($4::uuid, application_id)
      where pool_invitation_id = $1::uuid and status = $2::public.invitation_status`,
    [offerId, from, to, applicationId],
  );
  return rowCount === 1;
}

/** Places already taken in the vacancy's endorsement (BR-23 "endorsement full"), re-read under the vacancy lock. */
export async function countCommitted(client, vacancyId) {
  const { rows } = await client.query(
    `select count(*)::int as "committed" from public.application
      where job_vacancy_id = $1::uuid and status = any($2::public.application_status[])`,
    [vacancyId, ENDORSEMENT_COMMITTED],
  );
  return rows[0].committed;
}

/**
 * The accepted offer's application: source rematch, straight to for_endorsement (BR-23; assertInitial checks it).
 * Decision 44: data_version_id = the applicant's current version (the confirmed data the offer was matched on).
 */
export async function insertRematchApplication(client, { applicantId, vacancyId, resumeId, applicantType }) {
  const { rows } = await client.query(
    `insert into public.application
       (applicant_id, job_vacancy_id, resume_id, applicant_type, status, status_reason, application_source, data_version_id)
     values ($1::uuid, $2::uuid, $3::uuid, $4::public.applicant_type, $5::public.application_status, $6::text,
             $7::public.application_source,
             (select current_data_version_id from public.applicant where applicant_id = $1::uuid))
     returning application_id as "applicationId"`,
    [applicantId, vacancyId, resumeId, applicantType, A.FOR_ENDORSEMENT, "Accepted rematch offer", APPLICATION_SOURCE.REMATCH],
  );
  return rows[0].applicationId;
}

/** Accept closes the pool entry: the applicant is back in the process (BR-23). */
export async function closePoolEntry(client, talentPoolId) {
  await client.query(
    `update public.talent_pool set removed_at = now(), availability = $2::public.pool_availability
      where talent_pool_id = $1::uuid and removed_at is null`,
    [talentPoolId, POOL_AVAILABILITY.REAPPLIED],
  );
}

/**
 * The applicant's pending offers and job invitations (kind, job title, location, type, deadline): never the company
 * or a score.
 */
export async function listMyOffers(userId, db = pool) {
  const { rows } = await db.query(
    `select pi.pool_invitation_id as "offerId", pi.kind, v.job_title as "jobTitle", v.deployment_location as "deploymentLocation",
            v.employment_type as "employmentType", pi.due_at as "dueAt", pi.invited_at as "offeredAt"
       from public.pool_invitation pi
       join public.talent_pool tp on tp.talent_pool_id = pi.talent_pool_id
       join public.applicant p on p.applicant_id = tp.applicant_id
       join public.job_vacancy v on v.job_vacancy_id = pi.job_vacancy_id
      where p.user_account_id = $1::uuid and pi.status = $2::public.invitation_status
      order by pi.invited_at desc`,
    [userId, IS.PENDING],
  );
  return rows;
}

// ---------------------------------------------------------------- applicant account status (decisions 37D, 39-4)

/**
 * The entry's pending job offer or invitation (either kind) → expired (compare-and-set on pending), written under the
 * applicant lock like every pool_invitation writer. Returns how many expired (0 or 1: one-pending index). Used by the
 * account deactivation (decision 39-4, applicants.service.js).
 */
export async function expirePendingOffers(client, talentPoolId) {
  const { rowCount } = await client.query(
    `update public.pool_invitation set status = $3::public.invitation_status, responded_at = now()
      where talent_pool_id = $1::uuid and status = $2::public.invitation_status`,
    [talentPoolId, IS.PENDING, IS.EXPIRED],
  );
  return rowCount;
}

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/**
 * Applicant pool (FR-POOL-01): active entries of applicants with NO ongoing or hired application (an active entry
 * can stay behind when the applicant applied elsewhere, so removed_at alone is not enough), with the latest offer or
 * job invitation (`offerKind`). `tab` (decision 18, POOL_TABS): only that tab's pool reasons; no tab = all.
 * Decision 37D: `q` matches the name or the email (case-insensitive, wildcards escaped like Applicant Management);
 * every row carries the account status, and an inactive one HR's reason (`deactivationReason`; decision 39-4: from
 * user_account.deactivation_reason). Inactive entries are
 * listed on both tabs like any other (staff only: the email is never sent to an applicant).
 */
export async function listPool({ tab, q } = {}, db = pool) {
  const reasons = tab ? POOL_TABS[tab].reasons : null;
  const search = q ? `%${escapeLike(q)}%` : null;
  const { rows } = await db.query(
    `select tp.talent_pool_id as "talentPoolId", tp.applicant_id as "applicantId", tp.pool_reason as "poolReason",
            tp.availability, tp.added_at as "addedAt",
            tp.source_application_id as "sourceApplicationId",
            trim(concat_ws(' ', p.first_name, p.last_name)) as "applicantName",
            p.user_account_id as "userId", p.photo_path as "photoPath", u.email, u.account_status as "accountStatus",
            case when u.account_status = $4::public.account_status then u.deactivation_reason end as "deactivationReason",
            sv.job_title as "sourceJobTitle", sc.company_name as "sourceCompanyName",
            lo.status as "offerStatus", lo.kind as "offerKind", lo.job_title as "offerJobTitle",
            lo.company_name as "offerCompanyName", lo.invited_at as "offeredAt"
       from public.talent_pool tp
       join public.applicant p on p.applicant_id = tp.applicant_id
       join public.user_account u on u.user_account_id = p.user_account_id
       join public.application sa on sa.application_id = tp.source_application_id
       join public.job_vacancy sv on sv.job_vacancy_id = sa.job_vacancy_id
       join public.company sc on sc.company_id = sv.company_id
       left join lateral (
         select pi.status, pi.kind, ov.job_title, oc.company_name, pi.invited_at
           from public.pool_invitation pi
           join public.job_vacancy ov on ov.job_vacancy_id = pi.job_vacancy_id
           join public.company oc on oc.company_id = ov.company_id
          where pi.talent_pool_id = tp.talent_pool_id
          order by pi.invited_at desc
          limit 1
       ) lo on true
      where ${freePoolEntry("tp", "$1")}
        and ($2::public.pool_reason[] is null or tp.pool_reason = any($2::public.pool_reason[]))
        and ($3::text is null
             or concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.suffix) ilike $3::text
             or u.email ilike $3::text)
      order by tp.added_at desc`,
    [BLOCKS_APPLYING_STATUSES, reasons, search, ACCOUNT_STATUS.INACTIVE],
  );
  return rows;
}
