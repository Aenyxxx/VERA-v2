import {
  EMPLOYMENT_LIMITS as L,
  EMPLOYMENT_SOURCE,
  LEAVING_REASONS,
  REASON_FOR_LEAVING,
  employmentSummary,
  isYearMonth,
  jobContentChanged,
  jobsChangedFromFile,
  manilaYearMonth,
} from "@vera/shared";
import { z } from "zod";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import { commitVersion, lockForVersion, prepareEdit } from "../../domain/dataVersions.js";
import { businessRule, conflict, notFound, validationError } from "../../lib/errors.js";
import { insertDeclaration } from "../consents/consents.repository.js";
import { findApplicantId } from "../documents/documents.repository.js";

import {
  deleteJobsExcept,
  insertJob,
  listGapNotes,
  listJobs,
  lockJobIds,
  replaceGapNotes,
  updateJobReasons,
} from "./employment.repository.js";
import { reviewJobsSchema } from "./employment.schemas.js";

const NO_PROFILE = "Your profile is not set up yet.";
export const GAP_GONE = "This gap is no longer in your history. Review the gaps and save again.";
/** Decision 66: job content and adding / removing a job change only at the review after an upload. */
export const WORK_HISTORY_LOCKED = "Upload a new resume to change your work history.";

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
 * PUT /api/applicant/employment (decision 45; one Save for the whole list, owner). Decision 66 (Dec 12, 2026): the list
 * must be the saved jobs with their saved content (same ids, same title, employer, months and duties); a job added,
 * removed or changed → 409 "Upload a new resume to change your work history." (nothing written). In one transaction
 * the reasons for leaving and their detail are updated (never the content or the order), the gap notes replaced, and
 * the applicant's declaration stored (decision 49, consent_record source profile). A note must belong to a gap the
 * jobs have (≥ 2 months between jobs), else 422.
 * Decision 44: the save is a data version (edit). Reasons and gap notes are not matching input, so it never recomputes
 * (and is allowed while a job offer or invitation is pending, audit M2(a)).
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

  const plan = await prepareEdit(applicantId); // decision 66: the job content cannot change here, so neither can the input
  await withTransaction(userId, async (client) => {
    await lockForVersion(client, plan); // applicant (no recompute, so no vacancy), then the job rows
    const ownIds = await lockJobIds(client, applicantId);
    if (sentIds.some((id) => !ownIds.includes(id))) throw notFound("A job you edited was not found. Reload the page.");
    // decision 66: every saved job, each with its saved content (a new job has no id; a removed job is missing)
    const saved = await listJobs(applicantId, client);
    const savedById = new Map(saved.map((job) => [job.employmentId, job]));
    const sameJobs = jobs.length === sentIds.length && sentIds.length === ownIds.length;
    if (!sameJobs || jobs.some((job) => jobContentChanged([savedById.get(job.employmentId)], [job]))) {
      throw conflict(WORK_HISTORY_LOCKED);
    }
    for (const job of jobs) await updateJobReasons(client, applicantId, job);
    await replaceGapNotes(client, applicantId, gapNotes);
    await insertDeclaration(client, { userId, source: "profile", evidence });
    await commitVersion(client, plan, { actorId: userId });
  });

  return employmentOf(applicantId);
}

/**
 * Item 90: an extraction from svc 1.6.0 or later. Its jobs may have a blank month ("", never a current job) or a
 * month after this month (kept, so the review flags it: owner Option A), and filling a blank is not an edit (owner
 * Q3). Drafts read by 1.5.0 or before are handled exactly as before.
 */
export function fromItem90(extractorVersion) {
  const [major, minor] = String(extractorVersion ?? "").split(".").map(Number);
  return major > 1 || (major === 1 && minor >= 6);
}

/**
 * Decision 45 / 66: the svc's workHistory (EXT-07) as jobs, the way Setup and Replace resume show them for review and
 * the server compares them. Text is cut to the limits; an entry with unusable months is skipped. A current job (end
 * null: "Present") is "Still employed here"; a previous job starts without a reason. Item 90 (`item90`, a 1.6.0
 * extraction): a blank month ("") is kept blank, never a current job, and a future month is kept for the review to
 * flag; a reversed range is still skipped.
 */
