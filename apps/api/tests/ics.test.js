// Decision 53: lib/ics.js, the calendar invite attached to the applicant's interview email (RFC 5545). UID per
// application, SEQUENCE, Philippine time → UTC, VALARM reminders, CANCEL, escaping and folding, never the company.
import { applicantInviteText } from "@vera/shared";
import { describe, expect, it } from "vitest";

import { addressOf, buildInvite, escapeText, foldLine, ICS_METHOD, icsTime, inviteUid } from "../src/lib/ics.js";

const APP_ID = "77777777-7777-4777-8777-777777777777";
const base = {
  applicationId: APP_ID,
  sequence: 0,
  start: "2026-12-12T10:00:00+08:00",
  durationMinutes: 30,
  ...applicantInviteText({ jobTitle: "Cashier", link: "https://meet.google.com/abc-defg-hij" }),
  link: "https://meet.google.com/abc-defg-hij",
  organizer: "agency@gmail.com",
  attendee: "ana@example.com",
  reminders: [1440, 30],
  now: new Date("2026-12-05T04:00:00Z"),
};
const unfold = (text) => text.replace(/\r\n /g, "");
const lines = (text) => unfold(text).split("\r\n");

describe("buildInvite", () => {
  it("REQUEST: UID per application, SEQUENCE, UTC times, organizer / attendee, CRLF endings", () => {
    const text = buildInvite({ ...base, method: ICS_METHOD.REQUEST });
    const l = lines(text);
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text).not.toMatch(/[^\r]\n/);
    expect(l).toContain("METHOD:REQUEST");
    expect(l).toContain(`UID:interview-${APP_ID}@vera`);
    expect(l).toContain("SEQUENCE:0");
    expect(l).toContain("DTSTART:20261212T020000Z"); // 10:00 Philippine time = 02:00 UTC
    expect(l).toContain("DTEND:20261212T023000Z");
    expect(l).toContain("DTSTAMP:20261205T040000Z");
    expect(l).toContain("LOCATION:https://meet.google.com/abc-defg-hij");
    expect(l).toContain("ORGANIZER;CN=Confiable Manpower Solutions Inc.:mailto:agency@gmail.com");
    expect(l).toContain("ATTENDEE;ROLE=REQ-PARTICIPANT;RSVP=FALSE:mailto:ana@example.com");
    expect(l).toContain("SUMMARY:Online interview: Cashier");
    expect(l[0]).toBe("BEGIN:VCALENDAR");
    expect(l.at(-2)).toBe("END:VCALENDAR");
  });

  it("one VALARM per reminder (minutes before the start)", () => {
    const l = lines(buildInvite({ ...base, method: ICS_METHOD.REQUEST }));
    expect(l.filter((x) => x === "BEGIN:VALARM")).toHaveLength(2);
    expect(l).toContain("TRIGGER:-PT1440M");
    expect(l).toContain("TRIGGER:-PT30M");
  });

  it("a later change keeps the UID and raises SEQUENCE", () => {
    const first = lines(buildInvite({ ...base, method: ICS_METHOD.REQUEST }));
    const changed = lines(buildInvite({ ...base, method: ICS_METHOD.REQUEST, sequence: 1, start: "2026-12-13T14:30:00+08:00" }));
    expect(changed.find((x) => x.startsWith("UID:"))).toBe(first.find((x) => x.startsWith("UID:")));
    expect(changed).toContain("SEQUENCE:1");
    expect(changed).toContain("DTSTART:20261213T063000Z");
  });

  it("CANCEL: STATUS:CANCELLED and no alarms", () => {
    const l = lines(buildInvite({ ...base, method: ICS_METHOD.CANCEL, sequence: 2 }));
    expect(l).toContain("METHOD:CANCEL");
    expect(l).toContain("STATUS:CANCELLED");
    expect(l).toContain("SEQUENCE:2");
    expect(l).not.toContain("BEGIN:VALARM");
  });

  it("never names the client company (rule 4): only the job title and the agency", () => {
    const text = unfold(buildInvite({ ...base, method: ICS_METHOD.REQUEST }));
    expect(text).toContain("Confiable Manpower Solutions Inc.");
    expect(text).not.toMatch(/Kabayan|ClayGo/);
  });

  it("long lines are folded at 75 octets without breaking a character", () => {
    const text = buildInvite({ ...base, method: ICS_METHOD.REQUEST, description: `${"Ñ".repeat(60)} ${"x".repeat(100)}` });
    for (const line of text.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    expect(unfold(text)).toContain(`DESCRIPTION:${"Ñ".repeat(60)} ${"x".repeat(100)}`);
  });
});

describe("helpers", () => {
  it("escapeText escapes backslash, semicolon, comma and newlines", () => {
    expect(escapeText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
  });

  it("foldLine leaves a short line alone", () => {
    expect(foldLine("SUMMARY:x")).toBe("SUMMARY:x");
  });

  it("icsTime, inviteUid and addressOf", () => {
    expect(icsTime("2026-12-12T00:15:00+08:00")).toBe("20261211T161500Z");
    expect(inviteUid("abc")).toBe("interview-abc@vera");
    expect(addressOf("Confiable Manpower (VERA) <agency@gmail.com>")).toBe("agency@gmail.com");
    expect(addressOf("agency@gmail.com")).toBe("agency@gmail.com");
  });
});
