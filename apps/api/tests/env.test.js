import { describe, expect, it } from "vitest";

import { parseEnv } from "../src/config/env.js";

const valid = {
  DATABASE_URL: "postgresql://u:p@host:5432/db",
  SUPABASE_URL: "https://x.supabase.co",
  SUPABASE_SECRET_KEY: "secret",
  SVC_INTERNAL_KEY: "k".repeat(32),
};

describe("parseEnv", () => {
  it("applies defaults and converts types", () => {
    const env = parseEnv(valid);
    expect(env.PORT).toBe(5000);
    expect(env.DATABASE_SSL).toBe(true);
    expect(env.WEB_ORIGIN).toBe("http://localhost:5173");
    expect(parseEnv({ ...valid, DATABASE_SSL: "false", PORT: "6000" })).toMatchObject({ DATABASE_SSL: false, PORT: 6000 });
  });

  it("names the missing key", () => {
    const { DATABASE_URL: _omit, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it("decision 55: email keys are optional; JOBS_ENABLED is off unless exactly 'true'; SMTP_PORT defaults to 465", () => {
    const env = parseEnv(valid);
    expect(env.JOBS_ENABLED).toBe(false);
    expect(env.SMTP_PORT).toBe(465);
    expect(env.SMTP_HOST).toBeUndefined();
    expect(env.SMTP_USER).toBeUndefined();
    expect(env.SMTP_PASS).toBeUndefined();
    expect(env.MAIL_FROM).toBeUndefined();
    expect(parseEnv({ ...valid, JOBS_ENABLED: "true", SMTP_PORT: "587" })).toMatchObject({ JOBS_ENABLED: true, SMTP_PORT: 587 });
    expect(parseEnv({ ...valid, JOBS_ENABLED: "false" }).JOBS_ENABLED).toBe(false);
    expect(() => parseEnv({ ...valid, JOBS_ENABLED: "yes" })).toThrow(/JOBS_ENABLED/);
  });

  it("decision 53: the Google keys are optional, a blank value counts as not set, the key must be 32 bytes", async () => {
    const { missingCalendarKeys } = await import("../src/config/env.js");
    const env = parseEnv({ ...valid, GOOGLE_CLIENT_ID: "", TOKEN_ENCRYPTION_KEY: "", GOOGLE_REDIRECT_URI: "" });
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(env.TOKEN_ENCRYPTION_KEY).toBeUndefined();
    expect(missingCalendarKeys(env)).toEqual(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI", "TOKEN_ENCRYPTION_KEY"]);
    const key = Buffer.alloc(32, 7).toString("base64");
    expect(parseEnv({ ...valid, TOKEN_ENCRYPTION_KEY: key }).TOKEN_ENCRYPTION_KEY).toBe(key);
    const short = () => parseEnv({ ...valid, TOKEN_ENCRYPTION_KEY: "c2hvcnQta2V5" });
    expect(short).toThrow(/TOKEN_ENCRYPTION_KEY: must be 32 random bytes in base64/);
    expect(short).not.toThrow(/c2hvcnQta2V5/);
    expect(() => parseEnv({ ...valid, GOOGLE_REDIRECT_URI: "not a url" })).toThrow(/GOOGLE_REDIRECT_URI/);
  });

  it("rejects a short svc key without echoing it", () => {
    const run = () => parseEnv({ ...valid, SVC_INTERNAL_KEY: "short-secret-value" });
    expect(run).toThrow(/SVC_INTERNAL_KEY: must be at least 32 characters/);
    expect(run).not.toThrow(/short-secret-value/);
  });
});
