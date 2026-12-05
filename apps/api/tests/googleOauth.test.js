// Decision 53: Google Calendar OAuth and calls with the stored token (env configured; fetch, db and Supabase mocked).
// Connect / disconnect are admin only (A14; HR 403, applicant 403). The callback trusts only the one-time state minted
// for an authenticated admin (CSRF), uses PKCE, refuses a missing refresh token or calendar permission, and never
// returns or redirects with a token. An expired / revoked token (Testing mode, 7 days) → Reconnect needed + 502.
import { randomBytes } from "node:crypto";

import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { account } from "./helpers.js";

const KEY = randomBytes(32).toString("base64");
vi.stubEnv("GOOGLE_CLIENT_ID", "client-id.apps.googleusercontent.com");
vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
vi.stubEnv("GOOGLE_REDIRECT_URI", "http://localhost:5000/api/admin/integrations/google/callback");
vi.stubEnv("TOKEN_ENCRYPTION_KEY", KEY);

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn() }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { encryptToken, decryptToken } = await import("../src/lib/tokenCrypto.js");
const { _forgetPendingStates } = await import("../src/modules/calendar/calendar.service.js");
const { callbackLimitStore } = await import("../src/modules/calendar/calendar.routes.js");
const { app } = await import("../src/app.js");

const ADMIN_ID = "11111111-1111-1111-1111-111111111111";
const SCOPE = "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/calendar.events";
const WEB = "http://localhost:5173/admin/settings?tab=calendar";

let role;
let minter; // the account read again at the callback
let connection;
let saved;
let deleted;
let errors;
let fetchMock;
let stamp = 0;

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const idToken = (email, verified = true) =>
  `h.${Buffer.from(JSON.stringify({ email, email_verified: verified })).toString("base64url")}.s`;
const tokenReply = (overrides = {}) =>
  reply(200, { refresh_token: "1//new-refresh", access_token: "ya29.access", expires_in: 3600, scope: SCOPE, id_token: idToken("agency@gmail.com"), ...overrides });
const storedConnection = (overrides = {}) => {
  stamp += 1;
  return {
    accountEmail: "agency@gmail.com",
    refreshTokenEncrypted: encryptToken("1//stored-refresh", KEY),
    calendarId: "primary",
    scopes: SCOPE,
    connectedBy: ADMIN_ID,
    connectedByName: "VERA Admin",
    connectedAt: new Date(Date.UTC(2026, 11, 5, 0, stamp)).toISOString(),
    lastOkAt: null,
    lastError: null,
    ...overrides,
  };
};

const call = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const fetchUrls = () => fetchMock.mock.calls.map(([url]) => String(url));

