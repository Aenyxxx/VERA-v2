// Competency score sheet (decision 56, panel p11): one sheet per evaluated application, as a page (JSON) and a PDF.
// - Internal (A16): HR and admin only; the client's name may show. Never sent to an applicant.
// - Item 92 (owner, Dec 24): the PDF is the score sheet, then the application's own resume (application.resume_id, the
//   file the stored matching score was computed from; rule 5). It replaces the removed endorsement packet: HR sends
//   this same file to the client outside VERA (no client route). A Word resume is not joined: the PDF says "word" in
//   its X-Resume header and the page downloads the file as a second download (GET …/score-sheet/resume).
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
import { RESUME_TYPES } from "../../lib/fileTypes.js";
import { logger } from "../../lib/logger.js";
import { downloadFile } from "../../lib/storage.js";
import { readEmploymentForSnapshot, readProfileCard } from "../data-versions/data-versions.repository.js";
import { listSourceRatings, ratedSections } from "../evaluations/evaluations.repository.js";
import { PHOTO_BUCKET } from "../photos/photos.service.js";
import { findVacancySectionWeights } from "../vacancies/vacancies.repository.js";

import { findSheetApplication, findSheetVersion, findSourceInterview } from "./score-sheet.repository.js";
import { appendResume, buildScoreSheet } from "./scoreSheetPdf.js";

const RESUME_BUCKET = "resumes";

export const AGENCY_NAME = "Confiable Manpower Solutions Inc.";
export const SHEET_TITLE = "Competency Score Sheet";
export const SIGNATURE_LINES = Object.freeze(["Interviewer signature", "Date"]);

const num = (value) => (value == null ? null : Number(value));
const manilaDate = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" });

/**
 * "Dela Cruz" → "Dela-Cruz", "Peña" → "Pena"; only A–Z, a–z, 0–9 and "-" stay (the download file names). Item 92:
 * moved here unchanged from the removed packet.js.
 */
export function filePart(text) {
  const plain = String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9-]/g, "");
  return plain || "Applicant";
}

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

/** <LastName>_<FirstName>_<JobTitle>_ScoreSheet.pdf ("Peña" → "Pena"). */
export function scoreSheetFileName({ lastName, firstName, position }) {
  return `${filePart(lastName)}_${filePart(firstName)}_${filePart(position)}_ScoreSheet.pdf`;
}

/** Item 92: <LastName>_<FirstName>_<JobTitle>_Resume.<ext> (the Word resume's second download). */
export function resumeFileName({ lastName, firstName, position }, ext) {
  return `${filePart(lastName)}_${filePart(firstName)}_${filePart(position)}_Resume.${ext}`;
}

/** The resume type of a stored mime type (decision 43: PDF, DOCX, JPG, PNG), or null for anything else. */
const resumeTypeOfMime = (mimeType) => Object.values(RESUME_TYPES).find((t) => t.mime === mimeType) ?? null;

/**
 * Item 92: a resume left out (of the PDF, or the second download). The log carries the id, the reason and the error
 * class only: never a name, a file name, a path, a link or bytes.
 */
function resumeNotAdded(applicationId, reason, errorClass = null) {
  logger.warn({ applicationId, reason, errorClass }, "score sheet: resume left out");
  return "missing";
}

/**
 * Item 92: the application's own resume file, or { reason, errorClass } when it cannot be read. A storage connection
 * problem (503) is thrown: the whole download fails with the CONNECTION message (item 87), so HR can try again.
 */
async function readResume(app) {
  try {
    return { bytes: await downloadFile(RESUME_BUCKET, app.resumePath) };
  } catch (error) {
    if (error?.status === 503) throw error;
    return { reason: "download_failed", errorClass: error?.constructor?.name ?? null };
  }
}

/**
 * GET /api/admin/applications/:id/score-sheet.pdf — the same content as a PDF (pdf-lib), then the resume (item 92);
 * never stored. `resume`: "added" (in the PDF), "word" (a DOCX: the page downloads it separately) or "missing" (no file,
 * a type other than PDF / JPG / PNG / DOCX, a failed download, an encrypted or unreadable file: the sheet alone).
 */
export async function getScoreSheetPdf(applicationId, now = new Date()) {
  const app = await evaluatedApplication(applicationId);
  const content = await sheetContent(app, now);
  const fileName = scoreSheetFileName(content.applicant);
  const sheetBytes = await buildScoreSheet(content, await sheetPhoto(app));

  const type = resumeTypeOfMime(app.resumeMimeType);
  if (!app.resumePath) return { fileName, bytes: sheetBytes, resume: resumeNotAdded(app.applicationId, "no_file") };
  if (!type) return { fileName, bytes: sheetBytes, resume: resumeNotAdded(app.applicationId, "unsupported_type") };
  if (type === RESUME_TYPES.docx) return { fileName, bytes: sheetBytes, resume: "word" }; // not downloaded here

  const file = await readResume(app);
  if (!file.bytes) return { fileName, bytes: sheetBytes, resume: resumeNotAdded(app.applicationId, file.reason, file.errorClass) };
  const joined = await appendResume(sheetBytes, { bytes: file.bytes, type: type.ext });
  if (!joined.added) return { fileName, bytes: sheetBytes, resume: resumeNotAdded(app.applicationId, joined.reason, joined.errorClass) };
  return { fileName, bytes: joined.bytes, resume: "added" };
}

/**
 * Item 92: GET /api/admin/applications/:id/score-sheet/resume — the application's own resume file (the Word resume's
 * second download; any of the 4 resume types is served). Missing file → 404; another stored type → 409; storage
 * connection problem → 503. Named after the same data version as the sheet.
 */
export async function getScoreSheetResume(applicationId) {
  const app = await evaluatedApplication(applicationId);
  if (!app.resumePath) throw notFound("The resume file could not be found.");
  const type = resumeTypeOfMime(app.resumeMimeType);
  if (!type) throw conflict("This resume file type cannot be downloaded.");
  const file = await readResume(app);
  if (!file.bytes) {
    resumeNotAdded(app.applicationId, file.reason, file.errorClass);
    throw notFound("The resume file could not be found.");
  }
  const { profile } = await sourceVersion(app);
  const names = { lastName: profile.lastName, firstName: profile.firstName, position: app.jobTitle };
  return { fileName: resumeFileName(names, type.ext), mimeType: type.mime, bytes: file.bytes };
}
