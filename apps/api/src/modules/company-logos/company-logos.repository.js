// SQL for the company logo (item 82): company.logo_path. This module is the only code that reads or writes the column
// (rule 4: no applicant route may ever return it; pinned by companyLogo-rule4.test.js).
import { pool } from "../../db/pool.js";

/** The company's id and current logo path, or null when the company does not exist. */
export async function findCompanyLogo(companyId, db = pool) {
  const { rows } = await db.query(
    `select company_id as "companyId", logo_path as "logoPath" from public.company where company_id = $1::uuid`,
    [companyId],
  );
  return rows[0] ?? null;
}

/**
 * Same, with the company row locked until the transaction ends (FOR NO KEY UPDATE, the lock decision 59's flag takes:
 * DATABASE_SCHEMA §8), so two uploads never lose a file path.
 */
export async function lockCompanyLogo(client, companyId) {
  const { rows } = await client.query(
    `select company_id as "companyId", logo_path as "logoPath"
       from public.company
      where company_id = $1::uuid
        for no key update`,
    [companyId],
  );
  return rows[0] ?? null;
}

/** Sets the new logo path (null = remove). The caller holds the company lock. */
export async function setLogoPath(client, companyId, logoPath) {
  await client.query(`update public.company set logo_path = $2::text where company_id = $1::uuid`, [companyId, logoPath]);
}

/** Every company that has a logo: [{ companyId, logoPath }] (staff avatars). */
export async function listLogoPaths(db = pool) {
  const { rows } = await db.query(
    `select company_id as "companyId", logo_path as "logoPath" from public.company where logo_path is not null`,
  );
  return rows;
}
