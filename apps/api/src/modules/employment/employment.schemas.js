import { EMPLOYMENT_LIMITS as L, LEAVING_REASONS, REASON_FOR_LEAVING, isYearMonth, manilaYearMonth } from "@vera/shared";
import { z } from "zod";

import { declarationAccepted } from "../consents/consents.schemas.js";

// Decision 45 (p4): the applicant's Employment history, saved as one list (owner, Dec 3, 2026).
// Mirrored in apps/web/src/features/employment/schemas.js.
// Reason rule (owner): a previous job (with an end month) needs one of the 7 leaving reasons; a current job (no end
// month) is always "Still employed here", and only a current job may have it.

const text = (label, max) => z.string(`Enter the ${label}`).trim().min(1, `Enter the ${label}`).max(max, `Use at most ${max} characters`);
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

const jobSchema = z
  .strictObject({
    employmentId: z.uuid().optional(), // a saved job; without it the job is new
    jobTitle: text("job title", L.jobTitle),
    employer: text("employer", L.employer),
    startMonth: yearMonth("Enter the start month"),
    endMonth: yearMonth("Enter the end month").nullable(), // null = I still work here
    reasonForLeaving: z.enum(Object.values(REASON_FOR_LEAVING), LEAVING_REASON_REQUIRED).nullish(),
    reasonDetail: optionalText(L.reasonDetail),
    duties: optionalText(L.duties),
  })
  .superRefine((job, ctx) => {
    const thisMonth = manilaYearMonth();
    if (job.startMonth > thisMonth) ctx.addIssue({ code: "custom", path: ["startMonth"], message: MONTH_IN_FUTURE });
    if (job.endMonth && job.endMonth > thisMonth) ctx.addIssue({ code: "custom", path: ["endMonth"], message: MONTH_IN_FUTURE });
    if (job.endMonth && job.endMonth < job.startMonth) {
      ctx.addIssue({ code: "custom", path: ["endMonth"], message: "The end month must be on or after the start month" });
    }
    if (job.endMonth && !LEAVING_REASONS.includes(job.reasonForLeaving)) {
      ctx.addIssue({ code: "custom", path: ["reasonForLeaving"], message: LEAVING_REASON_REQUIRED });
    }
  })
  // a current job is always "Still employed here" (whatever was sent)
  .transform((job) => (job.endMonth ? job : { ...job, reasonForLeaving: REASON_FOR_LEAVING.STILL_EMPLOYED }));

const gapNoteSchema = z.strictObject({
  gapStart: yearMonth("Invalid gap"),
  gapEnd: yearMonth("Invalid gap"),
  note: z.string().trim().max(L.gapNote, `Use at most ${L.gapNote} characters`).default(""),
});

// PUT /api/applicant/employment
export const employmentBodySchema = z.strictObject({
  jobs: z.array(jobSchema).max(L.jobs, `List at most ${L.jobs} jobs`),
  gapNotes: z
    .array(gapNoteSchema)
    .max(L.jobs, `At most ${L.jobs} notes`)
    .default([])
    .transform((notes) => notes.filter((note) => note.note)), // an empty note is no note
  declarationAccepted,
});
