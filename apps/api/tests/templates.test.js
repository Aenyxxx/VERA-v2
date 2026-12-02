// Decision 51 (p14): vacancy templates API (Settings → Job roles and skills; HR and admin, A14). An in-memory store
// answers the module's SQL, so the rules (active role, weights = 100, active bank skills in order, unique name per
// role, never a company / slots / status) are checked end to end through the routes.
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

const CASHIER = "44444444-4444-4444-8444-000000000001";
const BAGGER = "44444444-4444-4444-8444-000000000002"; // inactive
const skill = (n) => `88888888-8888-4888-8888-00000000000${n}`;
const tid = (n) => `33333333-3333-4333-8333-00000000000${n}`;
const COMPANY_ID = "55555555-5555-4555-8555-555555555555";

let role;
let roles;
let skills; // skillId → { name, isActive }
let templates; // [{ templateId, jobRoleId, name, ..., sectionWeights (object), usageCount, isActive, skillIds }]
let calls; // every SQL call: { sql, params }

const roleOf = (id) => roles.find((r) => r.jobRoleId === id);
const view = (t) => ({
  templateId: t.templateId,
  name: t.name,
  jobRoleId: t.jobRoleId,
  jobRoleName: roleOf(t.jobRoleId).name,
  jobRoleActive: roleOf(t.jobRoleId).isActive,
  jobDescription: t.jobDescription,
  keyResponsibilities: t.keyResponsibilities,
  experienceRequirement: t.experienceRequirement,
  minEducationLevel: t.minEducationLevel,
  sectionWeights: t.sectionWeights,
  usageCount: t.usageCount,
  isActive: t.isActive,
  skillCount: t.skillIds.length,
  reapply: t.reapply, // decision 52
});
// decision 52: the five reapply columns (all null = the client's rule)
const reapplyOf = ([waitValue, waitUnit, appliesTo, countsFrom, allowEarly]) =>
  waitValue === null ? null : { waitValue, waitUnit, appliesTo, countsFrom, allowEarly };
const nameTaken = (jobRoleId, name, except) =>
  templates.some((t) => t.jobRoleId === jobRoleId && t.name.toLowerCase() === name.toLowerCase() && t.templateId !== except);
const duplicate = () => Object.assign(new Error("dup"), { code: "23505", constraint: "vacancy_template_name_key" });

async function answer(sql, params = []) {
  const q = sql.replace(/\s+/g, " ").trim();
  if (q.includes("from public.user_account")) return { rows: [account({ role })] };
  calls.push({ sql: q, params });
  if (q.includes("from public.job_role where job_role_id = $1::uuid")) {
    const r = roleOf(params[0]);
    return { rows: r ? [r] : [] };
  }
  if (q.includes("where s.skill_id = any($1::uuid[])")) {
    const owner = templates.find((t) => t.templateId === params[1]);
    return {
      rows: params[0]
        .filter((id) => skills[id])
        .map((id) => ({ skillId: id, isActive: skills[id].isActive, linked: Boolean(owner?.skillIds.includes(id)) })),
    };
  }
  if (q.includes("from public.vacancy_template t") && q.includes("where ($1::text is null")) {
    const [pattern, jobRoleId, active] = params;
    const needle = pattern?.slice(1, -1).toLowerCase();
    return {
      rows: templates
        .filter((t) => !needle || t.name.toLowerCase().includes(needle) || roleOf(t.jobRoleId).name.toLowerCase().includes(needle))
        .filter((t) => !jobRoleId || t.jobRoleId === jobRoleId)
        .filter((t) => active === null || t.isActive === active)
        .map(view),
    };
  }
  if (q.includes("from public.vacancy_template t") && q.includes("where t.vacancy_template_id = $1::uuid")) {
    const t = templates.find((x) => x.templateId === params[0]);
    return { rows: t ? [view(t)] : [] };
  }
  if (q.includes("from public.vacancy_template_skill ts join public.skill s")) {
    const t = templates.find((x) => x.templateId === params[0]);
    return { rows: (t?.skillIds ?? []).map((id) => ({ skillId: id, name: skills[id].name, isActive: skills[id].isActive })) };
  }
  if (q.startsWith("insert into public.vacancy_template ")) {
    if (nameTaken(params[0], params[1])) throw duplicate();
    const t = {
      templateId: tid(templates.length + 1), jobRoleId: params[0], name: params[1], jobDescription: params[2],
      keyResponsibilities: params[3], experienceRequirement: params[4], minEducationLevel: params[5],
      sectionWeights: JSON.parse(params[6]), usageCount: 0, isActive: true, skillIds: [],
      reapply: reapplyOf(params.slice(7, 12)),
    };
    templates.push(t);
    return { rows: [{ templateId: t.templateId }] };
  }
  if (q.startsWith("update public.vacancy_template set job_role_id")) {
    const t = templates.find((x) => x.templateId === params[0]);
    if (nameTaken(params[1], params[2], params[0])) throw duplicate();
    Object.assign(t, {
      jobRoleId: params[1], name: params[2], jobDescription: params[3], keyResponsibilities: params[4],
      experienceRequirement: params[5], minEducationLevel: params[6], sectionWeights: JSON.parse(params[7]),
      reapply: reapplyOf(params.slice(8, 13)),
    });
    return { rowCount: 1, rows: [] };
  }
  if (q.startsWith("delete from public.vacancy_template_skill")) {
    templates.find((x) => x.templateId === params[0]).skillIds = [];
    return { rows: [] };
  }
  if (q.startsWith("insert into public.vacancy_template_skill")) {
    templates.find((x) => x.templateId === params[0]).skillIds[params[2]] = params[1];
    return { rows: [] };
  }
  if (q.startsWith("update public.vacancy_template set is_active")) {
    const t = templates.find((x) => x.templateId === params[0]);
    if (t) t.isActive = params[1];
    return { rowCount: t ? 1 : 0, rows: [] };
  }
  throw new Error(`unexpected query: ${q}`);
}

