import { randomUUID } from "node:crypto";

import { DATA_VERSION_KIND, skillPhrases } from "@vera/shared";

import { commitVersion, lockForVersion, prepareVersion } from "../../domain/dataVersions.js";
import { RESUME_TYPES } from "../../lib/fileTypes.js";

import { withTransaction } from "../../db/tx.js";
import { businessRule, conflict, notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { moveFile, removeFiles, signedUrl, uploadFile } from "../../lib/storage.js";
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
  upsertDraft,
} from "./resumes.repository.js";

const BUCKET = "resumes";
const PENDING_OFFER = "Answer your pending job offer or invitation first.";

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
    await removeFiles(BUCKET, [filePath]).catch(() => {});
    throw error;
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

/**
 * POST /api/applicant/resume/replace (decision 16, PRD FR-PROF-06/07, BR-13): the parsed draft becomes the current
 * resume. The old one is archived (file kept); applications already sent keep their own resume_id and matching. The
 * new resume starts unverified; the profile does not change. Refused while a job offer or invitation is pending.
 * The file is moved out of drafts/ before the transaction (storage is not transactional) and moved back on failure.
 * Decision 66 (option A, owner): `skills` / `jobs` = what the applicant reviewed after the Capture check (each absent
 * = the new file as read). The reviewed jobs replace the Employment history (reasons for leaving carried over from saved
 * jobs with the same title, employer and start month; a gap note kept while its gap remains).
 */
export async function replaceResume(userId, { skills = null, jobs } = {}) {
  const applicantId = await findApplicantId(userId);
  if (!applicantId) throw conflict("Confirm your profile before replacing your resume.");
  const draft = await findDraft(userId);
  if (!draft) throw businessRule("Upload your new resume first.");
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

  const filePath = `${applicantId}/${draft.filePath.split("/").pop()}`;
  await moveFile(BUCKET, draft.filePath, filePath);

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
      await deleteDraft(userId, client);
      await commitVersion(client, plan, { actorId: userId });
    });
  } catch (error) {
    await moveFile(BUCKET, filePath, draft.filePath).catch(() => logger.error("resume file not moved back to drafts"));
    throw error;
  }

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
