// Sign-up consent texts and the Supabase payload (decisions 41 and 42, mockup p1; one form + consent pop-up, owner Dec 2).
import { PRIVACY_NOTICE, TERMS } from "@vera/shared";

export const PRIVACY_CONSENT =
  "I have read and understood the Data Privacy Notice and I consent to Confiable Manpower Solutions Inc. collecting, storing and processing my personal information for recruitment.";
export const TERMS_CONSENT = "I agree to the Terms and Conditions of using VERA.";
export const TALENT_POOL_CONSENT = "Keep my profile in the talent pool for future job openings.";

/**
 * The Supabase sign-up payload: email and password, no redirect link (decision 41: a 6-digit code instead), and only
 * the consent evidence the database trigger copies into consent_record when the email is confirmed (decision 42).
 * Owner change 2 (Dec 2, 2026): no names or mobile at sign-up, so user_account.full_name stays null (as in v1); the
 * applicant types the names and contact number in Setup.
 */
export function signUpPayload(details, consent) {
  return {
    email: details.email,
    password: details.password,
    options: {
      data: {
        consent: {
          privacy_accepted: consent.privacy === true,
          terms_accepted: consent.terms === true,
          privacy_version: PRIVACY_NOTICE.version,
          privacy_hash: PRIVACY_NOTICE.hash,
          terms_version: TERMS.version,
          terms_hash: TERMS.hash,
          talent_pool_opt_in: consent.talentPool === true,
          user_agent: typeof navigator === "undefined" ? null : navigator.userAgent.slice(0, 500),
        },
      },
    },
  };
}
