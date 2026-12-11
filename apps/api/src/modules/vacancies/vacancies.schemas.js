import { EDUCATION_LEVELS, EMPLOYMENT_TYPES, GENDER_REQUIREMENT, MAX_VACANCY_SKILLS, SECTION_CODES, VACANCY_STATUS } from "@vera/shared";
import { z } from "zod";

import { reapplyRuleSchema } from "../reapply-rules/reapply-rules.schemas.js";

const text = (label, max) => z.string().trim().min(1, `Enter the ${label}`).max(max);
export const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);
export const optionalNumber = (schema) => schema.nullish().transform((value) => value ?? null);

/** Weights as numeric(5,2): add in cents so 33.33 + 33.33 + 33.34 is exactly 100. */
export const weightTotal = (weights) => weights.reduce((sum, w) => sum + Math.round(w.weight * 100), 0) / 100;

// Interview rubric weights (FR-VAC-01, S9b): one weight per Competency Profile SECTION (A, B, C), in percent.
// A section may be 0%. Total 0 (none set yet, draft only) or 100 — the DB trigger enforces the same rule at commit.
// HR always rates every active item; the weights only decide how much each section counts (WSM-01).
const weightsSchema = ({ allowNone }) =>
  z
    .array(
      z.object({
        sectionCode: z.enum(SECTION_CODES, "Unknown section"),
        weight: z.number().min(0, "Weight must be 0 or more").max(100, "Weight must be 100 or less"),
      }),
      "Set the section weights",
    )
    .superRefine((list, ctx) => {
      if (new Set(list.map((w) => w.sectionCode)).size !== list.length) {
        ctx.addIssue({ code: "custom", message: "Each section can be weighted once" });
      }
      const total = weightTotal(list);
      if (total !== 100 && !(allowNone && total === 0)) {
        ctx.addIssue({ code: "custom", message: `Weights must total 100%; now ${total}%` });
      }
    });

export const sectionWeightsSchema = weightsSchema({ allowNone: true }).default([]);
/** Decision 51: a vacancy template's weights always total 100 (a template is a finished posting). */
export const fullSectionWeightsSchema = weightsSchema({ allowNone: false });

// Decision 47: the deployment cities (PSGC city / municipality codes, decision 46); empty = anywhere. RANK-01 checks
// the applicant's city against them. The service writes the names from the PSGC data.
// Decision 52: the vacancy's reapply rule. { overridden: false } (the default) = copy the client's rule (or the default
// rule) when saved; { overridden: true, ...rule } = HR's own rule for this vacancy. Locked after publishing.
export const vacancyReapplySchema = z
  .discriminatedUnion("overridden", [
    z.object({ overridden: z.literal(false) }),
    reapplyRuleSchema.extend({ overridden: z.literal(true) }),
  ])
  .default({ overridden: false });

export const MAX_VACANCY_CITIES = 50;
export const cityCodesSchema = z
  .array(z.string().regex(/^[0-9]{10}$/, "Choose cities from the list"))
  .max(MAX_VACANCY_CITIES, `At most ${MAX_VACANCY_CITIES} cities`)
  .refine((codes) => new Set(codes).size === codes.length, "Each city can be chosen once")
  .default([]);

// Decision 50 Part A: the required skills are picked from the skills bank, in order (also a template's, decision 51).
export const skillIdsSchema = z
  .array(z.uuid("Choose a skill from the bank"), "Choose at least one skill")
  .min(1, "Choose at least one skill")
  .max(MAX_VACANCY_SKILLS, `At most ${MAX_VACANCY_SKILLS} skills`)
  .refine((ids) => new Set(ids).size === ids.length, "Each skill can be chosen once");

// Decision 67: no deploymentLocation key. The service writes job_vacancy.deployment_location from the deployment cities
// (deploymentLocationLine); a draft body that still sends it has it stripped by zod, a published edit gets 422 (locked,
// like the cities). The employment type is one of EMPLOYMENT_TYPES (required; no DB check, owner: no migrations).
const postingFields = {
  jobTitle: text("job title", 150),
  jobDescription: text("job description", 5000),
  keyResponsibilities: text("key responsibilities", 5000),
  employmentType: z.enum(EMPLOYMENT_TYPES, "Choose an employment type"),
};

