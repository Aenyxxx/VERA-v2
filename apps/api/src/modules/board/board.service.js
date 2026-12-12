// Decision 58 (panel p13 / p15; A18): the Application board. One vacancy at a time (slots, the shortlist and Notify are
// per vacancy), its applications grouped by BOARD_COLUMNS. Read-only: the board moves cards through the existing routes
// (apps/web/src/features/board/moves.js), so this module never writes.
import {
  APPLICATION_STATUS as A,
  BOARD_COLUMNS,
  BOARD_VACANCY_STATUSES,
  boardColumnOf,
  ENDORSEMENT_OUTCOME,
  INTERVIEW_STATUS,
  REQUEST_STATUS,
  VACANCY_STATUS as V,
  WITH_CLIENT_STATUSES,
} from "@vera/shared";

import { isFullyVerified } from "../../domain/verification.js";
import { notFound } from "../../lib/errors.js";
import { findCity } from "../geo/geo.data.js";
import { withPhotoUrls } from "../photos/photos.service.js";

import { listBoardCards, listBoardVacancies } from "./board.repository.js";

const option = ({ vacancyId, jobTitle, companyId, companyName, status }) => ({ vacancyId, jobTitle, companyId, companyName, status });

/** The clients of the listed vacancies, by name (the Client filter). */
function clientsOf(vacancies) {
  const byId = new Map(vacancies.map((v) => [v.companyId, { companyId: v.companyId, companyName: v.companyName }]));
  return [...byId.values()].sort((x, y) => x.companyName.localeCompare(y.companyName));
}

/** The cities of the vacancy's applicants (the City filter), with their PSGC names, by name. */
function citiesOf(rows) {
  const codes = [...new Set(rows.map((r) => r.cityCode).filter(Boolean))];
  return codes.map((code) => ({ code, name: findCity(code)?.name ?? code })).sort((x, y) => x.name.localeCompare(y.name));
}

/**
 * One card: the fields the board shows, nothing else (no phone, address, city, status reasons or remarks).
 * nextStep and Docs verified follow Resume Screening (isFullyVerified; ratings on file → reuse, BR-21).
 * Decision 74 (Applicant Management moved onto the board; HR and admin only): applicantId, email, lastUpdate, the
 * account (status + HR's deactivation reason, null while active) and currentApplication (the applicant's ongoing or
 * Deployed application on any vacancy, or null) for the Deactivate / Activate dialog.
 */
function toCard(row) {
  const shortlisted = row.status === A.SHORTLISTED;
  const verified =
    shortlisted &&
    isFullyVerified({
      resume: row.resumeStatus ? { verificationStatus: row.resumeStatus } : null,
      documents: row.documentStatuses.map((verificationStatus) => ({ verificationStatus })),
      requests: Array.from({ length: row.pendingRequests }, () => ({ status: REQUEST_STATUS.PENDING })),
    });
  const interview = row.interviewId
    ? { interviewId: row.interviewId, status: row.interviewStatus, scheduledAt: row.interviewAt, confirmDueAt: row.interviewConfirmDueAt }
    : null;
  return {
    applicationId: row.applicationId,
    applicantId: row.applicantId,
    applicantName: row.applicantName,
    email: row.email,
    photoPath: row.photoPath, // → photoUrl (withPhotoUrls)
    applicantType: row.applicantType,
    appliedAt: row.appliedAt,
    lastUpdate: row.lastUpdate,
    accountStatus: row.accountStatus,
    deactivationReason: row.deactivationReason ?? null,
    currentApplication: row.currentStatus ? { status: row.currentStatus, jobTitle: row.currentJobTitle } : null,
    status: row.status,
    matchingScore: row.matchingScore,
    finalScore: row.finalScore,
    nextStep: verified ? (row.ratingsOnFile ? "reuse_ratings" : "schedule_interview") : null,
    interview,
    itemId: row.itemId ?? null,
    badges: {
      belowThreshold: row.status === A.BELOW_THRESHOLD,
      prescreenFailed: row.status === A.PRESCREEN_FAILED,
      newResumeToVerify: row.newResumeToVerify,
      changedAfterInterview: row.changedAfterInterview,
      docsVerified: verified,
      docsRequested: shortlisted && row.pendingRequests > 0,
      inviteSent: interview?.status === INTERVIEW_STATUS.CONFIRMED, // the notice went out when HR scheduled (decision 37)
      awaitingClient: WITH_CLIENT_STATUSES.includes(row.status) && row.itemOutcome === ENDORSEMENT_OUTCOME.PENDING,
    },
  };
}

/**
 * GET /api/admin/board?vacancyId&companyId&cityCode. Without vacancyId: the newest open vacancy (of the client when
 * given), else the newest listed one, else none (vacancy null). A vacancyId that is unknown, draft or archived → 404.
 * The client narrows the vacancy choices; the city (the applicant's, as in Reports) narrows the cards.
 */
export async function getBoard({ vacancyId, companyId, cityCode }) {
  const all = await listBoardVacancies(BOARD_VACANCY_STATUSES);
  const options = companyId ? all.filter((v) => v.companyId === companyId) : all;
  let vacancy;
  if (vacancyId) {
    vacancy = all.find((v) => v.vacancyId === vacancyId);
    if (!vacancy) throw notFound("Vacancy not found.");
  } else {
    vacancy = options.find((v) => v.status === V.OPEN) ?? options[0] ?? null;
  }
  const base = { vacancies: options.map(option), clients: clientsOf(all) };
  if (!vacancy) return { vacancy: null, ...base, cities: [], applicantCount: 0, columns: [] };

  const rows = await listBoardCards(vacancy.vacancyId);
  const shown = cityCode ? rows.filter((r) => r.cityCode === cityCode) : rows;
  const cards = await withPhotoUrls(shown.map(toCard));
  return {
    vacancy: {
      vacancyId: vacancy.vacancyId,
      jobTitle: vacancy.jobTitle,
      companyId: vacancy.companyId,
      companyName: vacancy.companyName,
      status: vacancy.status,
      slotsNeeded: vacancy.slotsNeeded,
      hiredCount: vacancy.hiredCount,
    },
    ...base,
    cities: citiesOf(rows),
    applicantCount: cards.length,
    columns: BOARD_COLUMNS.map(({ id }) => {
      const inColumn = cards.filter((card) => boardColumnOf(card.status) === id);
      return { id, count: inColumn.length, cards: inColumn };
    }),
  };
}
