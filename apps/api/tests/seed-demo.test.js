// pnpm seed:demo data and insert-only behavior (ROADMAP §5 step 1, docs/test-cases.md standard data, BR-02/03).
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { DEMO_COMPANIES, DEMO_VACANCIES, seedDemo } from "../scripts/demo-data.js";
import { companySchema } from "../src/modules/companies/companies.schemas.js";
import { findCity, findProvince, useGeoDataDir } from "../src/modules/geo/geo.data.js";
import { vacancySchema, weightTotal } from "../src/modules/vacancies/vacancies.schemas.js";

const KABAYAN = "55555555-5555-4555-8555-555555555551";
const CLAYGO = "55555555-5555-4555-8555-555555555552";
const COMPANY_IDS = { "kabayan mart": KABAYAN, claygo: CLAYGO };
const HR_ID = "99999999-9999-4999-8999-999999999999";
const byTitle = (title) => DEMO_VACANCIES.find((v) => v.jobTitle === title);

const CASHIER_SKILLS = [
  "Handling cash and giving correct change",
  "Operating a cash register or POS",
  "Serving and assisting customers",
  "Counting and balancing the cash drawer",
];
const STORE_CREW_SKILLS = [
  "Stocking and arranging items on shelves",
  "Keeping the store clean and organized",
  "Assisting customers in finding items",
  "Working under pressure during busy hours",
];
const ALL_SKILLS = [...CASHIER_SKILLS, ...STORE_CREW_SKILLS].map((name) => name.toLowerCase());
const CATEGORY_ID = "77777777-7777-4777-8777-777777777777";
const skillId = (n) => `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`;
// decision 51: the demo job roles
const ROLE_IDS = { cashier: "44444444-4444-4444-8444-444444444441", "store crew": "44444444-4444-4444-8444-444444444442" };
// decision 63: the demo deployment cities, checked against the REAL PSGC data (apps/api/data/psgc), not the small test
// fixture every other API test reads (tests/setup.js); the fixture is restored afterwards.
const BALIWAG = { cityCode: "0301403000", cityName: "City of Baliwag", provinceCode: "0301400000", provinceName: "Bulacan" };
const BOCAUE = { cityCode: "0301404000", cityName: "Bocaue", provinceCode: "0301400000", provinceName: "Bulacan" };
beforeAll(() => useGeoDataDir());
afterAll(() => useGeoDataDir(path.join(import.meta.dirname, "fixtures/psgc")));

