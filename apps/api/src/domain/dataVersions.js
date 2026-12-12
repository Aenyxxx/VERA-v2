// Applicant data versions and the recompute before the interview (v2 decision 44; A1, A26, A27).
//
// Every confirmed save (Setup confirm = v1, resume replace, profile edit, employment history save) adds a version.
// Decision 66: skills and job content change only in the review right after an upload (confirm, replace); the
// profile and employment-history saves never change the matching input. A version is: a snapshot of the confirmed data + the exact sections svc /match receives (MAT-01) + the changed
// fields. When the new version's matching input differs from the previous one (= the skills or the work history
// changed) and the applicant's ongoing application is still waiting_pool or shortlisted, its matching is recomputed:
// svc /match BEFORE the transaction (CLAUDE.md rule 7), then under the vacancy lock the result is replaced, the
// threshold re-checked and the shortlist refreshed (RANK-02). From the interview on the score is frozen. The
// applicant is never told about a score change (A27); a status change uses the existing notifications.
//
// Use: const plan = await prepareVersion(applicantId, change);           // before the transaction (svc call)
//      withTransaction(actor, async (client) => {
//        await lockForVersion(client, plan);                             // first: vacancy → applicant locks
//        …the caller's own writes…
//        await commitVersion(client, plan, { actorId });                  // last: vN+1 + recompute
//      });
import {
  APPLICATION_STATUS as A,
  DATA_VERSION_KIND,
  NOTIFICATION_TYPE as N,
  POOL_REASON,
  diffSnapshots,
  jobContentChanged,
  matchSectionsFor,
  resolveMatchingWeights,
  skillPhrases,
} from "@vera/shared";

import { pool } from "../db/pool.js";
import { conflict } from "../lib/errors.js";
import { matchResume } from "../lib/svcClient.js";
import { lockApplicant } from "../modules/applications/applications.repository.js";
import {
  findCurrentVersion,
  findCurrentVersionId,
  findRecomputableApplication,
  insertVersion,
  linkApplicationToVersion,
  lockApplicationForRecompute,
  readCurrentResume,
  readEmploymentForSnapshot,
  readProfileCard,
  recordUnmappedTerm,
  replaceApplicantSkills,
  replaceMatchingResult,
} from "../modules/data-versions/data-versions.repository.js";
import { hasPendingOffer } from "../modules/resumes/resumes.repository.js";
import { lockVacancy } from "../modules/vacancies/vacancies.repository.js";

import { notify } from "./notify.js";
import { addToPool } from "./pool.js";
import { asSystem, meetsThreshold, refreshShortlist, storedMatchingScore } from "./shortlist.js";
import { mapChips } from "./skillMapping.js";
import { transition } from "./statusMachine.js";

/** A1: only these statuses are recomputed; from the interview on the score is frozen. */
export const RECOMPUTE_STATUSES = Object.freeze([A.WAITING_POOL, A.SHORTLISTED]);
export const STALE_VERSION = "Your details were just changed. Reload and try again.";
/**
 * Audit M2(a), owner Dec 5, 2026: a pending rematch offer or job invitation stores matching computed from the current
 * version, so an edit that would change the matching input waits until it is answered (decision 16 does the same for a
 * resume replace). Edits that keep the input (profile, reasons for leaving, gap notes) stay allowed.
 */
export const PENDING_OFFER_EDIT =
  "You have a pending job offer or invitation. Answer it first, then update your skills or work history.";

/** JSON with sorted keys, so sections read from jsonb (Postgres orders keys) compare with sections built in JS. */
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
export const sameSections = (a, b) => stable(a ?? {}) === stable(b ?? {});

/** A version's skill list; a v1 from the backfill (not reviewed yet) has the resume's own phrases. */
export const versionSkills = (version) => version?.snapshot?.skills ?? skillPhrases(version?.matchSections?.skills);

/** Whether the version's matching reads the applicant's edited work history (decision 45 jobs) instead of the file text. */
export const workHistoryEditedIn = (version) => version?.snapshot?.matchBasis?.experience === "jobs";

