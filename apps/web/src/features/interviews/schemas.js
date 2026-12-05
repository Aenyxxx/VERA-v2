import { MEETING_LINK_SOURCE } from "@vera/shared";
import { z } from "zod";

import { manilaIso } from "@/lib/manilaTime";

/** Duration choices in minutes (the API accepts 15–240). */
export const DURATIONS = [15, 30, 45, 60, 90, 120];

const ownLink = z.url({ protocol: /^https$/, error: "Enter the meeting link (https://…)." }).max(500);

// Schedule / edit form (FR-INT-02). Date and time are Philippine time; the API gets them as one +08:00 timestamp.
// Decision 53: linkMode google_meet = VERA creates the Meet link (no link typed); manual = HR's own https link.
// Reminders: minutes before the interview, at most 5 (the calendar event and the .ics invite).
// Mirrors apps/api/src/modules/interviews/interviews.schemas.js.
export const interviewSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the interview date."),
    time: z.string().regex(/^\d{2}:\d{2}$/, "Pick the interview time."),
    durationMinutes: z.coerce.number().int().min(15).max(240),
    interviewerId: z.string().min(1, "Choose the interviewer."),
    linkMode: z.enum([MEETING_LINK_SOURCE.MANUAL, MEETING_LINK_SOURCE.GOOGLE_MEET]),
    meetingLink: z.string().trim(),
    reminders: z.array(z.number().int().min(0).max(10080)).max(5),
  })
  .superRefine((v, ctx) => {
    if (v.linkMode === MEETING_LINK_SOURCE.MANUAL && !ownLink.safeParse(v.meetingLink).success) {
      ctx.addIssue({ code: "custom", path: ["meetingLink"], message: "Enter the meeting link (https://…)." });
    }
  })
  .refine((v) => {
    const iso = manilaIso(v.date, v.time);
    return !iso || new Date(iso).getTime() > Date.now();
  }, { path: ["time"], message: "The interview time must be in the future." });

/** Form values → API body (scheduledAt always carries +08:00; the own link only with linkMode manual). */
export function toInterviewBody(values) {
  const manual = values.linkMode === MEETING_LINK_SOURCE.MANUAL;
  return {
    scheduledAt: manilaIso(values.date, values.time),
    durationMinutes: values.durationMinutes,
    interviewerId: values.interviewerId,
    linkMode: values.linkMode,
    ...(manual ? { meetingLink: values.meetingLink } : {}),
    reminders: values.reminders,
  };
}
