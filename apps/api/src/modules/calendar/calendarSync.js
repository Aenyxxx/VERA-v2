// Decision 53: keeping the agency calendar in step with the interviews.
// - Meet scheduling (Schedule / Edit time / Approve with "Create a Google Meet link"): Google is called BEFORE the
//   transaction; a failure is a 502 and nothing is written. If the transaction then fails, the new event is deleted or
//   the patched one is moved back (best effort).
// - Own meeting link while connected (owner change 1): the event is created / updated AFTER the commit, best effort;
//   a failure only records last_error, and calendar_event_id stays as it was.
// - Cancel paths (close-out, deactivation, no-show): commit first, delete the events after, best effort.
// Never throws from a best-effort function; logs ids and short codes only (rule 9).
import { randomUUID } from "node:crypto";

import { agencyEventText } from "@vera/shared";

import { LIVE_INTERVIEW_STATUSES } from "../../domain/interview.js";
import { buildEvent, deleteEvent, insertEvent, patchEvent } from "../../lib/googleCalendar.js";
import { logger } from "../../lib/logger.js";

import { setAttemptEvent } from "./calendar.repository.js";
import { readCalendarSettings, toHttpError, withCalendar } from "./calendar.service.js";

/**
 * @typedef {{ applicantName: string, jobTitle: string, scheduledAt: string, durationMinutes: number,
 *   link?: string|null, reminders: number[], interviewerEmail?: string|null }} EventDetails
 */

async function eventBody(details, { meet = false } = {}) {
  const settings = await readCalendarSettings();
  const guestEmail = settings.addInterviewerGuest ? (details.interviewerEmail ?? null) : null;
  const event = buildEvent({
    ...agencyEventText({ applicantName: details.applicantName, jobTitle: details.jobTitle }),
    start: details.scheduledAt,
    durationMinutes: details.durationMinutes,
    link: meet ? null : (details.link ?? null),
    reminders: details.reminders,
    guestEmail,
    meetRequestId: meet ? randomUUID() : null,
  });
  return { event, sendUpdates: guestEmail ? "all" : "none" };
}

// ---------------------------------------------------------------- Meet: before the transaction (502 on failure)

/** A new event with a Meet link. Returns { eventId, meetLink }; throws a 502 AppError. */
export async function createMeetEvent(details) {
  const { event, sendUpdates } = await eventBody(details, { meet: true });
  try {
    return await withCalendar(({ accessToken, calendarId }) => insertEvent({ accessToken, calendarId, event, sendUpdates }));
  } catch (error) {
    throw toHttpError(error, { ownLinkHint: true });
  }
}

/**
 * Moves an event that already has its Meet link (time, length, reminders, guest; the Meet link stays). An event gone
 * from Google (404 / 410) is created again with a new Meet link. Returns { eventId, meetLink, created }; meetLink may
 * be null when Google's reply leaves it out (the caller keeps the stored one). Throws a 502 AppError.
 */
export async function updateMeetEvent(eventId, details) {
  const { event, sendUpdates } = await eventBody(details);
  delete event.location;
  try {
    return await withCalendar(async ({ accessToken, calendarId }) => {
      try {
        return { ...(await patchEvent({ accessToken, calendarId, eventId, event, sendUpdates })), created: false };
      } catch (error) {
        if (error.code !== "not_found") throw error;
      }
      const fresh = (await eventBody(details, { meet: true })).event;
      return { ...(await insertEvent({ accessToken, calendarId, event: fresh, sendUpdates })), created: true };
    });
  } catch (error) {
    throw toHttpError(error, { ownLinkHint: true });
  }
}

/** After a failed transaction: the patched event goes back to the times it had (best effort). */
export async function revertEvent(eventId, previous) {
  try {
    const { event, sendUpdates } = await eventBody(previous);
    delete event.location; // keep whatever link the event had
    await withCalendar(({ accessToken, calendarId }) => patchEvent({ accessToken, calendarId, eventId, event, sendUpdates }));
  } catch (error) {
    logger.warn({ code: error.code }, "google calendar: event not moved back");
  }
}

// ---------------------------------------------------------------- best effort, after the commit

/**
 * Deletes events (cancelled interviews, a Meet event replaced by an own link). Never throws. Null / undefined ids are
 * skipped (an attempt without an event): with none left, Google is not called at all. The deletes run concurrently
 * (one token refresh, then Promise.allSettled; each request has its own 10 s timeout), so a close-out with several
 * interviews waits about 10 s at most, not N × 10 s. A failure records last_error (withCalendar) and is logged as
 * { code, eventIds } (the ids that were not deleted) only.
 */
export async function deleteEvents(eventIds) {
  const ids = [...new Set(eventIds.filter(Boolean))];
  if (ids.length === 0) return;
  try {
    const { addInterviewerGuest } = await readCalendarSettings();
    await withCalendar(async ({ accessToken, calendarId }) => {
      const sendUpdates = addInterviewerGuest ? "all" : "none";
      const results = await Promise.allSettled(ids.map((eventId) => deleteEvent({ accessToken, calendarId, eventId, sendUpdates })));
      const failedIds = ids.filter((_, i) => results[i].status === "rejected");
      if (failedIds.length > 0) {
        // the first failure goes up so withCalendar records last_error; the log below names every failed id
        throw Object.assign(results.find((r) => r.status === "rejected").reason, { failedIds });
      }
    });
  } catch (error) {
    logger.warn({ code: error.code, eventIds: error.failedIds ?? ids }, "google calendar: events not deleted");
  }
}

/**
 * Own meeting link (owner change 1): after the commit, patch the attempt's event or create one (location = the link,
 * no Meet). The new event id is written only while the attempt is still live and still has the id read before
 * (compare-and-set); otherwise the new event is deleted again. A Google failure changes nothing in VERA.
 * @param {{ interviewId: string, eventId: string|null, details: EventDetails }} input
 */
export async function syncOwnLinkEvent({ interviewId, eventId, details }) {
  try {
    const { event, sendUpdates } = await eventBody(details);
    await withCalendar(async ({ accessToken, calendarId }) => {
      if (eventId) {
        try {
          await patchEvent({ accessToken, calendarId, eventId, event, sendUpdates });
          await setAttemptEvent(interviewId, eventId, eventId, LIVE_INTERVIEW_STATUSES);
          return;
        } catch (error) {
          if (error.code !== "not_found") throw error;
        }
      }
      const created = await insertEvent({ accessToken, calendarId, event, sendUpdates });
      if (!(await setAttemptEvent(interviewId, created.eventId, eventId, LIVE_INTERVIEW_STATUSES))) {
        await deleteEvent({ accessToken, calendarId, eventId: created.eventId, sendUpdates });
      }
    });
  } catch (error) {
    logger.warn({ code: error.code, interviewId }, "google calendar: own-link event not synced");
  }
}