const BODY = {
  jobRoleId: CASHIER,
  name: "Cashier · standard",
  jobDescription: "Handles payments at the counter.",
  keyResponsibilities: "Process payments\nIssue receipts",
  experienceRequirement: "Retail cashier experience",
  minEducationLevel: "senior_high",
  sectionWeights: [
    { sectionCode: "A", weight: 30 },
    { sectionCode: "B", weight: 30 },
    { sectionCode: "C", weight: 40 },
  ],
  skillIds: [skill(3), skill(1)],
};

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  calls = [];
  roles = [
    { jobRoleId: CASHIER, name: "Cashier", isActive: true },
    { jobRoleId: BAGGER, name: "Bagger", isActive: false },
  ];
  skills = {
    [skill(1)]: { name: "Cash handling", isActive: true },
    [skill(2)]: { name: "Bagging", isActive: false },
    [skill(3)]: { name: "Customer service", isActive: true },
  };
  templates = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(answer);
  txClient.query.mockImplementation(answer);
});

const as = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const writes = () => calls.filter((c) => /^(insert|update|delete)/.test(c.sql));

describe("POST /api/admin/vacancy-templates", () => {
  it("creates the template and its skills in order, in one transaction; weights are stored as { A, B, C }", async () => {
    const res = await as("post", "/api/admin/vacancy-templates").send(BODY);
    expect(res.status).toBe(201);
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function));
    expect(res.body.data).toMatchObject({
      name: "Cashier · standard",
      jobRoleName: "Cashier",
      usageCount: 0,
      isActive: true,
      skillCount: 2,
      sectionWeights: BODY.sectionWeights,
      skills: [
        { skillId: skill(3), name: "Customer service", isActive: true },
        { skillId: skill(1), name: "Cash handling", isActive: true },
      ],
    });
    const insert = writes()[0];
    expect(insert.params).toEqual([
      CASHIER, "Cashier · standard", BODY.jobDescription, BODY.keyResponsibilities, BODY.experienceRequirement,
      "senior_high", JSON.stringify({ A: 30, B: 30, C: 40 }), null, null, null, null, null, USER_ID, // no reapply rule (decision 52)
    ]);
    expect(res.body.data.reapply).toBeNull();
    expect(writes().filter((c) => c.sql.startsWith("insert into public.vacancy_template_skill")).map((c) => c.params)).toEqual([
      [tid(1), skill(3), 0],
      [tid(1), skill(1), 1],
    ]);
  });

  it("company, slots and status are never stored: dropped by the schema, never in any SQL or parameter", async () => {
    const res = await as("post", "/api/admin/vacancy-templates").send({
      ...BODY,
      companyId: COMPANY_ID,
      companyName: "Kabayan Mart",
      slotsNeeded: 7,
      status: "open",
    });
    expect(res.status).toBe(201);
    for (const { sql, params } of calls) {
      expect(sql).not.toMatch(/company|slots|status/);
      expect(params.flat()).not.toContain(COMPANY_ID);
      expect(params.flat()).not.toContain("Kabayan Mart");
      expect(params.flat()).not.toContain(7);
      expect(params.flat()).not.toContain("open");
    }
    for (const key of ["companyId", "companyName", "slotsNeeded", "status"]) expect(res.body.data).not.toHaveProperty(key);
  });

  it.each([
    ["90%", [{ sectionCode: "A", weight: 30 }, { sectionCode: "B", weight: 30 }, { sectionCode: "C", weight: 30 }], "Weights must total 100%; now 90%"],
    ["none (0%)", [], "Weights must total 100%; now 0%"],
  ])("weights that total %s → 400 (a template always totals 100)", async (_label, sectionWeights, message) => {
    const res = await as("post", "/api/admin/vacancy-templates").send({ ...BODY, sectionWeights });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path: "sectionWeights", message });
    expect(writes()).toEqual([]);
  });

  it.each([
    ["no skills", { skillIds: [] }, "skillIds", "Choose at least one skill"],
    ["the same skill twice", { skillIds: [skill(1), skill(1)] }, "skillIds", "Each skill can be chosen once"],
    ["no name", { name: "  " }, "name", "Enter the template name"],
    ["no job role", { jobRoleId: undefined }, "jobRoleId", "Choose a job role"],
  ])("refuses %s (400)", async (_label, change, path, message) => {
    const res = await as("post", "/api/admin/vacancy-templates").send({ ...BODY, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path, message });
  });

  it.each([
    ["an inactive skill", { skillIds: [skill(2)] }, "skillIds"],
    ["a skill not in the bank", { skillIds: [skill(9)] }, "skillIds"],
    ["an inactive job role", { jobRoleId: BAGGER }, "jobRoleId"],
    ["an unknown job role", { jobRoleId: "44444444-4444-4444-8444-000000000009" }, "jobRoleId"],
  ])("refuses %s (422), nothing written", async (_label, change, path) => {
    const res = await as("post", "/api/admin/vacancy-templates").send({ ...BODY, ...change });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0].path).toBe(path);
    expect(writes()).toEqual([]);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("the same name in the same role (ignoring case) → 409; in another role it is fine", async () => {
    await as("post", "/api/admin/vacancy-templates").send(BODY);
    const res = await as("post", "/api/admin/vacancy-templates").send({ ...BODY, name: "CASHIER · STANDARD" });
    expect(res.status).toBe(409);
    expect(res.body.error.details).toEqual([{ path: "name", message: "This job role already has a template with this name." }]);
    roles.push({ jobRoleId: "44444444-4444-4444-8444-000000000003", name: "Store Crew", isActive: true });
    expect((await as("post", "/api/admin/vacancy-templates").send({ ...BODY, jobRoleId: "44444444-4444-4444-8444-000000000003" })).status).toBe(201);
  });

  it("is for staff only (applicant 403)", async () => {
    role = "applicant";
    expect((await as("post", "/api/admin/vacancy-templates").send(BODY)).status).toBe(403);
    expect((await as("get", "/api/admin/vacancy-templates")).status).toBe(403);
  });
});

