// Decision 59: client accounts (user_account.role = client + one company_user row). Every statement that reads or
// changes one account requires BOTH, so an admin, HR or applicant id never matches (404, no Supabase call).
import { ACCOUNT_STATUS, ROLES } from "@vera/shared";

import { pool } from "../../db/pool.js";

const CLIENT_COLUMNS = `
  u.user_account_id as "userId", u.email, u.full_name as "fullName", u.account_status as "accountStatus",
  u.created_at as "createdAt", c.company_id as "companyId", c.company_name as "companyName"`;

const CLIENT_FROM = `
  from public.user_account u
  join public.company_user cu on cu.user_account_id = u.user_account_id
  join public.company c on c.company_id = cu.company_id`;

/** User Management → Client accounts: by company, then name; optional company filter. Last sign-in from Supabase Auth. */
export async function listClientAccounts({ companyId = null } = {}, db = pool) {
  const { rows } = await db.query(
    `select ${CLIENT_COLUMNS}, au.last_sign_in_at as "lastSignInAt"
       ${CLIENT_FROM}
       left join auth.users au on au.id = u.user_account_id
      where u.role = $1::public.user_role and ($2::uuid is null or cu.company_id = $2::uuid)
      order by lower(c.company_name), lower(coalesce(u.full_name, u.email))`,
    [ROLES.CLIENT, companyId],
  );
  return rows;
}

/** One client account (role client AND a company_user row), or null. */
export async function findClientAccount(userId, db = pool) {
  const { rows } = await db.query(
    `select ${CLIENT_COLUMNS}
       ${CLIENT_FROM}
      where u.user_account_id = $1 and u.role = $2::public.user_role`,
    [userId, ROLES.CLIENT],
  );
  return rows[0] ?? null;
}

/** The company's name, or null when it does not exist. */
export async function findCompanyName(companyId, db = pool) {
  const { rows } = await db.query(`select company_name as "companyName" from public.company where company_id = $1`, [companyId]);
  return rows[0]?.companyName ?? null;
}

/**
 * The new client account row. The auth trigger normally inserted it already (role client from app_metadata.vera_role);
 * this covers a missing row (like upsertHrAccount) and records who created it. On a conflict it NEVER changes the role:
 * the name and creator are written only when the existing row is already a client.
 */
export async function upsertClientAccount(client, { userId, email, fullName, createdBy }) {
  await client.query(
    `insert into public.user_account (user_account_id, email, role, full_name, account_status, auth_provider, created_by)
     values ($1, $2, $3, $4, $5, 'email', $6)
     on conflict (user_account_id) do update
       set full_name = excluded.full_name, created_by = excluded.created_by
       where public.user_account.role = excluded.role`,
    [userId, email, ROLES.CLIENT, fullName, ACCOUNT_STATUS.ACTIVE, createdBy],
  );
}

/**
 * Links the client account to its company. Inserts only when the account row exists with role client, so the link
 * never changes (or follows) another role. @returns {Promise<boolean>} true when the row was inserted.
 */
export async function linkCompany(client, { userId, companyId, createdBy }) {
  const { rowCount } = await client.query(
    `insert into public.company_user (user_account_id, company_id, created_by)
     select u.user_account_id, $2, $3
       from public.user_account u
      where u.user_account_id = $1 and u.role = $4::public.user_role`,
    [userId, companyId, createdBy, ROLES.CLIENT],
  );
  return rowCount === 1;
}

/** Edit a client account: the full name only (the email never changes). Client accounts only. */
export async function setClientName(userId, fullName, db = pool) {
  const { rowCount } = await db.query(
    `update public.user_account u set full_name = $2, updated_at = now()
      where u.user_account_id = $1 and u.role = $3::public.user_role
        and exists (select 1 from public.company_user cu where cu.user_account_id = u.user_account_id)`,
    [userId, fullName, ROLES.CLIENT],
  );
  return rowCount === 1;
}

/** Activate / deactivate a client account. Client accounts only. */
export async function setClientStatus(userId, accountStatus, db = pool) {
  const { rowCount } = await db.query(
    `update public.user_account u set account_status = $2, updated_at = now()
      where u.user_account_id = $1 and u.role = $3::public.user_role
        and exists (select 1 from public.company_user cu where cu.user_account_id = u.user_account_id)`,
    [userId, accountStatus, ROLES.CLIENT],
  );
  return rowCount === 1;
}
