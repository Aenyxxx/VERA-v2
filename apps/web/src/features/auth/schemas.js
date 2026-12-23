import { z } from "zod";

// FR-AUTH-02: at least 8 characters, at least 1 letter and 1 number.
export const PASSWORD_RULE = "At least 8 characters with a letter and a number";

const email = z.string().trim().min(1, "Enter your email address").email("Enter a valid email address");

// The sign-up password rule; items 93 + 94: the Forgot password page uses exactly the same one.
const newPassword = z
  .string()
  .min(8, PASSWORD_RULE)
  .regex(/[A-Za-z]/, PASSWORD_RULE)
  .regex(/\d/, PASSWORD_RULE);
const confirmPassword = z.string().min(1, "Confirm your password");
const passwordsMatch = [
  (values) => values.password === values.confirmPassword,
  { path: ["confirmPassword"], message: "Passwords do not match" },
];

// Decision 42, the sign-up form (owner change 2, Dec 2, 2026: email and password only, as in v1). Names and the
// contact number are typed in Setup.
export const signUpSchema = z.object({ email, password: newPassword, confirmPassword }).refine(...passwordsMatch);

// Login only checks that both fields are filled in; the password rules (FR-AUTH-02) apply at sign-up.
export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password"),
  remember: z.boolean(),
});

// Items 93 + 94: Forgot password. The email as on the login form; the new password as at sign-up.
export const resetEmailSchema = z.object({ email });
export const resetPasswordSchema = z.object({ password: newPassword, confirmPassword }).refine(...passwordsMatch);
