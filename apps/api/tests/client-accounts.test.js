// Decision 59: client accounts in User Management (HR and admin). Role always client, one company (company_user);
// decision 22 rules (edit = full name and password, never the email); deactivate = status then ban, activate = unban
// first. Owner condition 1: every :id route finds the account as role client + company_user FIRST; an admin / HR /
// applicant id → 404 and NO Supabase call. Create: Supabase first, then one transaction; a failed transaction deletes
// the auth user again; logs carry ids and codes only.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({
  supabaseAdmin: { auth: { getUser: vi.fn(), admin: { createUser: vi.fn(), updateUserById: vi.fn(), deleteUser: vi.fn() } } },
}));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { logger } = await import("../src/lib/logger.js");
const { app } = await import("../src/app.js");

const USER_ID = "11111111-1111-4111-8111-111111111111"; // the signed-in HR / admin
const CLIENT_ID = "22222222-2222-4222-8222-222222222222";
const ADMIN_ID = "33333333-3333-4333-8333-333333333333";
const HR_ID = "44444444-4444-4444-8444-444444444444";
const APPLICANT_ID = "55555555-5555-4555-8555-555555555555";
const COMPANY_ID = "66666666-6666-4666-8666-666666666666";
const PASSWORD = "Client1234pass";
const BODY = { companyId: COMPANY_ID, email: "  Owner@KabayanMart.example ", fullName: "Kabayan Owner", password: PASSWORD };
const CLIENT_ROW = {
  userId: CLIENT_ID, email: "owner@kabayanmart.example", fullName: "Kabayan Owner", accountStatus: "active",
  createdAt: "2026-12-06T01:00:00.000Z", companyId: COMPANY_ID, companyName: "Kabayan Mart",
};

const flat = (sql) => sql.replace(/\s+/g, " ").trim();
let role;
let queries;
let txQueries;
let clients; // ids that are client accounts with a company_user row
let companyExists;
let taken;
let linkRows;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(logger, "error").mockImplementation(() => {});
  role = "hr";
  queries = [];
  txQueries = [];
  clients = [CLIENT_ID];
  companyExists = true;
  taken = false;
  linkRows = 1;
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  supabaseAdmin.auth.admin.createUser.mockResolvedValue({ data: { user: { id: CLIENT_ID } }, error: null });
  supabaseAdmin.auth.admin.updateUserById.mockResolvedValue({ data: {}, error: null });
  supabaseAdmin.auth.admin.deleteUser.mockResolvedValue({ data: {}, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    const s = flat(sql);
    if (s.includes("from public.user_account where user_account_id = $1")) return { rows: [account({ role, userId: USER_ID })] };
    queries.push({ sql: s, params });
    if (s.includes("left join auth.users")) return { rows: [{ ...CLIENT_ROW, lastSignInAt: null }] };
    if (s.includes("where u.user_account_id = $1 and u.role = $2::public.user_role")) {
      return { rows: clients.includes(params[0]) && params[1] === "client" ? [CLIENT_ROW] : [] };
    }
    if (s.includes("from public.company where company_id = $1")) return { rows: companyExists ? [{ companyName: "Kabayan Mart" }] : [] };
    if (s.includes("lower(email) = lower($1)")) return { rows: [{ taken }] };
    if (s.startsWith("update public.user_account u set")) return { rowCount: clients.includes(params[0]) ? 1 : 0, rows: [] };
    return { rows: [] };
  });
  txClient.query.mockImplementation(async (sql, params) => {
    const s = flat(sql);
    txQueries.push({ sql: s, params });
    if (s.startsWith("insert into public.company_user")) return { rowCount: linkRows, rows: [] };
    return { rowCount: 1, rows: [] };
  });
});

const as = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const supabaseCalls = () =>
  supabaseAdmin.auth.admin.createUser.mock.calls.length +
  supabaseAdmin.auth.admin.updateUserById.mock.calls.length +
  supabaseAdmin.auth.admin.deleteUser.mock.calls.length;

