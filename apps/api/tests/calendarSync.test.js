// Decision 53: modules/calendar/calendarSync.js, the best-effort side (fetch and db mocked, Google configured).
// deleteEvents skips null / undefined ids without calling Google (a no-show of an attempt without an event, the first
// Meet schedule), never throws, records last_error and logs ids only. syncOwnLinkEvent (owner change 1) never throws:
// a Google 5xx or timeout leaves calendar_event_id untouched; the compare-and-set writes only a still-live attempt.
import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = randomBytes(32).toString("base64");
vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
vi.stubEnv("GOOGLE_REDIRECT_URI", "http://localhost:5000/api/admin/integrations/google/callback");
vi.stubEnv("TOKEN_ENCRYPTION_KEY", KEY);

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));

const { pool } = await import("../src/db/pool.js");
const { encryptToken } = await import("../src/lib/tokenCrypto.js");
const { logger } = await import("../src/lib/logger.js");
const { deleteEvents, syncOwnLinkEvent } = await import("../src/modules/calendar/calendarSync.js");

const INTERVIEW_ID = "55555555-5555-4555-8555-555555555555";
const reply = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
let fetchMock;
let errors;
let casResult;
let casCalls;
let stamp = 0;

const details = {
  applicantName: "Ana Cruz",
  jobTitle: "Cashier",
  scheduledAt: "2026-12-12T02:00:00.000Z",
  durationMinutes: 30,
  link: "https://zoom.us/j/123",
  reminders: [30],
  interviewerEmail: "maria@agency.test",
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  errors = [];
  casResult = 1;
  casCalls = [];
  stamp += 1;
  const connection = {
    accountEmail: "agency@gmail.com",
    refreshTokenEncrypted: encryptToken("1//r", KEY),
    calendarId: "primary",
    connectedAt: new Date(Date.UTC(2026, 11, 1, 0, stamp)).toISOString(),
    lastError: null,
  };
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.google_calendar_connection c")) return { rows: [connection] };
    if (sql.includes("set last_error = $1")) {
      errors.push(params[0]);
      return { rows: [] };
    }
    if (sql.includes("from public.system_setting")) return { rows: [] };
    if (sql.includes("update public.interview_schedule")) {
      casCalls.push({ sql: sql.replace(/\s+/g, " "), params });
      return { rows: [], rowCount: casResult };
    }
    return { rows: [], rowCount: 1 };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("deleteEvents", () => {
  it("skips null and undefined ids: no Google call and no database read (no-show without an event, first Meet schedule)", async () => {
    await deleteEvents([null]);
    await deleteEvents([undefined]);
    await deleteEvents([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pool.query).not.toHaveBeenCalled();
  });

  it("deletes each real id once (duplicates and nulls dropped)", async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 })).mockResolvedValue(reply(204));
    await deleteEvents(["ev1", null, "ev1", "ev2"]);
    const deletes = fetchMock.mock.calls.filter(([, init]) => init.method === "DELETE").map(([url]) => new URL(url).pathname);
    expect(deletes).toEqual(["/calendar/v3/calendars/primary/events/ev1", "/calendar/v3/calendars/primary/events/ev2"]);
  });

  it("a Google failure never throws: last_error is recorded and the log is { code, eventIds } of the failed ids only", async () => {
    const warn = vi.spyOn(logger, "warn");
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 }))
      .mockImplementation(async (url) => (new URL(url).pathname.endsWith("/ev2") ? reply(503) : reply(204)));
    await expect(deleteEvents(["ev1", "ev2"])).resolves.toBeUndefined();
    expect(errors).toEqual(["unreachable 503"]);
    const logged = warn.mock.calls.find(([, message]) => message === "google calendar: events not deleted")[0];
    expect(logged).toEqual({ code: "unreachable", eventIds: ["ev2"] });
  });

  it("deletes concurrently: every DELETE starts before any finishes, one token refresh, each with its own timeout", async () => {
    const started = [];
    const pending = [];
    fetchMock.mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 })).mockImplementation((url, init) => {
      started.push(new URL(url).pathname.split("/").at(-1));
      expect(init.signal).toBeInstanceOf(AbortSignal); // its own 10 s timeout (AbortSignal.timeout per request)
      return new Promise((resolve) => pending.push(() => resolve(reply(204))));
    });
    const done = deleteEvents(["ev1", "ev2", "ev3"]);
    await vi.waitFor(() => expect(started).toEqual(["ev1", "ev2", "ev3"])); // all three in flight together
    for (const release of pending) release();
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(4); // 1 refresh + 3 deletes
    expect(errors).toEqual([]);
  });

  it("a timeout on one delete never blocks the others or throws", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 }))
      .mockImplementation(async (url) => {
        if (new URL(url).pathname.endsWith("/ev1")) throw Object.assign(new Error("aborted"), { name: "TimeoutError" });
        return reply(204);
      });
    await expect(deleteEvents(["ev1", "ev2"])).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.filter(([, init]) => init.method === "DELETE")).toHaveLength(2);
    expect(errors).toEqual(["unreachable"]);
  });
});

describe("syncOwnLinkEvent (own link, after the commit)", () => {
  it("creates the event (location = the own link, no Meet) and writes its id by compare-and-set on a live attempt", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 }))
      .mockResolvedValueOnce(reply(200, { id: "ev-own", htmlLink: "h" }));
    await syncOwnLinkEvent({ interviewId: INTERVIEW_ID, eventId: null, details });
    const event = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(event.location).toBe("https://zoom.us/j/123");
    expect(event).not.toHaveProperty("conferenceData");
    expect(casCalls).toHaveLength(1);
    expect(casCalls[0].sql).toContain("calendar_event_id is not distinct from $3::text");
    expect(casCalls[0].sql).toContain("status = any($4::public.interview_status[])");
    expect(casCalls[0].params.slice(0, 3)).toEqual([INTERVIEW_ID, "ev-own", null]);
  });

  it("the attempt changed or was cancelled meanwhile (compare-and-set misses) → the new event is deleted again", async () => {
    casResult = 0;
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 }))
      .mockResolvedValueOnce(reply(200, { id: "ev-late" }))
      .mockResolvedValueOnce(reply(204));
    await syncOwnLinkEvent({ interviewId: INTERVIEW_ID, eventId: null, details });
    expect(fetchMock.mock.calls[2][1].method).toBe("DELETE");
    expect(new URL(fetchMock.mock.calls[2][0]).pathname).toBe("/calendar/v3/calendars/primary/events/ev-late");
  });

  it.each([
    ["a 5xx", () => reply(503)],
    ["a timeout", () => Promise.reject(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }))],
  ])("Google %s → never throws, no event id written, last_error recorded", async (_label, failure) => {
    fetchMock.mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 })).mockImplementationOnce(failure);
    await expect(syncOwnLinkEvent({ interviewId: INTERVIEW_ID, eventId: null, details })).resolves.toBeUndefined();
    expect(casCalls).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^unreachable/);
  });

  it("an existing own-link event is patched; gone from Google (404) → created again and swapped by compare-and-set", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 }))
      .mockResolvedValueOnce(reply(404))
      .mockResolvedValueOnce(reply(200, { id: "ev-new" }));
    await syncOwnLinkEvent({ interviewId: INTERVIEW_ID, eventId: "ev-old", details });
    expect(fetchMock.mock.calls[1][1].method).toBe("PATCH");
    expect(casCalls[0].params.slice(0, 3)).toEqual([INTERVIEW_ID, "ev-new", "ev-old"]);
  });
});
