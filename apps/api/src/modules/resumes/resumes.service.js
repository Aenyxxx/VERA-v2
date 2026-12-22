import { randomUUID } from "node:crypto";

import { DATA_VERSION_KIND, skillPhrases } from "@vera/shared";

import { commitVersion, lockForVersion, prepareVersion } from "../../domain/dataVersions.js";
import { RESUME_TYPES } from "../../lib/fileTypes.js";

import { withTransaction } from "../../db/tx.js";
import { commitUnknown } from "../../lib/connectionErrors.js";
import { AppError, conflict, connectionProblem, notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { copyFile, removeFiles, signedUrl, uploadFile } from "../../lib/storage.js";
import { extractResume } from "../../lib/svcClient.js";
import { insertExtraction, insertResume } from "../applicant-profile/applicant-profile.repository.js";
import { findApplicantId } from "../documents/documents.repository.js";
import { listJobs } from "../employment/employment.repository.js";
import { reasonsComplete, reviewedJobs, writeReviewedJobs } from "../employment/employment.service.js";
import { matchAddress, matchBarangay } from "../geo/geo.data.js";
import { hasApplicantProfile } from "../me/me.repository.js";

import {
  archiveCurrentResume,
  deleteDraft,
  findCurrentResume,
  findDraft,
  hasPendingOffer,
  resumePathSaved,
  upsertDraft,
} from "./resumes.repository.js";

const BUCKET = "resumes";
const PENDING_OFFER = "Answer your pending job offer or invitation first.";

// Item 87: the web acts on these codes, never on the message text.
export const UPLOAD_AGAIN = "Please upload your resume again.";
/** The uploaded resume is gone (its file, or at Confirm its draft) → 422; it changed during the save → 409. */
export const uploadAgain = (status = 422) => new AppError(status, "UPLOAD_AGAIN", UPLOAD_AGAIN);
/** Replace resume with no uploaded draft (also: another tab already used it). */
export const noDraft = () => new AppError(422, "NO_DRAFT", "Upload your new resume first.");

const filled = (text) => String(text ?? "").trim() !== "";

/**
 * Decision 43 (p2): what the applicant's Capture check shows: the file, how it was read (pdf_text | docx | ocr), the
 * text VERA read, the OCR confidence summary, and which checklist items were found (equal weight, A21).
 * Decision 45: `reasonForLeaving` = null (no jobs: the item is hidden), or whether every previous job has its reason.
 */
function captureOf(file, type, extraction, reasonForLeaving = null) {
  const profile = extraction.profile ?? {};
  const sections = extraction.sections ?? {};
  return {
    fileName: file.originalname,
    fileSizeBytes: file.size,
    mimeType: type.mime,
    source: extraction.source ?? "pdf_text",
    pageCount: extraction.pageCount ?? null,
    text: extraction.rawText ?? "",
    ocr: extraction.ocr ?? null,
    jobsFound: Array.isArray(extraction.workHistory) ? extraction.workHistory.length : 0, // decision 45 (EXT-07)
    found: {
      personalInfo: (filled(profile.firstName) || filled(profile.lastName)) && (filled(profile.email) || filled(profile.contactNumber)),
      education: filled(sections.education),
      experience: filled(sections.experience),
      skills: filled(sections.skills),
      reasonForLeaving,
    },
  };
}

/**
 * Decision 45: the Capture check's "Reason for leaving" item. At Setup the resume's jobs have no reason yet (false), or
 * there are no jobs (null). Decision 66: when replacing, the new file's jobs become the Employment history, so the
 * item follows them with the reasons carried over from the saved jobs (null when the new file has no jobs).
 */
function reasonForLeavingFound(replacing, extraction, jobs) {
  if (replacing) return reasonsComplete(jobs);
  const resumeHasJobs = Array.isArray(extraction.workHistory) && extraction.workHistory.length > 0;
  return resumeHasJobs ? false : null;
}

/** Decision 66: the applicant's saved jobs when replacing (their reasons are carried over), none at Setup. */
async function savedJobsOf(userId, replacing) {
  if (!replacing) return [];
  const applicantId = await findApplicantId(userId);
  return applicantId ? listJobs(applicantId) : [];
}

/**
 * Item 87: the draft upsert failed. Surely not saved → the new file is removed (as before) and false. Its answer was lost
 * (commitUnknown) → read the draft: it points at the new file → saved after all (true); otherwise, or when the read
 * fails too, both files are kept (the row may point at either) and a 503 follows (pressing Upload again is safe).
 */
async function draftSavedAfterAll(error, userId, filePath) {
  if (!commitUnknown(error)) {
    await removeFiles(BUCKET, [filePath]).catch(() => {});
    return false;
  }
  const draft = await findDraft(userId).catch(() => null);
  if (draft?.filePath === filePath) return true;
  logger.warn({ userId }, "resume draft save unknown: files kept");
  throw connectionProblem();
}

/**
 * Upload & parse (FR-PROF-01..03): svc /extract first, then store the PDF and the extraction as a draft.
 * Nothing is saved when the svc rejects the file. The profile is created only on confirm (FR-PROF-04).
 * Decision 16: with a confirmed profile the draft is a replacement resume (see replaceResume); the profile is not
 * auto-filled again, so only the file name, warnings and years are returned.
 * Decision 43: the file may be a PDF, DOCX, JPG or PNG (type from its bytes, upload.js); it is stored with its real
 * extension and content type, and the result carries `capture` for the Capture check (p2).
 * Decision 66: the result also carries `jobs`, the file's jobs as the review step shows them (when replacing, with the
 * reasons for leaving carried over from the saved jobs); confirm and replace compare the reviewed list with them.
 */
export async function parseResume({ userId, email, file, fileType = RESUME_TYPES.pdf }) {
  const replacing = await hasApplicantProfile(userId);

  const extraction = await extractResume(file.buffer, file.originalname, fileType.mime);

  // never trust the client's file name for paths: a new id with the extension of the real type
  const filePath = `drafts/${userId}/${randomUUID()}.${fileType.ext}`;
  await uploadFile(BUCKET, filePath, file.buffer, fileType.mime);

  const previous = await findDraft(userId);
  try {
    await upsertDraft({
      userId,
      filePath,
      originalFilename: file.originalname.slice(0, 255),
      fileSizeBytes: file.size,
      extraction,
    });
  } catch (error) {
    if (!(await draftSavedAfterAll(error, userId, filePath))) throw error;
  }
  if (previous) {
    await removeFiles(BUCKET, [previous.filePath]).catch(() => logger.warn("old resume draft file not removed"));
  }

  const { reviewed: jobs } = reviewedJobs({
    workHistory: extraction.workHistory,
    savedJobs: await savedJobsOf(userId, replacing),
    extractorVersion: extraction.extractorVersion, // item 90: blank and future months kept for the review to flag
  });
  const result = {
    warnings: extraction.warnings ?? [],
    fileName: file.originalname,
    yearsExperience: extraction.yearsExperience ?? 0,
    capture: captureOf(file, fileType, extraction, reasonForLeavingFound(replacing, extraction, jobs)), // decisions 43, 45, 66
    skills: skillPhrases(extraction.sections?.skills), // decision 44: the chips reviewed at Setup (MAT-01 phrases)
    jobs, // decision 66: the jobs reviewed at Setup / Replace resume
  };
  if (replacing) return result;
  // The account email is the login and cannot be changed here (FR-PROF-05); the resume's email is ignored.
  // Decision 46: the extracted province / city names pre-select the PSGC dropdowns (null when no match).
  // Item 83: so does the barangay, inside the matched city; the svc's zipCode pre-fills the ZIP as it is.
  const profile = extraction.profile ?? {};
  const address = matchAddress(profile.province, profile.city);
  const barangayCode = matchBarangay(address.cityCode, profile.barangay);
  return { profile: { ...profile, ...address, barangayCode, email }, ...result };
}

// ---------------------------------------------------------------- item 87: the draft file during Confirm / Replace
//
// The draft file stays where it is until the save has committed: a COPY at a path no other attempt uses
// (<applicantId>/<new uuid>.<ext>) is made before the transaction (rule 7), the resume row points at the copy, and the
// draft file is removed only after the commit. An attempt deletes only (a) its own copy, and only when its transaction
// surely did not commit, or (b) the draft file once the save is known to be committed. No resume row ever points into
// drafts/, so a file in use is never deleted. Pressing Confirm / Use this resume again always finds the draft file.

/**
 * Copies the draft file for this attempt and returns the copy's path. The draft file is gone → `whyMissing()` throws
 * the right answer (another tab already saved: 409 PROFILE_EXISTS / 422 NO_DRAFT; else UPLOAD_AGAIN). A copy that
 * failed otherwise is removed (best effort; only this attempt knows its path) and the error is thrown.
 */
export async function copyDraftFile(draft, applicantId, whyMissing) {
  const filePath = `${applicantId}/${randomUUID()}.${draft.filePath.split(".").pop()}`;
  try {
    await copyFile(BUCKET, draft.filePath, filePath);
  } catch (error) {
    if (error.fileMissing) {
      await whyMissing();
      throw uploadAgain();
    }
    await removeFiles(BUCKET, [filePath]).catch(() => {});
    throw error;
  }
  return filePath;
}

/** After the commit: the draft row is gone, so its file is not needed any more (best effort, ids only in the log). */
export async function removeDraftFile(userId, draft) {
  await removeFiles(BUCKET, [draft.filePath]).catch(() => logger.warn({ userId }, "resume draft file not removed"));
}

/**
 * A failed save. Its COMMIT answer was lost (commitUnknown) → a resume row pointing at the copy means it committed:
 * true (the caller finishes like a normal save). Not found, or the read fails too → the copy is KEPT (a slow COMMIT
 * could still land) and a 503 follows: pressing again is safe, so the plain "Connection problem" message. Any other
 * failure surely did not commit → this attempt's copy is removed (best effort) and false.
 */
export async function savedAfterAll(error, { userId, filePath }) {
  if (!commitUnknown(error)) {
    await removeFiles(BUCKET, [filePath]).catch(() => logger.warn({ userId }, "resume copy not removed after a failed save"));
    return false;
  }
  if ((await resumePathSaved(filePath).catch(() => null)) === true) return true;
  logger.warn({ userId }, "resume save unknown: copy and draft file kept");
  throw connectionProblem();
}

/**
 * Inside the save: delete exactly the draft that was read. Another tab replaced or used it meanwhile → 409
 * UPLOAD_AGAIN, and the transaction rolls back.
 */
export async function deleteReadDraft(client, userId, draft) {
  if ((await deleteDraft(client, userId, draft.filePath)) !== 1) throw uploadAgain(409);
}

/**
 * POST /api/applicant/resume/replace (decision 16, PRD FR-PROF-06/07, BR-13): the parsed draft becomes the current
 * resume. The old one is archived (file kept); applications already sent keep their own resume_id and matching. The
 * new resume starts unverified; the profile does not change. Refused while a job offer or invitation is pending.
 * Item 87: the draft file is copied before the transaction and removed after the commit (see copyDraftFile).
 * Decision 66 (option A, owner): `skills` / `jobs` = what the applicant reviewed after the Capture check (each absent
 * = the new file as read). The reviewed jobs replace the Employment history (reasons for leaving carried over from saved
 * jobs with the same title, employer and start month; a gap note kept while its gap remains).
 */
export async function replaceResume(userId, { skills = null, jobs } = {}) {
  const applicantId = await findApplicantId(userId);
  if (!applicantId) throw conflict("Confirm your profile before replacing your resume.");
  const draft = await findDraft(userId);
  if (!draft) throw noDraft();
  if (await hasPendingOffer(applicantId)) throw conflict(PENDING_OFFER);
  const { fileJobs, reviewed, workHistoryEdited } = reviewedJobs({
    workHistory: draft.extraction?.workHistory,
    jobs,
    savedJobs: await listJobs(applicantId),
    extractorVersion: draft.extraction?.extractorVersion, // item 90: a 1.6.0 draft (blanks; filling one is no edit)
    saving: true,
  });
  // Decision 44: the new file is a data version (upload); skills and jobs left as read = the file's own text as
  // matching input. An application still in waiting_pool / shortlisted is recomputed and switches to this resume
  // (svc called before the transaction).
  const plan = await prepareVersion(applicantId, {
    kind: DATA_VERSION_KIND.UPLOAD,
    resumeSections: draft.extraction?.sections ?? {},
    skills, // decision 66: the reviewed chips (null = the file's phrases)
    workHistoryEdited, // decision 66: the reviewed job content differs from the file's jobs
    jobs: reviewed,
    mapSkills: true, // decision 50 Part B (MAT-06): a new file builds the skill list
  });

  // item 87: the draft file gone → another tab used the draft (no draft row: 422 NO_DRAFT), else UPLOAD_AGAIN
  const filePath = await copyDraftFile(draft, applicantId, async () => {
    if (!(await findDraft(userId))) throw noDraft();
  });

  try {
    await withTransaction(userId, async (client) => {
      await lockForVersion(client, plan); // vacancy (when recomputing) → applicant: serializes with apply and a second replace
      if (await hasPendingOffer(applicantId, client)) throw conflict(PENDING_OFFER);
      await archiveCurrentResume(client, applicantId);
      const resumeId = await insertResume(client, {
        applicantId,
        filePath,
        originalFilename: draft.originalFilename,
        fileSizeBytes: draft.fileSizeBytes,
      });
      await insertExtraction(client, resumeId, draft.extraction); // matching reads it; the PDF is never re-sent
      await writeReviewedJobs(client, applicantId, { reviewed, fileJobs, replacing: true }); // decision 66
      await deleteReadDraft(client, userId, draft); // item 87: exactly the draft that was read, else 409
      await commitVersion(client, plan, { actorId: userId });
    });
  } catch (error) {
    if (!(await savedAfterAll(error, { userId, filePath }))) throw error;
  }

  await removeDraftFile(userId, draft);
  return getCurrentResume(userId);
}

/** My Documents → Resume tab. The storage path stays on the server. */
export async function getCurrentResume(userId) {
  const resume = await findCurrentResume(userId);
  if (!resume) throw notFound("You have no resume yet.");
  const { filePath: _path, ...view } = resume;
  return view;
}

/** Signed link (10 min) to the applicant's own current resume. */
export async function getCurrentResumeUrl(userId) {
  const resume = await findCurrentResume(userId);
  if (!resume) throw notFound("You have no resume yet.");
  return { url: await signedUrl(BUCKET, resume.filePath) };
}
