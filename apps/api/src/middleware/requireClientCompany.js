import { forbidden } from "../lib/errors.js";
import { findClientCompany } from "../modules/me/me.repository.js";

/**
 * Decision 59: the client area (/api/client) runs after authenticate + requireRole(client). Loads the account's one
 * company (company_user + role client) into req.clientCompany = { companyId, companyName }; every client query is
 * scoped to that companyId. A client account without its company_user row (e.g. a half-made account whose cleanup
 * failed) is refused here, before any client route runs.
 */
export async function requireClientCompany(req, res, next) {
  const company = await findClientCompany(req.auth.userId);
  if (!company) throw forbidden("This client account is not linked to a company. Contact the agency.");
  req.clientCompany = company;
  next();
}
