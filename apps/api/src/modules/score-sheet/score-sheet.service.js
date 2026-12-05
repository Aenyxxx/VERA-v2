// Competency score sheet (decision 56, panel p11): one sheet per evaluated application, as a page (JSON) and a PDF.
// - Internal (A16): HR and admin only; the client's name may show. Never sent to an applicant or put in the packet.
// - Scores are the STORED ones (A22): matching, interview and final from final_evaluation (FIN-01 generated columns),
//   each section's S from final_evaluation.section_scores (written by every evaluation, reuse and rematch accept),
//   the weights from the vacancy (locked after publishing). Nothing here recomputes a score. The only arithmetic is
//   the 1-dp "Avg" of the ratings shown and the total experience (@vera/shared, never scored): display only, so no
//   VERA-ALGO block.
// - Ratings: the ratings source's own rows with their wording (competency_rating.competency_label, decision 54),
//   grouped by the section each item was rated in; for reused ratings (WSM-03) the original interview's rows.
// - Work experience: the applicant's data version at the first interview (owner, audit M8; rule in sourceVersion).
// Built on request, never stored. Logs carry ids only.
import {
  REASON_FOR_LEAVING_LABELS,
  SECTION_CODES,
  employmentSummary,
  formatExperience,
  formatYearMonth,
  manilaYearMonth,
} from "@vera/shared";

