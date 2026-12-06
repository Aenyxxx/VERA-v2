import { CLIENT_APPROVAL_STATUS as CA, CLIENT_COMMENT_LIMITS } from "@vera/shared";
import { z } from "zod";

export const clientVacancyIdParams = z.object({ id: z.uuid("Vacancy not found.") });

// The three tabs of the page (default Needs approval). not_sent is never a tab.
export const clientVacanciesQuery = z.object({
  tab: z.enum([CA.PENDING, CA.APPROVED, CA.CHANGES_REQUESTED]).default(CA.PENDING),
});

// Lengths count code points, like SQL char_length (the vacancy_approval_event CHECK): an emoji is one character.
const characters = (text) => [...text].length;
const TOO_LONG = `Keep the comment under ${CLIENT_COMMENT_LIMITS.max} characters.`;

// Approve: the comment is optional; blank after trimming = none (stored as null).
export const approveSchema = z
  .strictObject({
    comment: z
      .string()
      .trim()
      .refine((text) => characters(text) <= CLIENT_COMMENT_LIMITS.max, TOO_LONG)
      .optional()
      .transform((value) => value || null),
  })
  .optional()
  .default({ comment: null });

// Request changes: the comment is required, 5–1000 characters after trimming.
export const requestChangesSchema = z.strictObject({
  comment: z
    .string({ error: "Tell the agency what to change." })
    .trim()
    .refine((text) => characters(text) >= CLIENT_COMMENT_LIMITS.min, `Write at least ${CLIENT_COMMENT_LIMITS.min} characters.`)
    .refine((text) => characters(text) <= CLIENT_COMMENT_LIMITS.max, TOO_LONG),
});
