// Item 87: every Supabase request has a limit (Auth 10 s, storage 15 s, a file's bytes 60 s); the caller's own
// signal still works.
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_ADMIN_WRITE_TIMEOUT_MS,
  AUTH_TIMEOUT_MS,
  FILE_TIMEOUT_MS,
  newAuthClient,
  STORAGE_TIMEOUT_MS,
  supabaseAdmin,
  timedFetch,
  timeoutFor,
} from "../src/lib/supabaseAdmin.js";

const BASE = "https://test.supabase.co";

afterEach(() => vi.unstubAllGlobals());

describe("timeoutFor", () => {
  it("the limits", () => {
    expect([AUTH_TIMEOUT_MS, AUTH_ADMIN_WRITE_TIMEOUT_MS, STORAGE_TIMEOUT_MS, FILE_TIMEOUT_MS]).toEqual([10_000, 30_000, 15_000, 60_000]);
  });

  it.each([
    ["the token check", `${BASE}/auth/v1/user`, { method: "GET" }, 10_000],
    ["an admin create user", `${BASE}/auth/v1/admin/users`, { method: "POST", body: "{}" }, 30_000],
    ["an admin update / ban", `${BASE}/auth/v1/admin/users/u1`, { method: "PUT", body: "{}" }, 30_000],
    ["an admin delete user", `${BASE}/auth/v1/admin/users/u1`, { method: "DELETE" }, 30_000],
    ["an admin read", `${BASE}/auth/v1/admin/users/u1`, { method: "GET" }, 10_000],
    ["a copy", `${BASE}/storage/v1/object/copy`, { method: "POST", body: "{}" }, 15_000],
    ["a remove", `${BASE}/storage/v1/object/resumes`, { method: "DELETE", body: '{"prefixes":["a"]}' }, 15_000],
    ["a signed link", `${BASE}/storage/v1/object/sign/resumes/a.pdf`, { method: "POST", body: '{"expiresIn":600}' }, 15_000],
    ["an upload (a Buffer body)", `${BASE}/storage/v1/object/resumes/a.pdf`, { method: "POST", body: Buffer.from("x") }, 60_000],
    ["an upload (FormData)", `${BASE}/storage/v1/object/resumes/a.pdf`, { method: "POST", body: new FormData() }, 60_000],
    ["a download", `${BASE}/storage/v1/object/resumes/a.pdf`, { method: "GET" }, 60_000],
    ["a URL object", new URL(`${BASE}/auth/v1/user`), {}, 10_000],
  ])("%s → %s ms", (_label, input, init, expected) => {
    expect(timeoutFor(input, init)).toBe(expected);
  });
});

describe("timedFetch", () => {
  it("passes a signal that ends at the request's limit; the rest of the request is unchanged", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    vi.stubGlobal("fetch", vi.fn(async () => "response"));
    await expect(timedFetch(`${BASE}/auth/v1/user`, { method: "GET", headers: { a: "b" } })).resolves.toBe("response");
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(fetch).toHaveBeenCalledWith(`${BASE}/auth/v1/user`, { method: "GET", headers: { a: "b" }, signal: limit.signal });
    await timedFetch(`${BASE}/storage/v1/object/resumes/a.pdf`, { method: "POST", body: Buffer.from("x") });
    expect(timeout).toHaveBeenLastCalledWith(60_000);
    timeout.mockRestore();
  });

  it("a request that runs out rejects with a TimeoutError (a real, short limit)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_input, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)))),
    );
    const real = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(20));
    await expect(timedFetch(`${BASE}/auth/v1/user`)).rejects.toMatchObject({ name: "TimeoutError" });
    timeout.mockRestore();
  });

  it("the caller's own signal still aborts the request", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input, init) => init.signal));
    const caller = new AbortController();
    const signal = await timedFetch(`${BASE}/storage/v1/object/copy`, { method: "POST", body: "{}", signal: caller.signal });
    expect(signal.aborted).toBe(false);
    caller.abort();
    expect(signal.aborted).toBe(true);
  });
});

describe("newAuthClient (items 93 + 94)", () => {
  const session = { access_token: "recovery-access", refresh_token: "recovery-refresh", expires_in: 3600, token_type: "bearer", user: { id: "u1" } };

  it("a new client each time, never supabaseAdmin, storing and refreshing nothing", () => {
    const first = newAuthClient();
    expect(first).not.toBe(newAuthClient());
    expect(first).not.toBe(supabaseAdmin);
    expect(first.auth.persistSession).toBe(false);
    expect(first.auth.autoRefreshToken).toBe(false);
    expect(first.auth.detectSessionInUrl).toBe(false);
  });

  it("checks a code through timedFetch (10 s), and the session it gets never reaches supabaseAdmin", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(session), { status: 200, headers: { "Content-Type": "application/json" } })));
    const { data, error } = await newAuthClient().auth.verifyOtp({ email: "admin@vera.test", token: "123456", type: "recovery" });
    expect(error).toBeNull();
    expect(data.session.access_token).toBe("recovery-access");
    expect(String(fetch.mock.calls[0][0])).toBe(`${BASE}/auth/v1/verify`);
    expect(timeout).toHaveBeenCalledWith(10_000);
    const admin = await supabaseAdmin.auth.getSession();
    expect(admin.data.session).toBeNull();
    timeout.mockRestore();
  });
});
