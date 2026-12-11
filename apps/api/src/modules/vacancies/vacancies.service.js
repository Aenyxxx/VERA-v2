import {
  APPLICATION_STATUS as A,
  APPROVAL_EVENT_ACTION,
  CLIENT_APPROVAL_STATUS as CA,
  deploymentLocationLine,
  NOTIFICATION_TYPE as N,
  publishBlockReason,
  SECTION_CODES,
  VACANCY_STATUS,
  WITH_CLIENT_STATUSES,
  WITHDRAW_REASON,
  WITHDRAWABLE_APPROVAL_STATUSES,
} from "@vera/shared";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import {
  approvalSnapshot,
  countActiveClients,
  findVacancyCompanyId,
  hasApprovalEvents,
  insertApprovalEvent,
  listApprovalEvents,
  lockCompanyShared,
  sameSnapshot,
  withdrawApproval,
} from "../../domain/clientApproval.js";
import { closeOutVacancy, countEndorsed } from "../../domain/closeOut.js";
import { notifyCompanyClients } from "../../domain/notify.js";
import { deleteEvents } from "../calendar/calendarSync.js";
import { expireJobInvitations } from "../../domain/invitationExpiry.js";
import { assertTransition, PUBLISHED_EDITABLE_STATUSES, unarchiveStatus } from "../../domain/vacancyStatus.js";
import { AppError, businessRule, conflict, notFound, validationError } from "../../lib/errors.js";
import { countHired } from "../endorsements/endorsements.repository.js";
import { findCity, findProvince } from "../geo/geo.data.js";
import { findCompanyRule } from "../reapply-rules/reapply-rules.repository.js";
import { getEffectiveRule } from "../reapply-rules/reapply-rules.service.js";
import { findTemplate, incrementTemplateUsage } from "../templates/templates.repository.js";
import { inactiveRole, toWeightList } from "../templates/templates.service.js";

import {
  findJobRoleForVacancy,
  findSkillsForVacancy,
  findVacancy,
  findVacancyCopy,
  findVacancyDefaults,
  findVacancySectionWeights,
  insertVacancy,
  listPastPostings,
  listVacancies,
  listVacancyCities,
  listVacancySkills,
  lockVacancy,
  markApprovalPending,
  replaceSectionWeights,
  replaceVacancyCities,
  replaceVacancySkills,
  setVacancyReapplyRule,
  sectionWeightTotal,
  setApplicationCap,
  setVacancyStatus,
  updatePostingText,
  updateVacancyFull,
} from "./vacancies.repository.js";
import { PUBLISHED_EDITABLE_FIELDS, publishedVacancySchema, vacancySchema, weightTotal } from "./vacancies.schemas.js";

// Applicant counts per stage on the HR vacancy list (FR-VAC-05).
const STAGES = {
  screening: [A.WAITING_POOL, A.SHORTLISTED],
  interview: [A.INTERVIEW_SCHEDULED, A.INTERVIEW_CONFIRMED],
  passed: [A.PASSED, A.PASSED_AWAITING_CONFIRMATION, A.FOR_ENDORSEMENT, ...WITH_CLIENT_STATUSES],
  hired: [A.HIRED],
  withClient: WITH_CLIENT_STATUSES, // decision 40-3: archive is refused while anyone is with the client
};

const capOnlyUp = (current) =>
  businessRule(`The application cap can only be raised (now ${current}).`, [
    { path: "applicationCap", message: `Use ${current} or more` },
  ]);

const companyLocked = () =>
  businessRule("This vacancy was already sent to its client. Start a new vacancy for another client.", [
    { path: "companyId", message: "Sent to this client already" },
  ]);

const skillNotInBank = () =>
  businessRule("A chosen skill is not in the skills bank.", [
    { path: "skillIds", message: "A chosen skill is no longer in the bank. Choose again." },
  ]);

/**
 * Decision 50 Part A: the chosen bank skills → `requiredSkills` = their names in the chosen order, one per line (the
 * same text format HR typed before, so the svc matching input is unchanged). A skill must be active, or already used
 * by this vacancy (a draft keeps a skill deactivated after it was picked).
 */
async function resolveVacancySkills(db, skillIds, vacancyId = null) {
  const found = new Map((await findSkillsForVacancy(db, skillIds, vacancyId)).map((s) => [s.skillId, s]));
  const skills = skillIds.map((id) => found.get(id));
  if (skills.some((s) => !s || (!s.isActive && !s.linked))) throw skillNotInBank();
  return skills.map((s) => s.name).join("\n");
}

