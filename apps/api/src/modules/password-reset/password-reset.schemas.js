import { PASSWORD_HINT, PASSWORD_PATTERN } from "@vera/shared";
import { z } from "zod";

// Items 93 + 94: Forgot password. The email rule and messages of the login form; lower-cased like every email VERA
// sends to Supabase (the account lookups compare lower(email) anyway).
const email = z.string().trim().toLowerCase().min(1, "Enter your email address").max(254).email("Enter a valid email address");

export const requestCodeSchema = z.strictObject({ email });

export const verifyCodeSchema = z.strictObject({
  email,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
});

// The sign-up rule (FR-AUTH-02: the web's signUpSchema, PASSWORD_PATTERN with its message) and the 72-character limit
// Supabase applies to every password, at sign-up too.
export const savePasswordSchema = z
  .strictObject({
    ticket: z.string().min(1).max(100),
    password: z.string().regex(PASSWORD_PATTERN, PASSWORD_HINT).max(72, "Use at most 72 characters"),
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((body) => body.password === body.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" });
