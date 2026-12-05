// Decision 54 (p10; A14 HR and admin; A23; A32): the editable Competency Profile API. A small in-memory profile answers
// the module's SQL and enforces competency_name_key (unique ignoring case over every item) after EACH statement, so
// the rules, the edit-log rows, the two-step rename (a swap never trips the index) and the locks are checked end to end.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { COMPETENCY_SECTIONS, DEFAULT_SECTION_WEIGHTS } = await import("@vera/shared");
const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SECTION_NAMES = Object.fromEntries(COMPETENCY_SECTIONS.map((s) => [s.code, s.name]));

let role;
let db; // { weights: { A, B, C }, items: [{ competencyId, name, sectionCode, isActive, sortOrder }], audit: [] }
let txSqls; // every statement of the transaction, whitespace folded, in order
let nextId;

function seed() {
  let n = 0;
  db = {
    weights: { ...DEFAULT_SECTION_WEIGHTS },
    items: COMPETENCY_SECTIONS.flatMap((s) => s.items.map((name) => ({ competencyId: id(++n), name, sectionCode: s.code, isActive: true, sortOrder: n }))),
    audit: [],
  };
  nextId = 100;
}

/** competency_name_key: unique on lower(competency_name) over every item, checked after each statement. */
function checkNameIndex() {
  const seen = new Set();
  for (const item of db.items) {
    const key = item.name.toLowerCase();
    if (seen.has(key)) throw Object.assign(new Error("duplicate key value"), { code: "23505", constraint: "competency_name_key" });
    seen.add(key);
  }
}

const byId = (competencyId) => db.items.find((i) => i.competencyId === competencyId);

