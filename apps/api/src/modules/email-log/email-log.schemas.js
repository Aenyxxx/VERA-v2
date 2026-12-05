// Decision 55 remainder: the email log filters (dates are Philippine calendar days, YYYY-MM-DD).
import { EMAIL_DELIVERY } from "@vera/shared";
import { z } from "zod";

export const LOG_PAGE_MAX = 50;

// A real calendar date (2026-13-45 → 400 here, never a 500 from the ::date cast).
const day = z.iso.date("Use a date (YYYY-MM-DD).").optional();
const fromBeforeTo = [(f) => !f.from || !f.to || f.from <= f.to, { path: ["to"], message: "The end date is before the start date." }];

const filters = z.object({
  status: z.enum(Object.values(EMAIL_DELIVERY), "Unknown delivery status").optional(),
  from: day,
  to: day,
  vacancyId: z.uuid("Unknown vacancy").optional(),
  applicationId: z.uuid("Unknown application").optional(),
  q: z.string().trim().max(100).optional().default(""),
});

/** The CSV export: the filters only. */
export const logFilters = filters.refine(...fromBeforeTo);

/** The list: the filters + server paging (pageSize above the cap is clamped, not refused, like Applicant Management). */
export const logQuery = filters
  .extend({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .default(20)
      .transform((n) => Math.min(n, LOG_PAGE_MAX)),
  })
  .refine(...fromBeforeTo);
