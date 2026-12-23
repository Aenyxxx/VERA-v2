// Item T (post-team-test revisions): app.set("trust proxy", "loopback") in src/app.js. Through the tunnel every request
// reaches the API from a loopback hop (cloudflared → vite preview's /api proxy) with the visitor's address appended to
// X-Forwarded-For by Cloudflare. supertest connects from 127.0.0.1, so it stands where vite's proxy stands, and the
// headers below are exactly what the API receives through the tunnel. Documentation addresses only (RFC 5737 / 3849).
// express-rate-limit 8 runs each misconfiguration check on the FIRST request through a limiter only, so the
// "no ERR_ERL_*" test runs first, in this file's own module instance (each test file is isolated).
import { createHash } from "node:crypto";

import express from "express";
import { rateLimit } from "express-rate-limit";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeQueries, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/svcClient.js", () => ({ extractResume: vi.fn(), matchResume: vi.fn() }));

// Installed before the app is imported, so anything express-rate-limit reports (at creation or at a request) is seen.
const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app, TRUST_PROXY } = await import("../src/app.js");
const { applyLimitStore } = await import("../src/modules/applications/applications.routes.js");
const { callbackLimitStore } = await import("../src/modules/calendar/calendar.routes.js");
const { resetRequestLimitStore } = await import("../src/modules/password-reset/password-reset.routes.js");

const VISITOR_A = "203.0.113.10";
const VISITOR_B = "198.51.100.20";
const LOCAL_IP = "127.0.0.1"; // supertest's address; IPv4-mapped (::ffff:127.0.0.1) on a dual-stack listener

/** express-rate-limit 8.7.0 getPartitionKey: base64 of the first 12 hex chars of sha256(key) (the draft-8 `pk`). */
const partitionKey = (key) => Buffer.from(createHash("sha256").update(key).digest("hex").slice(0, 12)).toString("base64");
/** The limiter key of one response, from its RateLimit-Policy header (`…; pk=:<key>:`). */
const keyOf = (res) => /pk=:([^:]+):/.exec(res.headers["ratelimit-policy"] ?? "")?.[1];
/** Every express-rate-limit misconfiguration code a console spy received. */
const erlCodes = (spy) =>
  spy.mock.calls.flat().map((arg) => arg?.code).filter((code) => typeof code === "string" && code.startsWith("ERR_ERL_"));

// Apply with an empty body: the limiter counts it, then validation answers 400 (cheap: no svc, no transaction).
const apply = (forwardedFor) => {
  const req = request(app).post("/api/applicant/applications").set("Authorization", "Bearer t").send({});
  return forwardedFor === undefined ? req : req.set("X-Forwarded-For", forwardedFor);
};
const parse = (forwardedFor) =>
  request(app).post("/api/applicant/resume/parse").set("Authorization", "Bearer t").set("X-Forwarded-For", forwardedFor).send({});
const callback = (forwardedFor) =>
  request(app).get("/api/admin/integrations/google/callback").query({ code: "c", state: "guess" }).set("X-Forwarded-For", forwardedFor);
// Items 93 + 94: the Forgot password steps with an empty body (the limiter counts it, then validation answers 400).
const reset = (step, forwardedFor) => request(app).post(`/api/auth/password-reset/${step}`).set("X-Forwarded-For", forwardedFor).send({});
const consent = (forwardedFor) => {
  const req = request(app).patch("/api/applicant/consents/talent-pool").set("Authorization", "Bearer t").send({ optIn: true });
  return forwardedFor === undefined ? req : req.set("X-Forwarded-For", forwardedFor);
};

beforeEach(() => {
  pool.query.mockReset();
  txClient.query.mockReset();
  supabaseAdmin.auth.getUser.mockReset();
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(fakeQueries());
  txClient.query.mockImplementation(async (sql) => (sql.includes("update public.user_account") ? { rowCount: 1, rows: [] } : { rows: [] }));
});

afterAll(() => {
  errorSpy.mockRestore();
  warnSpy.mockRestore();
});

