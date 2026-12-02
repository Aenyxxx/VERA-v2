// Sign-up wizard texts and the Supabase payload (decisions 41 and 42, mockup p1).
import { PRIVACY_NOTICE, TERMS } from "@vera/shared";

export const SIGN_UP_STEPS = ["Your details", "Privacy notice and consent", "Verify your email"];
export const PRIVACY_CONSENT =
  "I have read and understood the Data Privacy Notice and I consent to Confiable Manpower Solutions Inc. collecting, storing and processing my personal information for recruitment.";
export const TERMS_CONSENT = "I agree to the Terms and Conditions of using VERA.";
export const TALENT_POOL_CONSENT = "Keep my profile in the talent pool for future job openings.";

/**
 * The Supabase sign-up payload: no redirect link (decision 41: a 6-digit code instead), the typed details, and the
 * consent evidence the database trigger copies into consent_record when the email is confirmed (decision 42).
 * full_name fills user_account.full_name (the trigger reads it); first / last name and mobile pre-fill Setup.
 */
export function signUpPayload(details, consent) {
  const firstName = details.firstName.trim();
  const lastName = details.lastName.trim();
  return {
    email: details.email,
    password: details.password,
    options: {
      data: {
        full_name: `${firstName} ${lastName}`.trim(),
        first_name: firstName,
        last_name: lastName,
        mobile: details.mobile,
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