/**
 * Decision 47: the chosen PSGC city / municipality codes → { cityCode, cityName, provinceCode, provinceName } with the
 * names from the PSGC data (never from the client). The province is the geographic one, as on the applicant's address
 * (decision 46). An unknown code → 400 at cityCodes.
 */
export function resolveCities(cityCodes) {
  return cityCodes.map((code) => {
    const city = findCity(code);
    const province = city && findProvince(city.provinceCode);
    if (!province) {
      throw validationError("Choose cities from the list.", [{ path: "cityCodes", message: "Choose cities from the list" }]);
    }
    return { cityCode: city.code, cityName: city.name, provinceCode: province.code, provinceName: province.name };
  });
}

/**
 * Decision 52: the rule the vacancy stores. HR's override as sent, or (not overridden) the client's effective rule
 * now (its own rule, else the default): client-sent values are never trusted for a copied rule.
 */
async function resolveVacancyReapply(db, companyId, reapply) {
  if (reapply.overridden) return reapply;
  if (!(await findCompanyRule(companyId, db))) {
    throw businessRule("The selected company no longer exists.", [{ path: "companyId", message: "Select an existing company" }]);
  }
  const { rule } = await getEffectiveRule(companyId, db);
  return { ...rule, overridden: false };
}

const templateUnavailable = () =>
  businessRule("The template is no longer available. Start again from New vacancy.", [
    { path: "createdFromTemplateId", message: "This template was deactivated or removed." },
  ]);

/** Decision 51: the job role must be active, or already the vacancy's own (a draft keeps a role deactivated later). */
async function assertVacancyRole(db, jobRoleId, vacancyId = null) {
  const role = await findJobRoleForVacancy(db, jobRoleId, vacancyId);
  if (!role || (!role.isActive && !role.linked)) throw inactiveRole();
}

/** Constraint errors from Postgres → readable API errors (the zod schema catches these first). */
async function withDbErrors(work) {
  try {
    return await work();
  } catch (error) {
    if (error.code === "23503" && error.constraint === "job_vacancy_skill_skill_fk") throw skillNotInBank(); // deleted meanwhile
    if (error.code === "23503" && error.constraint === "job_vacancy_job_role_fk") throw inactiveRole(); // decision 51
    if (error.code === "23503" && error.constraint === "job_vacancy_template_fk") throw templateUnavailable();
    if (error.code === "23503") {
      throw businessRule("The selected company no longer exists.", [{ path: "companyId", message: "Select an existing company" }]);
    }
    if (error.code === "23514") throw validationError("Some values are not allowed. Check the pipeline settings and section weights.");
    throw error;
  }
}

export function getVacancyDefaults() {
  return findVacancyDefaults();
}

/**
 * FR-VAC-05 list. Decision 40-3: without a status filter archived vacancies are left out (status=archived lists
 * them), and each row carries withClientCount so the Archive vacancies dialog lists only the ones it can archive.
 */
export async function searchVacancies(query) {
  const { rows, total } = await listVacancies({ ...query, stages: STAGES, archivedStatus: VACANCY_STATUS.ARCHIVED });
  const data = rows.map(({ total: all, screening, interview, passed, hired, withClient, ...vacancy }) => ({
    ...vacancy,
    withClientCount: withClient,
    hiredCount: hired,
    remainingSlots: Math.max(vacancy.slotsNeeded - hired, 0),
    counts: { total: all, screening, interview, passed, hired },
  }));
  return { data, meta: { page: query.page, pageSize: query.pageSize, total } };
}

export async function getVacancy(vacancyId) {
  const row = await findVacancy(vacancyId);
  if (!row) throw notFound("Vacancy not found.");
  const [sectionWeights, skills, cities, approvalHistory] = await Promise.all([
    findVacancySectionWeights(vacancyId),
    listVacancySkills(vacancyId),
    listVacancyCities(vacancyId),
    listApprovalEvents(vacancyId),
  ]);
  const { requiresClientApproval, clientApprovalStatus, clientApprovalRequestedAt, clientApprovalDecidedAt, ...vacancy } = row;
  const published = PUBLISHED_EDITABLE_STATUSES.includes(vacancy.status);
  return {
    ...vacancy,
    // Decision 59: HR's view of the client approval (the card, the Publish reason, the form's warning)
    clientApproval: {
      required: requiresClientApproval,
      status: clientApprovalStatus,
      requestedAt: clientApprovalRequestedAt,
      decidedAt: clientApprovalDecidedAt,
      publishBlockedReason:
        vacancy.status === VACANCY_STATUS.DRAFT ? publishBlockReason({ requiresClientApproval, clientApprovalStatus }) : null,
      sent: approvalHistory.length > 0, // ever sent: the company can no longer change
      history: approvalHistory,
    },
    cities, // decision 47: [] = anywhere
    // decision 50 Part A: the bank skills in order; skillsLinked false = made before the bank (requiredSkills typed)
    skills,
    skillsLinked: skills.length > 0,
    sectionWeights,
    weightTotal: weightTotal(sectionWeights.map((w) => ({ weight: w.weight ?? 0 }))),
    editable: { full: vacancy.status === VACANCY_STATUS.DRAFT, postingText: published, capIncrease: published },
  };
}

