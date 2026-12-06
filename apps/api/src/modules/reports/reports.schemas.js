// Decision 57: the report query (the builder's filters). Only whitelisted keys pass (rule 9: no free SQL); anything
// else → 400 VALIDATION_ERROR. Dates are Philippine calendar days (YYYY-MM-DD).
import { REPORT_COLUMN, REPORT_DEFAULTS, REPORT_GROUP, REPORT_NONE, REPORT_TYPE } from "@vera/shared";
import { z } from "zod";

// A real calendar date (2026-13-45 → 400 here, never a 500 from the ::date cast).
const day = z.iso.date("Use a date (YYYY-MM-DD).");

/** A uuid, or "none" (the empty group). */
const idOrNone = (message) => z.string().refine((v) => v === REPORT_NONE || z.uuid().safeParse(v).success, message);

/** "endorsed,hired" → ["endorsed", "hired"]: known columns only, duplicates dropped; "" → none ticked. */
const columns = z
  .string()
  .default(REPORT_DEFAULTS.columns.join(","))
  .transform((text) => (text.trim() === "" ? [] : [...new Set(text.split(",").map((c) => c.trim()))]))
  .pipe(z.array(z.enum(Object.values(REPORT_COLUMN), "Unknown column")));

export const reportQuery = z
  .object({
    type: z.enum(Object.values(REPORT_TYPE), "Unknown report type").default(REPORT_DEFAULTS.type),
    from: day,
    to: day,
    companyId: z.uuid("Unknown client").optional(),
    jobRoleId: idOrNone("Unknown job role").optional(),
    cityCode: z
      .string()
      .refine((v) => v === REPORT_NONE || /^\d{10}$/.test(v), "Unknown city or municipality")
      .optional(),
    groupBy: z.enum(Object.values(REPORT_GROUP), "Unknown group").default(REPORT_DEFAULTS.groupBy),
    columns,
  })
  .refine((f) => f.from <= f.to, { path: ["to"], message: "The end date is before the start date." });
