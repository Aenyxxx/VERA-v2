// Decision 51: the vacancy template form (Settings → Job roles and skills). Mirrors
// apps/api/src/modules/templates/templates.schemas.js. A template never has a company, slots or a status.
import { EDUCATION_LEVELS, MAX_VACANCY_SKILLS, REAPPLY_WAIT_MAX, SECTION_CODES } from "@vera/shared";
import { z } from "zod";

import { toPayload, weightTotal } from "@/features/vacancies/schemas";

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .transform((value) => value || null);

export const templateFormSchema = z
  .object({
    jobRoleId: z.string().min(1, "Choose a job role"),
    name: z.string().trim().min(1, "Enter the template name").max(100, "At most 100 characters"),
    jobDescription: optionalText(5000),
    keyResponsibilities: optionalText(5000),
    experienceRequirement: optionalText(3000),
    minEducationLevel: z
      .string()
      .refine((value) => value === "" || EDUCATION_LEVELS.includes(value))
      .transform((value) => value || null),
    skillIds: z
      .array(z.string())
      .min(1, "Choose at least one skill")
      .max(MAX_VACANCY_SKILLS, `At most ${MAX_VACANCY_SKILLS} skills`)
      .refine((ids) => new Set(ids).size === ids.length, "Each skill can be chosen once"), // item 77, as the API
    weights: z.record(z.string(), z.string()),
    // decision 52: null = a vacancy from this template uses its client's rule
    reapply: z
      .object({ waitValue: z.any() })
      .loose()
      .nullable()
      .superRefine((r, ctx) => {
        if (r && !(Number.isInteger(r.waitValue) && r.waitValue >= 1 && r.waitValue <= REAPPLY_WAIT_MAX)) {
          ctx.addIssue({ code: "custom", path: ["waitValue"], message: `Use a whole number from 1 to ${REAPPLY_WAIT_MAX}` });
        }
      }),
  })
  .superRefine((v, ctx) => {
    for (const [code, value] of Object.entries(v.weights)) {
      const n = Number(value);
      if (value !== "" && (Number.isNaN(n) || n < 0 || n > 100)) {
        ctx.addIssue({ code: "custom", path: ["weights", code], message: "Use 0 to 100" });
      }
    }
    const total = weightTotal(v.weights);
    if (total !== 100) ctx.addIssue({ code: "custom", path: ["weights"], message: `Weights must total 100%; now ${total}%` });
  });

const str = (value) => (value === null || value === undefined ? "" : String(value));

/** A stored template (or nothing, for Add template) → form values. */
export function templateValues(template) {
  return {
    jobRoleId: str(template?.jobRoleId),
    name: str(template?.name),
    jobDescription: str(template?.jobDescription),
    keyResponsibilities: str(template?.keyResponsibilities),
    experienceRequirement: str(template?.experienceRequirement),
    minEducationLevel: str(template?.minEducationLevel),
    skillIds: (template?.skills ?? []).map((s) => s.skillId),
    reapply: template?.reapply ?? null, // decision 52
    weights: Object.fromEntries(
      SECTION_CODES.map((code) => [code, str(template?.sectionWeights.find((w) => w.sectionCode === code)?.weight)]),
    ),
  };
}

/** Parsed form values → the API body (all three sections sent; an empty one is 0%). */
export function toTemplatePayload({ weights, ...values }) {
  return { ...values, sectionWeights: toPayload({ weights }).sectionWeights };
}
