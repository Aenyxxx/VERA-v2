import {
  EMPLOYMENT_LIMITS as L,
  LEAVING_REASONS,
  REASON_FOR_LEAVING,
  isYearMonth,
  manilaYearMonth,
} from "@vera/shared";
import { z } from "zod";

// Decision 45: the Employment history form. Mirrors apps/api/src/modules/employment/employment.schemas.js (the API checks
// again). Owner: a previous job needs a reason for leaving; a current job ("I still work here") is "Still employed here".
// Decision 66 (Dec 12, 2026): job content (title, employer, months, duties) and adding / removing a job change only in
// the review step right after an upload (reviewJobSchema: Setup, Replace resume). On My Profile the jobs are read-only
// and only the reasons are checked (employmentSchema).

export const LEAVING_REASON_REQUIRED = "Choose why you left this job";
export const MONTH_IN_FUTURE = "The month cannot be in the future";

const text = (label, max) => z.string().trim().min(1, `Enter the ${label}`).max(max, `Use at most ${max} characters`);
const upTo = (max) => z.string().trim().max(max, `Use at most ${max} characters`);

/** The month rules of a job being entered: no month after this month (Manila), end on or after start. */
function checkMonths(job, ctx) {
  const thisMonth = manilaYearMonth();
  if (isYearMonth(job.startMonth) && job.startMonth > thisMonth) {
    ctx.addIssue({ code: "custom", path: ["startMonth"], message: MONTH_IN_FUTURE });
  }
  if (job.current) return;
  if (!isYearMonth(job.endMonth)) {
    ctx.addIssue({ code: "custom", path: ["endMonth"], message: "Enter the end month, or tick I still work here" });
  } else if (job.endMonth > thisMonth) {
    ctx.addIssue({ code: "custom", path: ["endMonth"], message: MONTH_IN_FUTURE });
  } else if (isYearMonth(job.startMonth) && job.endMonth < job.startMonth) {
    ctx.addIssue({ code: "custom", path: ["endMonth"], message: "The end month must be on or after the start month" });
  }
}

// My Profile (decision 66): the saved jobs with their reasons; the content is not edited here, so it is not checked.
const jobSchema = z
  .object({
    employmentId: z.string().optional(),
    source: z.string().optional(),
    jobTitle: z.string(),
    employer: z.string(),
    startMonth: z.string(),
    current: z.boolean(),
    endMonth: z.string(),
    reasonForLeaving: z.string(),
    reasonDetail: upTo(L.reasonDetail),
    duties: z.string(),
  })
  .superRefine((job, ctx) => {
    if (!job.current && !LEAVING_REASONS.includes(job.reasonForLeaving)) {
      ctx.addIssue({ code: "custom", path: ["reasonForLeaving"], message: LEAVING_REASON_REQUIRED });
    }
  });

export const employmentSchema = z.object({
  jobs: z.array(jobSchema).max(L.jobs, `List at most ${L.jobs} jobs`),
});

/**
 * Decision 66: one job in the review step after an upload. Mirrors reviewJobsSchema in the API: the job title is
 * required, the employer may be empty (owner D2(a): the resume line may have none), the months follow the usual rules,
 * and the reason for leaving is optional (added later on My Profile).
 */
export const reviewJobSchema = z
  .object({
    jobTitle: text("job title", L.jobTitle),
    employer: upTo(L.employer),
    startMonth: z.string().refine(isYearMonth, "Enter the start month"),
    current: z.boolean(),
    endMonth: z.string(),
    reasonForLeaving: z.string(),
    reasonDetail: upTo(L.reasonDetail),
    duties: upTo(L.duties),
  })
  .superRefine(checkMonths);

/** A job as the API sends it (parse `jobs`) → the review form's values; null = a new job. */
export function toReviewForm(job) {
  return {
    jobTitle: job?.jobTitle ?? "",
    employer: job?.employer ?? "",
    startMonth: job?.startMonth ?? "",
    current: job ? job.endMonth === null : false,
    endMonth: job?.endMonth ?? "",
    reasonForLeaving: job?.endMonth ? (job.reasonForLeaving ?? "") : "",
    reasonDetail: job?.reasonDetail ?? "",
    duties: job?.duties ?? "",
  };
}

