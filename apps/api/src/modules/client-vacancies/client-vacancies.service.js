// Decision 59: the client's "Approve job vacancies" page (role client, one company). The company always comes from
// req.clientCompany (company_user), never from the request. Another company's vacancy, or one not sent / taken back /
// archived, is 404 (never 403, so nothing about it leaks). The response is an explicit whitelist.
import {
  APPROVAL_EVENT_ACTION as EVENT,
  CLIENT_APPROVAL_STATUS as CA,
  NOTIFICATION_TYPE as N,
  VACANCY_STATUS as V,
} from "@vera/shared";

import { withTransaction } from "../../db/tx.js";
import { insertApprovalEvent } from "../../domain/clientApproval.js";
import { notifyStaff } from "../../domain/notify.js";
import { conflict, notFound } from "../../lib/errors.js";

import {
  countClientTabs,
  findClientVacancy,
  listClientVacancies,
  lockClientVacancy,
  setClientDecision,
} from "./client-vacancies.repository.js";

const NOT_FOUND = "Vacancy not found.";
const NOT_WAITING = "This vacancy is no longer waiting for your approval.";
const lines = (text) => (text ?? "").split("\n").map((line) => line.trim()).filter(Boolean);

/** GET /api/client/vacancies?tab= → the tab's rows + the three counts. */
export async function getClientVacancies({ companyId }, { tab }) {
  const [rows, counts] = await Promise.all([listClientVacancies(companyId, tab), countClientTabs(companyId)]);
  const count = (status) => counts.find((c) => c.status === status)?.count ?? 0;
  return {
    data: rows.map((r) => ({
      vacancyId: r.vacancyId,
      jobTitle: r.jobTitle,
      deploymentLocation: r.deploymentLocation,
      slotsNeeded: r.slotsNeeded,
      approvalStatus: r.approvalStatus,
      sentAt: r.sentAt,
      decidedAt: r.decidedAt,
    })),
    meta: {
      counts: {
        pending: count(CA.PENDING),
        approved: count(CA.APPROVED),
        changesRequested: count(CA.CHANGES_REQUESTED),
      },
    },
  };
}

/** GET /api/client/vacancies/:id → the whitelisted client view. */
export async function getClientVacancy({ companyId }, vacancyId) {
  const v = await findClientVacancy(companyId, vacancyId);
  if (!v) throw notFound(NOT_FOUND);
  return {
    vacancyId: v.vacancyId,
    jobTitle: v.jobTitle,
    employmentType: v.employmentType,
    deploymentLocation: v.deploymentLocation,
    slotsNeeded: v.slotsNeeded,
    jobDescription: v.jobDescription,
    keyResponsibilities: lines(v.keyResponsibilities),
    requiredSkills: lines(v.requiredSkills),
    experienceRequirement: v.experienceRequirement,
    minAge: v.minAge,
    maxAge: v.maxAge,
    genderRequirement: v.genderRequirement,
    minEducationLevel: v.minEducationLevel,
    minHeightCm: v.minHeightCm,
    approvalStatus: v.approvalStatus,
    sentAt: v.sentAt,
    decidedAt: v.decidedAt,
    latestComment: v.latestComment,
  };
}

/**
 * The client's decision on a pending draft of its own company (lock: that vacancy row only): the new state, one event
 * (actor = the client, the comment) and the staff notice (with the comment). Not pending / not a draft → 409.
 */
async function decide(clientCompany, userId, vacancyId, { approvalStatus, action, comment, notice }) {
  const { companyId, companyName } = clientCompany;
  await withTransaction(userId, async (client) => {
    const locked = await lockClientVacancy(client, companyId, vacancyId);
    if (!locked) throw notFound(NOT_FOUND);
    if (locked.status !== V.DRAFT || locked.clientApprovalStatus !== CA.PENDING) throw conflict(NOT_WAITING);
    if (!(await setClientDecision(client, { companyId, vacancyId, approvalStatus, userId }))) throw conflict(NOT_WAITING);
    await insertApprovalEvent(client, { vacancyId, action, comment, actorId: userId });
    await notifyStaff(client, {
      type: notice,
      applicationId: null, // a vacancy notice: notification.application_id is nullable
      vars: { jobTitle: locked.jobTitle, companyName, comment },
      linkPath: `/admin/vacancies/${vacancyId}`,
    });
  });
  return getClientVacancy(clientCompany, vacancyId);
}

/** POST /api/client/vacancies/:id/approve { comment? } (a blank comment is stored as none). */
export function approveVacancy(clientCompany, userId, vacancyId, { comment }) {
  return decide(clientCompany, userId, vacancyId, {
    approvalStatus: CA.APPROVED,
    action: EVENT.APPROVED,
    comment,
    notice: N.HR_VACANCY_APPROVED,
  });
}

/** POST /api/client/vacancies/:id/request-changes { comment } (5–1000 characters after trimming). */
export function requestChanges(clientCompany, userId, vacancyId, { comment }) {
  return decide(clientCompany, userId, vacancyId, {
    approvalStatus: CA.CHANGES_REQUESTED,
    action: EVENT.CHANGES_REQUESTED,
    comment,
    notice: N.HR_VACANCY_CHANGES_REQUESTED,
  });
}