describe("edit, status, list and detail", () => {
  beforeEach(async () => {
    await as("post", "/api/admin/vacancy-templates").send(BODY);
    calls = [];
  });

  it("edit replaces the fields and the skills in the new order", async () => {
    const res = await as("patch", `/api/admin/vacancy-templates/${tid(1)}`).send({
      ...BODY,
      name: "Cashier · night shift",
      minEducationLevel: null,
      sectionWeights: [{ sectionCode: "A", weight: 50 }, { sectionCode: "C", weight: 50 }],
      skillIds: [skill(1)],
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: "Cashier · night shift",
      minEducationLevel: null,
      sectionWeights: [
        { sectionCode: "A", weight: 50 },
        { sectionCode: "B", weight: 0 },
        { sectionCode: "C", weight: 50 },
      ],
      skills: [{ skillId: skill(1), name: "Cash handling", isActive: true }],
    });
    const sql = writes().map((c) => c.sql.split(" set ")[0].split(" (")[0]);
    expect(sql).toEqual([
      "update public.vacancy_template",
      "delete from public.vacancy_template_skill where vacancy_template_id = $1::uuid",
      "insert into public.vacancy_template_skill",
    ]);
  });

  it("edit keeps a skill and a role deactivated after they were chosen; a new inactive one is refused", async () => {
    skills[skill(3)].isActive = false;
    roles[0].isActive = false;
    expect((await as("patch", `/api/admin/vacancy-templates/${tid(1)}`).send(BODY)).status).toBe(200);
    expect((await as("patch", `/api/admin/vacancy-templates/${tid(1)}`).send({ ...BODY, skillIds: [skill(2)] })).status).toBe(422);
    expect((await as("patch", `/api/admin/vacancy-templates/${tid(1)}`).send({ ...BODY, jobRoleId: BAGGER })).status).toBe(422);
    expect((await as("patch", `/api/admin/vacancy-templates/${tid(9)}`).send(BODY)).status).toBe(404);
  });

  it("deactivates and activates; unknown → 404", async () => {
    let res = await as("patch", `/api/admin/vacancy-templates/${tid(1)}/status`).send({ isActive: false });
    expect(res.body.data.isActive).toBe(false);
    res = await as("patch", `/api/admin/vacancy-templates/${tid(1)}/status`).send({ isActive: true });
    expect(res.body.data.isActive).toBe(true);
    expect((await as("patch", `/api/admin/vacancy-templates/${tid(9)}/status`).send({ isActive: false })).status).toBe(404);
  });

  it("lists with search (template or role name), role and status filters; weights as a list", async () => {
    await as("patch", `/api/admin/vacancy-templates/${tid(1)}/status`).send({ isActive: false });
    let res = await as("get", "/api/admin/vacancy-templates?search=cash");
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ templateId: tid(1), jobRoleName: "Cashier", skillCount: 2, usageCount: 0, sectionWeights: BODY.sectionWeights });
    res = await as("get", "/api/admin/vacancy-templates?status=active");
    expect(res.body.data).toEqual([]);
    res = await as("get", `/api/admin/vacancy-templates?jobRoleId=${BAGGER}`);
    expect(res.body.data).toEqual([]);
    const list = calls.find((c) => c.sql.includes("where ($1::text is null"));
    expect(list.sql).toContain("order by lower(r.name), lower(t.name)");
  });

  it("detail returns the skills in order; unknown → 404", async () => {
    const res = await as("get", `/api/admin/vacancy-templates/${tid(1)}`);
    expect(res.body.data.skills.map((s) => s.name)).toEqual(["Customer service", "Cash handling"]);
    expect((await as("get", `/api/admin/vacancy-templates/${tid(9)}`)).status).toBe(404);
  });

  it("a skill deleted between the check and the save (FK) → 422, not 500", async () => {
    txClient.query.mockImplementationOnce(async () => {
      throw Object.assign(new Error("fk"), { code: "23503", constraint: "vacancy_template_skill_skill_fk" });
    });
    const res = await as("post", "/api/admin/vacancy-templates").send({ ...BODY, name: "Another" });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toBe("A chosen skill is not in the skills bank.");
  });
});