/**
 * Before the transaction: the new version's matching input and, when it changed and an ongoing application can still
 * be recomputed, the svc result for it.
 * @param {string} applicantId
 * Decision 50 Part B (MAT-06): `mapSkills` = this save builds the skill list (confirm, resume replace; owner), so the chips are mapped with the skills bank as it is now: an ALIAS hit becomes the skill's name in
 * the matching input, a NAME hit keeps the chip's own text (owner). Other saves keep the previous version's skills and
 * mapping, so they never change the matching input through the bank (A26).
 * @param {{ kind: "upload" | "edit", resumeSections: object, skills?: string[] | null, workHistoryEdited?: boolean,
 *           jobs?: object[], mapSkills?: boolean, guardPendingOffer?: boolean }} change  skills null = the resume's own
 *           phrases (an unedited upload); workHistoryEdited = the reviewed job content differs from the file's jobs
 *           (decision 66; confirm / replace decide it with jobContentChanged); guardPendingOffer = refuse a changed
 *           input while an offer is pending (edits)
 */
export async function prepareVersion(
  applicantId,
  { kind, resumeSections, skills = null, workHistoryEdited = false, jobs = [], mapSkills = false, guardPendingOffer = false },
) {
  const previous = applicantId ? await findCurrentVersion(pool, applicantId) : null;
  let chips = skills ?? skillPhrases(resumeSections?.skills);
  let skillMapping = previous?.snapshot?.skillMapping ?? null;
  if (mapSkills) {
    const result = await mapChips(chips);
    chips = result.skills;
    skillMapping = { mapped: result.mapped, unmapped: result.unmapped };
  }
  const { sections, matchBasis } = matchSectionsFor({ resumeSections, skills: chips, workHistoryEdited, jobs });
  const inputChanged = Boolean(previous) && !sameSections(sections, previous.matchSections);
  // M2(a): checked before any svc call, and again under the applicant lock in lockForVersion
  if (guardPendingOffer && inputChanged && (await hasPendingOffer(applicantId))) throw conflict(PENDING_OFFER_EDIT);

  let recompute = null;
  if (inputChanged) {
    const application = await findRecomputableApplication(applicantId);
    if (application) {
      // the weights the application was matched with (MAT-04); an older row without them resolves them again
      const weights = application.weights ?? resolveMatchingWeights(application.applicantType, application);
      const match = await matchResume({
        sections,
        job: { skills: application.requiredSkills, experience: application.experienceRequirement ?? "" },
        weights,
      });
      recompute = { application, matching: { match, weights, matchingScore: storedMatchingScore(match.matchScore) } };
    }
  }

  return {
    applicantId,
    kind,
    previousVersionId: previous?.dataVersionId ?? null,
    inputChanged,
    guardPendingOffer,
    skills: chips,
    skillMapping,
    mapSkills,
    matchSections: sections,
    matchBasis,
    recompute,
  };
}

/**
 * prepareVersion for an edit: what is not changed comes from the current version, so a profile-only edit has the same
 * matching input and never recomputes. `jobs` given = an employment history whose job content differs becomes
 * matching's experience (decision 45 jobs; stays so until the next upload).
 * Decision 66: the routes call it with no options (the profile edit; the employment save, whose job content cannot
 * change), so an edit never changes the matching input. `skills` / `jobs` stay as the guarded edit path; the tests
 * use them to prove the M2(a) guard and the recompute.
 */
export async function prepareEdit(applicantId, { skills, jobs } = {}) {
  const previous = await findCurrentVersion(pool, applicantId);
  const resume = await readCurrentResume(pool, applicantId);
  const previousJobs = previous?.snapshot?.employment ?? [];
  const workHistoryEdited = workHistoryEditedIn(previous) || (jobs !== undefined && jobContentChanged(previousJobs, jobs));
  return prepareVersion(applicantId, {
    kind: DATA_VERSION_KIND.EDIT,
    resumeSections: resume?.sections ?? {},
    skills: skills ?? (previous ? versionSkills(previous) : null),
    workHistoryEdited,
    jobs: jobs ?? previousJobs,
    mapSkills: skills !== undefined, // MAT-06 only when this save builds the skills (owner); profile / employment keep them
    guardPendingOffer: true, // M2(a); a resume replace keeps its own check (decision 16)
  });
}

/**
 * First in the caller's transaction: the locks in the documented order (job_vacancy → applicant → application;
 * the vacancy only when recomputing), then a save from another tab since prepareVersion → 409.
 * At confirm (no applicant row yet) there is nothing to lock or compare.
 */
export async function lockForVersion(client, plan) {
  if (plan.recompute) await lockVacancy(client, plan.recompute.application.vacancyId);
  if (!plan.applicantId) return;
  await lockApplicant(client, plan.applicantId);
  if ((await findCurrentVersionId(client, plan.applicantId)) !== plan.previousVersionId) throw conflict(STALE_VERSION);
  // M2(a): an offer or invitation made since prepareVersion (every pool_invitation writer takes this applicant lock)
  if (plan.guardPendingOffer && plan.inputChanged && (await hasPendingOffer(plan.applicantId, client))) {
    throw conflict(PENDING_OFFER_EDIT);
  }
}

