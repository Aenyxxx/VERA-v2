import { randomUUID } from "node:crypto";

import { withTransaction } from "../../db/tx.js";
import { notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { removeFiles, signedUrl, signedUrls, uploadFile } from "../../lib/storage.js";

import { findOwnPhoto, findPhotoByApplicant, lockOwnPhoto, setPhotoPath } from "./photos.repository.js";

// Decision 48: profile photos live in the private bucket `photos` at <applicant_id>/<uuid>.jpg|png and are only ever
// shown through short signed URLs (10 min). Logs carry ids only (rule 9).
export const PHOTO_BUCKET = "photos";
const NOT_SET_UP = "Your profile is not set up yet.";

/** Removes a replaced or deleted photo after the commit; a failure is only logged (the row no longer points at it). */
async function removeOldPhoto(applicantId, photoPath) {
  if (!photoPath) return;
  try {
    await removeFiles(PHOTO_BUCKET, [photoPath]);
  } catch {
    logger.error({ applicantId }, "old profile photo not removed from storage");
  }
}

/**
 * PUT /api/applicant/profile/photo: store the new file first (storage is not transactional), then point the applicant
 * at it under a row lock; the old file is removed only after COMMIT. If the transaction fails, the new file is removed.
 * @param {{ userId: string, file: { buffer: Buffer }, image: { mime: string, ext: string } }} input
 */
export async function savePhoto({ userId, file, image }) {
  const own = await findOwnPhoto(userId);
  if (!own) throw notFound(NOT_SET_UP);

  const photoPath = `${own.applicantId}/${randomUUID()}.${image.ext}`;
  await uploadFile(PHOTO_BUCKET, photoPath, file.buffer, image.mime);

  let result;
  try {
    result = await withTransaction(userId, async (client) => {
      const locked = await lockOwnPhoto(client, userId);
      if (!locked) throw notFound(NOT_SET_UP);
      const updatedAt = await setPhotoPath(client, locked.applicantId, photoPath);
      return { oldPath: locked.photoPath, updatedAt };
    });
  } catch (error) {
    await removeFiles(PHOTO_BUCKET, [photoPath]).catch(() => {});
    throw error;
  }

  await removeOldPhoto(own.applicantId, result.oldPath);
  return { url: await signedUrl(PHOTO_BUCKET, photoPath), updatedAt: result.updatedAt };
}

/** DELETE /api/applicant/profile/photo: clear the columns, then remove the file after COMMIT. No photo → nothing to do. */
export async function removePhoto(userId) {
  const old = await withTransaction(userId, async (client) => {
    const locked = await lockOwnPhoto(client, userId);
    if (!locked) throw notFound(NOT_SET_UP);
    if (!locked.photoPath) return null;
    await setPhotoPath(client, locked.applicantId, null);
    return locked;
  });
  if (old) await removeOldPhoto(old.applicantId, old.photoPath);
  return { url: null };
}

/** GET /api/applicant/profile/photo/url: the applicant's OWN photo (looked up by the token's user), or null. */
export async function getOwnPhotoUrl(userId) {
  const own = await findOwnPhoto(userId);
  if (!own) throw notFound(NOT_SET_UP);
  return { url: own.photoPath ? await signedUrl(PHOTO_BUCKET, own.photoPath) : null };
}

/** GET /api/admin/applicants/:applicantId/photo/url (staff): any applicant's photo, or null. */
export async function getApplicantPhotoUrl(applicantId) {
  const row = await findPhotoByApplicant(applicantId);
  if (!row) throw notFound("Applicant not found.");
  return { url: row.photoPath ? await signedUrl(PHOTO_BUCKET, row.photoPath) : null };
}

/**
 * HR lists and the printable endorsement: every row's `photoPath` becomes `photoUrl` (signed in ONE storage call; null
 * without a photo). `photoPath` is never returned. A storage failure only costs the photos (initials are shown).
 * @template {{ photoPath?: string|null }} T
 * @param {T[]} rows
 */
export async function withPhotoUrls(rows) {
  const paths = [...new Set(rows.map((row) => row.photoPath).filter(Boolean))];
  let urls = new Map();
  if (paths.length > 0) {
    try {
      urls = await signedUrls(PHOTO_BUCKET, paths);
    } catch {
      logger.error({ photos: paths.length }, "profile photo links not created");
    }
  }
  return rows.map(({ photoPath, ...row }) => ({ ...row, photoUrl: (photoPath && urls.get(photoPath)) || null }));
}