/** existingCompanies / existingVacancies / existingSkills / existingRoles: lower-case names already in the database. */
// approvalCompanies (decision 59): lower-case names of existing companies with requires_client_approval = true.
function fakeClient({ existingCompanies = [], existingVacancies = [], existingSkills = [], existingCategory = false, existingRoles = [], approvalCompanies = [] } = {}) {
  const calls = [];
  let nextVacancy = 0;
  let nextSkill = 0;
  const skillIds = new Map(existingSkills.map((name, i) => [name, skillId(100 + i)]));
  return {
    calls,
    query: vi.fn(async (sql, params) => {
      calls.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      if (sql.includes("from public.company where")) {
        const key = params[0].toLowerCase();
        return { rows: existingCompanies.includes(key) ? [{ companyId: COMPANY_IDS[key], requiresClientApproval: approvalCompanies.includes(key) }] : [] };
      }
      if (sql.includes("insert into public.company")) return { rows: [{ companyId: COMPANY_IDS[params[0].toLowerCase()] }] };
      if (sql.includes("select 1 from public.job_vacancy")) {
        return { rows: existingVacancies.includes(`${params[0]}/${params[1].toLowerCase()}`) ? [{}] : [] };
      }
      if (/insert into public\.job_vacancy\s+\(/.test(sql)) return { rows: [{ vacancyId: `vac-${(nextVacancy += 1)}` }] };
      // decision 50 Part A: the skills bank
      if (sql.includes("from public.skill_category where lower(name)")) {
        return { rows: existingCategory ? [{ categoryId: CATEGORY_ID, name: "Retail" }] : [] };
      }
      if (sql.includes("insert into public.skill_category")) return { rows: [{ categoryId: CATEGORY_ID, name: params[0] }] };
      if (sql.includes("from public.skill where lower(name)")) {
        const id = skillIds.get(params[0].toLowerCase());
        return { rows: id ? [{ skillId: id }] : [] };
      }
      // decision 51: job roles
      if (sql.includes("from public.job_role where lower(name)")) {
        const key = params[0].toLowerCase();
        return { rows: existingRoles.includes(key) ? [{ jobRoleId: ROLE_IDS[key], name: params[0] }] : [] };
      }
      if (sql.includes("insert into public.job_role")) return { rows: [{ jobRoleId: ROLE_IDS[params[0].toLowerCase()] }] };
      if (sql.includes("insert into public.skill ")) {
        const id = skillId((nextSkill += 1));
        skillIds.set(params[0].toLowerCase(), id);
        return { rows: [{ skillId: id }] };
      }
      return { rows: [], rowCount: 1 };
    }),
  };
}

describe("demo data", () => {
  it("passes the same validation as the company and vacancy forms (BR-02, BR-03, weights = 100)", () => {
    for (const c of DEMO_COMPANIES) expect(() => companySchema.parse(c)).not.toThrow();
    for (const { companyName, jobRole, requiredSkills, ...v } of DEMO_VACANCIES) {
      expect(DEMO_COMPANIES.map((c) => c.companyName)).toContain(companyName);
      expect(Object.keys(ROLE_IDS)).toContain(jobRole.toLowerCase()); // decision 51
      // decision 50 Part A: the form sends bank skill ids (one per line of the demo text)
      const skillIds = requiredSkills.split("\n").map((_, i) => skillId(i + 1));
      const parsed = { ...v, skillIds, companyId: "55555555-5555-4555-8555-555555555555", jobRoleId: ROLE_IDS.cashier };
      expect(() => vacancySchema.parse(parsed)).not.toThrow();
      expect(v.applicationCap).toBeGreaterThanOrEqual(v.slotsNeeded * 4);
      expect(weightTotal(v.sectionWeights)).toBe(100);
    }
  });

  it("decision 63: Cashier deploys to City of Baliwag, Store Crew to Bocaue (real PSGC codes); decision 67: no typed location line", () => {
    expect(byTitle("Cashier")).toMatchObject({ cityCodes: [BALIWAG.cityCode], employmentType: "Full-time" });
    expect(byTitle("Store Crew")).toMatchObject({ cityCodes: [BOCAUE.cityCode], employmentType: "Full-time" });
    for (const v of DEMO_VACANCIES) expect(v).not.toHaveProperty("deploymentLocation");
    for (const c of [BALIWAG, BOCAUE]) {
      const city = findCity(c.cityCode);
      expect(city).toMatchObject({ code: c.cityCode, name: c.cityName, provinceCode: c.provinceCode });
      expect(findProvince(city.provinceCode)).toMatchObject({ code: c.provinceCode, name: c.provinceName });
    }
    expect(findCity("0301402000").name).toBe("Balagtas"); // not Baliwag (the code given at first)
  });

  it("no demo vacancy sets a minimum years of experience (decision 11)", () => {
    expect(DEMO_VACANCIES.map((v) => v.jobTitle)).toEqual(["Cashier", "Store Crew"]);
    for (const v of DEMO_VACANCIES) expect(v).not.toHaveProperty("minYearsExperience");
  });

  it("Cashier (Kabayan Mart) matches the standard test data", () => {
    expect(byTitle("Cashier")).toMatchObject({
      companyName: "Kabayan Mart",
      minAge: 18,
      maxAge: 35,
      minHeightCm: 150,
      slotsNeeded: 2,
      applicationCap: 16,
      matchingThreshold: 40,
      passingScore: 75,
      requiredSkills:
        "Handling cash and giving correct change\nOperating a cash register or POS\nServing and assisting customers\nCounting and balancing the cash drawer",
      sectionWeights: [
        { sectionCode: "A", weight: 30 },
        { sectionCode: "B", weight: 30 },
        { sectionCode: "C", weight: 40 },
      ],
    });
  });

  it("Store Crew (ClayGo) matches the standard test data", () => {
    expect(byTitle("Store Crew")).toMatchObject({
      companyName: "ClayGo",
      minAge: 18,
      maxAge: 35,
      genderRequirement: "any",
      minEducationLevel: "senior_high",
      minHeightCm: 150,
      slotsNeeded: 1,
      applicationCap: 8,
      endorsementCount: 1,
      matchingThreshold: 40,
      passingScore: 75,
      requiredSkills:
        "Stocking and arranging items on shelves\nKeeping the store clean and organized\nAssisting customers in finding items\nWorking under pressure during busy hours",
      experienceRequirement:
        "Experience as store crew, stock clerk or helper in a retail store, grocery or fast-food restaurant",
      sectionWeights: [
        { sectionCode: "A", weight: 20 },
        { sectionCode: "B", weight: 80 },
        { sectionCode: "C", weight: 0 },
      ],
    });
  });
});

describe("seedDemo", () => {
  it("creates both companies and both vacancies, each under its own company, published by the HR user", async () => {
    const client = fakeClient();
    const log = await seedDemo(client, HR_ID);

    expect(log).toEqual([
      "company Kabayan Mart: created",
      "company ClayGo: created",
      "skill category Retail: created",
      "skills: 8 created, 0 existing",
      "job role Cashier: created",
      "job role Store Crew: created",
      "vacancy Cashier (Kabayan Mart): created and published",
      "vacancy Store Crew (ClayGo): created and published",
    ]);
    for (const c of client.calls.filter((call) => call.sql.startsWith("insert into public.company"))) {
      expect(c.params.at(-1)).toBe(HR_ID);
    }
    const vacancies = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy (")); // not job_vacancy_skill
    expect(vacancies.map((c) => [c.params[0], c.params[1], c.params.at(-1)])).toEqual([
      [KABAYAN, "Cashier", HR_ID],
      [CLAYGO, "Store Crew", HR_ID],
    ]);
    const published = client.calls.filter((c) => c.sql.startsWith("update public.job_vacancy set status"));
    expect(published.map((c) => c.params.slice(0, 3))).toEqual([
      ["vac-1", "open", true],
      ["vac-2", "open", true],
    ]);
  });

  it("never updates existing rows: reuses companies and skips existing vacancies", async () => {
    const client = fakeClient({
      existingCompanies: ["kabayan mart", "claygo"],
      existingVacancies: [`${KABAYAN}/cashier`],
    });
    const log = await seedDemo(client, HR_ID);

    expect(log).toEqual([
      "company Kabayan Mart: exists, left unchanged",
      "company ClayGo: exists, left unchanged",
      "skill category Retail: created",
      "skills: 8 created, 0 existing",
      "job role Cashier: created",
      "job role Store Crew: created",
      "vacancy Cashier (Kabayan Mart): exists, left unchanged",
      "vacancy Store Crew (ClayGo): created and published",
    ]);
    expect(client.calls.some((c) => c.sql.startsWith("insert into public.company"))).toBe(false);
    const inserted = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy (")); // not job_vacancy_skill
    expect(inserted.map((c) => c.params[0])).toEqual([CLAYGO]);
    // Only the new vacancy is touched: no update/delete aimed at an existing row.
    for (const w of client.calls.filter((c) => /^(update|delete)/.test(c.sql))) expect(w.params[0]).toBe("vac-1");
    // decision 63: only the new vacancy gets its city; the existing Cashier gets none
    const cities = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy_city"));
    expect(cities.map((c) => c.params)).toEqual([["vac-1", ...Object.values(BOCAUE)]]);
  });

  it("decision 63: each NEW vacancy gets its deployment city with the PSGC names, in the vacancy's seed", async () => {
    const client = fakeClient();
    await seedDemo(client, HR_ID);
    const cities = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy_city"));
    expect(cities.map((c) => c.params)).toEqual([
      ["vac-1", BALIWAG.cityCode, BALIWAG.cityName, BALIWAG.provinceCode, BALIWAG.provinceName],
      ["vac-2", BOCAUE.cityCode, BOCAUE.cityName, BOCAUE.provinceCode, BOCAUE.provinceName],
    ]);
    // decision 67: deployment_location (insert param 12) is written from the same cities, as the API does
    const lines = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy (")).map((c) => c.params[11]);
    expect(lines).toEqual(["City of Baliwag, Bulacan", "Bocaue, Bulacan"]);
    // written before the vacancy is published (cities are locked after publishing)
    for (const id of ["vac-1", "vac-2"]) {
      const cityAt = client.calls.findIndex((c) => c.sql.startsWith("insert into public.job_vacancy_city") && c.params[0] === id);
      const publishAt = client.calls.findIndex((c) => c.sql.startsWith("update public.job_vacancy set status") && c.params[0] === id);
      expect(cityAt).toBeGreaterThan(-1);
      expect(cityAt).toBeLessThan(publishAt);
    }
  });

  it("does nothing on a second run", async () => {
    const client = fakeClient({
      existingCompanies: ["kabayan mart", "claygo"],
      existingVacancies: [`${KABAYAN}/cashier`, `${CLAYGO}/store crew`],
      existingSkills: ALL_SKILLS, // decision 50 Part A: the skills and the category exist too
      existingCategory: true,
      existingRoles: ["cashier", "store crew"], // decision 51
    });
    await seedDemo(client, HR_ID);
    expect(client.calls.filter((c) => /^(insert|update|delete)/.test(c.sql))).toEqual([]);
  });

  it("decision 50 Part A: adds the 8 demo skills to the bank once (Retail) and links each NEW vacancy in order; required_skills unchanged", async () => {
    const client = fakeClient();
    await seedDemo(client, HR_ID);

    const skills = client.calls.filter((c) => c.sql.startsWith("insert into public.skill ("));
    expect(skills.map((c) => c.params[0])).toEqual([...CASHIER_SKILLS, ...STORE_CREW_SKILLS]);
    expect(skills.every((c) => c.params[1] === CATEGORY_ID && c.params[2] === HR_ID)).toBe(true);
    expect(client.calls[0].sql).not.toContain("pg_advisory"); // the companies come first
    expect(client.calls.some((c) => c.sql.includes("pg_advisory_xact_lock(hashtext('vera.skills_bank'))"))).toBe(true);

    const vacancies = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy ("));
    expect(vacancies.map((c) => c.params[4])).toEqual([CASHIER_SKILLS.join("\n"), STORE_CREW_SKILLS.join("\n")]); // byte-identical text
    const links = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy_skill"));
    expect(links.map((c) => c.params)).toEqual([
      ...CASHIER_SKILLS.map((_, i) => ["vac-1", skillId(i + 1), i]),
      ...STORE_CREW_SKILLS.map((_, i) => ["vac-2", skillId(i + 5), i]),
    ]);
  });

  it("decision 50 Part A: existing skills are reused, never changed; an existing vacancy is not linked", async () => {
    const client = fakeClient({ existingVacancies: [`${KABAYAN}/cashier`], existingSkills: [ALL_SKILLS[0]], existingCategory: true });
    const log = await seedDemo(client, HR_ID);
    expect(log).toContain("skill category Retail: exists, left unchanged");
    expect(log).toContain("skills: 7 created, 1 existing");
    expect(client.calls.some((c) => /^update public\.skill/.test(c.sql))).toBe(false);
    const links = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy_skill"));
    expect(links.every((c) => c.params[0] === "vac-1")).toBe(true); // only the new Store Crew vacancy
  });

  it("decision 51: adds the job roles Cashier and Store Crew once (insert-only) and gives each NEW vacancy its role", async () => {
    const client = fakeClient();
    await seedDemo(client, HR_ID);
    const roles = client.calls.filter((c) => c.sql.startsWith("insert into public.job_role"));
    expect(roles.map((c) => c.params)).toEqual([
      ["Cashier", HR_ID],
      ["Store Crew", HR_ID],
    ]);
    const vacancies = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy ("));
    // job_role_id, created_from_template_id (none: a demo vacancy is not from a template), created_by
    expect(vacancies.map((c) => c.params.slice(-3))).toEqual([
      [ROLE_IDS.cashier, null, HR_ID],
      [ROLE_IDS["store crew"], null, HR_ID],
    ]);
  });

  it("decision 51: an existing job role is reused, never changed; an existing vacancy gets no role", async () => {
    const client = fakeClient({ existingRoles: ["cashier"], existingVacancies: [`${KABAYAN}/cashier`] });
    const log = await seedDemo(client, HR_ID);
    expect(log).toContain("job role Cashier: exists, left unchanged");
    expect(log).toContain("job role Store Crew: created");
    expect(client.calls.some((c) => /^update public\.job_role/.test(c.sql))).toBe(false);
    expect(client.calls.some((c) => c.sql.startsWith("update public.job_vacancy set") && c.params[0] !== "vac-1")).toBe(false);
  });
});

// Decision 59: seed:demo never creates or publishes a vacancy for a company that requires client approval.
describe("seedDemo and client approval (decision 59)", () => {
  it("a company with requires_client_approval: its vacancy is neither created nor published; the other one is", async () => {
    const client = fakeClient({ existingCompanies: ["kabayan mart", "claygo"], approvalCompanies: ["kabayan mart"] });
    const log = await seedDemo(client, HR_ID);
    expect(log).toContain("vacancy Cashier (Kabayan Mart): skipped: client approval required");
    expect(log).toContain("vacancy Store Crew (ClayGo): created and published");
    const inserted = client.calls.filter((c) => c.sql.startsWith("insert into public.job_vacancy ("));
    expect(inserted.map((c) => c.params[0])).toEqual([CLAYGO]);
    const published = client.calls.filter((c) => c.sql.startsWith("update public.job_vacancy set status"));
    expect(published.map((c) => c.params.slice(0, 3))).toEqual([["vac-1", "open", true]]);
    expect(client.calls.some((c) => c.sql.startsWith("select 1 from public.job_vacancy") && c.params[0] === KABAYAN)).toBe(false);
  });

  it("both companies require approval → no vacancy at all", async () => {
    const client = fakeClient({ existingCompanies: ["kabayan mart", "claygo"], approvalCompanies: ["kabayan mart", "claygo"] });
    await seedDemo(client, HR_ID);
    expect(client.calls.some((c) => c.sql.startsWith("insert into public.job_vacancy ("))).toBe(false);
    expect(client.calls.some((c) => c.sql.startsWith("update public.job_vacancy set status"))).toBe(false);
  });

  it("the seed takes the pure guard from @vera/shared (not src/domain/clientApproval.js, which loads notify.js)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../scripts/demo-data.js", import.meta.url), "utf8");
    // decision 67: plus the pure location-line helper
    expect(source).toContain('import { CLIENT_APPROVAL_STATUS, deploymentLocationLine, publishBlockReason, VACANCY_STATUS } from "@vera/shared";');
    expect(source).not.toMatch(/domain\/clientApproval|domain\/notify/);
    // decision 63: the cities are resolved from the PSGC data here, not through vacancies.service.js (loads notify.js)
    expect(source).not.toMatch(/from "[^"]*vacancies\.service/);
    expect(source).toContain('import { findCity, findProvince } from "../src/modules/geo/geo.data.js";');
  });
});
