// Item 88: the review's fields by name — their labels, which are required, and the "Some fields are invalid" list
// (the names of the fields to fix, never their values). One source for ProfileForm, AddressFields and Setup.
import { EMPLOYMENT_LIMITS as L } from "@vera/shared";

import { reviewJobSchema, toReviewForm } from "@/features/employment/schemas";
import { SKILLS_MAX } from "@/features/extracted/skills";

/** The API's text for a 400 with field errors (errorHandler.js); also the start of the list. */
export const INVALID_FIELDS_MESSAGE = "Some fields are invalid";

/**
 * The profile card's fields in form order. `required` = profileSchema refuses it empty (ProfileForm.test checks that
 * against the schema); `optional` adds "(optional)" to the label. Height has neither: it is optional, as before.
 */
export const PROFILE_FIELDS = {
  firstName: { label: "First name", required: true },
  middleName: { label: "Middle name", optional: true },
  lastName: { label: "Last name", required: true },
  suffix: { label: "Suffix", optional: true },
  birthdate: { label: "Birthday", required: true },
  gender: { label: "Gender", required: true },
  heightCm: { label: "Height in cm" },
  contactNumber: { label: "Contact number", required: true },
  addressLine: { label: "House number / street", required: true },
  provinceCode: { label: "Province", required: true },
  cityCode: { label: "City / municipality", required: true },
  barangayCode: { label: "Barangay", required: true },
  zipCode: { label: "ZIP code", required: true },
  educationLevel: { label: "Highest education level", required: true },
};

/** The label as the form shows it: "Middle name (optional)", "ZIP code". */
export const fieldLabel = (name) => `${PROFILE_FIELDS[name].label}${PROFILE_FIELDS[name].optional ? " (optional)" : ""}`;

/** A job's fields (the review's job dialog) by name, in the dialog's order. */
export const JOB_FIELD_LABELS = {
  jobTitle: "Job title",
  employer: "Employer",
  startMonth: "Start month",
  endMonth: "End month",
  reasonForLeaving: "Reason for leaving",
  reasonDetail: "Tell us more",
  duties: "Duties",
};
const JOB_FIELD_ORDER = Object.keys(JOB_FIELD_LABELS);

/**
 * What an error path names: a profile field ("zipCode"), one job's field ("jobs.1.startMonth"), the jobs list ("jobs"),
 * one skill ("skills.3") or the skills list ("skills"); null for anything else.
 */
export function issueTarget(path) {
  const [head, second, third] = String(path ?? "").split(".");
  if (second === undefined && Object.hasOwn(PROFILE_FIELDS, head)) return { kind: "profile", name: head };
  if (head !== "jobs" && head !== "skills") return null;
  if (second === undefined) return { kind: head };
  const index = Number(second);
  if (!Number.isInteger(index) || index < 0) return null;
  return head === "jobs" ? { kind: "job", index, field: Object.hasOwn(JOB_FIELD_LABELS, third ?? "") ? third : null } : { kind: "skill", index };
}

/**
 * The browser's check of the reviewed jobs and skills on Confirm (item 88 addition 1). The same rules as the API's
 * confirm (reviewJobSchema is the API's own mirror; each skill: 3–100 characters after trimming, no "," or ";", at most
 * 50), so nothing the API accepts is blocked: duplicates are not flagged (the API drops them).
 */
export function checkReview({ jobs, skills }) {
  const found = [];
  if (skills) {
    if (skills.length > SKILLS_MAX) found.push({ kind: "skills" });
    skills.forEach((skill, index) => {
      const text = String(skill ?? "").trim();
      if (text.length < 3 || text.length > 100 || /[,;]/.test(text)) found.push({ kind: "skill", index });
    });
  }
  if (jobs) {
    if (jobs.length > L.jobs) found.push({ kind: "jobs" });
    jobs.forEach((job, index) => {
      const result = reviewJobSchema.safeParse(toReviewForm(job));
      const fields = new Set((result.error?.issues ?? []).map((issue) => issue.path[0]));
      for (const field of JOB_FIELD_ORDER.filter((f) => fields.has(f))) found.push({ kind: "job", index, field });
    });
  }
  return found;
}

/**
 * The server's 400 details about jobs and skills, still true of the current review: a job's entry follows the job that
 * was sent (`sent.jobs`) to its current place and goes once that job is edited or removed; a skills entry goes once the
 * chips change.
 */
function serverReview({ details = [], sent, jobs, skills }) {
  return details.flatMap((detail) => {
    const target = issueTarget(detail.path);
    if (!target || target.kind === "profile" || !sent) return [];
    if (target.kind === "job") {
      const index = jobs ? jobs.indexOf(sent.jobs?.[target.index]) : -1;
      return index === -1 ? [] : [{ ...target, index }];
    }
    if (target.kind === "jobs") return jobs && jobs === sent.jobs ? [target] : [];
    return skills && skills === sent.skills ? [target] : [];
  });
}

const keyOf = (issue) => [issue.kind, issue.index, issue.field].filter((part) => part !== undefined && part !== null).join("-");
const rankOf = (issue) => ["skills", "skill", "jobs", "job"].indexOf(issue.kind); // the page's order: Skills, then Work history

/** "Work history 2: Start month", "Skill 3": the entry's name in the list (never the value). */
export function issueLabel(issue) {
  if (issue.kind === "skills") return "Skills";
  if (issue.kind === "skill") return `Skill ${issue.index + 1}`;
  if (issue.kind === "jobs") return "Work history";
  const entry = `Work history ${issue.index + 1}`;
  return issue.field ? `${entry}: ${JOB_FIELD_LABELS[issue.field]}` : entry;
}

/**
 * Setup's entries outside the profile form, in page order, each once: the browser's check (`blocking`: Confirm stops)
 * and what the server's last 400 still says.
 */
export function reviewIssues({ details, sent, jobs, skills }) {
  const all = [
    ...checkReview({ jobs, skills }).map((issue) => ({ ...issue, blocking: true })),
    ...serverReview({ details, sent, jobs, skills }).map((issue) => ({ ...issue, blocking: false })),
  ];
  const unique = all.filter((issue, i) => all.findIndex((other) => keyOf(other) === keyOf(issue)) === i);
  return unique
    .sort((a, b) => rankOf(a) - rankOf(b) || (a.index ?? 0) - (b.index ?? 0) || JOB_FIELD_ORDER.indexOf(a.field) - JOB_FIELD_ORDER.indexOf(b.field))
    .map((issue) => ({ ...issue, key: keyOf(issue), label: issueLabel(issue) }));
}
