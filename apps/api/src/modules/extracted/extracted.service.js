import { skillPhrases } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import { commitVersion, lockForVersion, prepareEdit, versionSkills } from "../../domain/dataVersions.js";
import { mapChips } from "../../domain/skillMapping.js";
import { notFound } from "../../lib/errors.js";
import { findProfile } from "../applicant-profile/applicant-profile.repository.js";
import { insertDeclaration } from "../consents/consents.repository.js";
import { findCurrentVersion, readCurrentResume } from "../data-versions/data-versions.repository.js";

import { updateExtractedFields } from "./extracted.repository.js";

const NO_PROFILE = "Your profile is not set up yet.";

/**
 * GET /api/applicant/extracted (decision 44): the confirmed skills (the current version's; a v1 not reviewed yet has
 * the resume's phrases), the resume's own phrases, education and contact, and the words OCR was unsure of (decision 43).
 */
export async function getExtracted(userId) {
  const profile = await findProfile(pool, userId);
  if (!profile) throw notFound(NO_PROFILE);
  const [version, resume] = await Promise.all([
    findCurrentVersion(pool, profile.applicantId),
    readCurrentResume(pool, profile.applicantId),
  ]);
  const fromResume = skillPhrases(resume?.sections?.skills);
  return {
    skills: version ? versionSkills(version) : fromResume,
    skillsFromResume: fromResume,
    educationLevel: profile.educationLevel,
    contactNumber: profile.contactNumber,
    email: profile.email,
    lowConfidenceWords: (resume?.ocr?.lowConfidenceWords ?? []).map((w) => w.text),
  };
}

/**
 * PUT /api/applicant/extracted: education + contact on the applicant, the declaration (decision 49), and a new data
 * version — in one transaction. A changed skill list changes the matching input, so an application still in
 * waiting_pool / shortlisted is recomputed (svc called before the transaction; A1).
 */
export async function saveExtracted({ userId, skills, educationLevel, contactNumber, evidence = {} }) {
  const profile = await findProfile(pool, userId);
  if (!profile) throw notFound(NO_PROFILE);
  const plan = await prepareEdit(profile.applicantId, { skills });
  await withTransaction(userId, async (client) => {
    await lockForVersion(client, plan);
    await updateExtractedFields(client, profile.applicantId, { educationLevel, contactNumber });
    await insertDeclaration(client, { userId, source: "profile", evidence });
    await commitVersion(client, plan, { actorId: userId });
  });
  return getExtracted(userId);
}

/**
 * POST /api/applicant/skills/lookup (decision 50 Part B): each chip with the bank skill it maps to (MAT-06), so Setup and
 * Review extracted details can label it before the save: { text, skillName, via: "name" | "alias" } or skillName null.
 * Bank names only (agency data, never a company: rule 4). Nothing is stored; the save maps again.
 */
export async function lookupSkills({ skills }) {
  const { mapped } = await mapChips(skills);
  return skills.map((text) => {
    const hit = mapped.find((m) => m.text === text);
    return { text, skillName: hit?.name ?? null, via: hit?.via ?? null };
  });
}
