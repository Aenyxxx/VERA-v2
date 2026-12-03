import { EDUCATION_LEVELS } from "@vera/shared";
import { z } from "zod";

import { declarationAccepted } from "../consents/consents.schemas.js";

// Decision 44: the applicant's confirmed skills (the chips). Each chip must survive svc MAT-01 as one phrase: at least
// 3 characters and no "," or ";" (MAT-01 splits there). Duplicates (ignoring case) are dropped, as MAT-01 does.
// Mirrored in apps/web/src/features/extracted/schemas.js.
export const SKILLS_MAX = 50;
export const SKILL_ONE_AT_A_TIME = "Add one skill at a time (no commas or semicolons).";

const skill = z
  .string()
  .trim()
  .min(3, "A skill needs at least 3 characters.")
  .max(100, "Use at most 100 characters.")
  .refine((value) => !/[,;]/.test(value), SKILL_ONE_AT_A_TIME);

export const skillsSchema = z
  .array(skill)
  .max(SKILLS_MAX, `List at most ${SKILLS_MAX} skills.`)
  .transform((skills) => skills.filter((s, i) => skills.findIndex((t) => t.toLowerCase() === s.toLowerCase()) === i));

// PUT /api/applicant/extracted (Review extracted details)
export const extractedBodySchema = z.strictObject({
  skills: skillsSchema,
  educationLevel: z.enum(EDUCATION_LEVELS, "Select your highest education level"),
  contactNumber: z
    .string("Enter your contact number")
    .trim()
    .min(1, "Enter your contact number")
    .pipe(z.string().regex(/^[0-9+()\-\s]{7,20}$/, "Enter a valid contact number")),
  declarationAccepted,
});

// POST /api/applicant/skills/lookup (decision 50 Part B): which chips the skills bank knows, for their labels.
export const skillLookupSchema = z.strictObject({
  skills: z.array(z.string().trim().min(1).max(100)).max(SKILLS_MAX, `List at most ${SKILLS_MAX} skills.`),
});
