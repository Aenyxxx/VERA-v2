// Decision 42 / A8: PATCH /api/applicant/consents/talent-pool — the applicant's talent-pool choice. One transaction: the
// current value on user_account and an append-only consent_record row (kind talent_pool, source profile).
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, fakeQueries, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const patch = (body) =>
  request(app).patch("/api/applicant/consents/talent-pool").set("Authorization", "Bearer t").set("User-Agent", "VERA-test/1.0").send(body);
const flat = (sql) => sql.replace(/\s+/g, " ").trim();

beforeEach(() => {
  vi.clearAllMocks();
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(fakeQueries());
  txClient.query.mockImplementation(async (sql) => (sql.includes("update public.user_account") ? { rowCount: 1, rows: [] } : { rows: [] }));
});

describe("PATCH /api/applicant/consents/talent-pool (decision 42, A8)", () => {
  it.each([true, false])("optIn %s: updates the account and appends a consent row in ONE transaction", async (optIn) => {
    const res = await patch({ optIn });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ talentPoolOptIn: optIn });
    expect(withTransaction).toHaveBeenCalledOnce();
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function));

    const [update, consent] = txClient.query.mock.calls;
    expect(txClient.query).toHaveBeenCalledTimes(2);
    expect(flat(update[0])).toBe(
      "update public.user_account set talent_pool_opt_in = $2 where user_account_id = $1 and role = 'applicant'",
    );
    expect(update[1]).toEqual([USER_ID, optIn]);
    expect(flat(consent[0])).toMatch(/^insert into public\.consent_record/);
    expect(consent[1].slice(0, 7)).toEqual([USER_ID, "talent_pool", optIn, null, null, "profile", "VERA-test/1.0"]);
  });

  it("is applicant only: HR gets 403 and nothing is written", async () => {
    pool.query.mockImplementation(fakeQueries({ account: account({ role: "hr" }) }));
    const res = await patch({ optIn: true });
    expect(res.status).toBe(403);
    expect(txClient.query).not.toHaveBeenCalled();
  });

  it.each([
    ["no body", {}],
    ["a string", { optIn: "yes" }],
    ["an extra key", { optIn: true, userId: "someone-else" }],
  ])("refuses %s with 400 and writes nothing", async (_label, body) => {
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});
