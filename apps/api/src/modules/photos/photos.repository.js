// SQL for the profile photo (decision 48): applicant.photo_path / photo_updated_at.
import { pool } from "../../db/pool.js";

/** The applicant's id and current photo path by login, or null when the profile is not confirmed yet. */
export async function findOwnPhoto(userId, db = pool) {
  const { rows } = await db.query(
    `select applicant_id as "applicantId", photo_path as "photoPath"
       from public.applicant
      where user_account_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

/** Same, with the applicant row locked until the transaction ends (two uploads never lose a file path). */
export async function lockOwnPhoto(client, userId) {
  const { rows } = await client.query(
    `select applicant_id as "applicantId", photo_path as "photoPath"
       from public.applicant
      where user_account_id = $1
        for update`,
    [userId],
  );
  return rows[0] ?? null;
}

/** Sets the new photo path (null = remove); photo_updated_at follows it. Returns photo_updated_at. */
export async function setPhotoPath(client, applicantId, photoPath) {
  const { rows } = await client.query(
    `update public.applicant
        set photo_path = $2::text,
            photo_updated_at = case when $2::text is null then null else now() end
      where applicant_id = $1::uuid
      returning photo_updated_at as "photoUpdatedAt"`,
    [applicantId, photoPath],
  );
  return rows[0]?.photoUpdatedAt ?? null;
}

/** Item 87: photo_updated_at when the applicant's photo IS this file (a save whose COMMIT answer was lost), else null. */
export async function findSavedPhoto(userId, photoPath, db = pool) {
  const { rows } = await db.query(
    `select photo_updated_at as "photoUpdatedAt" from public.applicant where user_account_id = $1 and photo_path = $2`,
    [userId, photoPath],
  );
  return rows[0] ?? null;
}

/** Staff read: the photo path of any applicant, or null when the applicant does not exist. */
export async function findPhotoByApplicant(applicantId) {
  const { rows } = await pool.query(
    `select photo_path as "photoPath" from public.applicant where applicant_id = $1::uuid`,
    [applicantId],
  );
  return rows[0] ?? null;
}