async function connectState() {
  const res = await call("post", "/api/admin/integrations/google/connect");
  expect(res.status).toBe(200);
  return new URL(res.body.data.url).searchParams.get("state");
}
const callback = (query) => request(app).get("/api/admin/integrations/google/callback").query(query);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  _forgetPendingStates();
  callbackLimitStore.resetAll();
  role = "admin";
  minter = { role: "admin", accountStatus: "active" };
  connection = null;
  saved = null;
  deleted = false;
  errors = [];
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: ADMIN_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("select role, account_status")) return { rows: minter ? [minter] : [] };
    if (sql.includes("from public.user_account")) return { rows: [account({ role, email: "maria@agency.test" })] };
    if (sql.includes("from public.google_calendar_connection c")) return { rows: connection ? [connection] : [] };
    if (sql.includes("insert into public.google_calendar_connection")) {
      saved = { accountEmail: params[0], refreshTokenEncrypted: params[1], scopes: params[2], connectedBy: params[3] };
      // the row the database now holds: new token, new connected_at, last_error cleared (saveConnection)
      connection = storedConnection({ ...saved, lastError: null });
      return { rows: [] };
    }
    if (sql.includes("delete from public.google_calendar_connection")) {
      deleted = true;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("set last_error = $1")) {
      errors.push(params[0]);
      if (connection) connection.lastError = params[0];
      return { rows: [] };
    }
    if (sql.includes("from public.system_setting")) return { rows: [] };
    return { rows: [] };
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("connect (admin only)", () => {
  it("HR and applicants get 403; nothing is minted", async () => {
    role = "hr";
    expect((await call("post", "/api/admin/integrations/google/connect")).status).toBe(403);
    expect((await call("delete", "/api/admin/integrations/google")).status).toBe(403);
    role = "applicant";
    expect((await call("post", "/api/admin/integrations/google/connect")).status).toBe(403);
  });

  it("the admin gets the Google URL: state, PKCE S256, offline + consent, the minimal scopes", async () => {
    const res = await call("post", "/api/admin/integrations/google/connect");
    const url = new URL(res.body.data.url);
    expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:5000/api/admin/integrations/google/callback");
    expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/calendar.events");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("callback", () => {
  it("stores the account with the refresh token encrypted and redirects to Settings (no token anywhere)", async () => {
    const state = await connectState();
    fetchMock.mockResolvedValueOnce(tokenReply());
    const res = await callback({ code: "auth-code", state });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`${WEB}&calendar=connected`);
    expect(saved.accountEmail).toBe("agency@gmail.com");
    expect(saved.connectedBy).toBe(ADMIN_ID);
    expect(saved.refreshTokenEncrypted.startsWith("v1:")).toBe(true);
    expect(saved.refreshTokenEncrypted).not.toContain("new-refresh");
    expect(decryptToken(saved.refreshTokenEncrypted, KEY)).toBe("1//new-refresh");
    expect(res.headers.location).not.toMatch(/refresh|access|ya29/);
    // the code exchange sent the PKCE verifier
    const body = Object.fromEntries(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ code: "auth-code", grant_type: "authorization_code" });
    expect(body.code_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("a state is used once: the second callback → state_expired, no Google call", async () => {
    const state = await connectState();
    fetchMock.mockResolvedValueOnce(tokenReply());
    await callback({ code: "c", state });
    const again = await callback({ code: "c", state });
    expect(again.headers.location).toBe(`${WEB}&calendar=error&reason=state_expired`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a state lost by an API restart or never minted (CSRF) → state_expired, nothing stored", async () => {
    const state = await connectState();
    _forgetPendingStates(); // what an API restart does
    const res = await callback({ code: "c", state });
    expect(res.headers.location).toBe(`${WEB}&calendar=error&reason=state_expired`);
    expect((await callback({ code: "c", state: "forged-state" })).headers.location).toBe(`${WEB}&calendar=error&reason=state_expired`);
    expect((await callback({ code: "c" })).headers.location).toBe(`${WEB}&calendar=error&reason=state_expired`);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(saved).toBeNull();
  });

  it("a state older than 10 minutes → state_expired", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-10T01:00:00Z"), toFake: ["Date"] });
    const state = await connectState();
    vi.setSystemTime(new Date("2026-12-10T01:10:01Z"));
    expect((await callback({ code: "c", state })).headers.location).toBe(`${WEB}&calendar=error&reason=state_expired`);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Google's error (access denied) → access_denied", async () => {
    const state = await connectState();
    expect((await callback({ error: "access_denied", state })).headers.location).toBe(`${WEB}&calendar=error&reason=access_denied`);
  });

  it("the admin who started is no longer an active admin → not_admin, the code is never exchanged", async () => {
    const state = await connectState();
    minter = { role: "hr", accountStatus: "active" };
    expect((await callback({ code: "c", state })).headers.location).toBe(`${WEB}&calendar=error&reason=not_admin`);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no refresh token, the calendar box unticked, or no verified email → refused, nothing stored", async () => {
    let state = await connectState();
    fetchMock.mockResolvedValueOnce(tokenReply({ refresh_token: undefined }));
    expect((await callback({ code: "c", state })).headers.location).toBe(`${WEB}&calendar=error&reason=no_refresh_token`);
    state = await connectState();
    fetchMock.mockResolvedValueOnce(tokenReply({ scope: "openid https://www.googleapis.com/auth/userinfo.email" }));
    expect((await callback({ code: "c", state })).headers.location).toBe(`${WEB}&calendar=error&reason=calendar_permission_missing`);
    state = await connectState();
    fetchMock.mockResolvedValueOnce(tokenReply({ id_token: idToken("agency@gmail.com", false) }));
    expect((await callback({ code: "c", state })).headers.location).toBe(`${WEB}&calendar=error&reason=email_missing`);
    expect(saved).toBeNull();
  });

  it("more than 10 callbacks a minute from one address → too_many_attempts, the state is not even read", async () => {
    for (let i = 0; i < 10; i += 1) await callback({ code: "c", state: `guess-${i}` });
    const state = await connectState();
    expect((await callback({ code: "c", state })).headers.location).toBe(`${WEB}&calendar=error&reason=too_many_attempts`);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a failed code exchange → exchange_failed", async () => {
    const state = await connectState();
    fetchMock.mockResolvedValueOnce(reply(400, { error: "invalid_grant" }));
    expect((await callback({ code: "c", state })).headers.location).toBe(`${WEB}&calendar=error&reason=exchange_failed`);
  });

  it("Change account: the previous token is revoked after the new one is stored", async () => {
    connection = storedConnection();
    const state = await connectState();
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(reply(200, {}));
    await callback({ code: "c", state });
    expect(saved).not.toBeNull();
    expect(fetchUrls()[1]).toBe("https://oauth2.googleapis.com/revoke");
    expect(Object.fromEntries(fetchMock.mock.calls[1][1].body)).toEqual({ token: "1//stored-refresh" });
  });
});

describe("disconnect (admin)", () => {
  it("deletes the row and revokes the token at Google", async () => {
    connection = storedConnection();
    fetchMock.mockResolvedValueOnce(reply(200, {}));
    const res = await call("delete", "/api/admin/integrations/google");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ disconnected: true });
    expect(deleted).toBe(true);
    expect(fetchUrls()).toEqual(["https://oauth2.googleapis.com/revoke"]);
  });
});

describe("calls with the stored token (Send test invite)", () => {
  it("refreshes the access token, creates the event with Meet and the staff guest (sendUpdates=all)", async () => {
    connection = storedConnection();
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "ya29.fresh", expires_in: 3600 }))
      .mockResolvedValueOnce(reply(200, { id: "ev1", hangoutLink: "https://meet.google.com/abc-defg-hij", htmlLink: "https://calendar.google.com/ev1" }));
    role = "hr";
    const res = await call("post", "/api/admin/integrations/google/test-invite");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ eventLink: "https://calendar.google.com/ev1", meetLink: "https://meet.google.com/abc-defg-hij", sentTo: "maria@agency.test" });
    expect(Object.fromEntries(fetchMock.mock.calls[0][1].body)).toMatchObject({ grant_type: "refresh_token", refresh_token: "1//stored-refresh" });
    const [url, init] = fetchMock.mock.calls[1];
    expect(new URL(url).searchParams.get("sendUpdates")).toBe("all");
    expect(init.headers.Authorization).toBe("Bearer ya29.fresh");
    const event = JSON.parse(init.body);
    expect(event.attendees).toEqual([{ email: "maria@agency.test" }]);
    expect(event.conferenceData.createRequest.conferenceSolutionKey).toEqual({ type: "hangoutsMeet" });
    expect(JSON.stringify(res.body)).not.toMatch(/ya29|refresh/);
  });

  it("an expired / revoked token (Testing mode, 7 days): last_error invalid_grant, 502 'reconnect', status Reconnect needed", async () => {
    connection = storedConnection();
    fetchMock.mockResolvedValueOnce(reply(400, { error: "invalid_grant" }));
    const res = await call("post", "/api/admin/integrations/google/test-invite");
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual({
      code: "CALENDAR_UNAVAILABLE",
      message: "Google Calendar must be reconnected by the admin (System Settings → Google Calendar).",
    });
    expect(errors).toEqual(["invalid_grant"]);

    const status = await call("get", "/api/admin/integrations/google");
    expect(status.body.data.state).toBe("reconnect_needed");
    expect(status.body.data).not.toHaveProperty("refreshTokenEncrypted");
    // the next call does not try Google again until the admin reconnects
    expect((await call("post", "/api/admin/integrations/google/test-invite")).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a reconnect clears it: invalid_grant → reconnect_needed → callback success → connected, and the next insert calls Google", async () => {
    connection = storedConnection();
    fetchMock.mockResolvedValueOnce(reply(400, { error: "invalid_grant" }));
    expect((await call("post", "/api/admin/integrations/google/test-invite")).status).toBe(502);
    expect((await call("get", "/api/admin/integrations/google")).body.data.state).toBe("reconnect_needed");

    const state = await connectState();
    fetchMock.mockResolvedValueOnce(tokenReply()).mockResolvedValueOnce(reply(200, {})); // code exchange, old token revoked
    expect((await callback({ code: "c", state })).headers.location).toBe(`${WEB}&calendar=connected`);
    const status = await call("get", "/api/admin/integrations/google");
    expect(status.body.data.state).toBe("connected");
    expect(status.body.data.lastError).toBeNull();

    fetchMock.mockClear();
    fetchMock
      .mockResolvedValueOnce(reply(200, { access_token: "ya29.after-reconnect", expires_in: 3600 }))
      .mockResolvedValueOnce(reply(200, { id: "ev9", hangoutLink: "https://meet.google.com/new-link", htmlLink: "https://cal/ev9" }));
    expect((await call("post", "/api/admin/integrations/google/test-invite")).status).toBe(200);
    expect(Object.fromEntries(fetchMock.mock.calls[0][1].body)).toMatchObject({ refresh_token: "1//new-refresh" });
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer ya29.after-reconnect");
  });

  it("Google unreachable → 502 'not reachable', the short code recorded", async () => {
    connection = storedConnection();
    fetchMock.mockResolvedValueOnce(reply(200, { access_token: "a", expires_in: 3600 })).mockResolvedValueOnce(reply(503, {}));
    const res = await call("post", "/api/admin/integrations/google/test-invite");
    expect(res.status).toBe(502);
    expect(res.body.error.message).toBe("Google Calendar is not reachable. Try again.");
    expect(errors).toEqual(["unreachable 503"]);
  });

  it("a token that the current key cannot read (key changed) → reconnect needed", async () => {
    connection = storedConnection({ refreshTokenEncrypted: encryptToken("x", randomBytes(32).toString("base64")) });
    const res = await call("post", "/api/admin/integrations/google/test-invite");
    expect(res.status).toBe(502);
    expect(errors[0]).toBe("token_unreadable");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
