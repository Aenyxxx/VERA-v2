// Decision 50 Part B — MAT-06: skill chips mapped to the skills bank (packages/shared/src/skillMapping.js), the EXT-02
// port it normalizes with (cross-checked with svc), the API's bank index (active skills only) and the chip lookup.
import { readFileSync } from "node:fs";

import { buildSkillIndex, mapSkills, normalizeSkillTerm, standardizeText } from "@vera/shared";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { loadSkillIndex } = await import("../src/domain/skillMapping.js");
const { app } = await import("../src/app.js");

const STANDARDIZE = JSON.parse(readFileSync(new URL("../../svc/tests/fixtures/standardize_terms.json", import.meta.url), "utf8")).cases;

const BANK = {
  skills: [
    { skillId: "s1", name: "Cash handling" },
    { skillId: "s2", name: "POS system" },
    { skillId: "s3", name: "Node.js" },
    { skillId: "s4", name: "Food safety, HACCP" }, // MAT-01 would split this name at the comma
  ],
  aliases: [
    { skillId: "s1", alias: "Cashiering" },
    { skillId: "s1", alias: "till operation" },
    { skillId: "s2", alias: "nodejs" }, // after EXT-02 the same key as the name "Node.js" → the name wins
    { skillId: "s4", alias: "food handling" },
  ],
};
const index = buildSkillIndex(BANK);

describe("normalization: EXT-02, trimmed (spaces collapsed), lowercase", () => {
  it.each(STANDARDIZE)("standardizeText agrees with svc EXT-02: %j", ({ text, out }) => {
    expect(standardizeText(text)).toBe(out);
  });

  it("keys", () => {
    expect(normalizeSkillTerm("  Cash   HANDLING ")).toBe("cash handling");
    expect(normalizeSkillTerm("point of sale system")).toBe("pos system");
    expect(normalizeSkillTerm("node js")).toBe("node.js");
  });
});

describe("mapSkills (MAT-06)", () => {
  it("a NAME hit (case, spacing, EXT-02 spelling) keeps the chip's own text and is recorded as the skill (owner)", () => {
    const result = mapSkills(["cash handling", "Cash  Handling", "point of sale system"], index);
    expect(result.skills).toEqual(["cash handling", "Cash  Handling", "point of sale system"]);
    expect(result.mapped).toEqual([
      { text: "cash handling", skillId: "s1", name: "Cash handling", via: "name" },
      { text: "Cash  Handling", skillId: "s1", name: "Cash handling", via: "name" },
      { text: "point of sale system", skillId: "s2", name: "POS system", via: "name" },
    ]);
    expect(result.unmapped).toEqual([]);
  });

  it("an ALIAS hit becomes the skill's name in the list (any case / spacing of the alias)", () => {
    expect(mapSkills(["CASHIERING", "Till   Operation"], index)).toEqual({
      skills: ["Cash handling"], // both read as Cash handling: duplicates dropped
      mapped: [
        { text: "CASHIERING", skillId: "s1", name: "Cash handling", via: "alias" },
        { text: "Till   Operation", skillId: "s1", name: "Cash handling", via: "alias" },
      ],
      unmapped: [],
    });
  });

  it("a key that is a name and (after EXT-02) another skill's alias → the name wins", () => {
    expect(mapSkills(["NodeJS"], index).mapped).toEqual([{ text: "NodeJS", skillId: "s3", name: "Node.js", via: "name" }]);
  });

  it("an alias whose skill name MAT-01 would split keeps the chip's text, but the skill is recorded", () => {
    const result = mapSkills(["Food handling"], index);
    expect(result.skills).toEqual(["Food handling"]);
    expect(result.mapped[0]).toMatchObject({ skillId: "s4", via: "alias" });
  });

  it("no hit: kept as written and listed once as an unmapped term (normalized key + the text as typed)", () => {
    expect(mapSkills(["Barista art", "barista ART", "Latte art"], index)).toEqual({
      skills: ["Barista art", "Latte art"],
      mapped: [],
      unmapped: [
        { term: "barista art", display: "Barista art" },
        { term: "latte art", display: "Latte art" },
      ],
    });
  });

  it("an empty bank maps nothing and changes nothing", () => {
    const chips = ["Cash handling", "POS system"];
    expect(mapSkills(chips, buildSkillIndex({}))).toEqual({
      skills: chips,
      mapped: [],
      unmapped: [
        { term: "cash handling", display: "Cash handling" },
        { term: "pos system", display: "POS system" },
      ],
    });
  });

  it("terms over 100 characters are not recorded (they still go to matching as typed)", () => {
    const long = "x".repeat(101);
    expect(mapSkills([long], index)).toEqual({ skills: [long], mapped: [], unmapped: [] });
  });
});

describe("the API's bank index", () => {
  it("only active skills and the aliases of active skills are read", async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await loadSkillIndex();
    const [skillsSql, aliasesSql] = pool.query.mock.calls.map(([sql]) => sql.replace(/\s+/g, " "));
    expect(skillsSql).toContain("where s.is_active");
    expect(aliasesSql).toContain("join public.skill s on s.skill_id = a.skill_id where s.is_active");
  });
});

describe("POST /api/applicant/skills/lookup (chip labels)", () => {
  let role;
  beforeEach(() => {
    vi.clearAllMocks();
    role = "applicant";
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    pool.query.mockImplementation(async (sql) => {
      if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
      if (sql.includes('s.name from public.skill s where s.is_active')) return { rows: BANK.skills };
      if (sql.includes("from public.skill_alias a")) return { rows: BANK.aliases };
      return { rows: [] };
    });
  });
  const lookup = (skills) => request(app).post("/api/applicant/skills/lookup").set("Authorization", "Bearer t").send({ skills });

  it("each chip with the skill it maps to and how (name / alias), or null; nothing is stored", async () => {
    const res = await lookup(["Cashiering", "cash handling", "Barista art"]);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { text: "Cashiering", skillName: "Cash handling", via: "alias" },
      { text: "cash handling", skillName: "Cash handling", via: "name" },
      { text: "Barista art", skillName: null, via: null },
    ]);
    expect(pool.query.mock.calls.some(([sql]) => /insert|update|delete/i.test(sql))).toBe(false);
  });

  it("at most 50 chips; staff get 403 (applicant route)", async () => {
    expect((await lookup(Array.from({ length: 51 }, (_, i) => `Skill ${i}`))).status).toBe(400);
    role = "hr";
    expect((await lookup(["Cashiering"])).status).toBe(403);
  });
});
