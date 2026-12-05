// GET /api/admin/applications/:id/packet (decision 21; decision 33: by application, from the Ranking tab): staff only
// (admin router), read-only, built on request, never stored. Logs (if any) carry ids only: no names, no resume text.
import { PACKET_STATUSES, SECTION_CODES } from "@vera/shared";

import { conflict, notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { downloadFile } from "../../lib/storage.js";
import { listSourceRatings, ratedSections } from "../evaluations/evaluations.repository.js";
import { PHOTO_BUCKET } from "../photos/photos.service.js";

import { findPacketData } from "./endorsements.repository.js";
import { buildPacket, packetContent, packetFileName } from "./packet.js";

const RESUME_BUCKET = "resumes";

/** Decision 48 (A16): the applicant's photo for the cover, or null. A failed download never blocks the packet. */
async function packetPhoto(row) {
  if (!row.photoPath) return null;
  try {
    const bytes = await downloadFile(PHOTO_BUCKET, row.photoPath);
    return { bytes, type: row.photoPath.endsWith(".png") ? "png" : "jpg" };
  } catch {
    logger.error({ applicationId: row.applicationId }, "packet photo not downloaded; cover built without it");
    return null;
  }
}

/**
 * Only an evaluated application that passed (final ≥ passing, stored `final_evaluation.passed`) and is passed or later
 * (PACKET_STATUSES) gets a packet.
 * @returns {Promise<{ fileName: string, bytes: Uint8Array }>}
 */
export async function getEndorsementPacket(applicationId) {
  const row = await findPacketData(applicationId);
  if (!row) throw notFound("Application not found.");
  if (!row.sourceApplicationId) throw conflict("This applicant has no evaluation for a packet.");
  if (row.passed !== true || !PACKET_STATUSES.includes(row.status)) {
    throw conflict("Only an applicant who passed the assessment can get an endorsement packet.");
  }
  if (!row.resumePath) throw conflict("This application has no resume file.");

  // The original interview's own rated items with their wording (WSM-03 source; decision 54: never the active profile).
  const ratings = await listSourceRatings(row.sourceApplicationId);
  const sections = ratedSections(ratings);
  if (SECTION_CODES.some((code) => !sections.some((s) => s.sectionCode === code))) {
    throw conflict("The evaluation does not have a rating in every Competency Profile section.");
  }
  const content = packetContent(row, sections, ratings);
  const bytes = await downloadFile(RESUME_BUCKET, row.resumePath); // application.resume_id: the verified file
  const resume = { bytes, mimeType: row.resumeMimeType ?? "application/pdf", fileName: row.resumeFileName ?? "resume" }; // decision 43
  const photo = await packetPhoto(row);
  return { fileName: packetFileName(row), bytes: await buildPacket(content, resume, photo) };
}