describe("trust proxy = loopback (item T)", () => {
  // Must stay the FIRST test of this file: each limiter checks X-Forwarded-For only on its first request.
  it("the first forwarded request through each limiter reports no ERR_ERL_* (no ERR_ERL_UNEXPECTED_X_FORWARDED_FOR)", async () => {
    const applied = await apply(VISITOR_A);
    const parsed = await parse(VISITOR_A);
    const called = await callback(VISITOR_A);
    const resets = [await reset("request", VISITOR_A), await reset("verify", VISITOR_A), await reset("save", VISITOR_A)];
    expect(applied.status).toBe(400); // passed the limiter, refused by validation
    expect(parsed.status).toBe(400); // "Choose your resume file to upload."
    expect(called.status).toBe(302); // the callback always redirects
    for (const res of resets) expect(res.status).toBe(400); // items 93 + 94: passed each limiter, refused by validation
    for (const res of [applied, parsed, called, ...resets]) expect(keyOf(res)).toBe(partitionKey(VISITOR_A));
    expect(erlCodes(errorSpy)).toEqual([]);
    expect(erlCodes(warnSpy)).toEqual([]);
  });

  it("control: the same check DOES report ERR_ERL_UNEXPECTED_X_FORWARDED_FOR without trust proxy (so the test above can see it)", async () => {
    errorSpy.mockClear();
    const bare = express(); // trust proxy left at Express's default (false), like src/app.js before item T
    bare.get("/probe", rateLimit({ windowMs: 60_000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false }), (_req, res) => res.json({ ok: true }));
    const res = await request(bare).get("/probe").set("X-Forwarded-For", VISITOR_A);
    expect(res.status).toBe(200);
    expect(keyOf(res)).toBe(partitionKey(LOCAL_IP)); // the header is ignored: every visitor would share this key
    expect(erlCodes(errorSpy)).toEqual(["ERR_ERL_UNEXPECTED_X_FORWARDED_FOR"]);
  });

  it("the app trusts exactly the loopback hops", () => {
    expect(TRUST_PROXY).toBe("loopback");
    expect(app.get("trust proxy")).toBe("loopback"); // never true (ERR_ERL_PERMISSIVE_TRUST_PROXY) and never a hop count
    const trusted = app.get("trust proxy fn");
    for (const ip of ["127.0.0.1", "127.8.9.10", "::1", "::ffff:127.0.0.1"]) expect(trusted(ip, 0)).toBe(true);
    // a LAN client or anyone else calling :5000 directly is not trusted, so its own X-Forwarded-For is ignored
    for (const ip of ["192.168.1.20", "10.0.0.5", VISITOR_A, "2001:db8::1"]) expect(trusted(ip, 0)).toBe(false);
  });

  describe("one rate-limit key per visitor", () => {
    beforeEach(() => {
      applyLimitStore.resetAll();
      callbackLimitStore.resetAll();
      resetRequestLimitStore.resetAll();
    });

    it("two forwarded visitors get separate keys: A is stopped at 21, B and a direct request still pass", async () => {
      for (let i = 0; i < 20; i += 1) {
        const res = await apply(VISITOR_A);
        expect(res.status).toBe(400);
        expect(keyOf(res)).toBe(partitionKey(VISITOR_A));
      }
      const stopped = await apply(VISITOR_A);
      expect(stopped.status).toBe(429);
      expect(stopped.body.error).toEqual({ code: "BUSINESS_RULE", message: "Too many applications at once. Wait a minute and try again." });
      expect(keyOf(stopped)).toBe(partitionKey(VISITOR_A));

      const other = await apply(VISITOR_B);
      expect(other.status).toBe(400);
      expect(keyOf(other)).toBe(partitionKey(VISITOR_B));
      expect(other.headers.ratelimit).toMatch(/r=19;/); // B's own, untouched count

      const direct = await apply(); // no header: plain localhost (pnpm dev, check scripts)
      expect(direct.status).toBe(400);
      expect(keyOf(direct)).toBe(partitionKey(LOCAL_IP));
    });

    it("the OAuth callback limiter keys per visitor too (10 a minute each)", async () => {
      for (let i = 0; i < 10; i += 1) expect((await callback(VISITOR_A)).status).toBe(302);
      const stopped = await callback(VISITOR_A);
      expect(stopped.headers.location).toMatch(/reason=too_many_attempts$/);
      const other = await callback(VISITOR_B);
      expect(other.status).toBe(302);
      expect(other.headers.location).not.toMatch(/too_many_attempts/);
      expect(keyOf(other)).toBe(partitionKey(VISITOR_B));
    });

    it("items 93 + 94: the Forgot password code limiter keys per visitor too (5 a minute each)", async () => {
      for (let i = 0; i < 5; i += 1) expect((await reset("request", VISITOR_A)).status).toBe(400);
      const stopped = await reset("request", VISITOR_A);
      expect(stopped.status).toBe(429);
      expect(stopped.body.error).toEqual({ code: "BUSINESS_RULE", message: "Too many tries. Wait a few minutes and try again." });
      expect(keyOf(stopped)).toBe(partitionKey(VISITOR_A));
      const other = await reset("request", VISITOR_B);
      expect(other.status).toBe(400);
      expect(keyOf(other)).toBe(partitionKey(VISITOR_B));
      expect(other.headers.ratelimit).toMatch(/r=4;/); // B's own, untouched count
    });

    it("IPv6 visitors are keyed by their /56: same /56 shares a key, another /56 does not", async () => {
      const first = await apply("2001:db8:0:1::10");
      const sameSubnet = await apply("2001:db8:0:2::20"); // same /56 (2001:db8:0:0–ff)
      const otherSubnet = await apply("2001:db8:0:100::30"); // next /56
      expect(keyOf(first)).toBeTruthy();
      expect(keyOf(sameSubnet)).toBe(keyOf(first));
      expect(keyOf(otherSubnet)).not.toBe(keyOf(first));
      expect(keyOf(first)).not.toBe(partitionKey(LOCAL_IP));
    });
  });

  describe("a visitor cannot choose their key with their own X-Forwarded-For", () => {
    beforeEach(() => applyLimitStore.resetAll());

    // What reaches the API when the browser itself sends X-Forwarded-For: Cloudflare keeps it and appends the visitor.
    it.each([
      ["another visitor's address", `${VISITOR_B}, ${VISITOR_A}`],
      ["a loopback address", `127.0.0.1, ${VISITOR_A}`],
      ["IPv6 loopback and a private address", `::1, 10.0.0.1, ${VISITOR_A}`],
      ["a long forged chain", `192.0.2.1, 192.0.2.2, 192.0.2.3, ${VISITOR_A}`],
    ])("spoofed %s → still keyed as the real visitor", async (_label, forwardedFor) => {
      const res = await apply(forwardedFor);
      expect(res.status).toBe(400);
      expect(keyOf(res)).toBe(partitionKey(VISITOR_A));
    });

    it("after A uses up the limit, a spoofed header does not move A to a fresh bucket", async () => {
      for (let i = 0; i < 20; i += 1) expect((await apply(VISITOR_A)).status).toBe(400);
      const spoofed = await apply(`${VISITOR_B}, ${VISITOR_A}`);
      expect(spoofed.status).toBe(429);
      expect(keyOf(spoofed)).toBe(partitionKey(VISITOR_A));
      const real = await apply(VISITOR_B); // B's bucket was not touched by A's spoof
      expect(real.status).toBe(400);
      expect(real.headers.ratelimit).toMatch(/r=19;/);
    });
  });

  describe("consent_record.ip_address (decision 42 / 49 Part B evidence)", () => {
    const storedIp = () => {
      const row = txClient.query.mock.calls.find(([sql]) => sql.includes("insert into public.consent_record"));
      expect(row).toBeDefined();
      return row[1][7]; // $8::inet
    };

    it("through the tunnel: the visitor's address, not the local proxy's", async () => {
      const res = await consent(VISITOR_A);
      expect(res.status).toBe(200);
      expect(storedIp()).toBe(VISITOR_A);
    });

    it("a spoofed header does not change the stored address", async () => {
      const res = await consent(`${VISITOR_B}, ${VISITOR_A}`);
      expect(res.status).toBe(200);
      expect(storedIp()).toBe(VISITOR_A);
    });

    it("a direct request with no header stores the loopback socket address, as today", async () => {
      const res = await consent();
      expect(res.status).toBe(200);
      expect(["::ffff:127.0.0.1", "127.0.0.1"]).toContain(storedIp()); // dual-stack or IPv4-only listener
    });
  });
});
