import { randomUUID } from "node:crypto";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import { businessRule, conflict, notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { moveFile } from "../../lib/storage.js";
import { DATA_VERSION_KIND } from "@vera/shared";

import { commitVersion, lockForVersion, prepareEdit, prepareVersion } from "../../domain/dataVersions.js";
import { insertDeclaration } from "../consents/consents.repository.js";
import { findApplicantId } from "../documents/documents.repository.js";
import { reviewedJobs, writeReviewedJobs } from "../employment/employment.service.js";
import { hasApplicantProfile } from "../me/me.repository.js";
import { deleteDraft, findDraft } from "../resumes/resumes.repository.js";

import {
  findProfile,
  insertApplicant,
  insertExtraction,
  insertResume,
  updateProfile,
} from "./applicant-profile.repository.js";

const BUCKET = "resumes";
const ALREADY_SET_UP = "Your profile is already set up.";

/**
 * Confirm profile (FR-PROF-04): applicant + resume + resume_extraction are saved together, the draft is removed.
 * The file is moved out of drafts/ before the transaction (storage is not transactional) and moved back on failure.
 * Decision 49 Part B: the applicant's declaration is stored in the same transaction (consent_record, source profile).
 * Decision 45: the resume's work history (svc EXT-07) becomes the Employment history in it too. Decision 66: as the
 * applicant reviewed it at Setup (`jobs`; undefined = the resume's jobs as read, source resume).
 * Decision 44: v1 of the applicant's data versions (upload) is written last, from what was just saved; `skills` = the
 * chips reviewed at Setup (null = the resume's own phrases). Skills and jobs left as read → matching reads the stored
 * text byte for byte; changed job content → matching's experience = the reviewed jobs (MAT-01).
 */
export async function confirmProfile({ userId, profile, skills = null, jobs, evidence = {} }) {
  if (await hasApplicantProfile(userId)) throw conflict(ALREADY_SET_UP);
  const draft = await findDraft(userId);
  if (!draft) throw businessRule("Upload your resume first.");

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
  const filePath = `${applicantId}/${draft.filePath.split("/").pop()}`;
  await moveFile(BUCKET, draft.filePath, filePath);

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
      await deleteDraft(userId, client);
      await insertDeclaration(client, { userId, source: "profile", evidence });
      await commitVersion(client, plan, { actorId: userId, applicantId }); // decision 44: v1
    });
  } catch (error) {
    await moveFile(BUCKET, filePath, draft.filePath).catch(() => logger.error("resume file not moved back to drafts"));
    if (error.code === "23505") throw conflict(ALREADY_SET_UP); // a second confirm won the race
    throw error;
  }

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
