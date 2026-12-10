// A database error for the logs (rule 9): its code and a short message only, never detail / where / query text /
// params (pg puts row values in detail, not in message). Email-shaped text is still masked, in case an SMTP error
// reaches a catch that logs with this.
const EMAIL_PATTERN = /[^\s<>"'@]+@[^\s<>"'@]+/g;

export function dbErrorInfo(error) {
  const message = String(error?.message ?? "").replace(EMAIL_PATTERN, "[email]").slice(0, 200);
  return { code: error?.code ?? "DB_ERROR", message };
}
