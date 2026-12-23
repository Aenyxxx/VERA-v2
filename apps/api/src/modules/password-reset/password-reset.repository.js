import { pool } from "../../db/pool.js";

/** Items 93 + 94: the VERA account that uses this email (case-insensitive, like user_account_email_key), or null. */
export async function findAccountByEmail(email, db = pool) {
  const { rows } = await db.query(
    `select user_account_id as "userId", role, account_status as "accountStatus"
       from public.user_account
      where lower(email) = lower($1)`,
    [email],
  );
  return rows[0] ?? null;
}

/**
 * True when Supabase Auth has a user with this email (case-insensitive). Without a VERA account that is a sign-up
 * whose email code was never entered (user_account is made only when the email is confirmed).
 */
export async function authUserExists(email, db = pool) {
  const { rows } = await db.query(`select exists (select 1 from auth.users where lower(email) = lower($1)) as "exists"`, [email]);
  return rows[0].exists;
}
