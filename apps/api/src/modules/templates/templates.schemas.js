// Decision 51 (p14): vacancy templates, a job role's reusable posting. A template NEVER holds a company, slots or a
// status: those keys are not in the schema, so zod drops them before the service sees the body. Decision 52: an optional
// reapply rule (null = a vacancy from this template uses its client's rule).
import { EDUCATION_LEVELS } from "@vera/shared";
import { z } from "zod";

import { reapplyRuleSchema } from "../reapply-rules/reapply-rules.schemas.js";
import { cleanName } from "../skills/skills.schemas.js";
import { fullSectionWeightsSchema, optionalNumber, optionalText, skillIdsSchema } from "../vacancies/vacancies.schemas.js";

export const templateBodySchema = z.object({
  jobRoleId: z.uuid("Choose a job role"),
  name: z
    .string("Enter the template name")
    .transform(cleanName)
    .pipe(z.string().min(1, "Enter the template name").max(100, "At most 100 characters")),
  jobDescription: optionalText(5000),
  keyResponsibilities: optionalText(5000),
  experienceRequirement: optionalText(3000),
  minEducationLevel: optionalNumber(z.enum(EDUCATION_LEVELS)),
  sectionWeights: fullSectionWeightsSchema,
  skillIds: skillIdsSchema,
  reapply: reapplyRuleSchema.nullable().default(null), // decision 52
});

export const templateStatusSchema = z.strictObject({ isActive: z.boolean("Choose active or inactive") });
export const templateParams = z.object({ id: z.uuid("Template not found") });
export const listTemplatesQuery = z.object({
  search: z.string().trim().max(100).optional().default(""),
  jobRoleId: z.uuid().optional(),
  status: z.enum(["active", "inactive", "all"]).default("all"),
});
