import { z } from "zod";

// FR-AUTH-02: at least 8 characters, at least 1 letter and 1 number.
export const PASSWORD_RULE = "At least 8 characters with a letter and a number";

// Decision 42, step 1 "Your details" (mockup p1). The mobile number is required (owner, Dec 2, 2026) with the profile's
// contact-number format; Setup pre-fills it into the profile.
export const detailsSchema = z
  .object({
    firstName: z.string().trim().min(1, "Enter your first name").max(100),
    lastName: z.string().trim().min(1, "Enter your last name").max(100),
    email: z.string().trim().min(1, "Enter your email address").email("Enter a valid email address"),
    mobile: z
      .string()
      .trim()
      .min(1, "Enter your mobile number")
      .refine((value) => value === "" || /^[0-9+()\-\s]{7,20}$/.test(value), "Enter a valid mobile number"),
    password: z
      .string()
      .min(8, PASSWORD_RULE)
      .regex(/[A-Za-z]/, PASSWORD_RULE)
      .regex(/\d/, PASSWORD_RULE),
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

// Decision 42, step 2 "Privacy notice and consent": both agreements required, the talent pool optional (A8).
export const consentSchema = z.object({
  privacy: z.literal(true, "Agree to the Data Privacy Notice to continue"),
  terms: z.literal(true, "Agree to the Terms and Conditions to continue"),
  talentPool: z.boolean(),
});

// Login only checks that both fields are filled in; the password rules (FR-AUTH-02) apply at sign-up.
export const loginSchema = z.object({
  email: z.string().trim().min(1, "Enter your email address").email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
  remember: z.boolean(),
});
