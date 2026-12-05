// Decision 53: lib/googleCalendar.js (plain fetch, mocked here) and lib/tokenCrypto.js. Payloads of insert / patch /
// delete, the Meet request (conferenceDataVersion=1), reminders, the interviewer guest and sendUpdates, token refresh,
// an expired token (invalid_grant), the pending Meet link, and the AES-256-GCM round trip. Never the client company.
import { randomBytes } from "node:crypto";

import { agencyEventText } from "@vera/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  authUrl,
  buildEvent,
  CALENDAR_EVENTS_SCOPE,
  deleteEvent,
  exchangeCode,
  grantedCalendarScope,
  idTokenEmail,
  insertEvent,
  meetLinkOf,
  patchEvent,
  refreshAccessToken,
} from "../src/lib/googleCalendar.js";
import { decryptToken, encryptToken, parseKey } from "../src/lib/tokenCrypto.js";

const KEY = randomBytes(32).toString("base64");
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
let fetchMock;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const call = (i = 0) => {
  const [url, init] = fetchMock.mock.calls[i];
  return { url: new URL(url), init, body: init.body && typeof init.body === "string" ? JSON.parse(init.body) : init.body };
};

const event = (overrides = {}) =>
  buildEvent({
    ...agencyEventText({ applicantName: "Ana Cruz", jobTitle: "Cashier" }),
    start: "2026-12-12T10:00:00+08:00",
    durationMinutes: 30,
    reminders: [1440, 30, 10],
    ...overrides,
  });

describe("tokenCrypto (AES-256-GCM)", () => {
  it("round trip: v1:iv:tag:ciphertext, a new IV each time, the token never in the stored text", () => {
    const stored = encryptToken("1//refresh-token-value", KEY);
    expect(stored).toMatch(/^v1:[A-Za-z0-9+/]+=*:[A-Za-z0-9+/]+=*:[A-Za-z0-9+/]+=*$/);
    expect(stored).not.toContain("refresh-token");
    expect(encryptToken("1//refresh-token-value", KEY)).not.toBe(stored);
    expect(decryptToken(stored, KEY)).toBe("1//refresh-token-value");
  });

  it("a changed ciphertext or another key fails instead of decrypting to junk", () => {
    const stored = encryptToken("secret", KEY);
    const [v, iv, tag, data] = stored.split(":");
    const flipped = Buffer.from(data, "base64");
    flipped[0] ^= 1;
    expect(() => decryptToken([v, iv, tag, flipped.toString("base64")].join(":"), KEY)).toThrow();
    expect(() => decryptToken(stored, randomBytes(32).toString("base64"))).toThrow();
    expect(() => decryptToken("plain-token", KEY)).toThrow(/format/);
  });

  it("the key must be 32 bytes, and the message never echoes it", () => {
    expect(() => parseKey("c2hvcnQ=")).toThrow("TOKEN_ENCRYPTION_KEY must be 32 bytes in base64.");
    expect(parseKey(KEY)).toHaveLength(32);
  });
});

