import { ROLES } from "@vera/shared";

import { pool } from "../../db/pool.js";

/** The VERA account for a Supabase auth user, or null if it does not exist yet. */
export async function findAccountById(userId, db = pool) {
  const { rows } = await db.query(
    `select user_account_id as "userId", email, role, full_name as "fullName", account_status as "accountStatus"
       from public.user_account
      where user_account_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

/** True once the applicant has confirmed the auto-filled profile. */
export async function hasApplicantProfile(userId, db = pool) {
  const { rows } = await db.query(
    `select exists (select 1 from public.applicant where user_account_id = $1) as "hasProfile"`,
    [userId],
  );
  return rows[0].hasProfile;
}

/**
 * Decision 59: the one company of a client account, or null. Both a company_user row AND role client are required,
 * so a staff or applicant account never gets a company, and a client account without its row gets none.
 */
export async function findClientCompany(userId, db = pool) {
  const { rows } = await db.query(
    `select c.company_id as "companyId", c.company_name as "companyName"
       from public.company_user cu
       join public.user_account u on u.user_account_id = cu.user_account_id
       join public.company c on c.company_id = cu.company_id
      where cu.user_account_id = $1 and u.role = $2::public.user_role`,
    [userId, ROLES.CLIENT],
  );
  return rows[0] ?? null;
}

/** "First Last" from the confirmed applicant profile, or null. Shown in the header instead of the email. */
export async function findApplicantName(userId, db = pool) {
  const { rows } = await db.query(
    `select trim(concat_ws(' ', first_name, last_name)) as "name" from public.applicant where user_account_id = $1`,
    [userId],
  );
  return rows[0]?.name || null;
}