/** The review form's values → a job as confirm / replace take it (no reason = none yet; a current job is still employed). */
export function fromReviewForm(values) {
  return {
    jobTitle: values.jobTitle.trim(),
    employer: values.employer.trim(),
    startMonth: values.startMonth,
    endMonth: values.current ? null : values.endMonth,
    reasonForLeaving: values.current ? REASON_FOR_LEAVING.STILL_EMPLOYED : values.reasonForLeaving || null,
    reasonDetail: values.current ? null : values.reasonDetail.trim() || null,
    duties: values.duties.trim() || null,
  };
}

/** "Cashier at Kabayan Mart" (or the title alone). */
export const jobName = (job) => [job.jobTitle, job.employer].map((s) => String(s ?? "").trim()).filter(Boolean).join(" at ");

/**
 * Item 88: each job card's name ("Barista · Kape Co.") and the words after "Edit" / "Remove". A job without a title or
 * employer is "Work history 2" ("Edit work history 2", as in the invalid-fields list); two jobs with the same name get
 * their number too ("Cashier · Kabayan Mart (work history 3)"), so every button has its own name.
 */
export function entryNames(jobs = []) {
  const names = jobs.map((job) => [job.jobTitle, job.employer].filter(Boolean).join(" · "));
  return names.map((name, index) => {
    const number = `work history ${index + 1}`;
    if (!name) return { label: `Work history ${index + 1}`, action: number };
    const text = names.filter((other) => other === name).length > 1 ? `${name} (${number})` : name;
    return { label: text, action: text };
  });
}

// The same job on both sides of a replace: the same title, employer and start month, trimmed, any case (the API's
// carryReasons uses this match to keep the reason for leaving).
const jobKey = (job) => [job.jobTitle, job.employer, job.startMonth].map((v) => String(v ?? "").trim().toLowerCase()).join("|");

/** Decision 66: the saved jobs that are not in the reviewed list (removed from the Employment history by the replace). */
export const jobsNotCarried = (saved = [], reviewed = []) => saved.filter((s) => !reviewed.some((r) => jobKey(r) === jobKey(s)));

/** Saved jobs → form values, newest first (current jobs first, then by start month). */
export function toFormJobs(jobs = []) {
  return [...jobs]
    .sort((a, b) => Number(b.endMonth === null) - Number(a.endMonth === null) || b.startMonth.localeCompare(a.startMonth))
    .map((job) => ({
      employmentId: job.employmentId,
      source: job.source,
      jobTitle: job.jobTitle ?? "",
      employer: job.employer ?? "",
      startMonth: job.startMonth ?? "",
      current: job.endMonth === null,
      endMonth: job.endMonth ?? "",
      reasonForLeaving: job.endMonth === null ? "" : (job.reasonForLeaving ?? ""),
      reasonDetail: job.reasonDetail ?? "",
      duties: job.duties ?? "",
    }));
}

/** Form jobs → the months the summary needs (incomplete rows give 0 months and are left out of it). */
export const summaryJobs = (jobs = []) =>
  jobs.map((job) => ({ startMonth: job.startMonth, endMonth: job.current ? null : job.endMonth || "" }));

export const gapKey = (gap) => `${gap.start}|${gap.end}`;

/**
 * The PUT body: the saved jobs as they are (decision 66: the API refuses a content change) with their reasons, and a
 * note for each current gap that has one.
 */
export function toPayload(jobs, gaps, notes) {
  return {
    jobs: jobs.map((job) => ({
      ...(job.employmentId ? { employmentId: job.employmentId } : {}),
      jobTitle: job.jobTitle.trim(),
      employer: job.employer.trim(),
      startMonth: job.startMonth,
      endMonth: job.current ? null : job.endMonth,
      reasonForLeaving: job.current ? REASON_FOR_LEAVING.STILL_EMPLOYED : job.reasonForLeaving,
      reasonDetail: job.reasonDetail.trim() || null,
      duties: job.duties.trim() || null,
    })),
    gapNotes: gaps
      .map((gap) => ({ gapStart: gap.start, gapEnd: gap.end, note: (notes[gapKey(gap)] ?? "").trim() }))
      .filter((note) => note.note),
    declarationAccepted: true,
  };
}
