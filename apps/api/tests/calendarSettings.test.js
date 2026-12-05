// Decision 53: the Google Calendar tab status and the calendar / interview-default settings (HR and admin, A14), on a
// server WITHOUT the Google keys: the status names the missing keys (names only), Connect answers 409, and a Google
// call answers 502 "not connected". Settings saves merge keys; defaults validate the reminders.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

let role;
let connection;
let settingsRow;
let remindersRow;
let poolSql;
let txSql;

const call = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  connection = null;
  settingsRow = { autoMeet: true, inviteWithNotice: false, addInterviewerGuest: true, defaultDurationMinutes: 45 };
  remindersRow = [1440, 30, 10];
  poolSql = [];
  txSql = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  const route = (list) => async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    list.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("from public.google_calendar_connection c")) return { rows: connection ? [connection] : [] };
    if (sql.includes("from public.system_setting")) {
      const value = params[0] === "calendar_settings" ? settingsRow : remindersRow;
      return { rows: value ? [{ value }] : [] };
    }
    return { rows: [] };
  };
  pool.query.mockImplementation(route(poolSql));
  txClient.query.mockImplementation(route(txSql));
});

describe("GET /api/admin/integrations/google", () => {
  it("not set up and not connected: the missing env key NAMES, the stored settings and default reminders", async () => {
    const res = await call("get", "/api/admin/integrations/google");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      configured: false,
      missingKeys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI", "TOKEN_ENCRYPTION_KEY"],
      state: "not_connected",
      accountEmail: null,
      calendarId: null,
      connectedAt: null,
      connectedByName: null,
      expiresAround: null,
      lastOkAt: null,
      lastError: null,
      settings: { autoMeet: true, inviteWithNotice: false, addInterviewerGuest: true },
      defaultDurationMinutes: 45,
      defaultReminders: [1440, 30, 10],
      emailEnabled: false,
    });
  });

  it("connected: account, who connected it, the Testing-mode end (7 days later); never the token", async () => {
    connection = {
      accountEmail: "agency@gmail.com",
      refreshTokenEncrypted: "v1:a:b:c",
      calendarId: "primary",
      connectedByName: "VERA Admin",
      connectedAt: "2026-12-10T02:00:00.000Z",
      lastOkAt: "2026-12-10T03:00:00.000Z",
      lastError: null,
    };
    const { body } = await call("get", "/api/admin/integrations/google");
    expect(body.data).toMatchObject({
      state: "connected",
      accountEmail: "agency@gmail.com",
      calendarId: "primary",
      connectedByName: "VERA Admin",
      expiresAround: "2026-12-17T02:00:00.000Z",
    });
    expect(JSON.stringify(body)).not.toContain("v1:a:b:c");
  });

  it("missing setting rows fall back to the defaults", async () => {
    settingsRow = null;
    remindersRow = null;
    const { body } = await call("get", "/api/admin/integrations/google");
    expect(body.data.settings).toEqual({ autoMeet: true, inviteWithNotice: true, addInterviewerGuest: false });
    expect(body.data.defaultDurationMinutes).toBe(30);
    expect(body.data.defaultReminders).toEqual([1440, 30, 10]);
  });

  it("applicants get 403", async () => {
    role = "applicant";
    expect((await call("get", "/api/admin/integrations/google")).status).toBe(403);
  });
});

describe("not set up on this server", () => {
  it("Connect (admin) → 409 naming the missing keys; nothing kept", async () => {
    role = "admin";
    const res = await call("post", "/api/admin/integrations/google/connect");
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(
      "Google Calendar is not set up on this server. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, TOKEN_ENCRYPTION_KEY in apps/api/.env.",
    );
  });

  it("Send test invite → 502 'not connected'", async () => {
    const res = await call("post", "/api/admin/integrations/google/test-invite");
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual({
      code: "CALENDAR_UNAVAILABLE",
      message: "Google Calendar is not connected. The admin connects it in System Settings → Google Calendar.",
    });
  });
});

describe("PUT /api/admin/integrations/google/settings (HR and admin)", () => {
  it("HR saves the three options in one merge (the default duration is kept)", async () => {
    const res = await call("put", "/api/admin/integrations/google/settings").send({ autoMeet: false, inviteWithNotice: true, addInterviewerGuest: false });
    expect(res.status).toBe(200);
    const write = poolSql.find((c) => c.sql.startsWith("insert into public.system_setting"));
    expect(write.sql).toContain("set setting_value = public.system_setting.setting_value || $3::jsonb");
    expect(write.params[0]).toBe("calendar_settings");
    expect(JSON.parse(write.params[2])).toEqual({ autoMeet: false, inviteWithNotice: true, addInterviewerGuest: false });
    expect(write.params[4]).toBe(account().userId);
  });

  it("a missing or non-boolean option → 400, nothing written; applicant 403", async () => {
    expect((await call("put", "/api/admin/integrations/google/settings").send({ autoMeet: "yes", inviteWithNotice: true, addInterviewerGuest: false })).status).toBe(400);
    expect((await call("put", "/api/admin/integrations/google/settings").send({ autoMeet: true })).status).toBe(400);
    expect(poolSql.some((c) => c.sql.startsWith("insert"))).toBe(false);
    role = "applicant";
    expect((await call("put", "/api/admin/integrations/google/settings").send({ autoMeet: true, inviteWithNotice: true, addInterviewerGuest: false })).status).toBe(403);
  });
});

describe("PUT /api/admin/interview-defaults (HR and admin)", () => {
  it("saves the duration (merged) and the reminders (largest first) in one transaction", async () => {
    const res = await call("put", "/api/admin/interview-defaults").send({ defaultDurationMinutes: 60, reminders: [10, 1440, 30] });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ defaultDurationMinutes: 60, reminders: [1440, 30, 10] });
    expect(withTransaction).toHaveBeenCalledTimes(1);
    const writes = txSql.filter((c) => c.sql.startsWith("insert into public.system_setting"));
    expect(writes.map((w) => w.params[0])).toEqual(["calendar_settings", "interview_default_reminders"]);
    expect(JSON.parse(writes[0].params[2])).toEqual({ defaultDurationMinutes: 60 });
    expect(JSON.parse(writes[1].params[1])).toEqual([1440, 30, 10]);
  });

  it("no reminders is allowed", async () => {
    expect((await call("put", "/api/admin/interview-defaults").send({ defaultDurationMinutes: 30, reminders: [] })).status).toBe(200);
  });

  it.each([
    [{ defaultDurationMinutes: 10, reminders: [] }, "duration under 15"],
    [{ defaultDurationMinutes: 300, reminders: [] }, "duration over 4 hours"],
    [{ defaultDurationMinutes: 30, reminders: [10, 20, 30, 40, 50, 60] }, "6 reminders"],
    [{ defaultDurationMinutes: 30, reminders: [30, 30] }, "a duplicate"],
    [{ defaultDurationMinutes: 30, reminders: [10081] }, "more than a week"],
    [{ defaultDurationMinutes: 30, reminders: [-5] }, "negative"],
    [{ defaultDurationMinutes: 30, reminders: [2.5] }, "not whole minutes"],
  ])("refuses %j (%s) with 400, nothing written", async (body) => {
    expect((await call("put", "/api/admin/interview-defaults").send(body)).status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});