// Full vacancy form, used while the vacancy is a draft (FR-VAC-01, BR-01..03).
// Mirrored in apps/web/src/features/vacancies/schemas.js.
export const vacancySchema = z
  .object({
    companyId: z.uuid("Select a company"),
    // Decision 51: every new or edited draft vacancy has a job role (null only on vacancies made before 51).
    jobRoleId: z.uuid("Choose a job role"),
    // Decision 51: the template the form started from (create only; its usage_count goes up by 1).
    createdFromTemplateId: z.uuid("Unknown template").nullish().transform((value) => value ?? null),
    ...postingFields,
    // Decision 50 Part A: the service writes job_vacancy.required_skills from the skills' names (one per line), so
    // the matching input is unchanged.
    skillIds: skillIdsSchema,
    // No minimum years (decision 11): an unknown minYearsExperience key from an old client is stripped by zod.
    experienceRequirement: optionalText(3000),
    cityCodes: cityCodesSchema, // decision 47
    reapply: vacancyReapplySchema, // decision 52
    minAge: optionalNumber(z.number().int().min(15, "Minimum age is 15").max(100)),
    maxAge: optionalNumber(z.number().int().min(15, "Maximum age is at least 15").max(100)),
    genderRequirement: z.enum(Object.values(GENDER_REQUIREMENT)).default(GENDER_REQUIREMENT.ANY),
    minEducationLevel: optionalNumber(z.enum(EDUCATION_LEVELS)),
    minHeightCm: optionalNumber(z.number().min(100, "Height must be 100–250 cm").max(250, "Height must be 100–250 cm")),
    slotsNeeded: z.number().int().min(1, "At least 1 slot").max(999),
    applicationCap: z.number().int().min(1),
    endorsementCount: z.number().int().min(1),
    matchingThreshold: z.number().min(0, "Use 0–100").max(100, "Use 0–100"),
    passingScore: z.number().min(0, "Use 0–100").max(100, "Use 0–100"),
    sectionWeights: sectionWeightsSchema,
  })
  .superRefine((v, ctx) => {
    if (v.minAge !== null && v.maxAge !== null && v.maxAge < v.minAge) {
      ctx.addIssue({ code: "custom", path: ["maxAge"], message: "Maximum age must be at least the minimum age" });
    }
    if (v.applicationCap < v.slotsNeeded * 4) {
      ctx.addIssue({
        code: "custom",
        path: ["applicationCap"],
        message: `Application cap must be at least ${v.slotsNeeded * 4} (slots × 4)`, // BR-02
      });
    }
    if (v.endorsementCount < v.slotsNeeded) {
      ctx.addIssue({
        code: "custom",
        path: ["endorsementCount"],
        message: `Endorsement count must be at least ${v.slotsNeeded} (the number of slots)`, // BR-03
      });
    }
  });

/** After publishing only the posting text and a higher cap may change (PRD FR-VAC-03; decision 67: not the location). */
export const PUBLISHED_EDITABLE_FIELDS = Object.freeze([...Object.keys(postingFields), "applicationCap"]);

export const publishedVacancySchema = z.object({
  ...postingFields,
  applicationCap: z.number().int().min(1),
});

export const reopenSchema = z.object({
  applicationCap: z.number().int().min(1).optional(),
});

export const listVacanciesQuery = z.object({
  search: z.string().trim().max(100).optional().default(""),
  status: z.enum(Object.values(VACANCY_STATUS)).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const vacancyIdParams = z.object({ id: z.uuid("Unknown vacancy") });

// Decision 51 (p14): earlier vacancies to start a new one from.
export const pastPostingsQuery = z.object({ search: z.string().trim().max(100).optional().default("") });
