// Close-out of a vacancy (PRD BR-22; ROADMAP S15, decided Oct 10, 2026).
// Runs ONLY inside the transaction that archives a vacancy (S15: closed → archived, an explicit HR action) or fills
// it (S16: hired = slots). A cap-close or HR pause (open → closed) never calls it: the waiting pool is kept.
//   waiting_pool, shortlisted (locked or not), interview_scheduled, interview_confirmed → not_selected
//   passed, passed_awaiting_confirmation, for_endorsement                                → standby
//   with the client (endorsed, final_interview_scheduled, for_hiring, and decision 37C's for_training,
//   for_requirements, for_orientation; decision pending): archive is refused while
//     anyone is with the client (caller checks countEndorsed); at FILL they → standby too, their endorsement item keeps
//     outcome pending with remarks "vacancy filled" (S16; Phase 2 adds the two final-interview statuses).
//   Every final status stays as it is.
// not_selected and standby are neutral (BR-19: no company block) and not ongoing (BR-17: the applicant is free).
// Both enter the applicant pool and get a neutral notice. Open interview attempts and pending document requests of
// not-selected applications are cancelled (APP_FLOW §5.1).
// The moves are recorded as the system (changed_by null) with reason "close-out: vacancy archived|filled".
// Decision 53: the Google Calendar events of the cancelled attempts are returned (cancelledEventIds); the CALLER
// deletes them after its commit, best effort and last, so a Google failure never rolls the close-out back.
import {
  APPLICATION_STATUS as A,
  ENDORSEMENT_OUTCOME,
  INTERVIEW_STATUS as I,
  NOTIFICATION_TYPE as N,
  POOL_REASON,
  REQUEST_STATUS,
  WITH_CLIENT_STATUSES,
} from "@vera/shared";

import { LIVE_INTERVIEW_STATUSES } from "./interview.js";
import { notify } from "./notify.js";
import { addToPool } from "./pool.js";
import { asSystem } from "./shortlist.js";
import { transition } from "./statusMachine.js";

export const CLOSE_OUT_REASON = Object.freeze({
  archived: "close-out: vacancy archived",
  filled: "close-out: vacancy filled",
});

const TO_NOT_SELECTED = Object.freeze([A.WAITING_POOL, A.SHORTLISTED, A.INTERVIEW_SCHEDULED, A.INTERVIEW_CONFIRMED]);
const TO_STANDBY = Object.freeze([A.PASSED, A.PASSED_AWAITING_CONFIRMATION, A.FOR_ENDORSEMENT]);
export const CLOSED_OUT_STATUSES = Object.freeze([...TO_NOT_SELECTED, ...TO_STANDBY]);
/** At fill the applicants still with the client (decision pending) go to standby as well (S16, Phase 2). */
const CLOSED_OUT_AT_FILL = Object.freeze([...CLOSED_OUT_STATUSES, ...WITH_CLIENT_STATUSES]);
const statusesFor = (cause) => (cause === "filled" ? CLOSED_OUT_AT_FILL : CLOSED_OUT_STATUSES);

/**
 * Where one application goes at close-out, or null when it stays (hired and every final status; endorsed at
 * archive, which the caller refuses anyway).
 * @param {string} status
 * @param {"archived"|"filled"} [cause]
 */
export function closeOutTarget(status, cause = "archived") {
  if (TO_NOT_SELECTED.includes(status)) return A.NOT_SELECTED;
  if (TO_STANDBY.includes(status)) return A.STANDBY;
  if (cause === "filled" && WITH_CLIENT_STATUSES.includes(status)) return A.STANDBY;
  return null;
}

/**
 * The applications a close-out will move, with their applicants (ascending application id). Callers that must lock
 * extra applicants first (the hire that fills, S16) lock these applicants before any application; S17 also uses the
 * applicant ids to rescan after the commit.
 * @returns {Promise<{ applicationId: string, applicantId: string }[]>}
 */
export async function closeOutCandidates(client, vacancyId, cause) {
  const { rows } = await client.query(
    `select application_id as "applicationId", applicant_id as "applicantId"
       from public.application
      where job_vacancy_id = $1::uuid and status = any($2::public.application_status[])
      order by application_id`,
    [vacancyId, statusesFor(cause)],
  );
  return rows;
}

/** Archive is refused while anyone is with the client, decision pending (decided Oct 10, 2026; Phase 2 statuses). */
export async function countEndorsed(client, vacancyId) {
  const { rows } = await client.query(
    `select count(*)::int as "endorsed" from public.application
      where job_vacancy_id = $1::uuid and status = any($2::public.application_status[])`,
    [vacancyId, WITH_CLIENT_STATUSES],
  );
  return rows[0].endorsed;
}

