import { EMPLOYMENT_LIMITS as L, LEAVING_REASONS, REASON_FOR_LEAVING, isYearMonth, manilaYearMonth } from "@vera/shared";
import { z } from "zod";

import { declarationAccepted } from "../consents/consents.schemas.js";

// Decision 45 (p4): the applicant's Employment history, saved as one list (owner, Dec 3, 2026).
// Mirrored in apps/web/src/features/employment/schemas.js.
// Reason rule (owner): a previous job (with an end month) needs one of the 7 leaving reasons; a current job (no end
// month) is always "Still employed here", and only a current job may have it.
// Decision 66 (Dec 12, 2026): job content (title, employer, months, duties) and adding / removing a job change only in
// the review step right after an upload (Setup confirm, resume replace: reviewJobsSchema). My Profile's save keeps the
// content as it is saved (the service refuses a change, 409), so there the title and employer may be empty (an older
// row read from a resume line without an employer); the review step also lets the employer be empty (owner D2(a)).

const text = (label, max) => z.string(`Enter the ${label}`).trim().min(1, `Enter the ${label}`).max(max, `Use at most ${max} characters`);
const savedText = (label, max) => z.string(`Enter the ${label}`).trim().max(max, `Use at most ${max} characters`);
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .nullish()
    .transform((value) => value || null);
const yearMonth = (message) => z.string(message).refine(isYearMonth, message);

export const LEAVING_REASON_REQUIRED = "Choose why you left this job";
export const MONTH_IN_FUTURE = "The month cannot be in the future";

/** The month rules every job follows: no month after this month (Manila), end on or after start. */
function checkMonths(job, ctx) {
  const thisMonth = manilaYearMonth();
  if (job.startMonth > thisMonth) ctx.addIssue({ code: "custom", path: ["startMonth"], message: MONTH_IN_FUTURE });
  if (job.endMonth && job.endMonth > thisMonth) ctx.addIssue({ code: "custom", path: ["endMonth"], message: MONTH_IN_FUTURE });
  if (job.endMonth && job.endMonth < job.startMonth) {
    ctx.addIssue({ code: "custom", path: ["endMonth"], message: "The end month must be on or after the start month" });
  }
}

// a current job is always "Still employed here" (whatever was sent)
const currentJobStillEmployed = (job) => (job.endMonth ? job : { ...job, reasonForLeaving: REASON_FOR_LEAVING.STILL_EMPLOYED });

const jobSchema = z
  .strictObject({
    employmentId: z.uuid().optional(), // a saved job; without it the job is new (refused since decision 66: 409)
    jobTitle: savedText("job title", L.jobTitle),
    employer: savedText("employer", L.employer),
    startMonth: yearMonth("Enter the start month"),
    endMonth: yearMonth("Enter the end month").nullable(), // null = I still work here
    reasonForLeaving: z.enum(Object.values(REASON_FOR_LEAVING), LEAVING_REASON_REQUIRED).nullish(),
    reasonDetail: optionalText(L.reasonDetail),
    duties: optionalText(L.duties),
  })
  .superRefine((job, ctx) => {
    checkMonths(job, ctx);
    if (job.endMonth && !LEAVING_REASONS.includes(job.reasonForLeaving)) {
      ctx.addIssue({ code: "custom", path: ["reasonForLeaving"], message: LEAVING_REASON_REQUIRED });
    }
  })
  .transform(currentJobStillEmployed);

/**
 * Decision 66: one job in the review step after an upload (Setup confirm, resume replace). The job title is required,
 * the employer may be empty (owner D2(a): the resume line may have none), the months follow the usual rules, and the
 * reason for leaving is optional here (added later on My Profile); a reason given for a previous job must be one of the 7.
 */
const reviewJobSchema = z
  .strictObject({
    jobTitle: text("job title", L.jobTitle),
    employer: savedText("employer", L.employer).default(""),
    startMonth: yearMonth("Enter the start month"),
    endMonth: yearMonth("Enter the end month").nullable(), // null = I still work here
    reasonForLeaving: z.enum(Object.values(REASON_FOR_LEAVING), LEAVING_REASON_REQUIRED).nullish().transform((value) => value ?? null),
    reasonDetail: optionalText(L.reasonDetail),
    duties: optionalText(L.duties),
  })
  .superRefine((job, ctx) => {
    checkMonths(job, ctx);
    if (job.endMonth && job.reasonForLeaving !== null && !LEAVING_REASONS.includes(job.reasonForLeaving)) {
      ctx.addIssue({ code: "custom", path: ["reasonForLeaving"], message: LEAVING_REASON_REQUIRED });
    }
  })
  .transform(currentJobStillEmployed);

// Decision 66: the jobs as reviewed after an upload (POST /profile/confirm, POST /resume/replace), in the order shown.
export const reviewJobsSchema = z.array(reviewJobSchema).max(L.jobs, `List at most ${L.jobs} jobs`);

const gapNoteSchema = z.strictObject({
  gapStart: yearMonth("Invalid gap"),
  gapEnd: yearMonth("Invalid gap"),
  note: z.string().trim().max(L.gapNote, `Use at most ${L.gapNote} characters`).default(""),
});

// PUT /api/applicant/employment (decision 66: the saved jobs with their reasons, and the gap notes)
export const employmentBodySchema = z.strictObject({
  jobs: z.array(jobSchema).max(L.jobs, `List at most ${L.jobs} jobs`),
  gapNotes: z
    .array(gapNoteSchema)
    .max(L.jobs, `At most ${L.jobs} notes`)
    .default([])
    .transform((notes) => notes.filter((note) => note.note)), // an empty note is no note
  declarationAccepted,
});