describe("decision 52: a template's optional reapply rule", () => {
  const RULE = { waitValue: 6, waitUnit: "month", appliesTo: "not_hired", countsFrom: "result_date", allowEarly: true };

  it("is stored in its five columns and returned; editing to null clears it (the client's rule applies)", async () => {
    let res = await as("post", "/api/admin/vacancy-templates").send({ ...BODY, reapply: RULE });
    expect(res.status).toBe(201);
    expect(res.body.data.reapply).toEqual(RULE);
    expect(writes()[0].params.slice(7, 12)).toEqual([6, "month", "not_hired", "result_date", true]);
    expect(writes()[0].sql).toContain("reapply_wait_value, reapply_wait_unit, reapply_applies_to, reapply_counts_from, reapply_allow_early, created_by");

    res = await as("patch", `/api/admin/vacancy-templates/${tid(1)}`).send({ ...BODY, reapply: null });
    expect(res.status).toBe(200);
    expect(res.body.data.reapply).toBeNull();
    const update = writes().find((c) => c.sql.startsWith("update public.vacancy_template set job_role_id"));
    expect(update.params.slice(8, 13)).toEqual([null, null, null, null, null]);
  });

  it.each([
    ["a partial rule", { waitValue: 6 }],
    ["a wait of 0", { ...RULE, waitValue: 0 }],
    ["an unknown scope", { ...RULE, appliesTo: "anyone" }],
  ])("refuses %s (400)", async (_label, reapply) => {
    const res = await as("post", "/api/admin/vacancy-templates").send({ ...BODY, reapply });
    expect(res.status).toBe(400);
    expect(res.body.error.details.some((d) => d.path.startsWith("reapply"))).toBe(true);
    expect(writes()).toEqual([]);
  });
});
