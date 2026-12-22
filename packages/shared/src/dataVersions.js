// Applicant data versions (v2 decision 44): which fields a version snapshot has, the diff between two versions
// (changed_fields), and the "What changed" rows of HR's Resume history page.
// A snapshot = { profile: {…the profile card}, skills: string[], employment: [...], gapNotes: [...],
//                resume: { resumeId, fileName }, matchBasis }. `skills` here is always the effective list (the API
//                resolves a not-yet-reviewed v1 to the resume's phrases before diffing).
import { formatYearMonth } from "./employment.js";
import { EDUCATION_LEVEL_LABELS } from "./labels.js";

export const DATA_VERSION_KIND = Object.freeze({ UPLOAD: "upload", EDIT: "edit" });

/** The compared fields, in the order HR reads them; profile fields grouped as the profile card shows them. */
export const SNAPSHOT_FIELDS = Object.freeze([
  { key: "name", label: "Name", profile: ["firstName", "middleName", "lastName", "suffix"] },
  { key: "contactNumber", label: "Contact number", profile: ["contactNumber"] },
  { key: "birthdate", label: "Birthday", profile: ["birthdate"] },
  { key: "gender", label: "Gender", profile: ["gender"] },
  { key: "heightCm", label: "Height", profile: ["heightCm"] },
  { key: "address", label: "Address", profile: ["addressLine", "barangay", "city", "province", "zipCode"] },
  { key: "educationLevel", label: "Education", profile: ["educationLevel"] },
  { key: "skills", label: "Skills" },
  { key: "employment", label: "Employment history" },
  { key: "gapNotes", label: "Gap notes" },
  { key: "resume", label: "Resume file" },
]);

export const DATA_VERSION_FIELD_LABELS = Object.freeze(Object.fromEntries(SNAPSHOT_FIELDS.map((f) => [f.key, f.label])));

/** One profile value, normalized: null / "" alike, numbers as text (the SQL-built v1 and the API agree). */
const norm = (value) => (value === null || value === undefined ? "" : String(value).trim());

const JOB_KEYS = ["jobTitle", "employer", "startMonth", "endMonth", "reasonForLeaving", "reasonDetail", "duties"];
const jobKey = (job) => JSON.stringify(JOB_KEYS.map((k) => norm(job?.[k])));
const noteKey = (note) => JSON.stringify([norm(note?.gapStart), norm(note?.gapEnd), norm(note?.note)]);
const listOf = (value) => (Array.isArray(value) ? value : []);

function sameField(field, a, b) {
  if (field.profile) return field.profile.every((k) => norm(a?.profile?.[k]) === norm(b?.profile?.[k]));
  if (field.key === "skills") return JSON.stringify(listOf(a?.skills).map(norm)) === JSON.stringify(listOf(b?.skills).map(norm));
  if (field.key === "employment") return JSON.stringify(listOf(a?.employment).map(jobKey)) === JSON.stringify(listOf(b?.employment).map(jobKey));
  if (field.key === "gapNotes") return JSON.stringify(listOf(a?.gapNotes).map(noteKey)) === JSON.stringify(listOf(b?.gapNotes).map(noteKey));
  return norm(a?.resume?.resumeId) === norm(b?.resume?.resumeId);
}

/** The field keys that differ between two snapshots (changed_fields). */
export function diffSnapshots(previous, next) {
  return SNAPSHOT_FIELDS.filter((field) => !sameField(field, previous, next)).map((field) => field.key);
}

/**
 * True when the job content matching reads (title, employer, months, duties) differs; reasons and gap notes do not
 * count, and neither does the order (the card lists jobs newest first, the resume in its own order).
 */
export function jobContentChanged(previousJobs, nextJobs) {
  const content = (jobs) =>
    JSON.stringify(
      listOf(jobs)
        .map((j) => JSON.stringify(["jobTitle", "employer", "startMonth", "endMonth", "duties"].map((k) => norm(j?.[k]))))
        .sort(),
    );
  return content(previousJobs) !== content(nextJobs);
}

