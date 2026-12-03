import { APPLICATION_STATUS as A, DATA_VERSION_FIELD_LABELS, whatChanged } from "@vera/shared";

import { versionSkills } from "../../domain/dataVersions.js";
import { notFound, validationError } from "../../lib/errors.js";
import { signedUrl } from "../../lib/storage.js";

import { findApplicantResumeFile, findApplicationForHistory, listVersions } from "./data-versions.repository.js";

const BUCKET = "resumes";
/** Before the interview a recompute can still change the score (A1); prescreen / threshold failures were never frozen. */
const NOT_FROZEN = [A.WAITING_POOL, A.SHORTLISTED, A.BELOW_THRESHOLD, A.PRESCREEN_FAILED];
export const CHANGED_AFTER_INTERVIEW_WARNING =
  "Changed after interview scheduled: the matching score stays as it was at the interview. Check the changes before deciding.";

/** A version's snapshot with its effective skill list (a v1 from the backfill has the resume's phrases). */
const resolved = (version) => ({ ...version.snapshot, skills: versionSkills(version) });

/** Where the application's score comes from (p6 tile). */
function matchingState(app) {
  if (!NOT_FROZEN.includes(app.status)) return { state: "frozen", label: "Frozen since interview" };
  if (app.matchedVersionNumber && new Date(app.matchedVersionAt) > new Date(app.appliedAt)) {
    return { state: "recomputed", label: `Recomputed after v${app.matchedVersionNumber}`, versionNumber: app.matchedVersionNumber };
  }
  return { state: "original", label: "From the application" };
}

/**
 * GET /api/admin/applications/:id/history (decision 44, p6; HR only): the tiles, the version timeline (newest first),
 * What changed between v1 and the latest version, and the flags.
 */
export async function getResumeHistory(applicationId) {
  const app = await findApplicationForHistory(applicationId);
  if (!app) throw notFound("Application not found.");
  const versions = await listVersions(app.applicantId);
  const first = versions[0] ?? null;
  const latest = versions.at(-1) ?? null;
  const edits = versions.slice(1);

  return {
    application: {
      applicationId: app.applicationId,
      vacancyId: app.vacancyId,
      jobTitle: app.jobTitle,
      applicantName: app.applicantName,
      status: app.status,
      appliedAt: app.appliedAt,
    },
    tiles: {
      firstUploaded: first && { at: first.createdAt, fileName: first.fileName },
      latestVersion: latest && { versionNumber: latest.versionNumber, at: latest.createdAt, kind: latest.kind },
      changes: { fields: edits.reduce((n, v) => n + v.changedFields.length, 0), versions: edits.length },
      matching: { score: app.matchingScore, ...matchingState(app) },
    },
    flags: {
      changedAfterInterview: app.changedAfterInterview,
      newResumeToVerify: app.newResumeToVerify,
      warning: app.changedAfterInterview ? CHANGED_AFTER_INTERVIEW_WARNING : null,
    },
    timeline: [...versions].reverse().map((v) => ({
      versionNumber: v.versionNumber,
      kind: v.kind,
      at: v.createdAt,
      fileName: v.fileName,
      changedFields: v.changedFields.map((key) => DATA_VERSION_FIELD_LABELS[key] ?? key),
    })),
    whatChanged: first && latest && first !== latest ? whatChanged(resolved(first), resolved(latest)) : [],
  };
}

/** GET /api/admin/applications/:id/history/resume-url?version=first|latest → a 10-minute signed link. */
export async function getHistoryResumeUrl(applicationId, which) {
  if (!["first", "latest"].includes(which)) throw validationError("Choose the first or the latest version.");
  const app = await findApplicationForHistory(applicationId);
  if (!app) throw notFound("Application not found.");
  const versions = await listVersions(app.applicantId);
  const version = which === "first" ? versions[0] : versions.at(-1);
  const file = version && (await findApplicantResumeFile(app.applicantId, version.resumeId));
  if (!file) throw notFound("This resume file was not found.");
  return { url: await signedUrl(BUCKET, file.filePath) };
}
