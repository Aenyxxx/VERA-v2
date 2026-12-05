import { MAX_ITEMS_PER_SECTION, SECTION_CODES } from "@vera/shared";
import { z } from "zod";

export const idParams = z.object({ id: z.uuid("Application not found") });

// Only the ratings and the profile version are accepted; any score in the body is ignored (the server recomputes,
// domain/scoring.js). Decision 54: the number of items follows the active Competency Profile (each section 1–20
// items); evaluations.service.js checks the exact set and the version (409 when the profile changed meanwhile).
export const evaluationSchema = z.object({
  ratings: z
    .array(
      z.object({
        competencyId: z.uuid("Unknown Competency Profile item"),
        rating: z.number().int("Choose a rating from 1 to 5").min(1, "Choose a rating from 1 to 5").max(5, "Choose a rating from 1 to 5"),
      }),
    )
    .min(SECTION_CODES.length, "Rate every Competency Profile item")
    .max(SECTION_CODES.length * MAX_ITEMS_PER_SECTION, "Rate every Competency Profile item once")
    .refine((list) => new Set(list.map((r) => r.competencyId)).size === list.length, "Each item can be rated once"),
  profileVersion: z.string().regex(/^[0-9a-f]{64}$/, "The competency profile changed. Reload the form."),
});

export const noBody = z.object({}).optional().default({});