const FILLABLE = ["jobTitle", "employer", "startMonth", "endMonth"];

/**
 * Item 90 (owner Q3, Dec 22, 2026): true when the reviewed jobs are NOT the file's jobs with only blanks filled in.
 * A blank is a field the extraction left empty (""): filling a title, an employer, a start or an end month (including
 * "I still work here" for a blank end) is not an edit. Changing or clearing a value the file had, adding or removing a
 * job, and any change to the duties (filling empty duties too) is. One edit anywhere = the whole list; the order does
 * not count. Each reviewed job is paired with one file job by augmenting paths (a bipartite matching): at most n³
 * steps, never a search that explodes. Used only by the review right after an upload of a 1.6.0 extraction (Setup
 * confirm, Replace resume); the My Profile save and edit versions keep the strict jobContentChanged.
 */
export function jobsChangedFromFile(fileJobs, reviewedJobs) {
  const file = listOf(fileJobs);
  const reviewed = listOf(reviewedJobs);
  if (file.length !== reviewed.length) return true;
  const fits = (fileJob, job) =>
    norm(fileJob?.duties) === norm(job?.duties) &&
    FILLABLE.every((k) => fileJob?.[k] === "" || norm(fileJob?.[k]) === norm(job?.[k]));
  const candidates = file.map((fileJob) => reviewed.flatMap((job, j) => (fits(fileJob, job) ? [j] : [])));
  const pairedWith = new Array(reviewed.length).fill(-1); // reviewed index -> file index
  const pair = (i, seen) =>
    candidates[i].some((j) => {
      if (seen[j]) return false;
      seen[j] = true;
      if (pairedWith[j] !== -1 && !pair(pairedWith[j], seen)) return false;
      pairedWith[j] = i;
      return true;
    });
  return !file.every((_, i) => pair(i, new Array(reviewed.length).fill(false)));
}

const jobLine = (job) => {
  const period = `${formatYearMonth(job.startMonth)} – ${job.endMonth ? formatYearMonth(job.endMonth) : "Present"}`;
  return `${[job.jobTitle, job.employer].filter(Boolean).join(" · ")} (${period})`;
};

/** A field's value as HR reads it: a string, or a list for skills / jobs / notes. */
export function formatFieldValue(key, snapshot) {
  const p = snapshot?.profile ?? {};
  switch (key) {
    case "name":
      return [p.firstName, p.middleName, p.lastName, p.suffix].filter(Boolean).join(" ");
    case "heightCm":
      return p.heightCm ? `${Number(p.heightCm)} cm` : "";
    case "gender":
      return p.gender ? p.gender[0].toUpperCase() + p.gender.slice(1) : "";
    case "address":
      return [[p.addressLine, p.barangay, p.city, p.province].filter(Boolean).join(", "), p.zipCode].filter(Boolean).join(" ");
    case "educationLevel":
      return EDUCATION_LEVEL_LABELS[p.educationLevel] ?? norm(p.educationLevel);
    case "skills":
      return listOf(snapshot?.skills);
    case "employment":
      return listOf(snapshot?.employment).map(jobLine);
    case "gapNotes":
      return listOf(snapshot?.gapNotes).map((n) => `${formatYearMonth(n.gapStart)} – ${formatYearMonth(n.gapEnd)}: ${n.note}`);
    case "resume":
      return snapshot?.resume?.fileName ?? "";
    default:
      return norm(p[key]);
  }
}

/**
 * HR's "What changed" table between the first and the latest version: one row per changed field with the value before
 * and now; list fields also say what was added and removed (shown green / struck through).
 */
export function whatChanged(first, latest) {
  return diffSnapshots(first, latest).map((key) => {
    const before = formatFieldValue(key, first);
    const now = formatFieldValue(key, latest);
    const row = { field: key, label: DATA_VERSION_FIELD_LABELS[key], before, now };
    if (Array.isArray(before)) {
      row.added = now.filter((item) => !before.includes(item));
      row.removed = before.filter((item) => !now.includes(item));
    }
    return row;
  });
}
