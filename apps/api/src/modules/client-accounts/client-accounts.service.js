// Decision 59: client accounts in User Management (HR and admin). One company per client account; the role is always
// client; decision 22's rules (password + confirm in the form, edit = full name and password only, never the email).
// Like staff accounts (decision 19): deactivate = status first, then the Supabase ban; activate = unban first.
// Staff user management writes no audit_log rows, and neither does this (audit_log's area check has no user area).
// Every route first finds the account as role client + company_user; any other id → 404 and no Supabase call.
import { ACCOUNT_STATUS, ROLES } from "@vera/shared";

import { withTransaction } from "../../db/tx.js";
import { commitUnknown } from "../../lib/connectionErrors.js";
import { AppError, conflict, notFound, validationError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { blockSignIn, unblockSignIn } from "../../lib/signIn.js";
import { supabaseAdmin } from "../../lib/supabaseAdmin.js";
import { emailTaken } from "../users/users.repository.js";

import {
  findClientAccount,
  findCompanyName,
  linkCompany,
  listClientAccounts,
  setClientName,
  setClientStatus,
  upsertClientAccount,
} from "./client-accounts.repository.js";

const EMAIL_TAKEN = "An account with this email already exists.";
const NOT_FOUND = "Client account not found.";

/** GET /api/admin/client-accounts?companyId= */
export function getClientAccounts({ companyId }) {
  return listClientAccounts({ companyId });
}

/**
 * POST /api/admin/client-accounts { companyId, email, fullName, password } → a confirmed client account of one company.
 * Order: Supabase first (the auth trigger inserts user_account with role client from app_metadata), then ONE
 * transaction for the account row and the company_user link.
 * - Supabase refuses: its insert rolled back, so the trigger never ran and VERA wrote nothing (409 / 502).
 * - The transaction fails: the auth user is deleted again (user_account cascades from auth.users), then 502. If that
 *   delete also fails, the half-made account (role client, no company_user) is refused on every client route and is
 *   not listed; only its id and a code are logged ("CLIENT_ACCOUNT_ORPHAN"), never the email.
 * - Item 87: the COMMIT answer was lost → the sign-in is never deleted; a read decides (saved → the account as usual;
 *   else "CLIENT_ACCOUNT_UNKNOWN" is logged and the 503 says to check whether it was saved).
 * The password goes only to Supabase: never stored by VERA, logged, or returned.
 */
export async function createClientAccount(actorId, { companyId, email, fullName, password }) {
  if (!(await findCompanyName(companyId))) throw notFound("Company not found.");
  if (await emailTaken(email)) throw conflict(EMAIL_TAKEN);

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // confirmed now, so the DB trigger creates user_account with the role below
    app_metadata: { vera_role: ROLES.CLIENT },
    user_metadata: { full_name: fullName },
  });
  if (error) {
    if (error.status === 422 || /already/i.test(error.message ?? "")) throw conflict(EMAIL_TAKEN);
    logger.error({ code: error.code, status: error.status }, "create client account: Supabase refused");
    throw new AppError(502, "AUTH_PROVIDER", "Could not create the account. Try again.");
  }

  const userId = data.user.id;
  try {
    await withTransaction(actorId, async (client) => {
      await upsertClientAccount(client, { userId, email, fullName, createdBy: actorId });
      if (!(await linkCompany(client, { userId, companyId, createdBy: actorId }))) {
        throw new AppError(500, "CLIENT_ROLE_MISSING", "The new account is not a client account.");
      }
    });
  } catch (dbError) {
    if (commitUnknown(dbError)) {
      // Item 87: the COMMIT answer was lost. Never delete the sign-in: read whether the account was saved.
      const saved = await findClientAccount(userId).catch(() => null);
      if (saved) return saved;
      logger.warn({ code: "CLIENT_ACCOUNT_UNKNOWN", userId }, "create client account: save unknown, sign-in kept");
      throw dbError; // 503 "check if it was saved"
    }
    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteError) {
      logger.error({ code: "CLIENT_ACCOUNT_ORPHAN", userId, status: deleteError.status }, "create client account: cleanup failed");
    } else {
      logger.error({ code: dbError.code, userId }, "create client account: database step failed, sign-in removed again");
    }
    throw new AppError(502, "ACCOUNT_NOT_CREATED", "Could not create the account. Try again.");
  }
  return findClientAccount(userId);
}

/**
 * PATCH /api/admin/client-accounts/:id { fullName?, password? } (decision 22 rules; never the email). The account is
 * found first (client only, else 404 with no Supabase call); then Supabase (password, name in user_metadata); if it
 * refuses, nothing changes in VERA; then the name in user_account.
 */
export async function updateClientAccount(userId, { fullName, password }) {
  if (!(await findClientAccount(userId))) throw notFound(NOT_FOUND);

  const attributes = {};
  if (password !== undefined) attributes.password = password;
  if (fullName !== undefined) attributes.user_metadata = { full_name: fullName };
  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, attributes);
  if (error) {
    if (error.code === "weak_password") throw validationError("This password is too weak. Choose another one.");
    logger.error({ userId, code: error.code, status: error.status }, "edit client account: Supabase refused");
    throw new AppError(502, "AUTH_PROVIDER", "Could not update the account. Try again.");
  }

  if (fullName !== undefined && !(await setClientName(userId, fullName))) throw notFound(NOT_FOUND);
  return { ...(await findClientAccount(userId)), passwordChanged: password !== undefined };
}

/**
 * PATCH /api/admin/client-accounts/:id/status { accountStatus }. Found first (client only, else 404, no Supabase call).
 * Deactivate: the status commits first (VERA refuses the account from then on), then the Supabase ban (a failed ban →
 * signInBlocked: false; pressing again retries). Activate: the unban first (502, nothing changes), then the status.
 */
export async function changeClientAccountStatus(userId, accountStatus) {
  if (!(await findClientAccount(userId))) throw notFound(NOT_FOUND);

  if (accountStatus === ACCOUNT_STATUS.ACTIVE) {
    await unblockSignIn(userId, "activate client account");
    await setClientStatus(userId, ACCOUNT_STATUS.ACTIVE);
    return { userId, accountStatus: ACCOUNT_STATUS.ACTIVE, signInBlocked: false };
  }

  await setClientStatus(userId, ACCOUNT_STATUS.INACTIVE);
  const signInBlocked = await blockSignIn(userId, "deactivate client account");
  return { userId, accountStatus: ACCOUNT_STATUS.INACTIVE, signInBlocked };
}
