/**
 * Decision 42: what the applicant typed at sign-up (Supabase user_metadata first_name, last_name, mobile) wins over what
 * the resume reader extracted; empty sign-up values leave the extraction as it is. Used by Setup.
 */
export function withSignUpDetails(profile, metadata = {}) {
  const typed = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
  return {
    ...profile,
    firstName: typed(metadata?.first_name) ?? profile.firstName,
    lastName: typed(metadata?.last_name) ?? profile.lastName,
    contactNumber: typed(metadata?.mobile) ?? profile.contactNumber,
  };
}
