// Items 93 + 94 (owner, Dec 24, 2026): Forgot password for admin and applicant accounts only. The API checks the
// account's role and status at request, verify and save; the code is checked here with a throwaway Auth client, the
// recovery session is ended at once and the browser gets only a one-time ticket; the save sets the password through
// the admin API (Supabase then deletes every session of the account). Made-up accounts only.
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn() }));
vi.mock("../src/lib/svcClient.js", () => ({ extractResume: vi.fn(), matchResume: vi.fn() }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({
  supabaseAdmin: { auth: { getUser: vi.fn(), admin: { signOut: vi.fn(), updateUserById: vi.fn() } } },
  newAuthClient: vi.fn(),
}));

const { pool } = await import("../src/db/pool.js");
const { newAuthClient, supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { logger } = await import("../src/lib/logger.js");
const { app } = await import("../src/app.js");
const { resetRequestLimitStore, resetSaveLimitStore, resetVerifyLimitStore } = await import(
  "../src/modules/password-reset/password-reset.routes.js"
);
const { _forgetTickets, _ticketsOf, TICKET_TTL_MS } = await import("../src/modules/password-reset/password-reset.service.js");

const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01";
const APPLICANT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02";
const HR_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03";
const CLIENT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04";
const OTHER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa05";
const ADMIN_EMAIL = "admin@vera.test";
const APPLICANT_EMAIL = "applicant@vera.test";
const HR_EMAIL = "hr@vera.test";
const CLIENT_EMAIL = "client@vera.test";
const PENDING_EMAIL = "pending@vera.test"; // signed up, never entered the code: an auth.users row, no user_account
const CODE = "482913";
const PASSWORD = "NewPass2026";
const ACCESS_TOKEN = "recovery-access-token-0001";
const REFRESH_TOKEN = "recovery-refresh-token-0001";

const MESSAGES = {
  noAccount: "No account uses this email.",
  adminManaged: "Your password is managed by the admin. Please contact the admin.",
  contactAdmin: "Please contact the admin.",
  wrongCode: "The code is wrong or has expired. Check it, or send a new code.",
  expired: "This reset has expired. Please start again.",
  tooMany: "Too many tries. Wait a few minutes and try again.",
  connection: "Connection problem. Please try again.",
};

const flat = (sql) => sql.replace(/\s+/g, " ").trim();
const NETWORK = { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" };
const OTP_EXPIRED = { name: "AuthApiError", status: 403, code: "otp_expired", message: "Token has expired or is invalid" };

let accounts; // lower-case email → the user_account row
let queries;
const authClient = { auth: { resetPasswordForEmail: vi.fn(), verifyOtp: vi.fn() } };

const logged = [];
for (const level of ["trace", "debug", "info", "warn", "error", "fatal"]) {
  vi.spyOn(logger, level).mockImplementation((...args) => {
    logged.push(args);
  });
}
const consoleSpies = ["log", "info", "warn", "error"].map((level) => vi.spyOn(console, level).mockImplementation(() => {}));

function account(userId, email, role, accountStatus = "active") {
  return { userId, email, role, fullName: null, accountStatus };
}

beforeEach(() => {
  vi.clearAllMocks();
  logged.length = 0;
  _forgetTickets();
  resetRequestLimitStore.resetAll();
  resetVerifyLimitStore.resetAll();
  resetSaveLimitStore.resetAll();
  queries = [];
  accounts = {
    [ADMIN_EMAIL]: account(ADMIN_ID, ADMIN_EMAIL, "admin"),
    [APPLICANT_EMAIL]: account(APPLICANT_ID, APPLICANT_EMAIL, "applicant"),
    [HR_EMAIL]: account(HR_ID, HR_EMAIL, "hr"),
    [CLIENT_EMAIL]: account(CLIENT_ID, CLIENT_EMAIL, "client"),
  };
  pool.query.mockImplementation(async (sql, params) => {
    const s = flat(sql);
    queries.push({ sql: s, params });
    // lower(email) = lower($1): the mock compares the way Postgres would
    if (s.includes("from public.user_account where lower(email) = lower($1)")) {
      const row = accounts[String(params[0]).toLowerCase()];
      return { rows: row ? [{ userId: row.userId, role: row.role, accountStatus: row.accountStatus }] : [] };
    }
    if (s.includes("from auth.users where lower(email) = lower($1)")) {
      const email = String(params[0]).toLowerCase();
      return { rows: [{ exists: email === PENDING_EMAIL || Boolean(accounts[email]) }] };
    }
    if (s.includes("from public.user_account where user_account_id = $1")) {
      const row = Object.values(accounts).find((a) => a.userId === params[0]);
      return { rows: row ? [row] : [] };
    }
    return { rows: [] };
  });
  newAuthClient.mockReturnValue(authClient);
  authClient.auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
  authClient.auth.verifyOtp.mockImplementation(async ({ email }) => ({
    data: {
      user: { id: accounts[email]?.userId ?? OTHER_ID },
      session: { access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, expires_in: 3600 },
    },
    error: null,
  }));
  supabaseAdmin.auth.admin.signOut.mockResolvedValue({ data: null, error: null });
  supabaseAdmin.auth.admin.updateUserById.mockResolvedValue({ data: { user: {} }, error: null });
});

afterEach(() => vi.useRealTimers());

const post = (step, body) => request(app).post(`/api/auth/password-reset/${step}`).send(body);
const ask = (email) => post("request", { email });
const check = (email, code = CODE) => post("verify", { email, code });
const save = (ticket, password = PASSWORD, confirmPassword = password) => post("save", { ticket, password, confirmPassword });

async function ticketFor(email) {
  const res = await check(email);
  expect(res.status).toBe(200);
  return res.body.data.ticket;
}

const errorOf = (res) => res.body.error;

describe("POST /api/auth/password-reset/request", () => {
  it.each([
    ["admin", ADMIN_EMAIL],
    ["applicant", APPLICANT_EMAIL],
  ])("an active %s account: Supabase sends the code; the answer is { sent: true } and never the email", async (_role, email) => {
    const res = await ask(email);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { sent: true } });
    expect(JSON.stringify(res.body)).not.toContain(email);
    expect(newAuthClient).toHaveBeenCalledOnce();
    expect(authClient.auth.resetPasswordForEmail).toHaveBeenCalledOnce();
    expect(authClient.auth.resetPasswordForEmail).toHaveBeenCalledWith(email);
  });

  it("the email matches case-insensitively in user_account (lower(email) = lower($1)); Supabase gets it lower-cased", async () => {
    const res = await ask("  Admin@Vera.Test ");
    expect(res.status).toBe(200);
    const lookup = queries.find((q) => q.sql.includes("from public.user_account where lower(email) = lower($1)"));
    expect(lookup.params).toEqual([ADMIN_EMAIL]);
    expect(authClient.auth.resetPasswordForEmail).toHaveBeenCalledWith(ADMIN_EMAIL);
  });

  it.each([
    ["HR", HR_EMAIL],
    ["client", CLIENT_EMAIL],
    ["HR (any letter case)", "HR@Vera.Test"],
  ])("a %s account is refused: the admin manages its password; no code is sent", async (_role, email) => {
    const res = await ask(email);
    expect(res.status).toBe(403);
    expect(errorOf(res)).toEqual({ code: "ADMIN_MANAGED", message: MESSAGES.adminManaged });
    expect(authClient.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("a deactivated HR account still hears that the admin manages its password (role first)", async () => {
    accounts[HR_EMAIL].accountStatus = "inactive";
    const res = await ask(HR_EMAIL);
    expect(errorOf(res).code).toBe("ADMIN_MANAGED");
  });

  it.each([
    ["admin", ADMIN_EMAIL],
    ["applicant", APPLICANT_EMAIL],
  ])("a deactivated %s account → 'Please contact the admin.'; no code is sent", async (_role, email) => {
    accounts[email].accountStatus = "inactive";
    const res = await ask(email);
    expect(res.status).toBe(403);
    expect(errorOf(res)).toEqual({ code: "CONTACT_ADMIN", message: MESSAGES.contactAdmin });
    expect(authClient.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("an applicant who never finished sign-up (auth.users only, matched case-insensitively) → 'Please contact the admin.'", async () => {
    const res = await ask("Pending@Vera.Test");
    expect(res.status).toBe(403);
    expect(errorOf(res)).toEqual({ code: "CONTACT_ADMIN", message: MESSAGES.contactAdmin });
    const lookup = queries.find((q) => q.sql.includes("from auth.users where lower(email) = lower($1)"));
    expect(lookup.params).toEqual([PENDING_EMAIL]);
    expect(authClient.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("an unknown email → 404 'No account uses this email.'; no code is sent", async () => {
    const res = await ask("nobody@vera.test");
    expect(res.status).toBe(404);
    expect(errorOf(res)).toEqual({ code: "NOT_FOUND", message: MESSAGES.noAccount });
    expect(authClient.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["an empty body", {}],
    ["no email", { email: "" }],
    ["not an email", { email: "not-an-email" }],
    ["an extra key", { email: ADMIN_EMAIL, role: "admin" }],
  ])("%s → 400, nothing read or sent", async (_label, body) => {
    const res = await post("request", body);
    expect(res.status).toBe(400);
    expect(queries).toEqual([]);
    expect(authClient.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it.each([
    ["Supabase's own limit (429)", { name: "AuthApiError", status: 429, code: "over_email_send_rate_limit", message: "x" }, 429, "BUSINESS_RULE", MESSAGES.tooMany],
    ["a lost network", NETWORK, 503, "CONNECTION", MESSAGES.connection],
    ["a timeout (408)", { name: "AuthApiError", status: 408, message: "timeout" }, 503, "CONNECTION", MESSAGES.connection],
    ["a 5xx", { name: "AuthApiError", status: 500, message: "x" }, 503, "CONNECTION", MESSAGES.connection],
    ["another refusal", { name: "AuthApiError", status: 400, code: "validation_failed", message: "x" }, 502, "AUTH_PROVIDER", "We couldn't send the code. Please try again."],
  ])("%s → %i", async (_label, error, status, code, message) => {
    authClient.auth.resetPasswordForEmail.mockResolvedValue({ data: null, error });
    const res = await ask(ADMIN_EMAIL);
    expect(res.status).toBe(status);
    expect(errorOf(res)).toEqual({ code, message });
  });
});

describe("POST /api/auth/password-reset/verify", () => {
  it("a correct code: checked by the API with a throwaway client; the recovery session is ended at once; the answer is only a ticket", async () => {
    const res = await check(ADMIN_EMAIL);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data)).toEqual(["ticket"]);
    expect(res.body.data.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 random bytes
    const text = JSON.stringify(res.body);
    for (const secret of [ACCESS_TOKEN, REFRESH_TOKEN, ADMIN_EMAIL, CODE]) expect(text).not.toContain(secret);
    expect(authClient.auth.verifyOtp).toHaveBeenCalledWith({ email: ADMIN_EMAIL, token: CODE, type: "recovery" });
    expect(supabaseAdmin.auth.admin.signOut).toHaveBeenCalledOnce();
    expect(supabaseAdmin.auth.admin.signOut).toHaveBeenCalledWith(ACCESS_TOKEN, "local");
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled(); // nothing changes until Save
    expect(_ticketsOf(ADMIN_ID)).toBe(1);
  });

  it.each([
    ["HR", HR_EMAIL, "ADMIN_MANAGED"],
    ["client", CLIENT_EMAIL, "ADMIN_MANAGED"],
    ["an unfinished sign-up", PENDING_EMAIL, "CONTACT_ADMIN"],
    ["an unknown email", "nobody@vera.test", "NOT_FOUND"],
  ])("%s is refused again at verify, before Supabase checks any code (e.g. a code from Supabase's own endpoint)", async (_label, email, code) => {
    const res = await check(email);
    expect(errorOf(res).code).toBe(code);
    expect(authClient.auth.verifyOtp).not.toHaveBeenCalled();
    expect(supabaseAdmin.auth.admin.signOut).not.toHaveBeenCalled();
  });

  it("an account deactivated after the code was sent is refused at verify", async () => {
    expect((await ask(APPLICANT_EMAIL)).status).toBe(200);
    accounts[APPLICANT_EMAIL].accountStatus = "inactive";
    const res = await check(APPLICANT_EMAIL);
    expect(errorOf(res)).toEqual({ code: "CONTACT_ADMIN", message: MESSAGES.contactAdmin });
    expect(authClient.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it.each([
    ["a wrong code", OTP_EXPIRED],
    ["an expired code (older than the Email OTP Expiration)", { ...OTP_EXPIRED }],
    ["a refused code (400)", { name: "AuthApiError", status: 400, code: "bad_code", message: "x" }],
  ])("%s → 400 WRONG_CODE (the sign-up message); no ticket", async (_label, error) => {
    authClient.auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error });
    const res = await check(ADMIN_EMAIL);
    expect(res.status).toBe(400);
    expect(errorOf(res)).toEqual({ code: "WRONG_CODE", message: MESSAGES.wrongCode });
    expect(_ticketsOf(ADMIN_ID)).toBe(0);
  });

  it.each([
    ["Supabase's own limit (429)", { name: "AuthApiError", status: 429, message: "x" }, 429, "BUSINESS_RULE"],
    ["a lost network", NETWORK, 503, "CONNECTION"],
    ["a 5xx", { name: "AuthApiError", status: 502, message: "x" }, 503, "CONNECTION"],
  ])("%s → %i; no ticket", async (_label, error, status, code) => {
    authClient.auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error });
    const res = await check(ADMIN_EMAIL);
    expect(res.status).toBe(status);
    expect(errorOf(res).code).toBe(code);
    expect(_ticketsOf(ADMIN_ID)).toBe(0);
  });

  it.each([
    ["5 digits", "12345"],
    ["letters", "abcdef"],
    ["7 digits", "1234567"],
  ])("a code of %s → 400 before anything is read", async (_label, code) => {
    const res = await check(ADMIN_EMAIL, code);
    expect(res.status).toBe(400);
    expect(queries).toEqual([]);
    expect(authClient.auth.verifyOtp).not.toHaveBeenCalled();
  });

  it("the recovery session could not be ended: logged with the user id only, and the ticket is still given", async () => {
    supabaseAdmin.auth.admin.signOut.mockResolvedValue({ data: null, error: NETWORK });
    const res = await check(ADMIN_EMAIL);
    expect(res.status).toBe(200);
    expect(logger.warn).toHaveBeenCalledWith(
      { userId: ADMIN_ID, name: NETWORK.name, code: undefined, status: 0 },
      "password reset: recovery session not ended",
    );
  });

  it("a code that signs in another user: the session is ended, no ticket, 'Please contact the admin.'", async () => {
    authClient.auth.verifyOtp.mockResolvedValue({
      data: { user: { id: OTHER_ID }, session: { access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN } },
      error: null,
    });
    const res = await check(ADMIN_EMAIL);
    expect(errorOf(res).code).toBe("CONTACT_ADMIN");
    expect(supabaseAdmin.auth.admin.signOut).toHaveBeenCalledWith(ACCESS_TOKEN, "local");
    expect(_ticketsOf(ADMIN_ID)).toBe(0);
    expect(_ticketsOf(OTHER_ID)).toBe(0);
  });

  it("one live ticket per account: a second correct code replaces the first ticket", async () => {
    const first = await ticketFor(ADMIN_EMAIL);
    const second = await ticketFor(ADMIN_EMAIL);
    expect(second).not.toBe(first);
    expect(_ticketsOf(ADMIN_ID)).toBe(1);
    const old = await save(first);
    expect(old.status).toBe(400);
    expect(errorOf(old)).toEqual({ code: "RESET_EXPIRED", message: MESSAGES.expired });
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect((await save(second)).status).toBe(200);
  });
});

describe("POST /api/auth/password-reset/save", () => {
  it.each([
    ["admin", ADMIN_EMAIL, ADMIN_ID],
    ["applicant", APPLICANT_EMAIL, APPLICANT_ID],
  ])("end to end for an %s: request → verify → save; the password is set by the admin API only (Supabase ends every session)", async (_role, email, userId) => {
    expect((await ask(email)).status).toBe(200);
    const ticket = await ticketFor(email);
    const res = await save(ticket);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { passwordChanged: true } });
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledOnce();
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledWith(userId, { password: PASSWORD });
    // the one session the reset made was ended at verify; no new session is ever made
    expect(supabaseAdmin.auth.admin.signOut).toHaveBeenCalledOnce();
    expect(authClient.auth.verifyOtp).toHaveBeenCalledOnce();
    // the account is read again at the save
    expect(queries.some((q) => q.sql.includes("from public.user_account where user_account_id = $1") && q.params[0] === userId)).toBe(true);
    expect(_ticketsOf(userId)).toBe(0);
    const again = await save(ticket); // one use
    expect(errorOf(again)).toEqual({ code: "RESET_EXPIRED", message: MESSAGES.expired });
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledOnce();
  });

  it.each([
    ["HR", "hr"],
    ["client", "client"],
  ])("an account that is %s at the save (role read again) is refused; nothing is set and its ticket ends", async (_label, role) => {
    const ticket = await ticketFor(APPLICANT_EMAIL);
    accounts[APPLICANT_EMAIL].role = role;
    const res = await save(ticket);
    expect(res.status).toBe(403);
    expect(errorOf(res)).toEqual({ code: "ADMIN_MANAGED", message: MESSAGES.adminManaged });
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect(_ticketsOf(APPLICANT_ID)).toBe(0);
  });

  it("an account deactivated between verify and save is refused; nothing is set", async () => {
    const ticket = await ticketFor(ADMIN_EMAIL);
    accounts[ADMIN_EMAIL].accountStatus = "inactive";
    const res = await save(ticket);
    expect(errorOf(res)).toEqual({ code: "CONTACT_ADMIN", message: MESSAGES.contactAdmin });
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it("an account removed between verify and save is refused", async () => {
    const ticket = await ticketFor(ADMIN_EMAIL);
    delete accounts[ADMIN_EMAIL];
    const res = await save(ticket);
    expect(errorOf(res).code).toBe("CONTACT_ADMIN");
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it("an unknown ticket → 400 RESET_EXPIRED", async () => {
    const res = await save("not-a-ticket");
    expect(errorOf(res)).toEqual({ code: "RESET_EXPIRED", message: MESSAGES.expired });
    expect(queries).toEqual([]);
  });

  it("a ticket lasts 10 minutes: just before, the save works; at 10 minutes it is expired", async () => {
    expect(TICKET_TTL_MS).toBe(600_000);
    const start = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(start);
    const late = await ticketFor(ADMIN_EMAIL);
    const onTime = await ticketFor(APPLICANT_EMAIL);
    now.mockReturnValue(start + TICKET_TTL_MS - 1);
    expect((await save(onTime)).status).toBe(200);
    now.mockReturnValue(start + TICKET_TTL_MS);
    const res = await save(late);
    expect(errorOf(res)).toEqual({ code: "RESET_EXPIRED", message: MESSAGES.expired });
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledOnce();
    now.mockRestore();
  });

  it("a save deletes every ticket of that account and no other account's", async () => {
    const adminTicket = await ticketFor(ADMIN_EMAIL);
    const applicantTicket = await ticketFor(APPLICANT_EMAIL);
    expect((await save(adminTicket)).status).toBe(200);
    expect(_ticketsOf(ADMIN_ID)).toBe(0);
    expect(_ticketsOf(APPLICANT_ID)).toBe(1);
    expect((await save(applicantTicket)).status).toBe(200);
    expect(_ticketsOf(APPLICANT_ID)).toBe(0);
  });

  it("passwords that do not match → 400 on confirmPassword; nothing is set; the ticket stays", async () => {
    const ticket = await ticketFor(ADMIN_EMAIL);
    const res = await save(ticket, PASSWORD, "NewPass2027");
    expect(res.status).toBe(400);
    expect(errorOf(res).details).toEqual([{ path: "confirmPassword", message: "Passwords do not match" }]);
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect(_ticketsOf(ADMIN_ID)).toBe(1);
  });

  it.each([
    ["too short", "abc123"],
    ["no number", "abcdefgh"],
    ["no letter", "12345678"],
  ])("a password %s → 400 with the sign-up rule's message; nothing is set", async (_label, password) => {
    const ticket = await ticketFor(ADMIN_EMAIL);
    const res = await save(ticket, password);
    expect(res.status).toBe(400);
    expect(errorOf(res).details).toEqual([{ path: "password", message: "At least 8 characters with a letter and a number" }]);
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
  });

  it("72 characters is the limit (Supabase's, at sign-up too): 73 → 400, 72 → saved", async () => {
    const ticket = await ticketFor(ADMIN_EMAIL);
    const long = await save(ticket, `a1${"b".repeat(71)}`);
    expect(errorOf(long).details).toEqual([{ path: "password", message: "Use at most 72 characters" }]);
    expect((await save(ticket, `a1${"b".repeat(70)}`)).status).toBe(200);
  });

  it("Supabase finds the password too weak → 400 with its message; the ticket stays for another password", async () => {
    const ticket = await ticketFor(ADMIN_EMAIL);
    supabaseAdmin.auth.admin.updateUserById.mockResolvedValueOnce({ data: null, error: { name: "AuthWeakPasswordError", status: 422, code: "weak_password", message: "x" } });
    const weak = await save(ticket);
    expect(weak.status).toBe(400);
    expect(errorOf(weak)).toEqual({ code: "VALIDATION_ERROR", message: "This password is too weak. Choose another one." });
    expect((await save(ticket, "Stronger2026pass")).status).toBe(200);
  });

  it("a lost network at the save → 503 CONNECTION; the ticket stays, and pressing Save again finishes it", async () => {
    const ticket = await ticketFor(ADMIN_EMAIL);
    supabaseAdmin.auth.admin.updateUserById.mockResolvedValueOnce({ data: null, error: NETWORK });
    const lost = await save(ticket);
    expect(lost.status).toBe(503);
    expect(errorOf(lost)).toEqual({ code: "CONNECTION", message: MESSAGES.connection });
    expect(_ticketsOf(ADMIN_ID)).toBe(1);
    const retry = await save(ticket);
    expect(retry.status).toBe(200);
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledTimes(2);
    expect(_ticketsOf(ADMIN_ID)).toBe(0);
  });

  it("another Supabase refusal → 502; nothing else happens", async () => {
    const ticket = await ticketFor(ADMIN_EMAIL);
    supabaseAdmin.auth.admin.updateUserById.mockResolvedValueOnce({ data: null, error: { name: "AuthApiError", status: 400, code: "x", message: "x" } });
    const res = await save(ticket);
    expect(res.status).toBe(502);
    expect(errorOf(res)).toEqual({ code: "AUTH_PROVIDER", message: "We couldn't change the password. Please try again." });
  });

  it.each([
    ["no ticket", { password: PASSWORD, confirmPassword: PASSWORD }],
    ["an extra key", { ticket: "t", password: PASSWORD, confirmPassword: PASSWORD, email: ADMIN_EMAIL }],
  ])("%s → 400", async (_label, body) => {
    const res = await post("save", body);
    expect(res.status).toBe(400);
    expect(supabaseAdmin.auth.admin.updateUserById).not.toHaveBeenCalled();
  });
});

describe("rate limits (per visitor and minute)", () => {
  it("request: 5, then 429 'Too many tries…'", async () => {
    for (let i = 0; i < 5; i += 1) expect((await post("request", {})).status).toBe(400);
    const stopped = await post("request", {});
    expect(stopped.status).toBe(429);
    expect(errorOf(stopped)).toEqual({ code: "BUSINESS_RULE", message: MESSAGES.tooMany });
  });

  it.each([
    ["verify", "verify"],
    ["save", "save"],
  ])("%s: 10, then 429", async (_label, step) => {
    for (let i = 0; i < 10; i += 1) expect((await post(step, {})).status).toBe(400);
    const stopped = await post(step, {});
    expect(stopped.status).toBe(429);
    expect(errorOf(stopped)).toEqual({ code: "BUSINESS_RULE", message: MESSAGES.tooMany });
  });
});

describe("logs and answers carry no email, code, ticket, token or password", () => {
  it("a full reset and every failure path", async () => {
    const answers = [];
    const keep = (res) => {
      answers.push(JSON.stringify(res.body));
      return res;
    };
    keep(await ask("Admin@Vera.Test"));
    const ticket = keep(await check(ADMIN_EMAIL)).body.data.ticket;
    keep(await save(ticket, PASSWORD, "Mismatch2026"));
    supabaseAdmin.auth.admin.updateUserById.mockResolvedValueOnce({ data: null, error: NETWORK });
    keep(await save(ticket));
    keep(await save(ticket));
    keep(await ask(HR_EMAIL));
    keep(await ask(PENDING_EMAIL));
    keep(await ask("nobody@vera.test"));
    authClient.auth.resetPasswordForEmail.mockResolvedValueOnce({ data: null, error: NETWORK });
    keep(await ask(APPLICANT_EMAIL));
    authClient.auth.verifyOtp.mockResolvedValueOnce({ data: { user: null, session: null }, error: OTP_EXPIRED });
    keep(await check(APPLICANT_EMAIL));
    supabaseAdmin.auth.admin.signOut.mockResolvedValueOnce({ data: null, error: NETWORK });
    keep(await check(APPLICANT_EMAIL));

    expect(logged.length).toBeGreaterThan(0); // the failures above were logged
    // pino-http's request lines hold the raw req / res; the app's serializers (src/app.js) print only these fields.
    const asPrinted = (_key, value) => {
      if (value?.constructor?.name === "ServerResponse") return { statusCode: value.statusCode };
      if (value?.constructor?.name === "IncomingMessage") return { method: value.method, url: value.url.split("?")[0] };
      return value;
    };
    const logText = JSON.stringify([logged, consoleSpies.map((spy) => spy.mock.calls)], asPrinted).toLowerCase();
    const secrets = [ADMIN_EMAIL, APPLICANT_EMAIL, HR_EMAIL, PENDING_EMAIL, "nobody@vera.test", CODE, ticket, PASSWORD, "mismatch2026", ACCESS_TOKEN, REFRESH_TOKEN];
    for (const secret of secrets) expect(logText).not.toContain(secret.toLowerCase());
    const answerText = answers.join("\n").toLowerCase();
    for (const secret of [ADMIN_EMAIL, APPLICANT_EMAIL, HR_EMAIL, PENDING_EMAIL, CODE, PASSWORD, ACCESS_TOKEN, REFRESH_TOKEN]) {
      expect(answerText).not.toContain(secret.toLowerCase());
    }
    const resetLines = logged.filter(([, message]) => String(message).startsWith("password reset:"));
    expect(resetLines.length).toBe(4); // send failed, code refused, session not ended, save failed
    for (const [fields] of resetLines) expect(Object.keys(fields).every((key) => ["userId", "name", "code", "status"].includes(key))).toBe(true);
  });
});
