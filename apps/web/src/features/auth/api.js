// Items 93 + 94: the Forgot password calls. They go to the API, never to Supabase from the browser, so the browser is
// never signed in by a reset; the API checks the account at every step.
import { api } from "@/lib/apiClient";

const BASE = "/auth/password-reset";

/** Sends the 6-digit code to the email → { sent: true }. */
export const requestResetCode = (email) => api.post(`${BASE}/request`, { email });

/** Checks the code → { ticket } (kept in the page's state only). */
export const verifyResetCode = (email, code) => api.post(`${BASE}/verify`, { email, code });

/** Saves the new password → { passwordChanged: true }; every session of the account ends. */
export const saveNewPassword = (ticket, password, confirmPassword) => api.post(`${BASE}/save`, { ticket, password, confirmPassword });