/**
 * When a vacancy has weights, every section gets a row (a missing section counts as 0%), so the rubric
 * always covers all 3 sections. No weights at all = a draft that is not ready to publish yet.
 */
function allSections(sectionWeights) {
  if (sectionWeights.length === 0) return [];
  return SECTION_CODES.map((code) => ({
    sectionCode: code,
    weight: sectionWeights.find((w) => w.sectionCode === code)?.weight ?? 0,
  }));
}

/**
 * New vacancy = draft + its section weights + its bank skills, in one transaction (CLAUDE.md rule 7). Decision 51: the
 * job role must be active; a vacancy started from a template (still active) adds 1 to its usage_count in the same
 * transaction, right after the vacancy is written. Decision 67: deployment_location is written from the cities.
 */
export async function createVacancy(fields, userId) {
  const requiredSkills = await resolveVacancySkills(pool, fields.skillIds);
  const cities = resolveCities(fields.cityCodes);
  const reapply = await resolveVacancyReapply(pool, fields.companyId, fields.reapply);
  await assertVacancyRole(pool, fields.jobRoleId);
  if (fields.createdFromTemplateId) {
    const template = await findTemplate(fields.createdFromTemplateId);
    if (!template?.isActive) throw templateUnavailable();
  }
  const vacancyId = await withDbErrors(() =>
    withTransaction(userId, async (client) => {
      const id = await insertVacancy(client, { ...fields, requiredSkills, deploymentLocation: deploymentLocationLine(cities) }, userId);
      if (fields.createdFromTemplateId) await incrementTemplateUsage(client, fields.createdFromTemplateId);
      await replaceSectionWeights(client, id, allSections(fields.sectionWeights));
      await replaceVacancySkills(client, id, fields.skillIds);
      await replaceVacancyCities(client, id, cities);
      await setVacancyReapplyRule(client, id, reapply); // decision 52
      return id;
    }),
  );
  return getVacancy(vacancyId);
}

/** Decision 51 (p14): earlier (non-draft) vacancies for New vacancy's "Past postings" list. */
export async function getPastPostings({ search }) {
  return listPastPostings({ search, draftStatus: VACANCY_STATUS.DRAFT });
}

/**
 * Decision 51: a past posting's fields for a new vacancy: job role (if still active), title, posting text, experience,
 * minimum education, section weights and its active bank skills in order. NEVER the company, slots, status, cap,
 * threshold, passing score or prescreen limits (HR sets those for the new vacancy).
 */
export async function getVacancyCopy(vacancyId) {
  const copy = await findVacancyCopy(vacancyId);
  if (!copy) throw notFound("Vacancy not found.");
  const [weights, skills, cities] = await Promise.all([
    findVacancySectionWeights(vacancyId),
    listVacancySkills(vacancyId),
    listVacancyCities(vacancyId),
  ]);
  const anySet = weights.some((w) => w.weight !== null);
  return {
    ...copy,
    cities, // decision 47: a past posting carries its deployment cities
    sectionWeights: anySet ? toWeightList(Object.fromEntries(weights.map((w) => [w.sectionCode, w.weight ?? 0]))) : [],
    skills: skills.filter((skill) => skill.isActive),
  };
}

/**
 * Edit (PRD FR-VAC-03): drafts change freely; after publishing only the posting text and a higher
 * application cap, so every applicant is screened and scored by the same rules.
 */
