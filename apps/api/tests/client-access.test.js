// Decision 59, owner condition 4: the route matrix, built from the MOUNTED routers (not a hand-written list).
// - A client token on every /api/admin/* and /api/applicant/* route → 403, and nothing but the account lookup runs.
// - An applicant, HR or admin token on every /api/client/* route → 403.
// - The only route under those prefixes left out is the Google OAuth callback (decision 53: mounted before the admin
//   area, no bearer token, protected by the one-time state).
// Express 5 keeps no mount path on a router layer, so Router.prototype.use is wrapped BEFORE the app is imported to
// record each mount path on the layers it adds.
import { Router } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn() }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn(), admin: {} } } }));

// Router() returns a function whose prototype is a new Router instance; Router.prototype is one level up.
const proto = Object.getPrototypeOf(Object.getPrototypeOf(Router()));
const originalUse = proto.use;
proto.use = function use(...args) {
  const before = this.stack.length;
  const result = originalUse.apply(this, args);
  const mountPath = typeof args[0] === "string" ? args[0] : "";
  for (const layer of this.stack.slice(before)) layer.mountPath = mountPath === "/" ? "" : mountPath;
  return result;
};

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const OAUTH_CALLBACK = "GET /api/admin/integrations/google/callback/"; // mounted path + the router's "/"
const SOME_ID = "77777777-7777-4777-8777-777777777777";

/** Every route leaf: { method, path } with the full mounted path. */
function leaves(stack, prefix = "") {
  return stack.flatMap((layer) => {
    if (layer.route) {
      return Object.keys(layer.route.methods)
        .filter((m) => m !== "_all")
        .map((method) => ({ method, path: `${prefix}${layer.route.path}` }));
    }
    if (layer.handle?.stack) return leaves(layer.handle.stack, `${prefix}${layer.mountPath ?? ""}`);
    return [];
  });
}

const all = leaves(app.router.stack);
const concrete = (path) => path.replace(/:[A-Za-z]+/g, SOME_ID);
const label = (r) => `${r.method.toUpperCase()} ${r.path}`;
const under = (prefix) => all.filter((r) => r.path.startsWith(prefix));

let role;
let queries;

beforeEach(() => {
  vi.clearAllMocks();
  role = "client";
  queries = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    queries.push({ sql, params });
    return { rows: [] };
  });
});

beforeAll(() => {
  proto.use = originalUse; // the routers are built: restore the prototype for anything created later
});

describe("the matrix is built from the mounted routers", () => {
  it("finds the admin, applicant and client areas with their routes", () => {
    expect(under("/api/admin/").length).toBeGreaterThan(120);
    expect(under("/api/applicant/").length).toBeGreaterThan(25);
    expect(under("/api/client/").map(label).sort()).toEqual([
      "GET /api/client/company/logo/", // item 82: the client's own company logo
      "GET /api/client/vacancies/",
      "GET /api/client/vacancies/:id",
      "POST /api/client/vacancies/:id/approve",
      "POST /api/client/vacancies/:id/request-changes",
    ]);
    expect(all.map(label)).toContain("POST /api/admin/client-accounts/");
    expect(all.map(label)).toContain("POST /api/admin/vacancies/:id/send-for-approval");
    expect(all.map(label)).toContain("PATCH /api/admin/companies/:id/client-approval");
    // item 82: the staff logo routes are in the matrix (client → 403 below) and none is under /api/applicant/
    expect(all.map(label)).toEqual(
      expect.arrayContaining([
        "GET /api/admin/companies/logos",
        "PUT /api/admin/companies/:id/logo",
        "DELETE /api/admin/companies/:id/logo",
      ]),
    );
    expect(under("/api/applicant/").filter((r) => /logo/i.test(r.path))).toEqual([]);
  });
});

describe("a client token on every /api/admin/* and /api/applicant/* route → 403", () => {
  const admin = under("/api/admin/").filter((r) => label(r) !== OAUTH_CALLBACK);
  const applicant = under("/api/applicant/");

  it("the OAuth callback is the only route left out", () => {
    const excluded = [...under("/api/admin/"), ...applicant].filter((r) => !admin.includes(r) && !applicant.includes(r));
    expect(excluded.map(label)).toEqual([OAUTH_CALLBACK]);
  });

  it.each([...admin, ...applicant].map((r) => [label(r), r]))("%s", async (_name, r) => {
    const res = await request(app)[r.method](concrete(r.path)).set("Authorization", "Bearer t").send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(queries).toEqual([]); // nothing but the account lookup ran
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

describe("applicant and staff tokens on every /api/client/* route → 403", () => {
  const client = under("/api/client/");
  it.each(["applicant", "hr", "admin"].flatMap((r) => client.map((route) => [r, label(route), route])))("%s: %s", async (r, _name, route) => {
    role = r;
    const res = await request(app)[route.method](concrete(route.path)).set("Authorization", "Bearer t").send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(queries).toEqual([]); // not even the company_user lookup
  });
});
