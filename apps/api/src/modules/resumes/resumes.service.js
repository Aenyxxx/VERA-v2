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
import { reasonsComplete } from "../employment/employment.service.js";
import { matchAddress } from "../geo/geo.data.js";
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
 * there are no jobs (null). When replacing, the saved Employment history decides (the new resume does not change it);
 * with nothing saved, the new resume's jobs make it false.
 */
async function reasonForLeavingFound(userId, replacing, extraction) {
  const resumeHasJobs = Array.isArray(extraction.workHistory) && extraction.workHistory.length > 0;
  if (replacing) {
    const applicantId = await findApplicantId(userId);
    const saved = applicantId ? await listJobs(applicantId) : [];
    if (saved.length) return reasonsComplete(saved);
  }
  return resumeHasJobs ? false : null;
}

/**
 * Upload & parse (FR-PROF-01..03): svc /extract first, then store the PDF and the extraction as a draft.
 * Nothing is saved when the svc rejects the file. The profile is created only on confirm (FR-PROF-04).
 * Decision 16: with a confirmed profile the draft is a replacement resume (see replaceResume); the profile is not
 * auto-filled again, so only the file name, warnings and years are returned.
 * Decision 43: the file may be a PDF, DOCX, JPG or PNG (type from its bytes, upload.js); it is stored with its real
 * extension and content type, and the result carries `capture` for the Capture check (p2).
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

  const result = {
    warnings: extraction.warnings ?? [],
    fileName: file.originalname,
    yearsExperience: extraction.yearsExperience ?? 0,
    capture: captureOf(file, fileType, extraction, await reasonForLeavingFound(userId, replacing, extraction)), // decisions 43, 45
    skills: skillPhrases(extraction.sections?.skills), // decision 44: the chips reviewed at Setup (MAT-01 phrases)
  };
  if (replacing) return result;
  // The account email is the login and cannot be changed here (FR-PROF-05); the resume's email is ignored.
  // Decision 46: the extracted province / city names pre-select the PSGC dropdowns (null when no match).
  const profile = extraction.profile ?? {};
  return { profile: { ...profile, ...matchAddress(profile.province, profile.city), email }, ...result };
}

/**
 * POST /api/applicant/resume/replace (decision 16, PRD FR-PROF-06/07, BR-13): the parsed draft becomes the current
 * resume. The old one is archived (file kept); applications already sent keep their own resume_id and matching. The
 * new resume starts unverified; the profile does not change. Refused while a job offer or invitation is pending.
 * The file is moved out of drafts/ before the transaction (storage is not transactional) and moved back on failure.
 */
export async function replaceResume(userId) {
  const applicantId = await findApplicantId(userId);
  if (!applicantId) throw conflict("Confirm your profile before replacing your resume.");
  const draft = await findDraft(userId);
  if (!draft) throw businessRule("Upload your new resume first.");
  if (await hasPendingOffer(applicantId)) throw conflict(PENDING_OFFER);
  // Decision 44: the new file is a data version (upload) with the file's own text as matching input; an application
  // still in waiting_pool / shortlisted is recomputed and switches to this resume (svc called before the transaction).
  const plan = await prepareVersion(applicantId, {
    kind: DATA_VERSION_KIND.UPLOAD,
    resumeSections: draft.extraction?.sections ?? {},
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
