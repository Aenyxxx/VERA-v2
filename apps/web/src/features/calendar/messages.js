// Decision 53: what the Google Calendar tab says after Google's redirect (?calendar=error&reason=<code>).
export const CONNECT_ERRORS = {
  state_expired: "The connection timed out. Start the connection again.",
  access_denied: "Google access was not allowed. Start the connection again and allow VERA to manage calendar events.",
  not_admin: "Only an active admin can connect Google Calendar.",
  no_refresh_token:
    "Google did not give VERA lasting access. Remove VERA from the Google account's third-party access, then connect again.",
  calendar_permission_missing: "Keep the box that lets VERA see and edit your calendar events ticked, then connect again.",
  email_missing: "Google did not share a verified email address for this account. Start the connection again.",
  too_many_attempts: "Too many attempts. Wait a minute, then start the connection again.",
};
export const CONNECT_ERROR_DEFAULT = "Google did not finish the connection. Start the connection again.";

export const connectErrorMessage = (reason) => CONNECT_ERRORS[reason] ?? CONNECT_ERROR_DEFAULT;

/** The browser leaves VERA for Google's consent page (a function, so tests can replace it). */
export function goToGoogle(url) {
  window.location.assign(url);
}
