import { skillPhrases } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { versionSkills } from "../../domain/dataVersions.js";
import { mapChips } from "../../domain/skillMapping.js";
import { notFound } from "../../lib/errors.js";
import { findProfile } from "../applicant-profile/applicant-profile.repository.js";
import { findCurrentVersion, readCurrentResume } from "../data-versions/data-versions.repository.js";

const NO_PROFILE = "Your profile is not set up yet.";

/**
 * GET /api/applicant/extracted (decision 44; My Profile's read-only chips since decision 66): the confirmed skills (the current version's; a v1 not reviewed yet has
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
 * POST /api/applicant/skills/lookup (decision 50 Part B): each chip with the bank skill it maps to (MAT-06), so Setup,
 * the Replace resume review and My Profile can label it: { text, skillName, via: "name" | "alias" } or skillName null.
 * Bank names only (agency data, never a company: rule 4). Nothing is stored; the save maps again.
 */
export async function lookupSkills({ skills }) {
  const { mapped } = await mapChips(skills);
  return skills.map((text) => {
    const hit = mapped.find((m) => m.text === text);
    return { text, skillName: hit?.name ?? null, via: hit?.via ?? null };
  });
}
