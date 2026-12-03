import {
  EMPLOYMENT_LIMITS as L,
  EMPLOYMENT_SOURCE,
  LEAVING_REASONS,
  REASON_FOR_LEAVING,
  employmentSummary,
  isYearMonth,
  manilaYearMonth,
} from "@vera/shared";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import { commitVersion, lockForVersion, prepareEdit } from "../../domain/dataVersions.js";
import { businessRule, notFound, validationError } from "../../lib/errors.js";
import { insertDeclaration } from "../consents/consents.repository.js";
import { findApplicantId } from "../documents/documents.repository.js";

import {
  deleteJobsExcept,
  insertJob,
  listGapNotes,
  listJobs,
  lockJobIds,
  replaceGapNotes,
  updateJob,
} from "./employment.repository.js";

const NO_PROFILE = "Your profile is not set up yet.";
export const GAP_GONE = "This gap is no longer in your history. Review the gaps and save again.";

/** Jobs + gap notes + the summary (total experience, jobs listed, gaps with their note). */
function withSummary(jobs, gapNotes, thisMonth = manilaYearMonth()) {
  const summary = employmentSummary(jobs, thisMonth);
  const noteOf = (gap) => gapNotes.find((n) => n.gapStart === gap.start && n.gapEnd === gap.end)?.note ?? null;
  return { jobs, gapNotes, summary: { ...summary, gaps: summary.gaps.map((gap) => ({ ...gap, note: noteOf(gap) })) } };
}

/** The applicant's employment history for a given applicant (My Profile, and HR's review sheet). */
export async function employmentOf(applicantId, db = pool) {
  const [jobs, gapNotes] = await Promise.all([listJobs(applicantId, db), listGapNotes(applicantId, db)]);
  return withSummary(jobs, gapNotes);
}

// GET /api/applicant/employment
export async function getEmployment(userId) {
  const applicantId = await findApplicantId(userId);
  if (!applicantId) throw notFound(NO_PROFILE);
  return employmentOf(applicantId);
}

/**
 * PUT /api/applicant/employment (decision 45; one Save for the whole list, owner): in one transaction, the jobs left
 * out are deleted, kept jobs updated (their source stays), new jobs inserted (source applicant), the order saved, the
 * gap notes replaced, and the applicant's declaration stored (decision 49, consent_record source profile).
 * A note must belong to a gap the submitted jobs have (≥ 2 months between jobs), else 422.
 * Decision 44: the save is a data version (edit). Once the job content differs, matching's experience is the job list,
 * so an application still in waiting_pool / shortlisted is recomputed (svc called before the transaction; A1).
 */
export async function saveEmployment({ userId, jobs, gapNotes, evidence = {} }) {
  const applicantId = await findApplicantId(userId);
  if (!applicantId) throw notFound(NO_PROFILE);

  const sentIds = jobs.map((job) => job.employmentId).filter(Boolean);
  if (new Set(sentIds).size !== sentIds.length) throw validationError("A job is listed twice.");

  const gaps = employmentSummary(jobs, manilaYearMonth()).gaps;
  for (const note of gapNotes) {
    if (!gaps.some((gap) => gap.start === note.gapStart && gap.end === note.gapEnd)) throw businessRule(GAP_GONE);
  }

  const plan = await prepareEdit(applicantId, { jobs });
  await withTransaction(userId, async (client) => {
    await lockForVersion(client, plan); // vacancy (when recomputing) → applicant, then the job rows
    const ownIds = await lockJobIds(client, applicantId);
    if (sentIds.some((id) => !ownIds.includes(id))) throw notFound("A job you edited was not found. Reload the page.");
    await deleteJobsExcept(client, applicantId, sentIds);
    for (const [index, job] of jobs.entries()) {
      if (job.employmentId) await updateJob(client, applicantId, job, index);
      else await insertJob(client, applicantId, job, index, EMPLOYMENT_SOURCE.APPLICANT);
    }
    await replaceGapNotes(client, applicantId, gapNotes);
    await insertDeclaration(client, { userId, source: "profile", evidence });
    await commitVersion(client, plan, { actorId: userId });
  });

  return employmentOf(applicantId);
}

/**
 * Setup (decision 45): the svc's workHistory (EXT-07) becomes the applicant's first employment rows (source resume),
 * inside the confirm transaction. Text is cut to the limits; an entry with unusable months is skipped. A current job
 * is "Still employed here"; a previous job starts without a reason (the applicant adds it on My Profile).
 */
export async function insertWorkHistoryFromResume(client, applicantId, workHistory, thisMonth = manilaYearMonth()) {
  const entries = (Array.isArray(workHistory) ? workHistory : []).slice(0, L.jobs).filter((entry) => {
    const end = entry?.end ?? null;
    if (!isYearMonth(entry?.start) || entry.start > thisMonth) return false;
    return end === null || (isYearMonth(end) && end >= entry.start && end <= thisMonth);
  });
  const cut = (value, max) => String(value ?? "").trim().slice(0, max);
  for (const [index, entry] of entries.entries()) {
    const job = {
      jobTitle: cut(entry.title, L.jobTitle),
      employer: cut(entry.employer, L.employer),
      startMonth: entry.start,
      endMonth: entry.end ?? null,
      reasonForLeaving: entry.end ? null : REASON_FOR_LEAVING.STILL_EMPLOYED,
      reasonDetail: null,
      duties: cut(entry.duties, L.duties) || null,
    };
    await insertJob(client, applicantId, job, index, EMPLOYMENT_SOURCE.RESUME);
  }
  return entries.length;
}

/** true when every previous job has a leaving reason (a current job always has one); null when there are no jobs. */
export function reasonsComplete(jobs) {
  if (!jobs.length) return null;
  return jobs.every((job) => !job.endMonth || LEAVING_REASONS.includes(job.reasonForLeaving));
}
