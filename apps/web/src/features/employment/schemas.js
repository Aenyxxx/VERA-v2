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

export const LEAVING_REASON_REQUIRED = "Choose why you left this job";
export const MONTH_IN_FUTURE = "The month cannot be in the future";

const text = (label, max) => z.string().trim().min(1, `Enter the ${label}`).max(max, `Use at most ${max} characters`);

const jobSchema = z
  .object({
    employmentId: z.string().optional(),
    source: z.string().optional(),
    jobTitle: text("job title", L.jobTitle),
    employer: text("employer", L.employer),
    startMonth: z.string().refine(isYearMonth, "Enter the start month"),
    current: z.boolean(),
    endMonth: z.string(),
    reasonForLeaving: z.string(),
    reasonDetail: z.string().trim().max(L.reasonDetail, `Use at most ${L.reasonDetail} characters`),
    duties: z.string().trim().max(L.duties, `Use at most ${L.duties} characters`),
  })
  .superRefine((job, ctx) => {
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
    if (!LEAVING_REASONS.includes(job.reasonForLeaving)) {
      ctx.addIssue({ code: "custom", path: ["reasonForLeaving"], message: LEAVING_REASON_REQUIRED });
    }
  });

export const employmentSchema = z.object({
  jobs: z.array(jobSchema).max(L.jobs, `List at most ${L.jobs} jobs`),
});

/** An empty job (Add a job). */
export const emptyJob = () => ({
  jobTitle: "",
  employer: "",
  startMonth: "",
  current: false,
  endMonth: "",
  reasonForLeaving: "",
  reasonDetail: "",
  duties: "",
  source: "applicant",
});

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

/** The PUT body: the jobs in the order shown, and a note for each current gap that has one. */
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
