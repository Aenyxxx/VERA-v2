// Decision 53: the calendar invite (.ics, RFC 5545) attached to the applicant's interview email.
// UID = interview-{applicationId}@vera: one UID per application, so a new time (or a switch between the Meet link and
// HR's own link) updates the same entry in the applicant's calendar. SEQUENCE = how many interview notices the
// application had before this one; a CANCEL uses the next number. Times are written in UTC (Philippine time − 8 h).
// The text comes from @vera/shared applicantInviteText: never the client company (rule 4).

export const ICS_METHOD = Object.freeze({ REQUEST: "REQUEST", CANCEL: "CANCEL" });

export const inviteUid = (applicationId) => `interview-${applicationId}@vera`;

/** 2026-12-12T10:00:00+08:00 → 20261212T020000Z */
export function icsTime(date) {
  return new Date(date).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** TEXT escaping (RFC 5545 §3.3.11): backslash, semicolon, comma, newline. */
export function escapeText(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 octets are folded: CRLF + one space (RFC 5545 §3.1), never inside a UTF-8 character. */
export function foldLine(line) {
  const parts = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const bytes = Buffer.byteLength(char, "utf8");
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with the space
    if (size + bytes > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const mailto = (email) => `mailto:${String(email).trim()}`;

/**
 * Builds the invite text. method REQUEST (new or changed time) or CANCEL. `reminders` = minutes before (VALARMs).
 * @returns {string} CRLF-separated iCalendar text
 */
export function buildInvite({ method, applicationId, sequence, start, durationMinutes, summary, description, link, organizer, attendee, reminders = [], now = new Date() }) {
  const end = new Date(new Date(start).getTime() + durationMinutes * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Confiable Manpower Solutions Inc.//VERA//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${inviteUid(applicationId)}`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(end)}`,
    `SUMMARY:${escapeText(summary)}`,
    `DESCRIPTION:${escapeText(description)}`,
  ];
  if (link) lines.push(`LOCATION:${escapeText(link)}`, `URL:${link}`);
  lines.push(`ORGANIZER;CN=Confiable Manpower Solutions Inc.:${mailto(organizer)}`);
  lines.push(`ATTENDEE;ROLE=REQ-PARTICIPANT;RSVP=FALSE:${mailto(attendee)}`);
  if (method === ICS_METHOD.CANCEL) {
    lines.push("STATUS:CANCELLED");
  } else {
    lines.push("STATUS:CONFIRMED");
    for (const minutes of reminders) {
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(summary)}`, `TRIGGER:-PT${minutes}M`, "END:VALARM");
    }
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

/** The address inside MAIL_FROM ("VERA <x@gmail.com>" → x@gmail.com). */
export function addressOf(mailFrom) {
  const match = String(mailFrom ?? "").match(/<([^>]+)>/);
  return (match ? match[1] : String(mailFrom ?? "")).trim();
}