describe("access: HR and admin only", () => {
  it.each(["applicant", "client"])("%s → 403 on every route, nothing read or written, no Supabase call", async (r) => {
    role = r;
    expect((await as("get", "/api/admin/client-accounts")).status).toBe(403);
    expect((await as("post", "/api/admin/client-accounts").send(BODY)).status).toBe(403);
    expect((await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({ fullName: "X" })).status).toBe(403);
    expect((await as("patch", `/api/admin/client-accounts/${CLIENT_ID}/status`).send({ accountStatus: "inactive" })).status).toBe(403);
    expect(queries).toEqual([]);
    expect(withTransaction).not.toHaveBeenCalled();
    expect(supabaseCalls()).toBe(0);
  });

  it.each(["hr", "admin"])("%s lists client accounts (role client + company_user, optional company filter)", async (r) => {
    role = r;
    const res = await as("get", `/api/admin/client-accounts?companyId=${COMPANY_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ ...CLIENT_ROW, lastSignInAt: null }]);
    const list = queries.find((q) => q.sql.includes("left join auth.users"));
    expect(list.params).toEqual(["client", COMPANY_ID]);
    expect(list.sql).toContain("join public.company_user cu on cu.user_account_id = u.user_account_id");
    expect(list.sql).toContain("where u.role = $1::public.user_role and ($2::uuid is null or cu.company_id = $2::uuid)");
    expect((await as("get", "/api/admin/client-accounts")).status).toBe(200);
    expect(queries.filter((q) => q.sql.includes("left join auth.users")).at(-1).params).toEqual(["client", null]);
  });
});

describe("POST /api/admin/client-accounts", () => {
  it("creates a confirmed client account (vera_role client) and links it to its company in one transaction", async () => {
    const res = await as("post", "/api/admin/client-accounts").send(BODY);
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual(CLIENT_ROW);
    expect(supabaseAdmin.auth.admin.createUser).toHaveBeenCalledWith({
      email: "owner@kabayanmart.example",
      password: PASSWORD,
      email_confirm: true,
      app_metadata: { vera_role: "client" },
      user_metadata: { full_name: "Kabayan Owner" },
    });
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(withTransaction.mock.calls[0][0]).toBe(USER_ID);
    const [upsert, link] = txQueries;
    expect(upsert.sql).toMatch(/^insert into public\.user_account/);
    expect(upsert.params).toEqual([CLIENT_ID, "owner@kabayanmart.example", "client", "Kabayan Owner", "active", USER_ID]);
    // never changes the role of an existing row: only name / creator, and only when it is already a client
    expect(upsert.sql).toContain(
      "on conflict (user_account_id) do update set full_name = excluded.full_name, created_by = excluded.created_by where public.user_account.role = excluded.role",
    );
    const setList = upsert.sql.split("do update set ")[1].split(" where ")[0];
    expect(setList).toBe("full_name = excluded.full_name, created_by = excluded.created_by"); // no role in the SET list
    expect(link.sql).toBe(
      "insert into public.company_user (user_account_id, company_id, created_by) select u.user_account_id, $2, $3 from public.user_account u where u.user_account_id = $1 and u.role = $4::public.user_role",
    );
    expect(link.params).toEqual([CLIENT_ID, COMPANY_ID, USER_ID, "client"]);
    expect(txQueries).toHaveLength(2);
    expect(supabaseAdmin.auth.admin.deleteUser).not.toHaveBeenCalled();
    for (const text of [JSON.stringify(res.body), JSON.stringify(queries), JSON.stringify(txQueries), JSON.stringify(logger.error.mock.calls)]) {
      expect(text).not.toContain(PASSWORD);
    }
  });

  it("a role key (or any other key) → 400, nothing called", async () => {
    expect((await as("post", "/api/admin/client-accounts").send({ ...BODY, role: "admin" })).status).toBe(400);
    expect(supabaseCalls()).toBe(0);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("an unknown company → 404; an email in use → 409; both before Supabase", async () => {
    companyExists = false;
    const missing = await as("post", "/api/admin/client-accounts").send(BODY);
    expect(missing.status).toBe(404);
    expect(missing.body.error.message).toBe("Company not found.");
    companyExists = true;
    taken = true;
    const dup = await as("post", "/api/admin/client-accounts").send(BODY);
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toBe("An account with this email already exists.");
    expect(supabaseCalls()).toBe(0);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("Supabase refuses: its own insert rolled back, so VERA writes nothing (409 for a taken email, else 502)", async () => {
    supabaseAdmin.auth.admin.createUser.mockResolvedValueOnce({ data: null, error: { status: 422, message: "User already registered" } });
    expect((await as("post", "/api/admin/client-accounts").send(BODY)).status).toBe(409);
    supabaseAdmin.auth.admin.createUser.mockResolvedValueOnce({ data: null, error: { status: 500, code: "unexpected" } });
    const res = await as("post", "/api/admin/client-accounts").send(BODY);
    expect(res.status).toBe(502);
    expect(res.body.error.message).toBe("Could not create the account. Try again.");
    expect(withTransaction).not.toHaveBeenCalled();
    expect(supabaseAdmin.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("kabayanmart");
  });

  it("the transaction fails → the auth user is deleted again, 502, the log has the id and code only", async () => {
    txClient.query.mockImplementationOnce(async () => {
      throw Object.assign(new Error("boom"), { code: "23503" });
    });
    const res = await as("post", "/api/admin/client-accounts").send(BODY);
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("ACCOUNT_NOT_CREATED");
    expect(supabaseAdmin.auth.admin.deleteUser).toHaveBeenCalledWith(CLIENT_ID);
    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).toContain(CLIENT_ID);
    expect(logged).toContain("23503");
    expect(logged).not.toContain("kabayanmart");
    expect(logged).not.toContain(PASSWORD);
  });

  it("the account row is not a client (link inserts nothing) → rolled back, deleted again, 502", async () => {
    linkRows = 0;
    expect((await as("post", "/api/admin/client-accounts").send(BODY)).status).toBe(502);
    expect(supabaseAdmin.auth.admin.deleteUser).toHaveBeenCalledWith(CLIENT_ID);
  });

  it("the cleanup fails too → 502 and CLIENT_ACCOUNT_ORPHAN with the id (never the email)", async () => {
    linkRows = 0;
    supabaseAdmin.auth.admin.deleteUser.mockResolvedValueOnce({ data: null, error: { status: 500 } });
    expect((await as("post", "/api/admin/client-accounts").send(BODY)).status).toBe(502);
    const orphan = logger.error.mock.calls.find(([meta]) => meta?.code === "CLIENT_ACCOUNT_ORPHAN");
    expect(orphan[0]).toEqual({ code: "CLIENT_ACCOUNT_ORPHAN", userId: CLIENT_ID, status: 500 });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("kabayanmart");
  });

  // Item 87: the transaction ran and its COMMIT was sent, but the answer was lost (db/tx.js: commitUnknown).
  const loseCommitAnswer = () =>
    withTransaction.mockImplementationOnce(async (_actor, fn) => {
      await fn(txClient);
      throw Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006", commitUnknown: true });
    });

  it("item 87: COMMIT answer lost, the account is found → 201 with the account as usual; the sign-in is NOT deleted", async () => {
    loseCommitAnswer();
    const res = await as("post", "/api/admin/client-accounts").send(BODY);
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual(CLIENT_ROW);
    expect(supabaseAdmin.auth.admin.deleteUser).not.toHaveBeenCalled();
  });

  it.each([
    ["not found", () => (clients = [])],
    [
      "the read fails too",
      () => {
        const base = pool.query.getMockImplementation();
        pool.query.mockImplementation(async (sql, params) => {
          if (flat(sql).includes("where u.user_account_id = $1 and u.role = $2::public.user_role")) throw new Error("Connection terminated unexpectedly");
          return base(sql, params);
        });
      },
    ],
  ])("item 87: COMMIT answer lost, %s → 503 'check if it was saved'; the sign-in kept; id + code logged", async (_label, setUp) => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    setUp();
    loseCommitAnswer();
    const res = await as("post", "/api/admin/client-accounts").send(BODY);
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual({ code: "CONNECTION", message: "Connection problem. Please check if it was saved before trying again." });
    expect(supabaseAdmin.auth.admin.deleteUser).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith({ code: "CLIENT_ACCOUNT_UNKNOWN", userId: CLIENT_ID }, "create client account: save unknown, sign-in kept");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("kabayanmart");
  });

  it("writes no audit_log row (staff user management writes none either; owner condition 7)", async () => {
    await as("post", "/api/admin/client-accounts").send(BODY);
    await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({ password: PASSWORD });
    await as("patch", `/api/admin/client-accounts/${CLIENT_ID}/status`).send({ accountStatus: "inactive" });
    expect(JSON.stringify([...queries, ...txQueries])).not.toContain("audit_log");
    expect(queries.length + txQueries.length).toBeGreaterThan(4);
  });
});

describe("owner condition 1: any other id → 404 and no Supabase call", () => {
  const targets = { admin: ADMIN_ID, hr: HR_ID, applicant: APPLICANT_ID, unknown: "77777777-7777-4777-8777-777777777777" };
  it.each(Object.entries(targets))("HR targets an %s id: name, password and both status changes → 404", async (_kind, id) => {
    const calls = [
      as("patch", `/api/admin/client-accounts/${id}`).send({ fullName: "New Name" }),
      as("patch", `/api/admin/client-accounts/${id}`).send({ password: PASSWORD }),
      as("patch", `/api/admin/client-accounts/${id}/status`).send({ accountStatus: "inactive" }),
      as("patch", `/api/admin/client-accounts/${id}/status`).send({ accountStatus: "active" }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(404);
      expect(res.body.error.message).toBe("Client account not found.");
    }
    expect(supabaseCalls()).toBe(0);
    expect(queries.some((q) => q.sql.startsWith("update"))).toBe(false);
    const finds = queries.filter((q) => q.sql.includes("where u.user_account_id = $1 and u.role = $2::public.user_role"));
    expect(finds).toHaveLength(4);
    for (const find of finds) {
      expect(find.params).toEqual([id, "client"]);
      expect(find.sql).toContain("join public.company_user cu on cu.user_account_id = u.user_account_id");
    }
  });

  it("the writes repeat both conditions (role client + a company_user row)", async () => {
    await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({ fullName: "New Name" });
    await as("patch", `/api/admin/client-accounts/${CLIENT_ID}/status`).send({ accountStatus: "inactive" });
    const updates = queries.filter((q) => q.sql.startsWith("update public.user_account u set"));
    expect(updates).toHaveLength(2);
    for (const u of updates) {
      expect(u.sql).toContain("where u.user_account_id = $1 and u.role = $3::public.user_role");
      expect(u.sql).toContain("and exists (select 1 from public.company_user cu where cu.user_account_id = u.user_account_id)");
      expect(u.params[2]).toBe("client");
    }
  });
});

describe("PATCH /api/admin/client-accounts/:id (decision 22 rules)", () => {
  it("full name: Supabase user_metadata first, then user_account", async () => {
    const res = await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({ fullName: "New Name" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ ...CLIENT_ROW, passwordChanged: false });
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledWith(CLIENT_ID, { user_metadata: { full_name: "New Name" } });
    const update = queries.find((q) => q.sql.startsWith("update public.user_account u set full_name"));
    expect(update.params).toEqual([CLIENT_ID, "New Name", "client"]);
  });

  it("password: only Supabase, never stored, returned or logged", async () => {
    const res = await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({ password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.passwordChanged).toBe(true);
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledWith(CLIENT_ID, { password: PASSWORD });
    expect(queries.some((q) => q.sql.startsWith("update"))).toBe(false);
    expect(JSON.stringify([res.body, queries, logger.error.mock.calls])).not.toContain(PASSWORD);
  });

  it("an email key → 400; nothing → 400; a weak password per Supabase → 400; other Supabase errors → 502, nothing changed", async () => {
    expect((await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({ email: "x@y.example" })).status).toBe(400);
    expect((await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({})).status).toBe(400);
    supabaseAdmin.auth.admin.updateUserById.mockResolvedValueOnce({ error: { code: "weak_password" } });
    expect((await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({ password: PASSWORD })).status).toBe(400);
    supabaseAdmin.auth.admin.updateUserById.mockResolvedValueOnce({ error: { code: "x", status: 500 } });
    expect((await as("patch", `/api/admin/client-accounts/${CLIENT_ID}`).send({ fullName: "A" })).status).toBe(502);
    expect(queries.some((q) => q.sql.startsWith("update"))).toBe(false);
  });
});

describe("PATCH /api/admin/client-accounts/:id/status", () => {
  it("deactivate: the status first, then the ban", async () => {
    const res = await as("patch", `/api/admin/client-accounts/${CLIENT_ID}/status`).send({ accountStatus: "inactive" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ userId: CLIENT_ID, accountStatus: "inactive", signInBlocked: true });
    expect(queries.find((q) => q.sql.startsWith("update")).params).toEqual([CLIENT_ID, "inactive", "client"]);
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledWith(CLIENT_ID, { ban_duration: "876000h" });
  });

  it("a failed ban is reported (signInBlocked false), the account stays inactive", async () => {
    supabaseAdmin.auth.admin.updateUserById.mockResolvedValueOnce({ error: { code: "x" } });
    const res = await as("patch", `/api/admin/client-accounts/${CLIENT_ID}/status`).send({ accountStatus: "inactive" });
    expect(res.body.data.signInBlocked).toBe(false);
    expect(queries.filter((q) => q.sql.startsWith("update"))).toHaveLength(1);
  });

  it("activate: the unban first; a failed unban → 502 and the status unchanged", async () => {
    const ok = await as("patch", `/api/admin/client-accounts/${CLIENT_ID}/status`).send({ accountStatus: "active" });
    expect(ok.body.data).toEqual({ userId: CLIENT_ID, accountStatus: "active", signInBlocked: false });
    expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalledWith(CLIENT_ID, { ban_duration: "none" });
    queries = [];
    supabaseAdmin.auth.admin.updateUserById.mockResolvedValueOnce({ error: { code: "x" } });
    expect((await as("patch", `/api/admin/client-accounts/${CLIENT_ID}/status`).send({ accountStatus: "active" })).status).toBe(502);
    expect(queries.some((q) => q.sql.startsWith("update"))).toBe(false);
  });
});

describe("owner review point 8: schemas and the last sign-in read", () => {
  it("8a: the edit schema is exactly { fullName?, password? } (strict) and no message says 'staff'", async () => {
    const { updateClientAccountSchema, createClientAccountSchema } = await import("../src/modules/client-accounts/client-accounts.schemas.js");
    const { updateStaffSchema } = await import("../src/modules/users/users.schemas.js");
    expect(updateClientAccountSchema).toBe(updateStaffSchema);
    expect(Object.keys(updateStaffSchema.shape).sort()).toEqual(["fullName", "password"]);
    const messages = [{}, { fullName: "" }, { password: "short" }, { fullName: "A", role: "client" }, { email: "a@b.example" }].flatMap(
      (body) => updateClientAccountSchema.safeParse(body).error?.issues.map((i) => i.message) ?? ["(parsed)"],
    );
    expect(messages).not.toContain("(parsed)");
    for (const message of messages) expect(message).not.toMatch(/staff/i);
    expect(Object.keys(createClientAccountSchema.shape).sort()).toEqual(["companyId", "email", "fullName", "password"]);
  });

  it("8b: the client list reads the last sign-in from auth.users exactly like the staff list, through the same pool", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (file) => readFileSync(new URL(`../src/modules/${file}`, import.meta.url), "utf8");
    const staff = read("users/users.repository.js");
    const clients = read("client-accounts/client-accounts.repository.js");
    for (const source of [staff, clients]) {
      expect(source).toContain('import { pool } from "../../db/pool.js";');
      expect(source).toContain('left join auth.users au on au.id = u.user_account_id');
      expect(source).toContain('au.last_sign_in_at as "lastSignInAt"');
    }
  });
});