import { pool } from "../../db/pool.js";
import { conflict, notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { downloadFile } from "../../lib/storage.js";
import { readEmploymentForSnapshot, readProfileCard } from "../data-versions/data-versions.repository.js";
import { filePart } from "../endorsements/packet.js";
import { listSourceRatings, ratedSections } from "../evaluations/evaluations.repository.js";
import { PHOTO_BUCKET } from "../photos/photos.service.js";
import { findVacancySectionWeights } from "../vacancies/vacancies.repository.js";

import { findSheetApplication, findSheetVersion, findSourceInterview } from "./score-sheet.repository.js";
import { buildScoreSheet } from "./scoreSheetPdf.js";

export const AGENCY_NAME = "Confiable Manpower Solutions Inc.";
export const SHEET_TITLE = "Competency Score Sheet";
export const SIGNATURE_LINES = Object.freeze(["Interviewer signature", "Date"]);

const num = (value) => (value == null ? null : Number(value));
const manilaDate = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" });

/** "CS-" + the first 8 hex digits of the application id, upper case: CS-1A2B3C4D. */
export function sheetNumber(applicationId) {
  return `CS-${applicationId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

/** The mean of the shown ratings, 1 decimal, half-up in whole tenths (13 / 3 = 4.33 → 4.3, 4.25 → 4.3). Display only. */
export function averageRating(ratings) {
  const sum = ratings.reduce((total, rating) => total + rating, 0);
  return Math.round((sum * 10) / ratings.length) / 10;
}

/** "Jan 2023 to Present" */
const period = (job) => `${formatYearMonth(job.startMonth)} to ${job.endMonth ? formatYearMonth(job.endMonth) : "Present"}`;

/**
 * Owner, audit M8: the version the sheet shows.
 * - Cutoff = this application's FIRST interview (min interview_schedule.created_at); without an interview (reused
 *   ratings, WSM-03, or an accepted rematch offer) the evaluation (final_evaluation.computed_at).
 * - Version = the latest at or before the cutoff. None that old → the earliest (v1), labelled "recorded after".
 * - No version at all → the live rows, labelled "Current data (no data version on file)".
 */
async function sourceVersion(app) {
  const byInterview = app.firstInterviewAt != null;
  const cutoff = byInterview ? app.firstInterviewAt : app.evaluatedAt;
  const event = byInterview ? "interview" : "evaluation";
  const base = { cutoffAt: cutoff, cutoffKind: event };

  const version = await findSheetVersion(app.applicantId, cutoff);
  if (!version) {
    const { employment } = await readEmploymentForSnapshot(pool, app.applicantId);
    return {
      ...base,
      versionNumber: null,
      recordedAt: null,
      afterCutoff: false,
      label: "Current data (no data version on file)",
      profile: (await readProfileCard(pool, app.applicantId)) ?? {},
      jobs: employment,
      asOfMonth: manilaYearMonth(),
    };
  }
  return {
    ...base,
    versionNumber: version.versionNumber,
    recordedAt: version.createdAt,
    afterCutoff: version.afterCutoff,
    label: version.afterCutoff
      ? `Version ${version.versionNumber} (recorded after the ${event})`
      : `Data version ${version.versionNumber} · the latest at or before the ${byInterview ? "first interview" : "evaluation"} (${manilaDate.format(new Date(cutoff))})`,
    profile: version.snapshot?.profile ?? {},
    jobs: version.snapshot?.employment ?? [],
    // A current job counts to the cutoff month (or the version's month when that is later), so a reprint shows the
    // same total.
    asOfMonth: manilaYearMonth(new Date(Math.max(new Date(cutoff).getTime(), new Date(version.createdAt).getTime()))),
  };
}

/** The rated items by section with the vacancy weight, the 1-dp Avg and the STORED section score S. */
function sheetSections(sourceRatings, weights, storedSectionScores) {
  const ratingOf = new Map(sourceRatings.map((r) => [r.competencyId, Number(r.rating)]));
  const weightOf = Object.fromEntries(weights.map((w) => [w.sectionCode, Number(w.weight ?? 0)]));
  const sections = ratedSections(sourceRatings).map((section) => {
    const items = section.items.map((item) => ({
      competencyId: item.competencyId,
      label: item.competencyName, // competency_rating.competency_label: the wording it was rated under
      rating: ratingOf.get(item.competencyId),
    }));
    return {
      sectionCode: section.sectionCode,
      sectionName: section.sectionName,
      weight: weightOf[section.sectionCode] ?? 0,
      average: averageRating(items.map((item) => item.rating)),
      score: num(storedSectionScores?.[section.sectionCode]), // stored (A22), never recomputed
      items,
    };
  });
  if (SECTION_CODES.some((code) => !sections.some((s) => s.sectionCode === code))) {
    throw conflict("The evaluation does not have a rating in every Competency Profile section.");
  }
  return sections;
}

/** The application with its evaluation, or 404 / 409. */
async function evaluatedApplication(applicationId) {
  const app = await findSheetApplication(applicationId);
  if (!app) throw notFound("Application not found.");
  if (!app.evaluatedApplicationId) throw conflict("This application has no evaluation yet.");
  return app;
}

async function sheetContent(app, now) {
  const version = await sourceVersion(app);
  const sourceRatings = await listSourceRatings(app.sourceApplicationId);
  const sections = sheetSections(sourceRatings, await findVacancySectionWeights(app.vacancyId), app.sectionScores);
  const interview = await findSourceInterview(app.sourceApplicationId);
  const reused = app.sourceApplicationId !== app.applicationId;
  const { profile, jobs } = version;
  const summary = employmentSummary(jobs, version.asOfMonth);

  return {
    applicationId: app.applicationId,
    applicantId: app.applicantId,
    vacancyId: app.vacancyId,
    agencyName: AGENCY_NAME,
    title: SHEET_TITLE,
    sheetNumber: sheetNumber(app.applicationId),
    printedAt: now.toISOString(),
    applicant: {
      fullName: [profile.firstName, profile.middleName, profile.lastName, profile.suffix].filter(Boolean).join(" "),
      firstName: profile.firstName ?? "",
      lastName: profile.lastName ?? "",
      position: app.jobTitle,
      client: app.companyName, // internal sheet (A16)
      mobile: profile.contactNumber || null,
      email: app.email,
      hasPhoto: Boolean(app.photoPath),
    },
    interview: interview ? { scheduledAt: interview.scheduledAt, interviewerName: interview.interviewerName ?? null } : null,
    version: {
      versionNumber: version.versionNumber,
      recordedAt: version.recordedAt,
      cutoffAt: version.cutoffAt,
      cutoffKind: version.cutoffKind,
      afterCutoff: version.afterCutoff,
      label: version.label,
    },
    workExperience: {
      jobs: jobs.map((job) => ({
        company: job.employer,
        position: job.jobTitle,
        startMonth: job.startMonth,
        endMonth: job.endMonth ?? null,
        period: period(job),
        reason: REASON_FOR_LEAVING_LABELS[job.reasonForLeaving] ?? null,
        reasonDetail: job.reasonDetail || null,
      })),
      totalMonths: summary.totalMonths,
      total: formatExperience(summary.totalMonths),
      asOfMonth: version.asOfMonth,
    },
    matchedSkills: app.matchedSkills ?? [],
    sections,
    scores: {
      matching: num(app.matchingScore),
      interview: num(app.interviewScore),
      final: num(app.finalScore),
      passingScore: num(app.passingScore),
      passed: app.passed,
    },
    reused: reused
      ? {
          sourceApplicationId: app.sourceApplicationId,
          jobTitle: app.sourceJobTitle,
          companyName: app.sourceCompanyName,
          note:
            `Ratings reused from the ${app.sourceJobTitle} (${app.sourceCompanyName}) interview` +
            `${interview ? ` of ${manilaDate.format(new Date(interview.scheduledAt))}` : ""} (WSM-03); ` +
            "interview score weighted for this vacancy.",
        }
      : null,
    signatures: [...SIGNATURE_LINES],
  };
}

/**
 * GET /api/admin/applications/:id/score-sheet — everything the sheet shows (the page; the PDF uses the same content).
 * `photoPath` never leaves the server: the page loads the photo through the staff route (decision 48).
 */
export async function getScoreSheet(applicationId, now = new Date()) {
  return sheetContent(await evaluatedApplication(applicationId), now);
}

/** Decision 48: the photo for the PDF, or null. A missing or failed download never blocks the sheet. */
async function sheetPhoto(app) {
  if (!app.photoPath) return null;
  try {
    const bytes = await downloadFile(PHOTO_BUCKET, app.photoPath);
    return { bytes, type: app.photoPath.endsWith(".png") ? "png" : "jpg" };
  } catch {
    logger.error({ applicationId: app.applicationId }, "score sheet photo not downloaded; sheet built without it");
    return null;
  }
}

/** <LastName>_<FirstName>_<JobTitle>_ScoreSheet.pdf ("Peña" → "Pena", like the packet's name). */
export function scoreSheetFileName({ lastName, firstName, position }) {
  return `${filePart(lastName)}_${filePart(firstName)}_${filePart(position)}_ScoreSheet.pdf`;
}

/** GET /api/admin/applications/:id/score-sheet.pdf — the same content as a PDF (pdf-lib), never stored. */
export async function getScoreSheetPdf(applicationId, now = new Date()) {
  const app = await evaluatedApplication(applicationId);
  const content = await sheetContent(app, now);
  return {
    fileName: scoreSheetFileName(content.applicant),
    bytes: await buildScoreSheet(content, await sheetPhoto(app)),
  };
}