export async function editVacancy(vacancyId, body, userId) {
  await withDbErrors(() =>
    withTransaction(userId, async (client) => {
      const current = await lockVacancy(client, vacancyId);
      if (!current) throw notFound("Vacancy not found.");

      if (current.status === VACANCY_STATUS.DRAFT) {
        const fields = vacancySchema.parse(body);
        // Decision 59: a vacancy that was ever sent to its client stays with that company (its history is theirs).
        if (fields.companyId !== current.companyId && (await hasApprovalEvents(client, vacancyId))) throw companyLocked();
        const requiredSkills = await resolveVacancySkills(client, fields.skillIds, vacancyId);
        const cities = resolveCities(fields.cityCodes);
        const reapply = await resolveVacancyReapply(client, fields.companyId, fields.reapply);
        await assertVacancyRole(client, fields.jobRoleId, vacancyId);
        const watched = WITHDRAWABLE_APPROVAL_STATUSES.includes(current.clientApprovalStatus);
        const before = watched ? await approvalSnapshot(client, vacancyId) : null;
        // Decision 67: the location line follows the cities (an older draft's typed line is replaced on this save).
        await updateVacancyFull(client, vacancyId, { ...fields, requiredSkills, deploymentLocation: deploymentLocationLine(cities) });
        await replaceSectionWeights(client, vacancyId, allSections(fields.sectionWeights));
        await replaceVacancySkills(client, vacancyId, fields.skillIds);
        await replaceVacancyCities(client, vacancyId, cities);
        await setVacancyReapplyRule(client, vacancyId, reapply); // decision 52: a draft re-copies the client rule
        // Decision 59 (take-back "edited"): a change to what the client approves (the counted columns, the deployment
        // cities) of a pending or approved draft → not_sent + one withdrawn event; internal settings keep the approval.
        if (watched && !sameSnapshot(before, await approvalSnapshot(client, vacancyId))) {
          await withdrawApproval(client, vacancyId, current, { actorId: userId, reason: WITHDRAW_REASON.EDITED });
        }
        return;
      }

      if (!PUBLISHED_EDITABLE_STATUSES.includes(current.status)) {
        throw new AppError(409, "BUSINESS_RULE", `A ${current.status} vacancy can no longer be edited.`);
      }
      const locked = Object.keys(body).filter((key) => !PUBLISHED_EDITABLE_FIELDS.includes(key));
      if (locked.length > 0) {
        throw businessRule(
          "These fields are locked after publishing.",
          locked.map((path) => ({ path, message: "Locked after publishing" })),
        );
      }
      const fields = publishedVacancySchema.parse(body);
      if (fields.applicationCap < current.applicationCap) throw capOnlyUp(current.applicationCap);
      await updatePostingText(client, vacancyId, fields);
    }),
  );
  return getVacancy(vacancyId);
}

const vacancyChanged = () => conflict("This vacancy changed meanwhile. Reload and try again.");

/**
 * Decision 59: lock order company → job_vacancy. Reads the vacancy's company without a lock and locks the company
 * FOR SHARE; the caller then locks the vacancy and checks that the company is still the same (else 409, reload).
 * @returns {Promise<{ companyId: string, companyName: string, requiresClientApproval: boolean }>}
 */
async function lockVacancyCompany(client, vacancyId) {
  const companyId = await findVacancyCompanyId(client, vacancyId);
  if (!companyId) throw notFound("Vacancy not found.");
  const company = await lockCompanyShared(client, companyId);
  if (!company) throw notFound("Vacancy not found.");
  return { companyId, ...company };
}

/**
 * POST /api/admin/vacancies/:id/send-for-approval (decision 59; HR and admin): a draft of a company that requires
 * client approval, not sent yet or sent back → pending + one "sent" event + an in-app notice to every active client
 * account of the company. Locks the company (FOR SHARE), then the vacancy.
 */
export async function sendForApproval(vacancyId, userId) {
  await withTransaction(userId, async (client) => {
    const company = await lockVacancyCompany(client, vacancyId);
    const current = await lockVacancy(client, vacancyId);
    if (!current) throw notFound("Vacancy not found.");
    if (current.companyId !== company.companyId) throw vacancyChanged();
    if (current.status !== VACANCY_STATUS.DRAFT) throw conflict("Only a draft can be sent for approval.");
    if (!company.requiresClientApproval) throw conflict("This client does not approve vacancies in VERA.");
    if (current.clientApprovalStatus === CA.PENDING) throw conflict("Already waiting for the client.");
    if (current.clientApprovalStatus === CA.APPROVED) throw conflict("The client already approved this vacancy.");
    if ((await countActiveClients(client, company.companyId)) === 0) {
      throw conflict(`${company.companyName} has no active client account yet. Add one in User Management.`);
    }
    await markApprovalPending(client, vacancyId);
    await insertApprovalEvent(client, { vacancyId, action: APPROVAL_EVENT_ACTION.SENT, actorId: userId });
    await notifyCompanyClients(client, {
      companyId: company.companyId,
      type: N.CLIENT_VACANCY_SENT,
      vars: { jobTitle: current.jobTitle },
      linkPath: `/client?vacancyId=${vacancyId}`,
    });
  });
  return getVacancy(vacancyId);
}

