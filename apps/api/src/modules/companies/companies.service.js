import {
  APPLICATION_STATUS,
  ENDORSEMENT_OUTCOME,
  ENDORSEMENT_STATUS,
  VACANCY_STATUS,
  WITH_CLIENT_STATUSES,
  WITHDRAW_REASON,
} from "@vera/shared";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import { countActiveClients, lockCompanyForFlag, lockWithdrawableDrafts, withdrawApproval } from "../../domain/clientApproval.js";
import { conflict, notFound } from "../../lib/errors.js";

import {
  companyCounts,
  findCompany,
  insertCompany,
  listCompanies,
  setRequiresClientApproval,
  updateCompany,
} from "./companies.repository.js";

// What each FR-COMP-03 count means (PRD FR-COMP-03).
const COUNT_STATUSES = {
  archived: VACANCY_STATUS.ARCHIVED,
  open: VACANCY_STATUS.OPEN,
  interviewStatuses: [APPLICATION_STATUS.INTERVIEW_SCHEDULED, APPLICATION_STATUS.INTERVIEW_CONFIRMED],
  sent: ENDORSEMENT_STATUS.SENT,
  pending: ENDORSEMENT_OUTCOME.PENDING,
  hired: ENDORSEMENT_OUTCOME.HIRED,
  // Decision 39-3: "Awaiting client" = a pending item whose application is still with the client (a removed, deactivated
  // or vacancy-filled item keeps outcome pending but is no longer waiting for the client).
  withClient: WITH_CLIENT_STATUSES,
};

const duplicateName = () =>
  conflict("A company with this name already exists.", [
    { path: "companyName", message: "A company with this name already exists" },
  ]);

/** Unique index company_name_key = lower(company_name): "Kabayan Mart" and "kabayan mart" are the same company. */
async function saveOrConflict(write) {
  try {
    return await write();
  } catch (error) {
    if (error.code === "23505") throw duplicateName();
    throw error;
  }
}

export async function searchCompanies(query) {
  const { rows, total } = await listCompanies({ ...query, archivedStatus: VACANCY_STATUS.ARCHIVED });
  return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total } };
}

export async function getCompany(companyId) {
  const company = await findCompany(companyId);
  if (!company) throw notFound("Company not found.");
  const [counts, activeClientAccounts] = await Promise.all([
    companyCounts(companyId, COUNT_STATUSES),
    countActiveClients(pool, companyId), // decision 59: the company drawer's client-account count
  ]);
  return { ...company, counts, activeClientAccounts };
}

export async function createCompany(fields, createdBy) {
  const companyId = await saveOrConflict(() => insertCompany(fields, createdBy));
  return findCompany(companyId);
}

/**
 * PATCH /api/admin/companies/:id/client-approval { requiresClientApproval } (decision 59; HR and admin). One
 * transaction, lock order company → job_vacancy (DATABASE_SCHEMA §8): the company FOR NO KEY UPDATE first; turning it
 * OFF then locks the company's drafts whose approval is pending or approved (id order) and takes each back (reason
 * flag_off: one withdrawn event per vacancy, the client's in-app notice). Turning it ON writes only the flag: drafts
 * are not_sent and need Send for approval; published vacancies are never touched.
 * @returns {{ companyId, requiresClientApproval, withdrawn }} withdrawn = the vacancies taken back
 */
export async function setClientApproval(companyId, requiresClientApproval, userId) {
  return withTransaction(userId, async (client) => {
    if (!(await lockCompanyForFlag(client, companyId))) throw notFound("Company not found.");
    const drafts = requiresClientApproval ? [] : await lockWithdrawableDrafts(client, companyId);
    await setRequiresClientApproval(client, companyId, requiresClientApproval);
    let withdrawn = 0;
    for (const { vacancyId, ...vacancy } of drafts) {
      if (await withdrawApproval(client, vacancyId, vacancy, { actorId: userId, reason: WITHDRAW_REASON.FLAG_OFF })) withdrawn += 1;
    }
    return { companyId, requiresClientApproval, withdrawn };
  });
}

export async function editCompany(companyId, fields) {
  const updated = await saveOrConflict(() => updateCompany(companyId, fields));
  if (!updated) throw notFound("Company not found.");
  return findCompany(companyId);
}
