import { CONSENT_KIND } from "@vera/shared";

import { withTransaction } from "../../db/tx.js";
import { notFound } from "../../lib/errors.js";

import { insertConsent, setTalentPoolOptIn } from "./consents.repository.js";

/**
 * Decision 42 / A8: the applicant keeps (or removes) the profile from the talent pool. One transaction: the current
 * value on user_account and a consent_record row (kind talent_pool, source profile). RANK-05 pool invitations read it.
 */
export async function changeTalentPoolOptIn({ userId, optIn, evidence }) {
  await withTransaction(userId, async (client) => {
    if (!(await setTalentPoolOptIn(client, userId, optIn))) throw notFound("Your account could not be found.");
    await insertConsent(client, { userId, kind: CONSENT_KIND.TALENT_POOL, granted: optIn, source: "profile", ...evidence });
  });
  return { talentPoolOptIn: optIn };
}