/**
 * Publish / close / reopen / archive / unarchive (FR-VAC-03, APP_FLOW §5.2), under the vacancy row lock.
 * Decision 59: publish is refused (409 "Waiting for client approval.") for a company that requires client approval
 * unless the vacancy is approved (the company is locked first). Reopen of a closed vacancy is NOT guarded: it was
 * published before. Archive takes a pending or approved draft back (reason archived).
 * Publish needs weights = 100. Reopen needs applications < cap; the cap may be raised in the same step (FR-VAC-07).
 * Archive closes out the vacancy's open applications in the same transaction (BR-22, S15) and is refused while an
 * endorsed applicant waits for the client's decision. Close (pause or cap) never closes out.
 * Unarchive (decision 40-5) changes only the status, to draft / filled / closed (never open): no notice, no pool
 * matching, nothing the archive's close-out moved is restored.
 * Decision 53: the calendar events of the interviews the archive cancelled are deleted LAST, after the commit and the
 * read-back, best effort (deleteEvents never throws), so a Google failure never rolls the archive back.
 */
export async function changeVacancyStatus(vacancyId, action, body, userId) {
  const closeOut = await withTransaction(userId, async (client) => {
    // Decision 59: publish locks the company first (FOR SHARE), then the vacancy (DATABASE_SCHEMA §8).
    const company = action === "publish" ? await lockVacancyCompany(client, vacancyId) : null;
    const current = await lockVacancy(client, vacancyId); // job_vacancy (DATABASE_SCHEMA §8); closeOutVacancy relies on it
    if (!current) throw notFound("Vacancy not found.");
    if (company && current.companyId !== company.companyId) throw vacancyChanged();
    let nextStatus = assertTransition(current.status, action);

    if (action === "unarchive") {
      const hiredCount = await countHired(client, vacancyId);
      nextStatus = unarchiveStatus({ postedAt: current.postedAt, hiredCount, slotsNeeded: current.slotsNeeded });
    }

    if (action === "archive" && (await countEndorsed(client, vacancyId)) > 0) {
      throw new AppError(409, "BUSINESS_RULE", "Record the client's decision for every endorsed applicant before archiving this vacancy.");
    }

    if (action === "publish") {
      // Decision 59, the publish guard: a company that requires client approval → only an approved vacancy.
      const blocked = publishBlockReason({
        requiresClientApproval: company.requiresClientApproval,
        clientApprovalStatus: current.clientApprovalStatus,
      });
      if (blocked) throw conflict(blocked);
      const { total, count } = await sectionWeightTotal(client, vacancyId);
      if (count === 0 || total !== 100) {
        throw businessRule(`Section weights must total 100% before publishing (now ${total}%).`);
      }
    }

    // Decision 59 (take-back "archived"): archiving a draft whose approval is pending or approved.
    if (action === "archive") {
      await withdrawApproval(client, vacancyId, current, { actorId: userId, reason: WITHDRAW_REASON.ARCHIVED });
    }

    if (action === "reopen") {
      let cap = current.applicationCap;
      if (body.applicationCap !== undefined) {
        if (body.applicationCap < cap) throw capOnlyUp(cap);
        cap = body.applicationCap;
        await setApplicationCap(client, vacancyId, cap);
      }
      if (current.applicationCount >= cap) {
        throw businessRule(
          `Qualified applications (${current.applicationCount}) have reached the cap of ${cap}. Raise the application cap to reopen.`,
          [{ path: "applicationCap", message: `Use more than ${current.applicationCount}` }],
        );
      }
    }

    await setVacancyStatus(client, vacancyId, nextStatus, { posted: action === "publish", closed: action === "close" });
    // Phase 3: the job left "open" (HR close): its pending job invitations end in this transaction.
    if (current.status === VACANCY_STATUS.OPEN && nextStatus !== VACANCY_STATUS.OPEN) await expireJobInvitations(client, vacancyId);
    // BR-22: only archive (here) and fill (S16) close out; the moves are recorded as the system.
    if (action === "archive") return closeOutVacancy(client, vacancyId, "archived");
    return null;
  });
  const vacancy = await getVacancy(vacancyId);
  if (closeOut) await deleteEvents(closeOut.cancelledEventIds); // decision 53: last, best effort
  return closeOut ? { ...vacancy, closeOut: { notSelected: closeOut.notSelected.length, standby: closeOut.standby.length } } : vacancy;
}