export function jobsFromResume(workHistory, thisMonth = manilaYearMonth(), { item90 = false } = {}) {
  const month = (value) => isYearMonth(value) || (item90 && value === "");
  const entries = (Array.isArray(workHistory) ? workHistory : []).slice(0, L.jobs).filter((entry) => {
    const start = entry?.start;
    const end = entry?.end ?? null;
    if (!month(start) || (end !== null && !month(end))) return false;
    if (start && end && end < start) return false;
    return item90 || (start <= thisMonth && (end === null || end <= thisMonth)); // before 1.6.0: no future month
  });
  const cut = (value, max) => String(value ?? "").trim().slice(0, max);
  return entries.map((entry) => ({
    jobTitle: cut(entry.title, L.jobTitle),
    employer: cut(entry.employer, L.employer),
    startMonth: entry.start,
    endMonth: entry.end ?? null,
    reasonForLeaving: (entry.end ?? null) === null ? REASON_FOR_LEAVING.STILL_EMPLOYED : null,
    reasonDetail: null,
    duties: cut(entry.duties, L.duties) || null,
  }));
}

const jobKey = (job) => [job.jobTitle, job.employer, job.startMonth].map((v) => String(v ?? "").trim().toLowerCase()).join("|");

/**
 * Decision 66 (option A, owner): a previous job without a reason takes the reason for leaving (and its detail) of the
 * saved job with the same title, employer and start month (trimmed, ignoring case). Current jobs stay "Still employed
 * here". Never changes the job content.
 */
export function carryReasons(jobs, savedJobs = []) {
  return jobs.map((job) => {
    if (!job.endMonth || job.reasonForLeaving) return job;
    const before = savedJobs.find((s) => jobKey(s) === jobKey(job) && LEAVING_REASONS.includes(s.reasonForLeaving));
    return before ? { ...job, reasonForLeaving: before.reasonForLeaving, reasonDetail: job.reasonDetail ?? before.reasonDetail ?? null } : job;
  });
}

/**
 * Decision 66: the jobs a confirm or replace saves, from what the applicant reviewed (`jobs`; absent = the file as
 * read). `workHistoryEdited` (for prepareVersion / MAT-01) = the reviewed job content differs from the file's jobs;
 * reasons and order do not count (jobContentChanged), so a review left as read keeps the file's own experience text.
 * Item 90 (a 1.6.0 extraction, `extractorVersion`): filling a field the file left blank is not an edit
 * (jobsChangedFromFile, owner Q3), so the matching keeps the file's text; and with `saving`, a file's jobs saved as
 * read must be complete (a blank or future month → 400 naming "jobs.N.startMonth", as a reviewed list would get).
 */
export function reviewedJobs({ workHistory, jobs, savedJobs = [], extractorVersion = null, saving = false }) {
  const item90 = fromItem90(extractorVersion);
  const fileJobs = jobsFromResume(workHistory, manilaYearMonth(), { item90 });
  const reviewed = carryReasons(jobs ?? fileJobs, savedJobs);
  if (item90 && saving && jobs === undefined) z.object({ jobs: reviewJobsSchema }).parse({ jobs: reviewed });
  const workHistoryEdited = item90 ? jobsChangedFromFile(fileJobs, reviewed) : jobContentChanged(fileJobs, reviewed);
  return { fileJobs, reviewed, workHistoryEdited };
}

/**
 * Decision 66, inside the confirm / replace transaction: the reviewed jobs become the Employment history, in the
 * reviewed order (sort_order = the list index, the order matching reads them in). A job whose content is one of the
 * file's jobs is `resume`, an added or changed one `applicant`. When replacing, the saved jobs are removed first and a
 * gap note is kept only while its gap is still in the new list.
 */
export async function writeReviewedJobs(client, applicantId, { reviewed, fileJobs, replacing = false }) {
  let notes = [];
  if (replacing) {
    await lockJobIds(client, applicantId);
    notes = await listGapNotes(applicantId, client);
    await deleteJobsExcept(client, applicantId, []);
  }
  for (const [index, job] of reviewed.entries()) {
    const fromFile = fileJobs.some((fileJob) => !jobContentChanged([fileJob], [job]));
    await insertJob(client, applicantId, job, index, fromFile ? EMPLOYMENT_SOURCE.RESUME : EMPLOYMENT_SOURCE.APPLICANT);
  }
  if (replacing) {
    const gaps = employmentSummary(reviewed, manilaYearMonth()).gaps;
    await replaceGapNotes(client, applicantId, notes.filter((n) => gaps.some((g) => g.start === n.gapStart && g.end === n.gapEnd)));
  }
  return reviewed.length;
}

/**
 * true when every previous job has a leaving reason (a current job, end null, always has one); null when there are no
 * jobs. Item 90: a blank end ("") is not a current job, so it needs its reason too.
 */
export function reasonsComplete(jobs) {
  if (!jobs.length) return null;
  return jobs.every((job) => job.endMonth === null || LEAVING_REASONS.includes(job.reasonForLeaving));
}
