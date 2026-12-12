// Decision 50 Part A: Skills Bank API (HR and admin, A14). A small in-memory bank answers the module's SQL, so the
// rules (unique names / aliases ignoring case, alias ≠ any skill name, delete only when unused) and the CSV import
// can be checked end to end through the routes.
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

const CF = "c1c1c1c1-0000-4000-8000-000000000001"; // Customer-facing
const OPS = "c1c1c1c1-0000-4000-8000-000000000002"; // Operations
const id = (n) => `5c5c5c5c-0000-4000-8000-00000000000${n}`;

let role;
let bank; // { categories: [{ categoryId, name }], skills: [{ skillId, name, categoryId, isActive, used, templates? }], aliases: [{ skillId, alias }] }
let writes;
let nextId;

const lower = (s) => s.toLowerCase();
const categoryName = (categoryId) => bank.categories.find((c) => c.categoryId === categoryId)?.name;
const skillView = (s) => ({
  skillId: s.skillId,
  name: s.name,
  categoryId: s.categoryId,
  categoryName: categoryName(s.categoryId),
  isActive: s.isActive,
  aliases: bank.aliases.filter((a) => a.skillId === s.skillId).map((a) => a.alias),
  vacancyCount: s.used,
});

/** The module's SQL, answered from `bank`. Writes are recorded in order (with the lock). */
async function answer(sql, params = []) {
  const q = sql.replace(/\s+/g, " ").trim();
  if (q.includes("from public.user_account")) return { rows: [account({ role })] };
  if (q.includes("pg_advisory_xact_lock")) {
    writes.push("lock");
    return { rows: [{}] };
  }
  // reads
  if (q.includes("limit $5 offset $6")) {
    const rows = bank.skills.map((s) => ({ ...skillView(s), jobTitles: s.used ? ["Cashier"] : [] }));
    return { rows };
  }
  if (q.includes("count(*)::int as total")) return { rows: [{ total: bank.skills.length }] };
  if (q.includes('as "activeSkills"')) {
    return { rows: [{ activeSkills: 3, inactiveSkills: 1, categories: 2, vacanciesUsing: 4, vacanciesNotLinked: 2 }] };
  }
  if (q.includes("order by lower(c.name), lower(s.name)")) {
    const rows = bank.skills
      .filter((s) => s.isActive)
      .map((s) => ({ skillId: s.skillId, name: s.name, categoryId: s.categoryId, categoryName: categoryName(s.categoryId) }));
    return { rows: rows.slice(0, params[1]) };
  }
  if (q.includes("where s.skill_id = $1::uuid")) {
    const s = bank.skills.find((x) => x.skillId === params[0]);
    return { rows: s ? [skillView(s)] : [] };
  }
  if (q.includes("order by v.created_at desc")) {
    const s = bank.skills.find((x) => x.skillId === params[0]);
    return { rows: s?.used ? [{ vacancyId: "v1", jobTitle: "Cashier", companyName: "Kabayan Mart", status: "open" }] : [] };
  }
  if (q.includes('(select count(*)::int from public.skill s where s.skill_category_id = c.skill_category_id) as "skillCount"')) {
    return { rows: bank.categories.map((c) => ({ ...c, skillCount: bank.skills.filter((s) => s.categoryId === c.categoryId).length })) };
  }
  if (q.includes("from public.skill_category where lower(name) = lower($1)")) {
    return { rows: bank.categories.filter((c) => lower(c.name) === lower(params[0])) };
  }
  if (q.startsWith("select 1 from public.skill_category")) return { rows: bank.categories.filter((c) => c.categoryId === params[0]) };
  if (q.startsWith("select lower(name) as key from public.skill")) {
    return { rows: bank.skills.filter((s) => params[0].includes(lower(s.name)) && s.skillId !== params[1]).map((s) => ({ key: lower(s.name) })) };
  }
  if (q.startsWith("select lower(alias) as key from public.skill_alias")) {
    return { rows: bank.aliases.filter((a) => params[0].includes(lower(a.alias)) && a.skillId !== params[1]).map((a) => ({ key: lower(a.alias) })) };
  }
  if (q.startsWith("select count(*)::int as n from public.job_vacancy_skill")) {
    return { rows: [{ n: bank.skills.find((s) => s.skillId === params[0])?.used ?? 0 }] };
  }
  if (q.startsWith("select count(*)::int as n from public.vacancy_template_skill")) {
    return { rows: [{ n: bank.skills.find((s) => s.skillId === params[0])?.templates ?? 0 }] }; // decision 51
  }
  if (q.startsWith('select s.skill_id as "skillId", s.name, c.name as "categoryName"')) {
    return { rows: bank.skills.map((s) => ({ skillId: s.skillId, name: s.name, categoryName: categoryName(s.categoryId) })) };
  }
  if (q.startsWith('select skill_id as "skillId", alias from public.skill_alias')) return { rows: [...bank.aliases] };
  if (q.startsWith('select skill_category_id as "categoryId", name from public.skill_category')) return { rows: [...bank.categories] };
  // writes
  if (q.startsWith("insert into public.skill_category")) {
    const row = { categoryId: `c1c1c1c1-0000-4000-8000-00000000009${(nextId += 1)}`, name: params[0] };
    bank.categories.push(row);
    writes.push(["category", params[0]]);
    return { rows: [row] };
  }
  if (q.startsWith("insert into public.skill (")) {
    const skillId = id(5 + (nextId += 1));
    bank.skills.push({ skillId, name: params[0], categoryId: params[1], isActive: true, used: 0 });
    writes.push(["skill", params[0], categoryName(params[1]), params[2]]);
    return { rows: [{ skillId }] };
  }
  if (q.startsWith("update public.skill set name")) {
    const s = bank.skills.find((x) => x.skillId === params[0]);
    Object.assign(s, { name: params[1], categoryId: params[2] });
    writes.push(["rename", params[1]]);
    return { rowCount: 1, rows: [] };
  }
  if (q.startsWith("delete from public.skill_alias")) {
    bank.aliases = bank.aliases.filter((a) => a.skillId !== params[0]);
    writes.push(["clear aliases"]);
    return { rows: [] };
  }
  if (q.startsWith("insert into public.skill_alias")) {
    bank.aliases.push({ skillId: params[0], alias: params[1] });
    writes.push(["alias", params[1]]);
    return { rows: [] };
  }
  if (q.startsWith("update public.skill set is_active")) {
    const s = bank.skills.find((x) => x.skillId === params[0]);
    if (s) s.isActive = params[1];
    writes.push(["active", params[1]]);
    return { rowCount: s ? 1 : 0, rows: [] };
  }
  if (q.startsWith("delete from public.skill where")) {
    bank.skills = bank.skills.filter((x) => x.skillId !== params[0]);
    writes.push(["delete"]);
    return { rowCount: 1, rows: [] };
  }
  throw new Error(`unexpected query: ${q}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  writes = [];
  nextId = 0;
  bank = {
    categories: [
      { categoryId: CF, name: "Customer-facing" },
      { categoryId: OPS, name: "Operations" },
    ],
    skills: [
      { skillId: id(1), name: "Cashiering", categoryId: CF, isActive: true, used: 2 },
      { skillId: id(2), name: "Customer service", categoryId: CF, isActive: true, used: 0 },
      { skillId: id(3), name: "Inventory counting", categoryId: OPS, isActive: false, used: 0 },
    ],
    aliases: [
      { skillId: id(1), alias: "cashier work" },
      { skillId: id(1), alias: "till operation" },
      { skillId: id(3), alias: "stock count" },
    ],
  };
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(answer);
  txClient.query.mockImplementation(answer);
});

const as = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const queryOf = (fragment) => pool.query.mock.calls.find(([sql]) => sql.includes(fragment));

describe("reads (decision 50 Part A)", () => {
  it("list: one page with category, aliases, vacancy count and job titles; filters and paging go to SQL", async () => {
    const res = await as("get", "/api/admin/skills?search=cash_&categoryId=" + CF + "&status=active&page=2&pageSize=999");
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toEqual({
      skillId: id(1), name: "Cashiering", categoryId: CF, categoryName: "Customer-facing", isActive: true,
      aliases: ["cashier work", "till operation"], vacancyCount: 2, jobTitles: ["Cashier"],
    });
    expect(res.body.meta).toEqual({ page: 2, pageSize: 50, total: 3 }); // page size capped at 50
    const [sql, params] = queryOf("limit $5 offset $6");
    expect(params).toEqual(["%cash\\_%", CF, true, null, 50, 50]); // LIKE escaped; decision 50 Part B: $4 job role (none)
    expect(sql).toContain("s.name ilike $1");
    expect(sql).toContain("a.alias ilike $1"); // search also finds the "Also read as" wording
  });

  it("list: status=all (default) sends no status filter; inactive → false", async () => {
    await as("get", "/api/admin/skills");
    expect(queryOf("limit $5 offset $6")[1].slice(0, 3)).toEqual([null, null, null]);
    pool.query.mockClear();
    await as("get", "/api/admin/skills?status=inactive");
    expect(queryOf("limit $5 offset $6")[1][2]).toBe(false);
  });

  it("summary for the tiles", async () => {
    const res = await as("get", "/api/admin/skills/summary");
    expect(res.body.data).toEqual({ activeSkills: 3, inactiveSkills: 1, categories: 2, vacanciesUsing: 4, vacanciesNotLinked: 2 });
    expect(queryOf('as "activeSkills"')[1]).toEqual(["archived"]);
  });

  it("options without a search: every ACTIVE skill for browsing (up to 500, ordered by category then name)", async () => {
    const res = await as("get", "/api/admin/skills/options");
    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => s.name)).toEqual(["Cashiering", "Customer service"]); // the inactive one is not offered
    expect(res.body.data[0]).toEqual({ skillId: id(1), name: "Cashiering", categoryId: CF, categoryName: "Customer-facing" });
    expect(res.body.meta).toEqual({ truncated: false });
    expect(queryOf("order by lower(c.name), lower(s.name)")[1]).toEqual([null, 501]);
  });

  it("options with a search: name or alias, up to 50; truncated says the list was cut", async () => {
    const res = await as("get", "/api/admin/skills/options?search=till");
    expect(queryOf("order by lower(c.name), lower(s.name)")[1]).toEqual(["%till%", 51]);
    expect(res.body.meta.truncated).toBe(false);

    bank.skills = Array.from({ length: 60 }, (_, i) => ({ skillId: `s${i}`, name: `Skill ${i}`, categoryId: CF, isActive: true, used: 0 }));
    const cut = await as("get", "/api/admin/skills/options?search=skill");
    expect(cut.body.data).toHaveLength(50);
    expect(cut.body.meta.truncated).toBe(true);
  });

  it("one skill with the vacancies that use it; 404 unknown, 400 bad id", async () => {
    const res = await as("get", `/api/admin/skills/${id(1)}`);
    expect(res.body.data).toMatchObject({ name: "Cashiering", vacancies: [{ jobTitle: "Cashier", companyName: "Kabayan Mart", status: "open" }] });
    expect((await as("get", `/api/admin/skills/${id(9)}`)).status).toBe(404);
    expect((await as("get", "/api/admin/skills/nope")).status).toBe(400);
  });

  it("categories with their skill counts", async () => {
    const res = await as("get", "/api/admin/skill-categories");
    expect(res.body.data).toEqual([
      { categoryId: CF, name: "Customer-facing", skillCount: 2 },
      { categoryId: OPS, name: "Operations", skillCount: 1 },
    ]);
  });

  it.each(["hr", "admin"])("%s may use it; an applicant gets 403", async (r) => {
    role = r;
    expect((await as("get", "/api/admin/skills")).status).toBe(200);
    role = "applicant";
    expect((await as("get", "/api/admin/skills")).status).toBe(403);
    expect((await as("post", "/api/admin/skills").send({ name: "X", categoryId: CF })).status).toBe(403);
  });
});

describe("create / edit (decision 50 Part A rules, ignoring case)", () => {
  it("creates a skill with its wording under the lock; names are trimmed and spaces collapsed; duplicates merged", async () => {
    const res = await as("post", "/api/admin/skills").send({
      name: "  POS   operation ", categoryId: CF, aliases: ["cash register", "Cash Register", "till machine"],
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ name: "POS operation", aliases: ["cash register", "till machine"] });
    expect(writes[0]).toBe("lock");
    expect(writes).toContainEqual(["skill", "POS operation", "Customer-facing", USER_ID]);
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function));
  });

  it("a new category typed in the panel is created (an existing name is reused)", async () => {
    await as("post", "/api/admin/skills").send({ name: "Forklift driving", newCategory: "Warehouse", aliases: [] });
    expect(writes).toContainEqual(["category", "Warehouse"]);
    writes = [];
    await as("post", "/api/admin/skills").send({ name: "Shelf stocking", newCategory: "operations", aliases: [] });
    expect(writes.some((w) => w[0] === "category")).toBe(false);
    expect(writes).toContainEqual(["skill", "Shelf stocking", "Operations", USER_ID]);
  });

  it.each([
    ["a name that exists (other case)", { name: "CASHIERING" }, 409, "name", "A skill with this name already exists."],
    ["a name that is another skill's wording", { name: "Till Operation" }, 409, "name", '"Till Operation" is already another name for a different skill.'],
    ["wording equal to its own name", { name: "Barcode scanning", aliases: ["barcode SCANNING"] }, 400, "aliases", '"barcode SCANNING" is the skill name, so it cannot be one of its other names.'],
    ["wording equal to another skill's name", { name: "Barcode scanning", aliases: ["customer SERVICE"] }, 409, "aliases", '"customer SERVICE" is a skill name, so it cannot be another name for a skill.'],
    ["wording another skill already has", { name: "Barcode scanning", aliases: ["Stock Count"] }, 409, "aliases", '"Stock Count" is already another name for a different skill.'],
  ])("refuses %s (%i), nothing written", async (_label, body, status, path, message) => {
    const res = await as("post", "/api/admin/skills").send({ categoryId: CF, aliases: [], ...body });
    expect(res.status).toBe(status);
    expect(res.body.error.details).toEqual([{ path, message }]);
    expect(writes.filter((w) => w !== "lock")).toEqual([]);
  });

  it.each([
    ["no name", { name: "  " }, "name"],
    ["no category", { categoryId: undefined }, "categoryId"],
    ["both a category and a new one", { newCategory: "X" }, "categoryId"],
    ["more than 20 wordings", { aliases: Array.from({ length: 21 }, (_, i) => `w${i}`) }, "aliases"],
    ["a name over 100 characters", { name: "x".repeat(101) }, "name"],
  ])("400 for %s", async (_label, change, path) => {
    const res = await as("post", "/api/admin/skills").send({ name: "Barcode scanning", categoryId: CF, aliases: [], ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toContain(path);
  });

  it("edit: renames, moves category and REPLACES the wording list; its own wording and name do not count as clashes", async () => {
    const res = await as("patch", `/api/admin/skills/${id(1)}`).send({
      name: "Cashiering", categoryId: OPS, aliases: ["till operation", "payment processing"],
    });
    expect(res.status).toBe(200);
    expect(writes).toEqual(["lock", ["rename", "Cashiering"], ["clear aliases"], ["alias", "till operation"], ["alias", "payment processing"]]);
    expect(res.body.data).toMatchObject({ categoryName: "Operations", aliases: ["till operation", "payment processing"] });
  });

  it("edit: renaming to another skill's wording is refused; unknown skill → 404", async () => {
    const res = await as("patch", `/api/admin/skills/${id(2)}`).send({ name: "stock count", categoryId: CF, aliases: [] });
    expect(res.status).toBe(409);
    expect((await as("patch", `/api/admin/skills/${id(9)}`).send({ name: "X", categoryId: CF })).status).toBe(404);
  });

  it("a race on the unique index (23505) still answers 409 with the field", async () => {
    txClient.query.mockImplementation(async (sql, params) => {
      if (sql.includes("insert into public.skill (")) throw Object.assign(new Error("dup"), { code: "23505", constraint: "skill_name_key" });
      return answer(sql, params);
    });
    const res = await as("post", "/api/admin/skills").send({ name: "Barcode scanning", categoryId: CF });
    expect(res.status).toBe(409);
    expect(res.body.error.details).toEqual([{ path: "name", message: "A skill with this name already exists." }]);
  });

  it("a race on the other-names index (23505) answers 409 with the decision 69 wording", async () => {
    txClient.query.mockImplementation(async (sql, params) => {
      if (sql.includes("insert into public.skill_alias")) throw Object.assign(new Error("dup"), { code: "23505", constraint: "skill_alias_alias_key" });
      return answer(sql, params);
    });
    const res = await as("post", "/api/admin/skills").send({ name: "Barcode scanning", categoryId: CF, aliases: ["scanner work"] });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("One of the other names already belongs to a different skill.");
  });

  it("a new category from the categories endpoint; a duplicate name (other case) → 409", async () => {
    expect((await as("post", "/api/admin/skill-categories").send({ name: "Technical" })).status).toBe(201);
    const res = await as("post", "/api/admin/skill-categories").send({ name: "OPERATIONS" });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("A category with this name already exists.");
  });
});

describe("status and delete", () => {
  it("deactivate and activate (under the lock)", async () => {
    let res = await as("patch", `/api/admin/skills/${id(1)}/status`).send({ isActive: false });
    expect(res.body.data.isActive).toBe(false);
    res = await as("patch", `/api/admin/skills/${id(1)}/status`).send({ isActive: true });
    expect(res.body.data.isActive).toBe(true);
    expect(writes).toEqual(["lock", ["active", false], "lock", ["active", true]]);
    expect((await as("patch", `/api/admin/skills/${id(9)}/status`).send({ isActive: false })).status).toBe(404);
  });

  it("delete is refused while a vacancy uses the skill (409 with the count), nothing deleted", async () => {
    const res = await as("delete", `/api/admin/skills/${id(1)}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("This skill is used by 2 vacancies. Deactivate it instead.");
    expect(writes).toEqual(["lock"]);
  });

  it("decision 51: delete is refused while a vacancy template uses the skill (409 with both counts), nothing deleted", async () => {
    bank.skills[1].templates = 1; // Customer service: no vacancy, one template
    let res = await as("delete", `/api/admin/skills/${id(2)}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("This skill is used by 1 template. Deactivate it instead.");
    bank.skills[0].templates = 3; // Cashiering: 2 vacancies and 3 templates
    res = await as("delete", `/api/admin/skills/${id(1)}`);
    expect(res.body.error.message).toBe("This skill is used by 2 vacancies and 3 templates. Deactivate it instead.");
    expect(writes).toEqual(["lock", "lock"]);
  });

  it("an unused skill is deleted (204); its wording goes with it (on delete cascade)", async () => {
    expect((await as("delete", `/api/admin/skills/${id(2)}`)).status).toBe(204);
    expect(writes).toEqual(["lock", ["delete"]]);
    expect((await as("delete", `/api/admin/skills/${id(9)}`)).status).toBe(404);
  });
});

describe("Import list (CSV: skill, category, aliases)", () => {
  const CSV = [
    "﻿Category,Skill,Aliases", // BOM, header in any order and case
    "Customer-facing,Complaint handling,handling complaints; customer complaints",
    'Operations,"Stock replenishment","restocking | shelf refill"',
    "Warehouse,Forklift driving,",
    "Customer-facing,Cashiering,payment processing;cashier work", // existing: only the new wording is added
    "Operations,customer service,", // existing, different category → kept, noted
    ",Barcode scanning,", // no category
    "Operations,Complaint handling,", // same skill as line 2
    "Operations,Shelf checking,cashier work", // wording of another skill
    "Operations,Till operation,", // a skill named like existing wording
    "Operations,Price tagging,customer service", // wording = a skill name
  ].join("\r\n");

  it("preview: every row's action and reason, the summary, and nothing written", async () => {
    const res = await as("post", "/api/admin/skills/import/preview").send({ csv: CSV });
    expect(res.status).toBe(200);
    const { rows, summary } = res.body.data;
    expect(rows.map((r) => [r.line, r.action, r.message ?? null])).toEqual([
      [2, "add", null],
      [3, "add", null],
      [4, "add", null],
      [5, "add_aliases", null],
      [6, "unchanged", 'Category kept as "Customer-facing".'],
      [7, "error", "The category is missing."],
      [8, "error", "Same skill as line 2."],
      [9, "error", '"cashier work" is already another name for a different skill.'],
      [10, "error", '"Till operation" is already another name for a different skill.'],
      [11, "error", '"customer service" is a skill name, so it cannot be another name for a skill.'],
    ]);
    expect(rows[0]).toMatchObject({ skill: "Complaint handling", category: "Customer-facing", aliases: ["handling complaints", "customer complaints"] });
    expect(rows[1].aliases).toEqual(["restocking", "shelf refill"]);
    expect(rows[2]).toMatchObject({ newCategory: true });
    expect(rows[3].aliases).toEqual(["payment processing"]);
    expect(summary).toEqual({ add: 3, addAliases: 1, unchanged: 1, errors: 5, newCategories: ["Warehouse"] });
    expect(writes).toEqual([]);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("confirm: rebuilds the plan under the lock and applies only the valid rows, in one transaction", async () => {
    const res = await as("post", "/api/admin/skills/import").send({ csv: CSV });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ added: 3, aliasesAdded: 5, unchanged: 1, skipped: 5, categoriesAdded: 1 });
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(writes[0]).toBe("lock");
    expect(writes.slice(1)).toEqual([
      ["category", "Warehouse"],
      ["skill", "Complaint handling", "Customer-facing", USER_ID],
      ["alias", "handling complaints"],
      ["alias", "customer complaints"],
      ["skill", "Stock replenishment", "Operations", USER_ID],
      ["alias", "restocking"],
      ["alias", "shelf refill"],
      ["skill", "Forklift driving", "Warehouse", USER_ID],
      ["alias", "payment processing"],
    ]);
  });

  it.each([
    ["no skill column", "name,category\nA,B", 'The first line must name the columns: skill, category, aliases (e.g. "skill,category,aliases").'],
    ["an empty file", "", "The file is empty"],
    ["more than 1,000 rows", ["skill,category", ...Array.from({ length: 1001 }, (_, i) => `S${i},C`)].join("\n"), "At most 1000 skills per file."],
  ])("400 for %s", async (_label, csv, message) => {
    const res = await as("post", "/api/admin/skills/import/preview").send({ csv });
    expect(res.status).toBe(400);
    const messages = [res.body.error.message, ...(res.body.error.details ?? []).map((d) => d.message)].join(" ");
    expect(messages).toContain(message);
  });

  it("the aliases column is optional", async () => {
    const res = await as("post", "/api/admin/skills/import/preview").send({ csv: "skill,category\nBarcode scanning,Operations" });
    expect(res.body.data.rows).toEqual([{ line: 2, skill: "Barcode scanning", category: "Operations", aliases: [], action: "add", newCategory: false }]);
  });
});

// ---------------------------------------------------------------- decision 50 Part B
describe("decision 50 Part B: counts, job-role filter, applicants with a skill, Review terms", () => {
  let terms;
  let panel;
  /** Part B's SQL; everything else goes to the Part A bank above (which throws on any unknown query). */
  async function partB(sql, params = []) {
    const q = sql.replace(/\s+/g, " ").trim();
    if (q.includes("from public.unmapped_skill_term t") && q.includes("where t.term = $1")) {
      const t = terms.find((x) => x.term === params[0]);
      return { rows: t ? [{ ...t, mappedSkillName: bank.skills.find((s) => s.skillId === t.mappedSkillId)?.name ?? null }] : [] };
    }
    if (q.includes("from public.unmapped_skill_term t") && q.includes("limit $3 offset $4")) return { rows: terms.filter((t) => t.status === params[0]) };
    if (q.includes("from public.unmapped_skill_term t") && q.includes("count(*)::int as total")) {
      return { rows: [{ total: terms.filter((t) => t.status === params[0]).length }] };
    }
    if (q.startsWith("update public.unmapped_skill_term set status")) {
      const t = terms.find((x) => x.term === params[0]);
      Object.assign(t, { status: params[1], mappedSkillId: params[2] });
      writes.push(["term", params[1], params[2]]);
      return { rows: [] };
    }
    if (q.includes("from public.applicant_skill x join public.applicant p")) return { rows: panel.slice(0, params[1]) };
    if (q.startsWith("select count(*)::int as total from public.applicant_skill")) return { rows: [{ total: panel.length }] };
    return answer(sql, params);
  }

  beforeEach(() => {
    terms = [
      { term: "barista art", displayTerm: "Barista art", occurrences: 4, status: "new", firstSeenAt: "2026-12-01T00:00:00Z", lastSeenAt: "2026-12-03T00:00:00Z", mappedSkillId: null },
      { term: "cashiering", displayTerm: "CASHIERING", occurrences: 2, status: "new", firstSeenAt: "2026-12-01T00:00:00Z", lastSeenAt: "2026-12-02T00:00:00Z", mappedSkillId: null },
      { term: "till operation", displayTerm: "Till operation", occurrences: 1, status: "new", firstSeenAt: "2026-12-01T00:00:00Z", lastSeenAt: "2026-12-02T00:00:00Z", mappedSkillId: null },
      { term: "gaming", displayTerm: "Gaming", occurrences: 1, status: "ignored", firstSeenAt: "2026-12-01T00:00:00Z", lastSeenAt: "2026-12-02T00:00:00Z", mappedSkillId: null },
    ];
    panel = [
      { applicantId: "p1", name: "Juan Dela Cruz", inTalentPool: true, since: "2026-12-03T00:00:00Z" },
      { applicantId: "p2", name: "Ana Reyes", inTalentPool: false, since: "2026-12-02T00:00:00Z" },
    ];
    pool.query.mockImplementation(partB);
    txClient.query.mockImplementation(partB);
  });
  const post = (path, body) => request(app).post(path).set("Authorization", "Bearer t").send(body);
  // Review-terms decisions change the bank only: never a version, an application or a matching result (never retroactive)
  const touchedOutsideBank = () =>
    [...pool.query.mock.calls, ...txClient.query.mock.calls].some(
      ([sql]) =>
        /applicant_data_version|matching_result|public\.application\b/.test(sql) || // no version, application or score read
        /(insert into|update|delete from) public\.applicant_skill/.test(sql), // the counts' rows are left as they are
    );

  it("the list carries Applicants and Talent pool counts; jobRoleId filters by the role's templates or vacancies", async () => {
    const role51 = "70707070-0000-4000-8000-000000000001";
    await as("get", `/api/admin/skills?jobRoleId=${role51}`);
    const [sql, params] = queryOf("limit $5 offset $6");
    expect(params[3]).toBe(role51);
    expect(sql).toContain('as "applicantCount"');
    expect(sql).toContain('as "talentPoolCount"');
    expect(sql).toMatch(/tp\.removed_at is null/); // active pool entries
    expect(sql).toMatch(/t\.job_role_id = \$4::uuid/); // templates (51)
    expect(sql).toMatch(/v\.job_role_id = \$4::uuid/); // vacancies (51)
  });

  it("the tiles add Applicants with skills and Unmapped resume terms to review", async () => {
    await as("get", "/api/admin/skills/summary");
    const [sql] = queryOf('as "activeSkills"');
    expect(sql).toContain('count(distinct applicant_id)::int from public.applicant_skill) as "applicantsWithSkills"');
    expect(sql).toContain(`from public.unmapped_skill_term where status = 'new') as "unmappedTermsToReview"`);
  });

  it("Applicants with this skill: the top N (most recent) and the total; unknown skill 404", async () => {
    const res = await as("get", `/api/admin/skills/${id(1)}/applicants?limit=1`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ total: 2, applicants: [panel[0]] });
    expect((await as("get", `/api/admin/skills/${id(9)}/applicants`)).status).toBe(404);
  });

  it("decision 74: Show all asks for up to 200 (default 5); 0 or 201 → 400, nothing read", async () => {
    const panelCalls = () => pool.query.mock.calls.filter(([sql]) => sql.includes("from public.applicant_skill x"));
    expect((await as("get", `/api/admin/skills/${id(1)}/applicants?limit=200`)).status).toBe(200);
    expect(panelCalls().at(-1)[1]).toEqual([id(1), 200]);
    await as("get", `/api/admin/skills/${id(1)}/applicants`);
    expect(panelCalls().at(-1)[1]).toEqual([id(1), 5]);
    const before = pool.query.mock.calls.length;
    for (const limit of [0, 201]) {
      const res = await as("get", `/api/admin/skills/${id(1)}/applicants?limit=${limit}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(pool.query.mock.calls.slice(before).some(([sql]) => sql.includes("applicant_skill"))).toBe(false);
  });

  it("Review terms: one status at a time (new by default), most often added first", async () => {
    const res = await as("get", "/api/admin/skills/terms");
    expect(res.status).toBe(200);
    expect(res.body.data.map((t) => t.term)).toEqual(["barista art", "cashiering", "till operation"]);
    expect(res.body.meta.total).toBe(3);
    const [sql] = queryOf("from public.unmapped_skill_term t");
    expect(sql).toContain("order by t.occurrences desc, t.last_seen_at desc");
    expect((await as("get", "/api/admin/skills/terms?status=ignored")).body.data.map((t) => t.term)).toEqual(["gaming"]);
  });

  it("map to a skill: the term as written becomes an alias (50A rules, under the lock); the term is mapped", async () => {
    const res = await post("/api/admin/skills/terms/map", { term: "barista art", skillId: id(2) });
    expect(res.status).toBe(200);
    expect(writes).toEqual(["lock", ["alias", "Barista art"], ["term", "mapped", id(2)]]);
    expect(res.body.data).toMatchObject({ term: "barista art", status: "mapped", mappedSkillName: "Customer service" });
    expect(touchedOutsideBank()).toBe(false);
  });

  it.each([
    ["a skill's name", "cashiering", id(2), '"CASHIERING" is a skill name, so it cannot be another name for a skill.'],
    ["another skill's alias", "till operation", id(2), '"Till operation" is already another name for a different skill.'],
    ["this skill's own name", "cashiering", id(1), `"CASHIERING" is already this skill's name.`],
  ])("map refused (409) when the wording is %s; nothing written", async (_label, term, skillId, message) => {
    const res = await post("/api/admin/skills/terms/map", { term, skillId });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(message);
    expect(writes).toEqual(["lock"]);
  });

  it("map: an inactive skill → 422; an unknown term → 404; an already mapped term → 409", async () => {
    expect((await post("/api/admin/skills/terms/map", { term: "barista art", skillId: id(3) })).status).toBe(422);
    expect((await post("/api/admin/skills/terms/map", { term: "nope", skillId: id(2) })).status).toBe(404);
    terms[0].status = "mapped";
    terms[0].mappedSkillId = id(2);
    const again = await post("/api/admin/skills/terms/map", { term: "barista art", skillId: id(2) });
    expect(again.status).toBe(409);
    expect(again.body.error.message).toBe('"Barista art" is already another name for Customer service.');
  });

  it("add as new skill: named as written (or as HR typed), in a category; the term is mapped to it", async () => {
    const res = await post("/api/admin/skills/terms/add", { term: "barista art", categoryId: CF });
    expect(res.status).toBe(201);
    expect(writes[0]).toBe("lock");
    expect(writes[1]).toEqual(["skill", "Barista art", "Customer-facing", USER_ID]);
    expect(writes[2].slice(0, 2)).toEqual(["term", "mapped"]);
    expect(bank.skills.at(-1).name).toBe("Barista art");
    expect(touchedOutsideBank()).toBe(false);
  });

  it("add as new skill: a name already in the bank → 409; no category → 400", async () => {
    const dup = await post("/api/admin/skills/terms/add", { term: "barista art", name: "customer SERVICE", categoryId: CF });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toBe("A skill with this name already exists.");
    expect((await post("/api/admin/skills/terms/add", { term: "barista art" })).status).toBe(400);
  });

  it("ignore: the term leaves Need review; nothing else changes", async () => {
    const res = await post("/api/admin/skills/terms/ignore", { term: "barista art" });
    expect(res.status).toBe(200);
    expect(writes).toEqual([["term", "ignored", null]]);
    expect(touchedOutsideBank()).toBe(false);
  });

  it("staff only: an applicant gets 403 on the terms and the panel", async () => {
    role = "applicant";
    expect((await as("get", "/api/admin/skills/terms")).status).toBe(403);
    expect((await post("/api/admin/skills/terms/ignore", { term: "gaming" })).status).toBe(403);
    expect((await as("get", `/api/admin/skills/${id(1)}/applicants`)).status).toBe(403);
  });
});
