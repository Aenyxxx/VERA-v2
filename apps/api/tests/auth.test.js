// authenticate + GET /api/me (FR-AUTH-01, FR-AUTH-08; API part of TC-09).
import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError, AuthUnknownError } from "@supabase/supabase-js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");
const { FAST_FAILURE_MS } = await import("../src/middleware/authenticate.js");

const USER_ID = "11111111-1111-1111-1111-111111111111";

function givenAccount(account, hasProfile = false, optIn = false) {
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => {
    if (sql.includes("talent_pool_opt_in")) return { rows: [{ optIn }] }; // decision 42: GET /api/me
    if (sql.includes("from public.user_account")) return { rows: account ? [account] : [] };
    if (sql.includes("from public.applicant")) return { rows: [{ hasProfile }] };
    throw new Error(`unexpected query: ${sql}`);
  });
}

const account = (overrides = {}) => ({
  userId: USER_ID,
  email: "applicant@vera.test",
  role: "applicant",
  fullName: null,
  accountStatus: "active",
  ...overrides,
});

const getMe = (token = "valid-token") => request(app).get("/api/me").set("Authorization", `Bearer ${token}`);

describe("authenticate", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects a request without a token", async () => {
    const res = await request(app).get("/api/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects an invalid or expired token", async () => {
    // item 87: Supabase's real answer to a bad token (an AuthApiError with its 4xx status; was a plain Error)
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: null }, error: new AuthApiError("invalid JWT", 403, "bad_jwt") });
    const res = await getMe("bad-token");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(supabaseAdmin.auth.getUser).toHaveBeenCalledTimes(1); // a bad token is never asked twice
  });

  it("item 87: a missing session (AuthSessionMissingError) and a 401 are bad tokens too → 401", async () => {
    for (const error of [new AuthSessionMissingError(), new AuthApiError("expired", 401, "bad_jwt")]) {
      supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: null }, error });
      const res = await getMe("bad-token");
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHENTICATED");
    }
  });

  it("item 87: a network error that fails fast is tried once more; the second answer counts", async () => {
    supabaseAdmin.auth.getUser
      .mockResolvedValueOnce({ data: { user: null }, error: new AuthRetryableFetchError("fetch failed", 0) })
      .mockResolvedValueOnce({ data: { user: { id: USER_ID } }, error: null });
    pool.query.mockImplementation(async (sql) => {
      if (sql.includes("talent_pool_opt_in")) return { rows: [{ optIn: false }] };
      if (sql.includes("from public.user_account")) return { rows: [account()] };
      if (sql.includes("from public.applicant")) return { rows: [{ hasProfile: true }] };
      throw new Error(`unexpected query: ${sql}`);
    });
    const res = await getMe();
    expect(res.status).toBe(200);
    expect(supabaseAdmin.auth.getUser).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a network error (twice)", () => new AuthRetryableFetchError("fetch failed", 0)],
    ["a 500", () => new AuthRetryableFetchError("Internal Server Error", 500)],
    ["a 429", () => new AuthApiError("Too many requests", 429, "over_request_rate_limit")],
    ["a 408", () => new AuthApiError("Request timeout", 408)],
    ["an answer that is not JSON", () => new AuthUnknownError("Unexpected token <", new SyntaxError("x"))],
    ["an error without a status", () => new Error("socket hang up")],
  ])("item 87: %s → 503 CONNECTION, never 401 (nobody is signed out by a bad connection)", async (_label, makeError) => {
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: null }, error: makeError() });
    const res = await getMe();
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual({ code: "CONNECTION", message: "Connection problem. Please try again." });
    expect(supabaseAdmin.auth.getUser).toHaveBeenCalledTimes(2); // failed fast: one more try
  });

  it("item 87: a failure that took the whole time limit is not tried again (no second 10 s wait)", async () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    supabaseAdmin.auth.getUser.mockImplementation(async () => {
      now += FAST_FAILURE_MS; // this call took 3 s or more
      return { data: { user: null }, error: new AuthRetryableFetchError("The operation was aborted due to timeout", 0) };
    });
    const res = await getMe();
    clock.mockRestore();
    expect(res.status).toBe(503);
    expect(supabaseAdmin.auth.getUser).toHaveBeenCalledTimes(1);
  });

  it("item 87: the account read failing on a dropped connection → 503, not 401", async () => {
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    pool.query.mockRejectedValue(Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" }));
    const res = await getMe();
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("CONNECTION");
  });

  it("rejects a sign-in without a VERA account (email not confirmed)", async () => {
    givenAccount(null);
    const res = await getMe();
    expect(res.status).toBe(401);
  });

  it("rejects an inactive account with 403 (TC-09)", async () => {
    givenAccount(account({ role: "hr", accountStatus: "inactive" }));
    const res = await getMe();
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });
});

describe("GET /api/me", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns role and profile state for the redirect", async () => {
    givenAccount(account(), true);
    const res = await getMe();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        userId: USER_ID,
        email: "applicant@vera.test",
        role: "applicant",
        fullName: null,
        accountStatus: "active",
        hasProfile: true,
        talentPoolOptIn: false, // decision 42: the My Profile toggle (default false)
        company: null, // decision 59: only a client gets its company
      },
    });
    expect(supabaseAdmin.auth.getUser).toHaveBeenCalledWith("valid-token");
  });

  it("decision 42: an applicant's talent-pool choice; staff get null", async () => {
    givenAccount(account(), true, true);
    expect((await getMe()).body.data.talentPoolOptIn).toBe(true);
    givenAccount(account({ role: "hr", fullName: "Maria HR" }), false, true);
    pool.query.mockClear();
    const staff = await getMe();
    expect(staff.body.data.talentPoolOptIn).toBeNull();
    expect(pool.query.mock.calls.some(([sql]) => sql.includes("talent_pool_opt_in"))).toBe(false); // not read for staff
  });

  it("reports hasProfile false for an applicant who has not confirmed a profile", async () => {
    givenAccount(account(), false);
    const res = await getMe();
    expect(res.body.data.hasProfile).toBe(false);
  });
});

// Decision 59: /api/me tells the web a client's company (the header shows it); nobody else gets one.
describe("GET /api/me for a client (decision 59)", () => {
  beforeEach(() => vi.clearAllMocks());
  const COMPANY = { companyId: "55555555-5555-4555-8555-555555555555", companyName: "Kabayan Mart" };

  it("a client gets its company from company_user + role client, and no applicant data", async () => {
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    const seen = [];
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes("from public.company_user cu")) {
        seen.push(params);
        return { rows: [COMPANY] };
      }
      if (sql.includes("from public.user_account")) return { rows: [account({ role: "client", fullName: "Kabayan Owner" })] };
      if (sql.includes("from public.applicant")) return { rows: [{ hasProfile: false }] };
      throw new Error(`unexpected query: ${sql}`);
    });
    const res = await getMe();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      userId: USER_ID, email: "applicant@vera.test", role: "client", fullName: "Kabayan Owner", accountStatus: "active",
      hasProfile: false, talentPoolOptIn: null, company: COMPANY,
    });
    expect(seen).toEqual([[USER_ID, "client"]]);
  });

  it.each(["applicant", "hr", "admin"])("%s: company null, and the company lookup never runs", async (role) => {
    givenAccount(account({ role }), false); // givenAccount throws on any company_user query
    const res = await getMe();
    expect(res.status).toBe(200);
    expect(res.body.data.company).toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/logo/i); // item 82: /me never carries a logo
  });
});
