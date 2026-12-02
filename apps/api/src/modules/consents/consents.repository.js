// Consent evidence (decisions 42 and 49 Part B; table consent_record, migration 20261205000000_v2_applicant_consent.sql).
// Append-only: every choice is a new row, so the history stays. Functions take the transaction client.
import { isIP } from "node:net";

import { CONSENT_KIND, DECLARATION } from "@vera/shared";

/** The request's user agent (≤ 500) and IP (only a valid address, else null), for the evidence row. */
export function requestEvidence(req) {
  const userAgent = req?.get?.("user-agent")?.slice(0, 500) || null;
  const ip = req?.ip && isIP(req.ip) ? req.ip : null;
  return { userAgent, ip };
}

/** One consent_record row. */
export async function insertConsent(
  client,
  { userId, kind, granted, documentVersion = null, textHash = null, source, userAgent = null, ip = null },
) {
  await client.query(
    `insert into public.consent_record
       (user_account_id, kind, granted, document_version, consent_text_hash, source, user_agent, ip_address)
     values ($1, $2::public.consent_kind, $3, $4, $5, $6, $7, $8::inet)`,
    [userId, kind, granted, documentVersion, textHash, source, userAgent, ip],
  );
}

/** Decision 49 Part B: the declaration the applicant ticked on profile save ("profile") or apply ("apply"). */
export function insertDeclaration(client, { userId, source, evidence = {} }) {
  return insertConsent(client, {
    userId,
    kind: CONSENT_KIND.PROFILE_DECLARATION,
    granted: true,
    documentVersion: DECLARATION.version,
    textHash: DECLARATION.hash,
    source,
    ...evidence,
  });
}

/** Decision 42 / A8: the current talent-pool choice on the account (history in consent_record). */
export async function setTalentPoolOptIn(client, userId, optIn) {
  const { rowCount } = await client.query(
    `update public.user_account set talent_pool_opt_in = $2 where user_account_id = $1 and role = 'applicant'`,
    [userId, optIn],
  );
  return rowCount > 0;
}

/** The current talent-pool choice (GET /api/me). */
export async function findTalentPoolOptIn(db, userId) {
  const { rows } = await db.query(`select talent_pool_opt_in as "optIn" from public.user_account where user_account_id = $1`, [userId]);
  return rows[0]?.optIn ?? false;
}
