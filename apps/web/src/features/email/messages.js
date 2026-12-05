// Decision 55 remainder: texts shared by the email tabs.

/** "Email turned off." plus how many queued emails of that type will not be sent. */
export function turnedOffMessage(pendingNotSent) {
  if (!pendingNotSent) return "Email turned off.";
  return `Email turned off. ${pendingNotSent} pending ${pendingNotSent === 1 ? "email" : "emails"} of this type will not be sent.`;
}
