import { EMPLOYMENT_TYPES } from "@vera/shared";
import { z } from "zod";

const PSGC_CODE = /^[0-9]{10}$/;

// Decision 47 (p5): filters of the applicant job list. Location filters also match vacancies open to any location.
// Decision 63: the employment type is one of the fixed list, matched exactly ("" = no filter).
export const listJobsQuery = z.object({
  search: z.string().trim().max(100).optional().default(""),
  provinceCode: z.string().regex(PSGC_CODE, "Unknown province").optional(),
  // comma-separated PSGC city / municipality codes
  cityCodes: z
    .string()
    .optional()
    .transform((text) => (text ? text.split(",").map((code) => code.trim()).filter(Boolean) : []))
    .pipe(z.array(z.string().regex(PSGC_CODE, "Unknown city or municipality")).max(50)),
  jobRoleId: z.uuid("Unknown job role").optional(),
  employmentType: z.enum(["", ...EMPLOYMENT_TYPES], "Unknown employment type").default(""),
  sort: z.enum(["newest", "title"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const jobIdParams = z.object({ id: z.uuid("This job is no longer open.") });
