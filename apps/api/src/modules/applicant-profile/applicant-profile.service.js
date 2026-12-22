import { randomUUID } from "node:crypto";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import { AppError, notFound } from "../../lib/errors.js";
import { DATA_VERSION_KIND } from "@vera/shared";

import { commitVersion, lockForVersion, prepareEdit, prepareVersion } from "../../domain/dataVersions.js";
import { insertDeclaration } from "../consents/consents.repository.js";
import { findApplicantId } from "../documents/documents.repository.js";
import { reviewedJobs, writeReviewedJobs } from "../employment/employment.service.js";
import { hasApplicantProfile } from "../me/me.repository.js";
import { findDraft } from "../resumes/resumes.repository.js";
import { copyDraftFile, deleteReadDraft, removeDraftFile, savedAfterAll, uploadAgain } from "../resumes/resumes.service.js";

import {
  findProfile,
  insertApplicant,
  insertExtraction,
  insertResume,
  updateProfile,
} from "./applicant-profile.repository.js";

// Item 87: its own code, so the web knows this press found the profile saved (another tab, or a lost answer).
const profileExists = () => new AppError(409, "PROFILE_EXISTS", "Your profile is already set up.");

/**
 * Confirm profile (FR-PROF-04): applicant + resume + resume_extraction are saved together, the draft is removed.
 * Item 87: the draft file is copied before the transaction (storage is not transactional) and removed only after the
 * commit, so pressing Confirm again after any failure needs no new upload (resumes.service.js copyDraftFile). A lost
 * COMMIT answer is settled by a read (saved → the normal answer). No draft at all → 422 UPLOAD_AGAIN.
 * Decision 49 Part B: the applicant's declaration is stored in the same transaction (consent_record, source profile).
 * Decision 45: the resume's work history (svc EXT-07) becomes the Employment history in it too. Decision 66: as the
 * applicant reviewed it at Setup (`jobs`; undefined = the resume's jobs as read, source resume).
 * Decision 44: v1 of the applicant's data versions (upload) is written last, from what was just saved; `skills` = the
 * chips reviewed at Setup (null = the resume's own phrases). Skills and jobs left as read → matching reads the stored
 * text byte for byte; changed job content → matching's experience = the reviewed jobs (MAT-01).
 */
export async function confirmProfile({ userId, profile, skills = null, jobs, evidence = {} }) {
  if (await hasApplicantProfile(userId)) throw profileExists();
  const draft = await findDraft(userId);
  if (!draft) throw uploadAgain();

  const applicantId = randomUUID();
  const { fileJobs, reviewed, workHistoryEdited } = reviewedJobs({
    workHistory: draft.extraction?.workHistory,
    jobs,
    extractorVersion: draft.extraction?.extractorVersion, // item 90: a 1.6.0 draft (blanks; filling one is no edit)
    saving: true,
  });
  const plan = await prepareVersion(null, {
    kind: DATA_VERSION_KIND.UPLOAD,
    resumeSections: draft.extraction?.sections ?? {},
    skills,
    workHistoryEdited, // decision 66: the reviewed job content differs from the resume's jobs
    jobs: reviewed,
    mapSkills: true, // decision 50 Part B (MAT-06): Setup builds the skill list
  });
  // the draft file gone → another tab confirmed meanwhile (409 PROFILE_EXISTS), else UPLOAD_AGAIN
  const filePath = await copyDraftFile(draft, applicantId, async () => {
    if (await hasApplicantProfile(userId)) throw profileExists();
  });

  try {
    await withTransaction(userId, async (client) => {
      await insertApplicant(client, applicantId, userId, profile);
      const resumeId = await insertResume(client, {
        applicantId,
        filePath,
        originalFilename: draft.originalFilename,
        fileSizeBytes: draft.fileSizeBytes,
      });
      await insertExtraction(client, resumeId, draft.extraction);
      await writeReviewedJobs(client, applicantId, { reviewed, fileJobs }); // decision 66
      await deleteReadDraft(client, userId, draft); // item 87: exactly the draft that was read, else 409
      await insertDeclaration(client, { userId, source: "profile", evidence });
      await commitVersion(client, plan, { actorId: userId, applicantId }); // decision 44: v1
    });
  } catch (error) {
    if (!(await savedAfterAll(error, { userId, filePath }))) {
      if (error.code === "23505") throw profileExists(); // a second confirm (tab or press) won the race
      throw error;
    }
  }

  await removeDraftFile(userId, draft);
  return { applicantId };
}

export async function getProfile(userId) {
  const profile = await findProfile(pool, userId);
  if (!profile) throw notFound("Your profile is not set up yet.");
  return profile;
}

/**
 * Edit the confirmed profile (FR-PROF-05). Email is never changed here. Decision 49 Part B: the update and the
 * applicant's declaration (consent_record, source profile) commit together. Decision 44: so does a new data version
 * (edit); profile fields are not matching input, so it never recomputes (A26).
 */
export async function editProfile({ userId, profile, evidence = {} }) {
  const applicantId = await findApplicantId(userId);
  if (!applicantId) throw notFound("Your profile is not set up yet.");
  const plan = await prepareEdit(applicantId);
  await withTransaction(userId, async (client) => {
    await lockForVersion(client, plan);
    const updated = await updateProfile(client, userId, profile);
    if (!updated) throw notFound("Your profile is not set up yet.");
    await insertDeclaration(client, { userId, source: "profile", evidence });
    await commitVersion(client, plan, { actorId: userId });
  });
  return findProfile(pool, userId);
}
