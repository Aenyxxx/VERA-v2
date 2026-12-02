// Decision 51: job roles API (Settings → Job roles and skills; HR and admin, A14). A small in-memory list answers the
// module's SQL; the unique index on lower(name) is played by the fake insert / rename (23505 job_role_name_key).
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

const id = (n) => `44444444-4444-4444-8444-00000000000${n}`;

let role;
let roles; // [{ jobRoleId, name, isActive, templateCount, vacancyCount }]
let writes;

const duplicate = () => Object.assign(new Error("dup"), { code: "23505", constraint: "job_role_name_key" });
const taken = (name, except) => roles.some((r) => r.name.toLowerCase() === name.toLowerCase() && r.jobRoleId !== except);

async function answer(sql, params) {
  const q = sql.replace(/\s+/g, " ").trim();
  if (q.includes("from public.user_account")) return { rows: [account({ role })] };
  if (q.includes("from public.job_role r where ($1::boolean is null")) {
    return { rows: roles.filter((r) => params[0] === null || r.isActive === params[0]) };
  }
  if (q.includes("from public.job_role r where r.job_role_id = $1::uuid")) {
    return { rows: roles.filter((r) => r.jobRoleId === params[0]) };
  }
  if (q.startsWith("insert into public.job_role")) {
    if (taken(params[0])) throw duplicate();
    const row = { jobRoleId: id(roles.length + 1), name: params[0], isActive: true, templateCount: 0, vacancyCount: 0 };
    roles.push(row);
    writes.push(["insert", ...params]);
    return { rows: [{ jobRoleId: row.jobRoleId }] };
  }
  if (q.startsWith("update public.job_role set name")) {
    const row = roles.find((r) => r.jobRoleId === params[0]);
    if (row && taken(params[1], params[0])) throw duplicate();
    if (row) row.name = params[1];
    writes.push(["rename", params[1]]);
    return { rowCount: row ? 1 : 0, rows: [] };
  }
  if (q.startsWith("update public.job_role set is_active")) {
    const row = roles.find((r) => r.jobRoleId === params[0]);
    if (row) row.isActive = params[1];
    writes.push(["active", params[1]]);
    return { rowCount: row ? 1 : 0, rows: [] };
  }
  throw new Error(`unexpected query: ${q}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  writes = [];
  roles = [
    { jobRoleId: id(1), name: "Cashier", isActive: true, templateCount: 2, vacancyCount: 5 },
    { jobRoleId: id(2), name: "Bagger", isActive: false, templateCount: 0, vacancyCount: 1 },
  ];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(answer);
  txClient.query.mockImplementation(answer);
});

const as = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");

describe("GET /api/admin/job-roles", () => {
  it("lists every role with its template and vacancy counts; the SQL orders by name", async () => {
    const res = await as("get", "/api/admin/job-roles");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(roles);
    const [sql] = pool.query.mock.calls.map(([s]) => s.replace(/\s+/g, " ")).filter((s) => s.includes("from public.job_role r"));
    expect(sql).toContain('(select count(*)::int from public.vacancy_template t where t.job_role_id = r.job_role_id) as "templateCount"');
    expect(sql).toContain('(select count(*)::int from public.job_vacancy v where v.job_role_id = r.job_role_id) as "vacancyCount"');
    expect(sql).toContain("order by lower(r.name)");
  });

  it("filters by status", async () => {
    expect((await as("get", "/api/admin/job-roles?status=active")).body.data.map((r) => r.name)).toEqual(["Cashier"]);
    expect((await as("get", "/api/admin/job-roles?status=inactive")).body.data.map((r) => r.name)).toEqual(["Bagger"]);
    expect((await as("get", "/api/admin/job-roles?status=maybe")).status).toBe(400);
  });

  it("HR and admin may use it; an applicant may not (403)", async () => {
    role = "admin";
    expect((await as("get", "/api/admin/job-roles")).status).toBe(200);
    role = "applicant";
    expect((await as("get", "/api/admin/job-roles")).status).toBe(403);
    expect((await as("post", "/api/admin/job-roles").send({ name: "Stocker" })).status).toBe(403);
    expect(writes).toEqual([]);
  });
});

describe("POST / PATCH", () => {
  it("adds a role (trimmed, inner spaces collapsed) in a transaction by the signed-in user", async () => {
    const res = await as("post", "/api/admin/job-roles").send({ name: "  Store   Crew " });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name: "Store Crew", isActive: true, templateCount: 0, vacancyCount: 0 });
    expect(writes).toEqual([["insert", "Store Crew", USER_ID]]);
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function));
  });

  it.each([
    ["an empty name", "   ", "Enter the job role"],
    ["a name over 100 characters", "x".repeat(101), "At most 100 characters"],
  ])("refuses %s (400)", async (_label, name, message) => {
    const res = await as("post", "/api/admin/job-roles").send({ name });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path: "name", message });
    expect(writes).toEqual([]);
  });

  it("a name already used, ignoring case → 409 at name", async () => {
    const res = await as("post", "/api/admin/job-roles").send({ name: "CASHIER" });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      message: "A job role with this name already exists.",
      details: [{ path: "name", message: "A job role with this name already exists." }],
    });
  });

  it("renames; renaming onto another role's name → 409; its own name in another case is fine", async () => {
    let res = await as("patch", `/api/admin/job-roles/${id(1)}`).send({ name: "Cashier (Grocery)" });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Cashier (Grocery)");
    res = await as("patch", `/api/admin/job-roles/${id(1)}`).send({ name: "bagger" });
    expect(res.status).toBe(409);
    res = await as("patch", `/api/admin/job-roles/${id(1)}`).send({ name: "CASHIER (GROCERY)" });
    expect(res.status).toBe(200);
    expect((await as("patch", `/api/admin/job-roles/${id(9)}`).send({ name: "Nobody" })).status).toBe(404);
  });

  it("deactivates and activates (no delete route)", async () => {
    let res = await as("patch", `/api/admin/job-roles/${id(1)}/status`).send({ isActive: false });
    expect(res.body.data.isActive).toBe(false);
    res = await as("patch", `/api/admin/job-roles/${id(1)}/status`).send({ isActive: true });
    expect(res.body.data.isActive).toBe(true);
    expect(writes).toEqual([["active", false], ["active", true]]);
    expect((await as("patch", `/api/admin/job-roles/${id(9)}/status`).send({ isActive: false })).status).toBe(404);
    expect((await as("patch", `/api/admin/job-roles/${id(1)}/status`).send({ isActive: "no" })).status).toBe(400);
    expect((await as("delete", `/api/admin/job-roles/${id(1)}`)).status).toBe(404);
  });
});
