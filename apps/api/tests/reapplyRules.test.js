// Decision 52 (p9; A3): reapply rules API (System Settings → Reapply rules; HR and admin, A14): the default rule
// (system_setting default_reapply_rule), per-client rules, the effective rule a new vacancy copies.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const KABAYAN = "55555555-5555-4555-8555-555555555551";
const CLAYGO = "55555555-5555-4555-8555-555555555552";
const DEFAULT = { waitValue: 1, waitUnit: "year", appliesTo: "any_failed", countsFrom: "result_date", allowEarly: false };
const SIX_MONTHS = { waitValue: 6, waitUnit: "month", appliesTo: "not_hired", countsFrom: "application_date", allowEarly: true };

let role;
let setting; // the stored default (null = row missing)
let rules; // companyId → rule
let calls;

const companies = () => [
  { companyId: CLAYGO, companyName: "ClayGo" },
  { companyId: KABAYAN, companyName: "Kabayan Mart" },
];
const companyRow = (c) => ({ ...c, hasRule: Boolean(rules[c.companyId]), ...(rules[c.companyId] ?? {}) });

async function answer(sql, params = []) {
  const q = sql.replace(/\s+/g, " ").trim();
  if (q.includes("from public.user_account")) return { rows: [account({ role })] };
  calls.push({ sql: q, params });
  if (q.includes("setting_key = 'default_reapply_rule'")) return { rows: setting === null ? [] : [{ value: setting }] };
  if (q.includes("left join public.company_reapply_rule r") && q.includes("where c.company_id = $1::uuid")) {
    const c = companies().find((x) => x.companyId === params[0]);
    return { rows: c ? [companyRow(c)] : [] };
  }
  if (q.includes("left join public.company_reapply_rule r")) return { rows: companies().map(companyRow) };
  if (q.startsWith("insert into public.system_setting")) {
    setting = JSON.parse(params[0]);
    return { rows: [] };
  }
  if (q.startsWith("insert into public.company_reapply_rule")) {
    rules[params[0]] = { waitValue: params[1], waitUnit: params[2], appliesTo: params[3], countsFrom: params[4], allowEarly: params[5] };
    return { rows: [] };
  }
  if (q.startsWith("delete from public.company_reapply_rule")) {
    delete rules[params[0]];
    return { rows: [] };
  }
  throw new Error(`unexpected query: ${q}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  setting = { ...DEFAULT };
  rules = {};
  calls = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(answer);
  txClient.query.mockImplementation(answer);
});

const as = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");

describe("GET /api/admin/reapply-rules", () => {
  it("returns the default and every client by name (rule null = uses the default)", async () => {
    rules[KABAYAN] = SIX_MONTHS;
    const res = await as("get", "/api/admin/reapply-rules");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      default: DEFAULT,
      companies: [
        { companyId: CLAYGO, companyName: "ClayGo", rule: null },
        { companyId: KABAYAN, companyName: "Kabayan Mart", rule: SIX_MONTHS },
      ],
    });
  });

  it("a missing or broken default setting falls back to the shared default (1 year, any failed, result date, early off)", async () => {
    setting = null;
    expect((await as("get", "/api/admin/reapply-rules")).body.data.default).toEqual(DEFAULT);
    setting = { waitValue: "x" };
    expect((await as("get", "/api/admin/reapply-rules")).body.data.default).toEqual(DEFAULT);
  });

  it("HR and admin may use it; an applicant may not", async () => {
    role = "admin";
    expect((await as("get", "/api/admin/reapply-rules")).status).toBe(200);
    role = "applicant";
    expect((await as("get", "/api/admin/reapply-rules")).status).toBe(403);
    expect((await as("put", "/api/admin/reapply-rules/default").send(SIX_MONTHS)).status).toBe(403);
  });
});

describe("writes", () => {
  it("PUT /default stores the rule (upsert, by the signed-in user)", async () => {
    const res = await as("put", "/api/admin/reapply-rules/default").send(SIX_MONTHS);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(SIX_MONTHS);
    const write = calls.find((c) => c.sql.startsWith("insert into public.system_setting"));
    expect(write.params).toEqual([JSON.stringify(SIX_MONTHS), USER_ID]);
    expect(write.sql).toContain("on conflict (setting_key) do update set setting_value = excluded.setting_value, updated_by = excluded.updated_by");
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function));
  });

  it("PUT /companies/:id gives the client its own rule; DELETE puts it back on the default", async () => {
    let res = await as("put", `/api/admin/reapply-rules/companies/${KABAYAN}`).send(SIX_MONTHS);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ source: "company", companyName: "Kabayan Mart", rule: SIX_MONTHS });
    const upsert = calls.find((c) => c.sql.startsWith("insert into public.company_reapply_rule"));
    expect(upsert.params).toEqual([KABAYAN, 6, "month", "not_hired", "application_date", true, USER_ID]);

    res = await as("delete", `/api/admin/reapply-rules/companies/${KABAYAN}`);
    expect(res.body.data).toEqual({ source: "default", companyName: "Kabayan Mart", rule: DEFAULT });
  });

  it("GET /companies/:id is the rule a new vacancy copies; unknown company → 404 (also on write)", async () => {
    expect((await as("get", `/api/admin/reapply-rules/companies/${CLAYGO}`)).body.data).toEqual({ source: "default", companyName: "ClayGo", rule: DEFAULT });
    const unknown = "55555555-5555-4555-8555-555555555559";
    expect((await as("get", `/api/admin/reapply-rules/companies/${unknown}`)).status).toBe(404);
    expect((await as("put", `/api/admin/reapply-rules/companies/${unknown}`).send(SIX_MONTHS)).status).toBe(404);
    expect(calls.some((c) => c.sql.startsWith("insert into public.company_reapply_rule"))).toBe(false);
  });

  it.each([
    ["a wait of 0", { waitValue: 0 }, "waitValue"],
    ["a wait over 120", { waitValue: 121 }, "waitValue"],
    ["a fractional wait", { waitValue: 1.5 }, "waitValue"],
    ["weeks", { waitUnit: "week" }, "waitUnit"],
    ["an unknown scope", { appliesTo: "anyone" }, "appliesTo"],
    ["an unknown start", { countsFrom: "hire_date" }, "countsFrom"],
    ["no early flag", { allowEarly: undefined }, "allowEarly"],
  ])("refuses %s (400, nothing written)", async (_label, change, path) => {
    const res = await as("put", "/api/admin/reapply-rules/default").send({ ...SIX_MONTHS, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toContain(path);
    expect(calls.some((c) => c.sql.startsWith("insert"))).toBe(false);
  });
});
