// Decision 53 (p8, schedule-interview.png): Google Calendar + Meet for the initial online interview.
// Every text of a calendar event or invite is built here, so the API, the email worker and the Settings preview use
// the same words. The client company is never a parameter (CLAUDE.md rule 4, A2).

export const MEETING_LINK_SOURCE = Object.freeze({ MANUAL: "manual", GOOGLE_MEET: "google_meet" });

/** Reminder limits (migration 20261206013000: at most 5, 0..10080 minutes = one week). */
export const MAX_REMINDERS = 5;
export const MAX_REMINDER_MINUTES = 10080;
/** The reminder choices HR picks from (minutes before the interview). */
export const REMINDER_PRESETS = Object.freeze([10, 30, 60, 120, 1440, 2880]);

/** Used only when a system_setting row is missing (the migration inserts the same values). */
export const CALENDAR_DEFAULTS = Object.freeze({
  autoMeet: true,
  inviteWithNotice: true,
  addInterviewerGuest: false,
  defaultDurationMinutes: 30,
});
export const DEFAULT_INTERVIEW_REMINDERS = Object.freeze([1440, 30, 10]);

/** VERA's interviews are always in Philippine time (shown read-only on the Google Calendar tab). */
export const CALENDAR_TIME_ZONE = "Asia/Manila";

/** Testing-mode OAuth apps lose their refresh token 7 days after the consent (A6). */
export const TESTING_TOKEN_DAYS = 7;

/** "10 minutes before", "1 hour before", "1 day before", "2 days before". */
export function reminderLabel(minutes) {
  const n = Number(minutes);
  if (n === 0) return "At the start";
  if (n % 1440 === 0) return `${n / 1440} day${n === 1440 ? "" : "s"} before`;
  if (n % 60 === 0) return `${n / 60} hour${n === 60 ? "" : "s"} before`;
  return `${n} minutes before`;
}

/** Reminders as stored: unique whole minutes, largest first. */
export function normalizeReminders(list) {
  return [...new Set(list.map(Number))].sort((a, b) => b - a);
}

/** The event in the agency calendar (the interviewer guest is staff). Never the company. */
export function agencyEventText({ applicantName, jobTitle }) {
  return {
    summary: `Interview: ${applicantName} · ${jobTitle}`,
    description: `Online interview (VERA). Position: ${jobTitle}. Applicant: ${applicantName}.`,
  };
}

/** The .ics invite the applicant receives with the interview email. Never the company. */
export function applicantInviteText({ jobTitle, link }) {
  return {
    summary: `Online interview: ${jobTitle}`,
    description: `Your online interview with Confiable Manpower Solutions Inc. for ${jobTitle}. Join here: ${link}`,
  };
}
