import { MEETING_LINK_SOURCE } from "@vera/shared";
import { z } from "zod";

import { remindersSchema } from "../calendar/calendar.schemas.js";

export const idParams = z.object({ id: z.uuid("Interview not found") });
export const listQuery = z.object({ vacancyId: z.uuid("Vacancy not found").optional() });

// The web app sends an ISO time with an explicit offset (+08:00, Philippine time), never a bare local time.
const scheduledAt = z.iso
  .datetime({ offset: true, error: "Pick the interview date and time." })
  .refine((value) => new Date(value).getTime() > Date.now(), "The interview time must be in the future.")
  .transform((value) => new Date(value).toISOString());

const ownLink = z.url({ protocol: /^https$/, error: "Enter the meeting link (https://…)." }).max(500);

// Interviews are online only (FR-INT-02). Decision 53: linkMode google_meet = VERA creates the Meet link (any
// meetingLink sent is ignored); manual (the default, as before 53) = HR's own https link is required. Reminders: at
// most 5, 0..10080 minutes (the calendar event and the .ics).
const interviewFields = {
  scheduledAt,
  durationMinutes: z.coerce.number().int().min(15, "At least 15 minutes.").max(240, "At most 4 hours.").default(30),
  interviewerId: z.uuid("Choose the interviewer."),
  linkMode: z.enum([MEETING_LINK_SOURCE.MANUAL, MEETING_LINK_SOURCE.GOOGLE_MEET]).default(MEETING_LINK_SOURCE.MANUAL),
  meetingLink: z.string().trim().optional(),
  reminders: remindersSchema.default([]),
};

/** The own link is required (and checked) only for linkMode manual; a Meet request drops any typed link. */
const withLink = (schema) =>
  schema
    .superRefine((value, ctx) => {
      if (value.linkMode !== MEETING_LINK_SOURCE.MANUAL) return;
      const parsed = ownLink.safeParse(value.meetingLink ?? "");
      if (!parsed.success) ctx.addIssue({ code: "custom", path: ["meetingLink"], message: "Enter the meeting link (https://…)." });
    })
    .transform((value) => ({ ...value, meetingLink: value.linkMode === MEETING_LINK_SOURCE.MANUAL ? value.meetingLink : null }));

export const scheduleSchema = withLink(z.object({ applicationId: z.uuid("Open an application first."), ...interviewFields }));
export const editSchema = withLink(z.object(interviewFields));

// Decision 53: the read-only email preview on the Schedule interview page (fields may still be empty while typing).
export const emailPreviewSchema = z.object({
  mode: z.enum(["schedule", "edit", "approve"]),
  applicationId: z.uuid("Open an application first."),
  scheduledAt: z.iso.datetime({ offset: true }).optional(),
  durationMinutes: z.coerce.number().int().min(15).max(240).default(30),
  interviewerId: z.uuid().optional(),
  linkMode: z.enum([MEETING_LINK_SOURCE.MANUAL, MEETING_LINK_SOURCE.GOOGLE_MEET]).default(MEETING_LINK_SOURCE.MANUAL),
  meetingLink: z.string().trim().max(500).optional(),
});

// Phase 4 (decision 20): the applicant's reason; HR approves with the same fields as Edit time.
export const rescheduleRequestSchema = z.object({
  reason: z.string().trim().min(5, "Tell the agency why (at least 5 characters).").max(500, "At most 500 characters."),
});
export const approveRescheduleSchema = editSchema;
