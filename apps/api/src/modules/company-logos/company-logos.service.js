import { randomUUID } from "node:crypto";

import { withTransaction } from "../../db/tx.js";
import { commitUnknown } from "../../lib/connectionErrors.js";
import { notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { removeFiles, signedUrl, signedUrls, uploadFile } from "../../lib/storage.js";

import { findCompanyLogo, listLogoPaths, lockCompanyLogo, setLogoPath } from "./company-logos.repository.js";

// Item 82: company logos live in the private bucket `logos` at <company_id>/<uuid>.png|jpg|webp and are only ever
// shown through short signed URLs (10 min): on staff routes and on the company's own client route, never to an
// applicant (rule 4). Logs carry the company id only (rule 9: no path, link or file content).
export const LOGO_BUCKET = "logos";
const NOT_FOUND = "Company not found.";

/** Removes a replaced or deleted logo after the commit; a failure is only logged (the row no longer points at it). */
async function removeOldLogo(companyId, logoPath) {
  if (!logoPath) return;
  try {
    await removeFiles(LOGO_BUCKET, [logoPath]);
  } catch {
    logger.error({ companyId }, "old company logo not removed from storage");
  }
}

/** A signed link to a saved logo, or null when the storage cannot sign it (logged; the web shows the initials). */
async function logoUrlOrNull(companyId, logoPath) {
  try {
    return await signedUrl(LOGO_BUCKET, logoPath);
  } catch {
    logger.error({ companyId }, "company logo link not created");
    return null;
  }
}

/**
 * PUT /api/admin/companies/:id/logo (HR and admin): store the new file first (storage is not transactional), then
 * point the company at it under the company row lock; the old file is removed only after COMMIT. If the transaction
 * fails, the new file is removed (a failed removal is only logged) and the transaction's own error is returned. The
 * path uses the id as stored (never the URL's spelling). Item 87: a lost COMMIT answer is settled by a read instead
 * (saved → the normal answer; else the new file is kept and the 503 says to check).
 * @param {{ userId: string, companyId: string, file: { buffer: Buffer }, image: { mime: string, ext: string } }} input
 * @returns {{ url: string|null }} a signed link to the new logo; null if the link cannot be made (the logo is saved)
 */
export async function saveLogo({ userId, companyId, file, image }) {
  const company = await findCompanyLogo(companyId);
  if (!company) throw notFound(NOT_FOUND);

  const logoPath = `${company.companyId}/${randomUUID()}.${image.ext}`;
  await uploadFile(LOGO_BUCKET, logoPath, file.buffer, image.mime);

  let oldPath;
  try {
    oldPath = await withTransaction(userId, async (client) => {
      const locked = await lockCompanyLogo(client, company.companyId);
      if (!locked) throw notFound(NOT_FOUND);
      await setLogoPath(client, company.companyId, logoPath);
      return locked.logoPath;
    });
  } catch (error) {
    if (commitUnknown(error)) {
      // Item 87: the COMMIT answer was lost. Never remove the new file: read whether the company points at it.
      const now = await findCompanyLogo(company.companyId).catch(() => null);
      if (now?.logoPath !== logoPath) {
        logger.warn({ companyId: company.companyId }, "company logo save unknown: new file kept");
        throw error; // 503 "check if it was saved"
      }
      oldPath = company.logoPath; // saved: the logo read before the upload is the old one
    } else {
      try {
        await removeFiles(LOGO_BUCKET, [logoPath]);
      } catch {
        logger.error({ companyId: company.companyId }, "new company logo not removed after a failed save");
      }
      throw error;
    }
  }

  await removeOldLogo(company.companyId, oldPath);
  return { url: await logoUrlOrNull(company.companyId, logoPath) };
}

/** DELETE /api/admin/companies/:id/logo: clear the path, then remove the file after COMMIT. No logo → nothing to do. */
export async function removeLogo(userId, companyId) {
  const old = await withTransaction(userId, async (client) => {
    const locked = await lockCompanyLogo(client, companyId);
    if (!locked) throw notFound(NOT_FOUND);
    if (!locked.logoPath) return null;
    await setLogoPath(client, locked.companyId, null);
    return locked;
  });
  if (old) await removeOldLogo(old.companyId, old.logoPath);
  return { url: null };
}

/**
 * GET /api/admin/companies/logos (HR and admin): { [companyId]: signed URL } for every company with a logo, signed in
 * ONE storage call. A storage failure only costs the logos (the initials are shown). Paths are never returned.
 */
export async function getLogoUrls() {
  const rows = await listLogoPaths();
  if (rows.length === 0) return {};
  let urls = new Map();
  try {
    urls = await signedUrls(LOGO_BUCKET, rows.map((row) => row.logoPath));
  } catch {
    logger.error({ logos: rows.length }, "company logo links not created");
  }
  return Object.fromEntries(rows.filter((row) => urls.has(row.logoPath)).map((row) => [row.companyId, urls.get(row.logoPath)]));
}

/**
 * GET /api/client/company/logo (role client): the logo of the client's OWN company (req.clientCompany), or null (no
 * logo, or the link cannot be made: the client header then shows the initials).
 */
export async function getClientLogoUrl(companyId) {
  const company = await findCompanyLogo(companyId);
  return { url: company?.logoPath ? await logoUrlOrNull(company.companyId, company.logoPath) : null };
}
