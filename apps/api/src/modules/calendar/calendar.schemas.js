// Decision 53: request bodies for the Google Calendar tab and the Interview defaults tab.
import { MAX_REMINDER_MINUTES, MAX_REMINDERS } from "@vera/shared";
import { z } from "zod";

export const calendarSettingsSchema = z.object({
  autoMeet: z.boolean(),
  inviteWithNotice: z.boolean(),
  addInterviewerGuest: z.boolean(),
});

/** Reminders: at most 5, whole minutes 0..10080 (one week), no duplicates; stored largest first. */
export const remindersSchema = z
  .array(z.number().int().min(0).max(MAX_REMINDER_MINUTES, "At most one week before."), { error: "Choose the reminders." })
  .max(MAX_REMINDERS, `At most ${MAX_REMINDERS} reminders.`)
  .refine((list) => new Set(list).size === list.length, "Each reminder only once.")
  .transform((list) => [...list].sort((a, b) => b - a));

export const interviewDefaultsSchema = z.object({
  defaultDurationMinutes: z.number().int().min(15, "At least 15 minutes.").max(240, "At most 4 hours."),
  reminders: remindersSchema,
});

// Google's redirect: anything unexpected becomes a redirect with an error, never a JSON page.
export const callbackQuery = z.object({
  code: z.string().max(2000).optional(),
  state: z.string().max(200).optional(),
  error: z.string().max(200).optional(),
});