/**
 * Moves every open application of the vacancy (see the table above). The CALLER already holds the job_vacancy row
 * lock (archive: changeVacancyStatus; fill: S16), so no other writer can change these applications meanwhile.
 * Lock order (DATABASE_SCHEMA §8), level by level: job_vacancy (caller) → every affected applicant, ascending id →
 * every affected application, ascending id; the statuses are read again under the application locks.
 * @param {import("pg").PoolClient} client inside withTransaction
 * @param {string} vacancyId
 * @param {"archived"|"filled"} cause
 * @returns {Promise<{ notSelected: string[], standby: string[], cancelledEventIds: string[] }>} application ids, and the
 *   calendar events of the attempts it cancelled (decision 53; the caller deletes them after the commit)
 */
export async function closeOutVacancy(client, vacancyId, cause) {
  const reason = CLOSE_OUT_REASON[cause];
  if (!reason) throw new Error(`Unknown close-out cause: ${cause}`);

  const affected = await closeOutCandidates(client, vacancyId, cause);
  if (affected.length === 0) return { notSelected: [], standby: [], cancelledEventIds: [] };

  // 2. applicant rows (the pool entry is per applicant), ascending id
  const applicantIds = [...new Set(affected.map((a) => a.applicantId))].sort();
  await client.query(
    `select applicant_id from public.applicant
      where applicant_id = any($1::uuid[])
      order by applicant_id
      for update`,
    [applicantIds],
  );
  // 3. application rows, ascending id; these statuses are the ones that count
  const { rows: locked } = await client.query(
    `select a.application_id as "applicationId", a.applicant_id as "applicantId", a.status,
            p.user_account_id as "userId"
       from public.application a
       join public.applicant p on p.applicant_id = a.applicant_id
      where a.application_id = any($1::uuid[])
      order by a.application_id
      for update of a`,
    [affected.map((a) => a.applicationId)],
  );
  const { rows: vacancy } = await client.query(
    `select job_title as "jobTitle" from public.job_vacancy where job_vacancy_id = $1::uuid`,
    [vacancyId],
  );
  const { jobTitle } = vacancy[0];

  const result = { notSelected: [], standby: [], cancelledEventIds: [] };
  await asSystem(client, async () => {
    for (const application of locked) {
      const target = closeOutTarget(application.status, cause);
      if (!target) continue;
      const wasEndorsed = WITH_CLIENT_STATUSES.includes(application.status);
      await transition(client, application, target, reason);
      if (wasEndorsed) {
        // Filled before the client decided (S16): the item keeps outcome pending, with the reason for HR.
        await client.query(
          `update public.endorsement_item set outcome_remarks = $2
            where application_id = $1::uuid and outcome = $3::public.endorsement_outcome`,
          [application.applicationId, "vacancy filled", ENDORSEMENT_OUTCOME.PENDING],
        );
      }
      await client.query(`update public.application set action_due_at = null where application_id = $1::uuid`, [
        application.applicationId,
      ]);

      if (target === A.NOT_SELECTED) {
        // Phase 4: also a reschedule request still waiting for HR (LIVE = the one-open DB index)
        const { rows: cancelled } = await client.query(
          `update public.interview_schedule set status = $2::public.interview_status, updated_at = now()
            where application_id = $1::uuid and status = any($3::public.interview_status[])
            returning calendar_event_id as "calendarEventId"`,
          [application.applicationId, I.CANCELLED, LIVE_INTERVIEW_STATUSES],
        );
        // decision 53: the caller deletes these events after its commit
        for (const { calendarEventId } of cancelled) if (calendarEventId) result.cancelledEventIds.push(calendarEventId);
        await client.query(
          `update public.document_request set status = $2::public.request_status
            where application_id = $1::uuid and status = $3::public.request_status`,
          [application.applicationId, REQUEST_STATUS.CANCELLED, REQUEST_STATUS.PENDING],
        );
        await addToPool(client, { ...application, reason: POOL_REASON.NOT_SELECTED });
        await notify(client, { userId: application.userId, type: N.NOT_SELECTED, applicationId: application.applicationId, vars: { jobTitle } });
        result.notSelected.push(application.applicationId);
      } else {
        await addToPool(client, { ...application, reason: POOL_REASON.STANDBY });
        await notify(client, { userId: application.userId, type: N.MOVED_TO_STANDBY, applicationId: application.applicationId, vars: { jobTitle } });
        result.standby.push(application.applicationId);
      }
    }
  });
  return result;
}