describe("OAuth", () => {
  it("authUrl: code flow, offline + consent, minimal scopes, state and PKCE S256", () => {
    const url = new URL(authUrl({ clientId: "cid", redirectUri: "http://localhost:5000/cb", state: "st", codeChallenge: "ch" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const p = Object.fromEntries(url.searchParams);
    expect(p).toMatchObject({
      client_id: "cid",
      redirect_uri: "http://localhost:5000/cb",
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      state: "st",
      code_challenge: "ch",
      code_challenge_method: "S256",
    });
    expect(p.scope.split(" ")).toEqual(["openid", "email", CALENDAR_EVENTS_SCOPE]);
  });

  it("exchangeCode posts the code with the PKCE verifier and returns the tokens", async () => {
    fetchMock.mockResolvedValue(reply(200, { refresh_token: "r", access_token: "a", expires_in: 3599, scope: "s", id_token: "x.y.z" }));
    const tokens = await exchangeCode({ code: "c", codeVerifier: "v", clientId: "cid", clientSecret: "sec", redirectUri: "http://r" });
    expect(tokens).toEqual({ refreshToken: "r", accessToken: "a", expiresIn: 3599, scope: "s", idToken: "x.y.z" });
    const { url, body } = call();
    expect(url.href).toBe("https://oauth2.googleapis.com/token");
    expect(Object.fromEntries(body)).toMatchObject({ code: "c", code_verifier: "v", grant_type: "authorization_code" });
  });

  it("token refresh: new access token; invalid_grant (Testing mode, 7 days) → reconnect_needed", async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { access_token: "fresh", expires_in: 3600 }));
    expect(await refreshAccessToken({ refreshToken: "r", clientId: "c", clientSecret: "s" })).toEqual({ accessToken: "fresh", expiresIn: 3600 });
    expect(Object.fromEntries(call().body)).toMatchObject({ grant_type: "refresh_token", refresh_token: "r" });

    fetchMock.mockResolvedValueOnce(reply(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." }));
    await expect(refreshAccessToken({ refreshToken: "r", clientId: "c", clientSecret: "s" })).rejects.toMatchObject({ code: "reconnect_needed" });
  });

  it("a network failure or a 5xx is 'unreachable'", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(refreshAccessToken({ refreshToken: "r", clientId: "c", clientSecret: "s" })).rejects.toMatchObject({ code: "unreachable" });
    fetchMock.mockResolvedValueOnce(reply(503, {}));
    await expect(refreshAccessToken({ refreshToken: "r", clientId: "c", clientSecret: "s" })).rejects.toMatchObject({ code: "unreachable", status: 503 });
  });

  it("idTokenEmail reads the email and its verified flag; scopes are checked for calendar.events", () => {
    const payload = Buffer.from(JSON.stringify({ email: "agency@gmail.com", email_verified: true })).toString("base64url");
    expect(idTokenEmail(`h.${payload}.s`)).toEqual({ email: "agency@gmail.com", emailVerified: true });
    expect(idTokenEmail("garbage")).toBeNull();
    expect(grantedCalendarScope(`openid ${CALENDAR_EVENTS_SCOPE}`)).toBe(true);
    expect(grantedCalendarScope("openid https://www.googleapis.com/auth/userinfo.email")).toBe(false);
  });
});

describe("events", () => {
  it("buildEvent: Philippine time zone, end = start + duration, reminder overrides, no company", () => {
    const e = event({ guestEmail: "maria@agency.test", link: "https://zoom.us/j/1" });
    expect(e.start).toEqual({ dateTime: "2026-12-12T02:00:00.000Z", timeZone: "Asia/Manila" });
    expect(e.end).toEqual({ dateTime: "2026-12-12T02:30:00.000Z", timeZone: "Asia/Manila" });
    expect(e.reminders).toEqual({
      useDefault: false,
      overrides: [
        { method: "popup", minutes: 1440 },
        { method: "popup", minutes: 30 },
        { method: "popup", minutes: 10 },
      ],
    });
    expect(e.attendees).toEqual([{ email: "maria@agency.test" }]);
    expect(e.location).toBe("https://zoom.us/j/1");
    expect(e.summary).toBe("Interview: Ana Cruz · Cashier");
    expect(JSON.stringify(e)).not.toMatch(/Kabayan|ClayGo|company/i);
  });

  it("insert with a Meet request: conferenceDataVersion=1, hangoutsMeet, bearer token; returns the Meet link", async () => {
    fetchMock.mockResolvedValue(reply(200, { id: "ev1", hangoutLink: "https://meet.google.com/abc-defg-hij", htmlLink: "https://cal/ev1" }));
    const result = await insertEvent({ accessToken: "tok", calendarId: "primary", event: event({ meetRequestId: "req-1" }) });
    expect(result).toEqual({ eventId: "ev1", meetLink: "https://meet.google.com/abc-defg-hij", htmlLink: "https://cal/ev1" });
    const { url, init, body } = call();
    expect(url.pathname).toBe("/calendar/v3/calendars/primary/events");
    expect(url.searchParams.get("conferenceDataVersion")).toBe("1");
    expect(url.searchParams.get("sendUpdates")).toBe("none");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(body.conferenceData).toEqual({ createRequest: { requestId: "req-1", conferenceSolutionKey: { type: "hangoutsMeet" } } });
  });

  it("interviewer as a guest: sendUpdates=all is passed through", async () => {
    fetchMock.mockResolvedValue(reply(200, { id: "ev1" }));
    await insertEvent({ accessToken: "t", calendarId: "primary", event: event({ guestEmail: "maria@agency.test" }), sendUpdates: "all" });
    expect(call().url.searchParams.get("sendUpdates")).toBe("all");
  });

  it("a pending Meet link is read again; none after 3 reads → the event is deleted and no_meet thrown", async () => {
    const sleep = vi.fn(async () => {});
    fetchMock
      .mockResolvedValueOnce(reply(200, { id: "ev1", conferenceData: { createRequest: { status: { statusCode: "pending" } } } }))
      .mockResolvedValueOnce(reply(200, { id: "ev1", conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.google.com/x" }] } }));
    expect((await insertEvent({ accessToken: "t", calendarId: "primary", event: event({ meetRequestId: "r" }), sleep })).meetLink).toBe(
      "https://meet.google.com/x",
    );
    expect(call(1).init.method).toBe("GET");

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(reply(200, { id: "ev2" }));
    fetchMock.mockResolvedValueOnce(reply(200, { id: "ev2" }));
    fetchMock.mockResolvedValueOnce(reply(200, { id: "ev2" }));
    fetchMock.mockResolvedValueOnce(reply(200, { id: "ev2" }));
    fetchMock.mockResolvedValueOnce(reply(204, {}));
    await expect(insertEvent({ accessToken: "t", calendarId: "primary", event: event({ meetRequestId: "r" }), sleep })).rejects.toMatchObject({
      code: "no_meet",
    });
    expect(call(4).init.method).toBe("DELETE");
  });

  it("patch sends PATCH to the event; 404 → not_found", async () => {
    fetchMock.mockResolvedValueOnce(reply(200, { id: "ev1", hangoutLink: "https://meet.google.com/m" }));
    await patchEvent({ accessToken: "t", calendarId: "primary", eventId: "ev1", event: { start: { dateTime: "x" } } });
    expect(call().init.method).toBe("PATCH");
    expect(call().url.pathname).toBe("/calendar/v3/calendars/primary/events/ev1");
    fetchMock.mockResolvedValueOnce(reply(404, {}));
    await expect(patchEvent({ accessToken: "t", calendarId: "primary", eventId: "gone", event: {} })).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete: 204 ok, an event already gone (404 / 410) also ok, 500 throws", async () => {
    fetchMock.mockResolvedValueOnce(reply(204, {})).mockResolvedValueOnce(reply(410, {})).mockResolvedValueOnce(reply(500, {}));
    await deleteEvent({ accessToken: "t", calendarId: "primary", eventId: "ev1" });
    await deleteEvent({ accessToken: "t", calendarId: "primary", eventId: "ev1" });
    await expect(deleteEvent({ accessToken: "t", calendarId: "primary", eventId: "ev1" })).rejects.toMatchObject({ code: "unreachable" });
    expect(call().init.method).toBe("DELETE");
  });

  it("meetLinkOf: hangoutLink first, then the video entry point", () => {
    expect(meetLinkOf({ hangoutLink: "https://meet.google.com/a" })).toBe("https://meet.google.com/a");
    expect(meetLinkOf({ conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:1" }] } })).toBeNull();
  });
});