async function answer(sql, params = []) {
  const q = sql.replace(/\s+/g, " ").trim();
  if (q.includes("from public.user_account")) return { rows: [account({ role, fullName: "Ana Reyes" })] };
  if (q.includes("pg_advisory_xact_lock")) return { rows: [{}] };
  if (q.includes('as "defaultWeight"')) {
    const rows = [];
    for (const code of ["A", "B", "C"]) {
      const items = db.items.filter((i) => i.sectionCode === code && i.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
      const base = { sectionCode: code, sectionName: SECTION_NAMES[code], defaultWeight: db.weights[code] };
      if (items.length === 0) rows.push({ ...base, competencyId: null, name: null });
      for (const i of items) rows.push({ ...base, competencyId: i.competencyId, name: i.name });
    }
    return { rows };
  }
  if (q.includes('as "isActive"')) return { rows: db.items.map(({ competencyId, name, isActive, sectionCode }) => ({ competencyId, name, isActive, sectionCode })) };
  if (q.includes("set is_active = false")) {
    for (const i of db.items) if (params[0].includes(i.competencyId)) i.isActive = false;
    return { rows: [], rowCount: params[0].length };
  }
  if (q.includes("set competency_name = '~tmp:' || competency_id::text")) {
    for (const i of db.items) if (params[0].includes(i.competencyId)) i.name = `~tmp:${i.competencyId}`;
    checkNameIndex();
    return { rows: [], rowCount: params[0].length };
  }
  if (q.includes("set competency_name = r.name")) {
    params[0].forEach((competencyId, k) => (byId(competencyId).name = params[1][k]));
    checkNameIndex();
    return { rows: [], rowCount: params[0].length };
  }
  if (q.startsWith("insert into public.competency (")) {
    const rows = params[0].map((sectionCode, k) => {
      const item = { competencyId: id(++nextId), name: params[1][k], sectionCode, isActive: true, sortOrder: params[2][k] };
      db.items.push(item);
      return { competencyId: item.competencyId, name: item.name };
    });
    checkNameIndex();
    return { rows, rowCount: rows.length };
  }
  if (q.includes("set sort_order = r.sort_order")) {
    params[0].forEach((competencyId, k) => (byId(competencyId).sortOrder = params[1][k]));
    return { rows: [], rowCount: params[0].length };
  }
  if (q.includes("set default_weight = r.weight")) {
    params[0].forEach((code, k) => (db.weights[code] = Number(params[1][k])));
    return { rows: [], rowCount: params[0].length };
  }
  if (q.startsWith("insert into public.audit_log")) {
    const [area, actorId, entityIds, actions, befores, afters] = params;
    actions.forEach((action, k) =>
      db.audit.push({
        auditLogId: id(5000 + db.audit.length),
        area,
        actorId,
        entityId: entityIds[k],
        action,
        before: befores[k] == null ? null : JSON.parse(befores[k]),
        after: afters[k] == null ? null : JSON.parse(afters[k]),
        createdAt: "2026-12-05T07:12:00.000Z",
      }),
    );
    return { rows: [], rowCount: actions.length };
  }
  if (q.includes("from public.audit_log l")) {
    const [area, limit, offset] = params;
    const rows = db.audit
      .filter((r) => r.area === area)
      .reverse()
      .slice(offset, offset + limit)
      .map(({ auditLogId, action, entityId, before, after, createdAt }) => ({ auditLogId, action, entityId, before, after, createdAt, actorName: "Ana Reyes" }));
    return { rows };
  }
  if (q.includes("count(*)::int as total from public.audit_log")) return { rows: [{ total: db.audit.filter((r) => r.area === params[0]).length }] };
  throw new Error(`unexpected SQL: ${q.slice(0, 120)}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  seed();
  txSqls = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(answer);
  txClient.query.mockImplementation(async (sql, params) => {
    txSqls.push(sql.replace(/\s+/g, " ").trim());
    return answer(sql, params);
  });
});

const call = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const getProfile = async () => (await call("get", "/api/admin/competency-profile")).body.data;
/** The page as the web sends it: the GET's sections (weights, items in order) and version, then changed by `change`. */
async function save(change = (page) => page) {
  const data = await getProfile();
  const page = {
    version: data.version,
    sections: data.sections.map((s) => ({ sectionCode: s.sectionCode, defaultWeight: s.defaultWeight, items: s.items.map((i) => ({ ...i })) })),
  };
  return call("put", "/api/admin/competency-profile").send(change(page) ?? page);
}
const section = (page, code) => page.sections.find((s) => s.sectionCode === code);
const writes = () => txSqls.filter((q) => /^(insert|update)/.test(q));
const active = (code) => db.items.filter((i) => i.sectionCode === code && i.isActive).sort((a, b) => a.sortOrder - b.sortOrder).map((i) => i.name);

// ---------------------------------------------------------------- read

describe("GET /api/admin/competency-profile", () => {
  it("returns the 3 sections with their default weight (A 30 / B 30 / C 40) and active items in order, plus the page version", async () => {
    const data = await getProfile();
    expect(data.sections.map((s) => [s.sectionCode, s.sectionName, s.defaultWeight, s.items.length])).toEqual([
      ["A", "Communication and Interpersonal Skills", 30, 3],
      ["B", "Personal Effectiveness Skills and Traits", 30, 9],
      ["C", "Job Specific Skills and Experience", 40, 3],
    ]);
    expect(data.sections[0].items[0]).toEqual({ competencyId: id(1), name: "Oral Communication/Listening" });
    expect(data.version).toMatch(/^[0-9a-f]{64}$/);
  });

  it("a removed item is not listed", async () => {
    byId(id(2)).isActive = false;
    const data = await getProfile();
    expect(data.sections[0].items.map((i) => i.name)).toEqual(["Oral Communication/Listening", "Customer Relations"]);
  });
});

// ---------------------------------------------------------------- roles (A14)

describe("roles (A14: HR and admin edit; applicants never)", () => {
  it("applicant → 403 on GET, PUT and the log; nothing read or written", async () => {
    role = "applicant";
    expect((await call("get", "/api/admin/competency-profile")).status).toBe(403);
    expect((await call("put", "/api/admin/competency-profile").send({})).status).toBe(403);
    expect((await call("get", "/api/admin/competency-profile/log")).status).toBe(403);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each(["hr", "admin"])("%s saves (200)", async (r) => {
    role = r;
    const res = await save((page) => void (section(page, "A").items[1].name = "Teamwork"));
    expect(res.status).toBe(200);
    expect(active("A")).toEqual(["Oral Communication/Listening", "Teamwork", "Customer Relations"]);
  });
});

// ---------------------------------------------------------------- saves and the edit log

describe("PUT /api/admin/competency-profile: changes and edit-log rows", () => {
  it("rename: the item keeps its id; item_renamed with section and position; HR is the actor", async () => {
    const res = await save((page) => void (section(page, "A").items[1].name = "Teamwork"));
    expect(res.status).toBe(200);
    expect(res.body.data.changes).toBe(1);
    expect(byId(id(2))).toMatchObject({ name: "Teamwork", isActive: true, sectionCode: "A" });
    expect(db.audit).toEqual([
      expect.objectContaining({
        area: "competency_profile",
        actorId: USER_ID,
        entityId: id(2),
        action: "item_renamed",
        before: { section: "A", position: 2, name: "Co-Worker Relations/Teamwork" },
        after: { section: "A", position: 2, name: "Teamwork" },
      }),
    ]);
    expect(withTransaction.mock.calls[0][0]).toBe(USER_ID);
    // the response carries the saved profile and its NEW version (the one a fresh GET returns)
    expect(res.body.data.sections[0].items[1]).toEqual({ competencyId: id(2), name: "Teamwork" });
    expect(res.body.data.version).toBe((await getProfile()).version);
  });

  it("rename swap of two names in one save works and no '~tmp:' name survives (two-step rename)", async () => {
    const res = await save((page) => {
      const a = section(page, "A").items;
      a[0].name = "Co-Worker Relations/Teamwork";
      a[1].name = "Oral Communication/Listening";
    });
    expect(res.status).toBe(200);
    expect(active("A")).toEqual(["Co-Worker Relations/Teamwork", "Oral Communication/Listening", "Customer Relations"]);
    expect(byId(id(1)).name).toBe("Co-Worker Relations/Teamwork");
    expect(byId(id(2)).name).toBe("Oral Communication/Listening");
    expect(db.items.some((i) => i.name.startsWith("~tmp:"))).toBe(false);
    // step 1: a temporary name unique to each row (its own id), step 2: the new names; both in this transaction
    const step1 = txSqls.findIndex((q) => q.includes("set competency_name = '~tmp:' || competency_id::text"));
    const step2 = txSqls.findIndex((q) => q.includes("set competency_name = r.name"));
    expect(step1).toBeGreaterThan(-1);
    expect(step2).toBeGreaterThan(step1);
    expect(db.audit.map((r) => r.action)).toEqual(["item_renamed", "item_renamed"]);
  });

  it("the same swap in ONE statement would trip competency_name_key (why the two steps exist)", () => {
    expect(() => {
      byId(id(1)).name = "Co-Worker Relations/Teamwork";
      checkNameIndex();
    }).toThrow(expect.objectContaining({ code: "23505", constraint: "competency_name_key" }));
  });

  it("add: a new item in its section at its position; item_added with the new id", async () => {
    const res = await save((page) => void section(page, "C").items.splice(1, 0, { name: "Safety Awareness" }));
    expect(res.status).toBe(200);
    expect(active("C")).toEqual(["Experience", "Safety Awareness", "Education / Training", "Technical Skills"]);
    const added = db.items.find((i) => i.name === "Safety Awareness");
    expect(db.audit).toEqual([
      expect.objectContaining({ entityId: added.competencyId, action: "item_added", before: null, after: { section: "C", position: 2, name: "Safety Awareness" } }),
    ]);
    expect(res.body.data.sections[2].items.map((i) => i.name)).toEqual(active("C"));
  });

  it("remove = deactivate: the item stays (ratings keep it); item_removed with its old position", async () => {
    const res = await save((page) => void section(page, "B").items.splice(2, 1)); // Quality
    expect(res.status).toBe(200);
    expect(byId(id(6))).toMatchObject({ name: "Quality", isActive: false });
    expect(active("B")).not.toContain("Quality");
    expect(db.audit).toEqual([
      expect.objectContaining({ entityId: id(6), action: "item_removed", before: { section: "B", position: 3, name: "Quality" }, after: null }),
    ]);
    expect(txSqls.some((q) => q.startsWith("delete"))).toBe(false);
  });

  it("reorder: only the relative order of the kept items counts; one items_reordered row for the section", async () => {
    const res = await save((page) => {
      const c = section(page, "C").items;
      section(page, "C").items = [c[2], c[0], c[1]];
    });
    expect(res.status).toBe(200);
    expect(active("C")).toEqual(["Technical Skills", "Experience", "Education / Training"]);
    expect(db.audit).toEqual([
      expect.objectContaining({
        entityId: "C",
        action: "items_reordered",
        before: { order: ["Experience", "Education / Training", "Technical Skills"] },
        after: { order: ["Technical Skills", "Experience", "Education / Training"] },
      }),
    ]);
  });

  it("an add or a removal alone is not a reorder", async () => {
    await save((page) => {
      section(page, "A").items.splice(0, 1);
      section(page, "A").items.push({ name: "Listening" });
    });
    expect(db.audit.map((r) => r.action).sort()).toEqual(["item_added", "item_removed"]);
  });

  it("default weights: default_weights_changed with before / after", async () => {
    const res = await save((page) => {
      section(page, "A").defaultWeight = 25;
      section(page, "C").defaultWeight = 45;
    });
    expect(res.status).toBe(200);
    expect(db.weights).toEqual({ A: 25, B: 30, C: 45 });
    expect(db.audit).toEqual([
      expect.objectContaining({ entityId: null, action: "default_weights_changed", before: { A: 30, B: 30, C: 40 }, after: { A: 25, B: 30, C: 45 } }),
    ]);
  });

  it("several changes in one save: one audit statement, every row with the same actor", async () => {
    await save((page) => {
      section(page, "A").items[1].name = "Teamwork";
      section(page, "B").items.splice(2, 1);
      section(page, "C").items.push({ name: "Safety Awareness" });
      section(page, "A").defaultWeight = 40;
      section(page, "B").defaultWeight = 20;
    });
    expect(db.audit.map((r) => r.action)).toEqual(["item_renamed", "item_added", "item_removed", "default_weights_changed"]);
    expect(new Set(db.audit.map((r) => r.actorId))).toEqual(new Set([USER_ID]));
    expect(txSqls.filter((q) => q.startsWith("insert into public.audit_log"))).toHaveLength(1);
  });

  it("no change → 200 with changes 0, the same version, nothing written", async () => {
    const before = await getProfile();
    const res = await save();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ changes: 0, version: before.version });
    expect(writes()).toEqual([]);
    expect(db.audit).toEqual([]);
  });
});

// ---------------------------------------------------------------- rules

describe("PUT /api/admin/competency-profile: rules (decision 54)", () => {
  const expectNothingWritten = () => {
    expect(writes()).toEqual([]);
    expect(db.audit).toEqual([]);
  };

  it("a stale page (someone saved meanwhile) → 409 'The competency profile changed. Reload the page.', nothing written", async () => {
    const data = await getProfile();
    byId(id(1)).name = "Listening"; // another save committed after this page loaded
    const res = await call("put", "/api/admin/competency-profile").send({
      version: data.version,
      sections: data.sections.map((s) => ({ sectionCode: s.sectionCode, defaultWeight: s.defaultWeight, items: s.items })),
    });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("The competency profile changed. Reload the page.");
    expectNothingWritten();
  });

  it("a section left without items → 400 'Each section keeps at least one item.'", async () => {
    const res = await save((page) => void (section(page, "A").items = []));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.error.details)).toContain("Each section keeps at least one item.");
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("more than 20 items in a section → 400", async () => {
    const res = await save((page) => void section(page, "C").items.push(...Array.from({ length: 18 }, (_, k) => ({ name: `Item ${k}` }))));
    expect(res.status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("default weights not totalling 100, above 100, or with 3 decimals → 400", async () => {
    const total = await save((page) => void (section(page, "C").defaultWeight = 30));
    expect(total.status).toBe(400);
    expect(JSON.stringify(total.body.error.details)).toContain("Default weights must total 100%.");
    expect((await save((page) => void (section(page, "C").defaultWeight = 140))).status).toBe(400);
    const decimals = await save((page) => {
      section(page, "A").defaultWeight = 30.005;
      section(page, "B").defaultWeight = 29.995;
    });
    expect(decimals.status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("2-decimal weights that total 100 are accepted (33.33 / 33.33 / 33.34)", async () => {
    const res = await save((page) => {
      section(page, "A").defaultWeight = 33.33;
      section(page, "B").defaultWeight = 33.33;
      section(page, "C").defaultWeight = 33.34;
    });
    expect(res.status).toBe(200);
    expect(db.weights).toEqual({ A: 33.33, B: 33.33, C: 33.34 });
  });

  it("two items with the same name (ignoring case) → 400 'Each item needs its own name.'", async () => {
    const res = await save((page) => void section(page, "C").items.push({ name: "quality" }));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.error.details)).toContain("Each item needs its own name.");
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a name used by a removed item (now or earlier) → 409 'A removed item already uses this name. Choose another name.'", async () => {
    byId(id(6)).isActive = false; // Quality, removed earlier
    const earlier = await save((page) => void section(page, "C").items.push({ name: "QUALITY" }));
    expect(earlier.status).toBe(409);
    expect(earlier.body.error.message).toBe("A removed item already uses this name. Choose another name.");
    const now = await save((page) => {
      section(page, "A").items.splice(2, 1); // remove Customer Relations
      section(page, "A").items[0].name = "Customer Relations"; // and give its name to another item
    });
    expect(now.status).toBe(409);
    expectNothingWritten();
  });

  it("an item moved to another section → 400 'An item cannot move to another section.'", async () => {
    const res = await save((page) => {
      const [moved] = section(page, "A").items.splice(0, 1);
      section(page, "B").items.push(moved);
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("An item cannot move to another section.");
    expectNothingWritten();
  });

  it("an unknown or removed item id → 400 'Unknown item. Reload the page.'", async () => {
    byId(id(15)).isActive = false;
    const res = await save((page) => void section(page, "C").items.push({ competencyId: id(15), name: "Technical Skills 2" }));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Unknown item. Reload the page.");
    expectNothingWritten();
  });

  it("missing or repeated sections, an item listed twice, a name starting with ~, or no version → 400", async () => {
    expect((await save((page) => void page.sections.pop())).status).toBe(400);
    expect((await save((page) => void (page.sections[2] = { ...page.sections[1] }))).status).toBe(400);
    expect((await save((page) => void section(page, "A").items.push({ ...section(page, "A").items[0], name: "Other" }))).status).toBe(400);
    expect((await save((page) => void (section(page, "A").items[0].name = "~tmp:x"))).status).toBe(400);
    expect((await save((page) => void (section(page, "A").items[0].name = "   "))).status).toBe(400);
    expect((await save((page) => void delete page.version)).status).toBe(400);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- locks (DATABASE_SCHEMA §8)

describe("locks: the profile save takes ONLY the exclusive profile lock", () => {
  it("the exclusive advisory lock is the first statement; no shared lock, no row lock (no vacancy / applicant / application)", async () => {
    await save((page) => void (section(page, "A").items[1].name = "Teamwork"));
    expect(txSqls[0]).toBe("select pg_advisory_xact_lock(hashtext('vera.competency_profile'))");
    expect(txSqls.filter((q) => q.includes("pg_advisory"))).toEqual(["select pg_advisory_xact_lock(hashtext('vera.competency_profile'))"]);
    expect(txSqls.some((q) => /for (update|share|no key update|key share)/.test(q))).toBe(false);
    expect(txSqls.some((q) => /public\.(job_vacancy|applicant|application)\b/.test(q))).toBe(false);
  });

  it("the version is compared AFTER the lock, on the profile read under it", async () => {
    await save((page) => void (section(page, "A").items[1].name = "Teamwork"));
    const read = txSqls.findIndex((q) => q.includes('as "defaultWeight"'));
    expect(read).toBe(1);
  });
});

// ---------------------------------------------------------------- the edit log

describe("GET /api/admin/competency-profile/log", () => {
  it("newest first, 20 per page, with the staff member's name and the before / after values", async () => {
    await save((page) => void (section(page, "A").items[1].name = "Teamwork"));
    await save((page) => void (section(page, "A").defaultWeight = 40, section(page, "B").defaultWeight = 20));
    const res = await call("get", "/api/admin/competency-profile/log");
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, pageSize: 20, total: 2 });
    expect(res.body.data.map((r) => r.action)).toEqual(["default_weights_changed", "item_renamed"]);
    expect(res.body.data[1]).toMatchObject({ actorName: "Ana Reyes", entityId: id(2), after: { name: "Teamwork" } });
  });

  it("page 2 and a bad page number", async () => {
    expect((await call("get", "/api/admin/competency-profile/log?page=2")).body.meta).toMatchObject({ page: 2 });
    expect((await call("get", "/api/admin/competency-profile/log?page=0")).status).toBe(400);
  });
});