/**
 * Last in the caller's transaction: the snapshot of what is now saved, vN+1 with its changed fields, and the
 * recompute. `applicantId` overrides plan.applicantId at confirm (the row was just inserted).
 */
export async function commitVersion(client, plan, { actorId, applicantId = plan.applicantId }) {
  const previous = plan.previousVersionId ? await findCurrentVersion(client, applicantId) : null;
  const resume = await readCurrentResume(client, applicantId);
  const snapshot = {
    profile: await readProfileCard(client, applicantId),
    skills: plan.skills,
    ...(await readEmploymentForSnapshot(client, applicantId)),
    resume: { resumeId: resume.resumeId, fileName: resume.fileName },
    matchBasis: plan.matchBasis,
    skillMapping: plan.skillMapping, // decision 50 Part B: { mapped, unmapped } of the version that built the skills
  };
  const changedFields = previous ? diffSnapshots({ ...previous.snapshot, skills: versionSkills(previous) }, snapshot) : [];
  const versionNumber = (previous?.versionNumber ?? 0) + 1;
  const { dataVersionId } = await insertVersion(client, {
    applicantId,
    versionNumber,
    kind: plan.kind,
    resumeId: resume.resumeId,
    snapshot,
    matchSections: plan.matchSections,
    changedFields,
    createdBy: actorId,
  });

  if (plan.mapSkills) await recordSkillMapping(client, { applicantId, dataVersionId, previous, skillMapping: plan.skillMapping });

  const recomputed = plan.recompute
    ? await applyRecompute(client, plan.recompute, {
        dataVersionId,
        resumeId: plan.kind === DATA_VERSION_KIND.UPLOAD ? resume.resumeId : null, // owner: a new file becomes the application's resume
      })
    : false;
  return { dataVersionId, versionNumber, changedFields, recomputed };
}

/**
 * Decision 50 Part B, inside the save: applicant_skill = this version's bank skills (counts), and its unmapped terms for
 * HR's Review terms (occurrences grow only when a term is new for the applicant). Never touches other versions.
 */
async function recordSkillMapping(client, { applicantId, dataVersionId, previous, skillMapping }) {
  await replaceApplicantSkills(client, applicantId, dataVersionId, [...new Set(skillMapping.mapped.map((m) => m.skillId))]);
  const before = new Set((previous?.snapshot?.skillMapping?.unmapped ?? []).map((u) => u.term));
  for (const { term, display } of skillMapping.unmapped) {
    await recordUnmappedTerm(client, { term, display, newForApplicant: !before.has(term) });
  }
}

/**
 * A1 recompute under the locks: still waiting_pool / shortlisted (else frozen: the interview was scheduled meanwhile),
 * the matching result replaced, the application linked to the version, RANK-02's threshold re-checked and the
 * shortlist refreshed. Below the threshold an unlocked application takes the below-threshold path; a locked slot
 * stays shortlisted with its new score (owner; rule 3). Status changes run as the system, like the shortlist refresh.
 */
async function applyRecompute(client, { application: planned, matching }, { dataVersionId, resumeId }) {
  const app = await lockApplicationForRecompute(client, planned.applicationId);
  if (!app || !RECOMPUTE_STATUSES.includes(app.status)) return false;

  await replaceMatchingResult(client, app.applicationId, matching);
  await linkApplicationToVersion(client, app.applicationId, { dataVersionId, resumeId });

  const lockedSlot = app.status === A.SHORTLISTED && app.verificationStartedAt !== null;
  if (!meetsThreshold(matching.matchingScore, planned.matchingThreshold) && !lockedSlot) {
    const reason = `Matching score ${matching.matchingScore} is below the threshold ${planned.matchingThreshold}.`;
    await asSystem(client, async () => {
      await transition(client, app, A.BELOW_THRESHOLD, reason);
      await addToPool(client, { applicantId: app.applicantId, applicationId: app.applicationId, reason: POOL_REASON.BELOW_THRESHOLD });
      await notify(client, { userId: app.userId, type: N.BELOW_THRESHOLD, applicationId: app.applicationId, vars: { jobTitle: planned.jobTitle } });
    });
  }
  await refreshShortlist(client, app.vacancyId, app.applicantType);
  return true;
}
