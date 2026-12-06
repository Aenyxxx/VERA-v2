import { CLIENT_COMMENT_LIMITS } from "@vera/shared";
import { z } from "zod";

// Decision 59: the client's comment, checked like the API (client-vacancies.schemas.js): lengths in code points (an
// emoji is one character, like SQL char_length), after trimming.
const characters = (text) => [...text].length;
const TOO_LONG = `Keep the comment under ${CLIENT_COMMENT_LIMITS.max} characters.`;

/** Request changes: required, 5–1000 characters. */
export const requestChangesComment = z
  .string()
  .trim()
  .refine((text) => characters(text) >= CLIENT_COMMENT_LIMITS.min, `Write at least ${CLIENT_COMMENT_LIMITS.min} characters.`)
  .refine((text) => characters(text) <= CLIENT_COMMENT_LIMITS.max, TOO_LONG);

/** Approve: optional, at most 1000 characters (blank = no comment). */
export const approveComment = z
  .string()
  .trim()
  .refine((text) => characters(text) <= CLIENT_COMMENT_LIMITS.max, TOO_LONG);
