// Decision 52: HR allows ONE early reapply for an applicant at a client, with a reason, when the client's reapply rule
// allows it. The exception lifts RANK-06 for that client's vacancies that allow early reapply, and the next application
// to that client uses it up (applications.repository.js → consumeReapplyException). The applicant is not told (rule 4).
import { withTransaction } from "../../db/tx.js";
import { reapplyOpensOn } from "../../domain/eligibility.js";
import { businessRule, conflict, notFound } from "../../lib/errors.js";
import { getEffectiveRule } from "../reapply-rules/reapply-rules.service.js";

import {
  applicantExists,
  hasFinishedApplicationAt,
  insertReapplyException,
  listApplicantClients,
  listPendingExceptions,
} from "./early-reapply.repository.js";

/**
 * GET /api/admin/applicants/:applicantId/reapply → the clients where the applicant has a finished application:
 * { companyId, companyName, allowEarly (the client's current rule), opensOn (RANK-06 under that rule; null = free now),
 *   pending: { reason, grantedAt } | null }.
 */
export async function getApplicantReapply(applicantId, now = new Date()) {
  if (!(await applicantExists(applicantId))) throw notFound("Applicant not found.");
  const [clients, pending] = await Promise.all([listApplicantClients(applicantId), listPendingExceptions(applicantId)]);
  const companies = [];
  for (const client of clients) {
    const { rule } = await getEffectiveRule(client.companyId);
    const open = pending.find((p) => p.companyId === client.companyId);
    companies.push({
      companyId: client.companyId,
      companyName: client.companyName,
      allowEarly: rule.allowEarly,
      opensOn: reapplyOpensOn(client.applications, rule, now),
      pending: open ? { reason: open.reason, grantedAt: open.grantedAt } : null,
    });
  }
  return { companies };
}

/** POST /api/admin/applicants/:applicantId/reapply-exceptions { companyId, reason } */
export async function grantEarlyReapply(applicantId, { companyId, reason }, userId) {
  try {
    return await withTransaction(userId, async (client) => {
      if (!(await applicantExists(applicantId, client))) throw notFound("Applicant not found.");
      const { rule } = await getEffectiveRule(companyId, client);
      if (!rule.allowEarly) {
        throw businessRule("This client's reapply rule does not allow early reapply.", [
          { path: "companyId", message: "Early reapply is off for this client. Change the client's rule in System Settings first." },
        ]);
      }
      if (!(await hasFinishedApplicationAt(client, applicantId, companyId))) {
        throw businessRule("This applicant has no earlier application at this client.", [
          { path: "companyId", message: "Choose a client the applicant applied to before." },
        ]);
      }
      return insertReapplyException(client, { applicantId, companyId, reason, grantedBy: userId });
    });
  } catch (error) {
    if (error.code === "23505" && error.constraint === "reapply_exception_open_key") {
      throw conflict("An early reapply for this client is already waiting to be used.");
    }
    throw error;
  }
}
