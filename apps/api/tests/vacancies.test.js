// Vacancies (FR-VAC-01/03/05, BR-01..03; TC-23, TC-24, TC-25), section weights (S9b), and the rubric list.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
// Phase 3: publish starts pool matching in the background (its own tests: invitations.test.js); here only the call.
vi.mock("../src/modules/invitations/invitations.service.js", async (importOriginal) => ({
  ...(await importOriginal()),
  startPoolMatching: vi.fn(() => null),
}));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { startPoolMatching } = await import("../src/modules/invitations/invitations.service.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const VACANCY_ID = "66666666-6666-4666-8666-666666666666";
const COMPANY_ID = "55555555-5555-4555-8555-555555555555";
const ITEM = "77777777-7777-4777-8777-777777777771";
// Decision 51: the job role every new vacancy needs, and a template a vacancy can start from.
const ROLE_ID = "44444444-4444-4444-8444-444444444441";
const OTHER_ROLE = "44444444-4444-4444-8444-444444444442";
const TEMPLATE_ID = "33333333-3333-4333-8333-333333333331";

// Decision 50 Part A: the skills bank rows the form picks from (id → name); the vacancy text is written from the names.
const skill = (n) => `88888888-8888-4888-8888-00000000000${n}`;
const BANK = {
  [skill(1)]: "Cash handling",
  [skill(2)]: "POS system operation",
  [skill(3)]: "Customer service",
  [skill(4)]: "Issuing receipts",
  [skill(5)]: "Stock counting",
};
const REQUIRED_TEXT = "Cash handling\nPOS system operation\nCustomer service\nIssuing receipts"; // the same text as before 50

// docs/test-cases.md standard data: Cashier at Kabayan Mart
const CASHIER = {
  companyId: COMPANY_ID,
  jobRoleId: ROLE_ID,
  jobTitle: "Cashier",
  jobDescription: "Handles payments at the counter.",
  keyResponsibilities: "Process payments\nIssue receipts",
  skillIds: [skill(1), skill(2), skill(3), skill(4)],
  experienceRequirement: "Cashier\nProcess cash and cashless payments\nBalance the cash drawer",
  minAge: 18,
  maxAge: 35,
  genderRequirement: "any",
  minEducationLevel: "senior_high",
  minHeightCm: null,
  employmentType: "Full-time", // decision 67: one of EMPLOYMENT_TYPES; no deploymentLocation (written from the cities)
  slotsNeeded: 2,
  applicationCap: 16,
  endorsementCount: 3,
  matchingThreshold: 40,
  passingScore: 75,
  // Section weights A 30 / B 30 / C 40 (docs/ALGORITHM.md §6)
  sectionWeights: [
    { sectionCode: "A", weight: 30 },
    { sectionCode: "B", weight: 30 },
    { sectionCode: "C", weight: 40 },
  ],
};

let role;
let locked; // row returned by "for update"
let weights; // sectionWeightTotal result
let poolQueries;
let endorsed; // endorsed applications of the vacancy (archive guard)
let hired; // hired (Deployed) applications of the vacancy (unarchive target, decision 40-5)
let inactive; // decision 50: deactivated skill ids
let linked; // decision 50: skill ids already used by the vacancy
let roles; // decision 51: job_role_id → { isActive }
let vacancyRole; // decision 51: the vacancy's current job role (draft edit keeps an inactive one)
let templates; // decision 51: vacancy_template_id → { isActive }
let copyRow; // decision 51: findVacancyCopy row (null = unknown vacancy)
let storedCities; // decision 47: job_vacancy_city rows of the vacancy
let companyRule; // decision 52: the client's own reapply rule (null = uses the default)
let defaultRule; // decision 52: system_setting default_reapply_rule
let companyExists;
let company; // decision 59: the company row publish / send lock FOR SHARE

/** findSkillsForVacancy, answered from BANK (same query through the pool on create and the client on edit). */
const skillRows = (params) => ({
  rows: params[0]
    .filter((id) => BANK[id])
    .map((id) => ({ skillId: id, name: BANK[id], isActive: !inactive.includes(id), linked: linked.includes(id) })),
});

/** Decision 52: findCompanyRule, answered from companyRule / companyExists. */
const companyRuleRows = () => ({
  rows: companyExists
    ? [{ companyId: COMPANY_ID, companyName: "Kabayan Mart", hasRule: Boolean(companyRule), ...(companyRule ?? {}) }]
    : [],
});

/** findJobRoleForVacancy, answered from roles / vacancyRole. */
const roleRows = (params) => ({
  rows: roles[params[0]] ? [{ isActive: roles[params[0]].isActive, linked: params[1] === VACANCY_ID && vacancyRole === params[0] }] : [],
});

beforeEach(() => {
  inactive = [];
  linked = [];
  roles = { [ROLE_ID]: { isActive: true }, [OTHER_ROLE]: { isActive: false } };
  vacancyRole = null;
  storedCities = [];
  companyRule = null;
  defaultRule = { waitValue: 1, waitUnit: "year", appliesTo: "any_failed", countsFrom: "result_date", allowEarly: false };
  companyExists = true;
  templates = { [TEMPLATE_ID]: { isActive: true } };
  copyRow = {
    jobRoleId: ROLE_ID, jobTitle: "Cashier", jobDescription: CASHIER.jobDescription, keyResponsibilities: CASHIER.keyResponsibilities,
    experienceRequirement: CASHIER.experienceRequirement, minEducationLevel: "senior_high",
  };
  vi.clearAllMocks();
  role = "hr";
  // decision 59: the lock also returns the company, title and approval state
  locked = { status: "draft", slotsNeeded: 2, applicationCap: 16, applicationCount: 0, companyId: COMPANY_ID, jobTitle: "Cashier", clientApprovalStatus: "not_sent" };
  company = { companyName: "Kabayan Mart", requiresClientApproval: false };
  weights = { total: 100, count: 3 };
  poolQueries = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    poolQueries.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("where s.skill_id = any($1::uuid[])")) return skillRows(params);
    if (sql.includes("from public.job_role r") && sql.includes("as linked")) return roleRows(params); // decision 51
    if (sql.includes("left join public.company_reapply_rule r")) return companyRuleRows(); // decision 52
    if (sql.includes("setting_key = 'default_reapply_rule'")) return { rows: defaultRule ? [{ value: defaultRule }] : [] };
    if (sql.includes("from public.vacancy_template t") && sql.includes("where t.vacancy_template_id")) {
      const t = templates[params[0]];
      return { rows: t ? [{ templateId: params[0], isActive: t.isActive, sectionWeights: { A: 30, B: 30, C: 40 } }] : [] };
    }
    if (sql.includes('as "jobRoleId", v.job_title as "jobTitle"')) return { rows: copyRow ? [copyRow] : [] };
    if (sql.includes("from public.job_vacancy_city")) return { rows: storedCities }; // decision 47
    if (sql.includes("from public.job_vacancy_skill j") && sql.includes("order by j.sort_order")) {
      return { rows: linked.map((id) => ({ skillId: id, name: BANK[id], isActive: !inactive.includes(id) })) };
    }
    if (sql.includes("from public.system_setting")) {
      return { rows: [{ key: "default_matching_threshold", value: 40 }, { key: "default_cap_multiplier", value: 8 }] };
    }
    if (sql.includes('default_weight::float as "weight"')) {
      // decision 54 (A32): competency_section.default_weight, in section order
      return { rows: [{ sectionCode: "A", weight: 30 }, { sectionCode: "B", weight: 30 }, { sectionCode: "C", weight: 40 }] };
    }
    if (sql.includes("join public.competency c on c.section_id")) {
      return {
        rows: [
          { sectionCode: "A", sectionName: "Communication and Interpersonal Skills", competencyId: ITEM, competencyName: "Oral Communication/Listening" },
          { sectionCode: "A", sectionName: "Communication and Interpersonal Skills", competencyId: "i2", competencyName: "Customer Relations" },
          { sectionCode: "C", sectionName: "Job Specific Skills and Experience", competencyId: "i3", competencyName: "Technical Skills" },
        ],
      };
    }
    if (sql.includes("left join public.job_section_weight w")) {
      return {
        rows: CASHIER.sectionWeights.map((w) => ({ ...w, sectionName: `Section ${w.sectionCode}`, items: ["x"] })),
      };
    }
    if (sql.includes('as "applicationCount"') && sql.includes("where v.job_vacancy_id = $1")) {
      return { rows: [{ vacancyId: VACANCY_ID, ...CASHIER, status: locked.status, companyName: "Kabayan Mart", jobRoleName: "Cashier", createdFromTemplateId: null }] };
    }
    if (sql.includes("count(*)::int as total")) return { rows: [{ total: 1 }] };
    if (sql.includes("group by v.job_vacancy_id")) {
      return {
        rows: [
          {
            vacancyId: VACANCY_ID, jobTitle: "Cashier", companyName: "Kabayan Mart", status: "open", slotsNeeded: 2,
            applicationCap: 16, total: 9, screening: 4, interview: 2, passed: 1, hired: 1, withClient: 1,
          },
        ],
      };
    }
    return { rows: [] };
  });
  endorsed = 0;
  hired = 0;
  txClient.query.mockImplementation(async (sql, params) => {
    if (sql.includes("where s.skill_id = any($1::uuid[])")) return skillRows(params); // decision 50: draft edit
    if (sql.includes("from public.job_role r") && sql.includes("as linked")) return roleRows(params); // decision 51: draft edit
    if (sql.includes("left join public.company_reapply_rule r")) return companyRuleRows(); // decision 52: draft edit
    if (sql.includes("setting_key = 'default_reapply_rule'")) return { rows: defaultRule ? [{ value: defaultRule }] : [] };
    if (sql.includes('as "endorsed"')) return { rows: [{ endorsed }] }; // S15 archive guard (domain/closeOut.js)
    if (sql.includes('as "hired" from public.application')) return { rows: [{ hired }] }; // countHired (decision 40-5)
    // decision 59: publish reads the company (no lock), locks it FOR SHARE, then locks the vacancy
    if (sql.includes('select company_id as "companyId" from public.job_vacancy')) return { rows: locked?.companyId ? [{ companyId: locked.companyId }] : [] };
    if (sql.includes("for share")) return { rows: company ? [company] : [] };
    if (sql.includes("for update")) return { rows: locked ? [locked] : [] };
    if (/insert into public\.job_vacancy\s+\(/.test(sql)) return { rows: [{ vacancyId: VACANCY_ID }] };
    if (sql.includes("coalesce(sum(weight), 0)")) return { rows: [weights] };
    return { rows: [] };
  });
});

const as = (method, path) => request(app)[method](path).set("Authorization", "Bearer t");
const txSql = () => txClient.query.mock.calls.map(([sql, params]) => ({ sql: sql.replace(/\s+/g, " ").trim(), params }));

describe("GET lists", () => {
  it("lists vacancies with remaining slots and stage counts (FR-VAC-05)", async () => {
    const res = await as("get", "/api/admin/vacancies?search=kaba&status=open");
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      jobTitle: "Cashier",
      companyName: "Kabayan Mart",
      hiredCount: 1,
      remainingSlots: 1,
      withClientCount: 1, // decision 40-3
      counts: { total: 9, screening: 4, interview: 2, passed: 1, hired: 1 },
    });
    expect(res.body.data[0]).not.toHaveProperty("withClient");
    expect(res.body.meta).toEqual({ page: 1, pageSize: 20, total: 1 });
    const list = poolQueries.find((q) => q.sql.includes("group by v.job_vacancy_id"));
    expect(list.sql).toContain("(v.job_title ilike $1 or c.company_name ilike $1)");
    expect(list.params.slice(0, 3)).toEqual(["%kaba%", "open", "archived"]);
    expect(list.params[5]).toEqual(["waiting_pool", "shortlisted"]);
    expect(list.params[8]).toEqual(["hired"]);
    expect(list.params[9]).toEqual(["endorsed", "final_interview_scheduled", "for_hiring", "for_training", "for_requirements", "for_orientation"]);
    expect(list.sql).toContain('filter (where a.status = any($10::public.application_status[])))::int as "withClient"');
  });

  it("decision 40-3: no status filter leaves out archived vacancies; status=archived lists them", async () => {
    const all = await as("get", "/api/admin/vacancies");
    expect(all.status).toBe(200);
    const [list, count] = [
      poolQueries.find((q) => q.sql.includes("group by v.job_vacancy_id")),
      poolQueries.find((q) => q.sql.includes("count(*)::int as total")),
    ];
    const filter = "(($2::public.vacancy_status is null and v.status <> $3::public.vacancy_status) or v.status = $2::public.vacancy_status)";
    for (const q of [list, count]) {
      expect(q.sql).toContain(filter);
      expect(q.params.slice(0, 3)).toEqual(["%%", null, "archived"]); // no filter → everything but archived
    }
    expect(count.params).toHaveLength(3);
    expect(list.sql).toContain("limit $4 offset $5");

    poolQueries = [];
    expect((await as("get", "/api/admin/vacancies?status=archived")).status).toBe(200);
    expect(poolQueries.find((q) => q.sql.includes("group by v.job_vacancy_id")).params.slice(1, 3)).toEqual(["archived", "archived"]);
  });

  it("returns the rubric grouped by section, and the defaults from system_setting", async () => {
    expect((await as("get", "/api/admin/competencies")).body.data).toEqual([
      {
        sectionCode: "A",
        sectionName: "Communication and Interpersonal Skills",
        items: [
          { competencyId: ITEM, competencyName: "Oral Communication/Listening" },
          { competencyId: "i2", competencyName: "Customer Relations" },
        ],
      },
      {
        sectionCode: "C",
        sectionName: "Job Specific Skills and Experience",
        items: [{ competencyId: "i3", competencyName: "Technical Skills" }],
      },
    ]);
    expect((await as("get", "/api/admin/vacancies/defaults")).body.data).toEqual({
      matchingThreshold: 40,
      capMultiplier: 8,
      // decision 54 (Q32): the profile's default section weights, pre-filled for a vacancy started blank
      sectionWeights: [
        { sectionCode: "A", weight: 30 },
        { sectionCode: "B", weight: 30 },
        { sectionCode: "C", weight: 40 },
      ],
    });
    const read = poolQueries.find((q) => q.sql.includes('default_weight::float as "weight"'));
    expect(read.sql).toBe('select section_code as "sectionCode", default_weight::float as "weight" from public.competency_section order by sort_order');
  });

  it("refuses applicants (TC-10)", async () => {
    role = "applicant";
    expect((await as("get", "/api/admin/vacancies")).status).toBe(403);
  });
});

describe("POST /api/admin/vacancies", () => {
  it("creates a draft and its weights in one transaction", async () => {
    const res = await as("post", "/api/admin/vacancies").send(CASHIER);

    expect(res.status).toBe(201);
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function));
    const sql = txSql();
    expect(sql[0].sql).toMatch(/^insert into public\.job_vacancy/);
    expect(sql[0].params.at(-1)).toBe(USER_ID); // created_by
    expect(sql[1].sql).toMatch(/^delete from public\.job_section_weight/);
    const inserts = sql.filter((q) => q.sql.startsWith("insert into public.job_section_weight"));
    expect(inserts.map((q) => q.params)).toEqual([
      [VACANCY_ID, "A", 30],
      [VACANCY_ID, "B", 30],
      [VACANCY_ID, "C", 40],
    ]);
    expect(res.body.data).toMatchObject({ jobTitle: "Cashier", weightTotal: 100, editable: { full: true } });
  });

  it("decision 11: ignores a minimum years value from an old client and never writes min_years_experience", async () => {
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, minYearsExperience: 3 });
    expect(res.status).toBe(201);
    const [insert] = txSql();
    expect(insert.sql).toMatch(/^insert into public\.job_vacancy/);
    expect(insert.sql).not.toMatch(/min_years/);
    expect(insert.params).toEqual([
      COMPANY_ID, "Cashier", CASHIER.jobDescription, CASHIER.keyResponsibilities, REQUIRED_TEXT, // decision 50: from the bank
      CASHIER.experienceRequirement, 18, 35, "any", "senior_high", null, null, "Full-time", // decision 67: no cities → no location line
      2, 16, 3, 40, 75, ROLE_ID, null, USER_ID, // decision 51: job role, no template
    ]);
  });

  it("allows a draft without weights yet", async () => {
    expect((await as("post", "/api/admin/vacancies").send({ ...CASHIER, sectionWeights: [] })).status).toBe(201);
    expect(txSql().some((q) => q.sql.startsWith("insert into public.job_section_weight"))).toBe(false);
  });

  it("rejects section weights that do not total 100 (TC-23)", async () => {
    const res = await as("post", "/api/admin/vacancies").send({
      ...CASHIER,
      sectionWeights: [
        { sectionCode: "A", weight: 30 },
        { sectionCode: "B", weight: 40 },
        { sectionCode: "C", weight: 20 },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path: "sectionWeights", message: "Weights must total 100%; now 90%" });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["a cap below slots × 4 (TC-24)", { applicationCap: 6 }, "applicationCap", "Application cap must be at least 8 (slots × 4)"],
    ["an endorsement count below slots", { endorsementCount: 1 }, "endorsementCount", "Endorsement count must be at least 2 (the number of slots)"],
    ["a maximum age below the minimum", { minAge: 30, maxAge: 20 }, "maxAge", "Maximum age must be at least the minimum age"],
    ["a passing score over 100", { passingScore: 120 }, "passingScore", "Use 0–100"],
  ])("rejects %s", async (_label, change, path, message) => {
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path, message });
  });

  it("allows a section at 0% and stores missing sections as 0", async () => {
    const res = await as("post", "/api/admin/vacancies").send({
      ...CASHIER,
      sectionWeights: [
        { sectionCode: "A", weight: 60 },
        { sectionCode: "C", weight: 40 },
      ],
    });
    expect(res.status).toBe(201);
    const inserts = txSql().filter((q) => q.sql.startsWith("insert into public.job_section_weight"));
    expect(inserts.map((q) => q.params.slice(1))).toEqual([
      ["A", 60],
      ["B", 0],
      ["C", 40],
    ]);
  });

  it.each([
    ["a section weighted twice", [{ sectionCode: "A", weight: 50 }, { sectionCode: "A", weight: 50 }]],
    ["an unknown section", [{ sectionCode: "D", weight: 100 }]],
    ["a negative weight", [{ sectionCode: "A", weight: -10 }, { sectionCode: "B", weight: 110 }]],
  ])("rejects %s", async (_label, sectionWeights) => {
    expect((await as("post", "/api/admin/vacancies").send({ ...CASHIER, sectionWeights })).status).toBe(400);
  });

  it("returns the section weights with their items", async () => {
    const res = await as("post", "/api/admin/vacancies").send(CASHIER);
    expect(res.body.data.sectionWeights).toEqual([
      { sectionCode: "A", sectionName: "Section A", weight: 30, items: ["x"] },
      { sectionCode: "B", sectionName: "Section B", weight: 30, items: ["x"] },
      { sectionCode: "C", sectionName: "Section C", weight: 40, items: ["x"] },
    ]);
  });
});

describe("status actions", () => {
  it("publishes a draft whose weights total 100 (TC-25)", async () => {
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/publish`);
    expect(res.status).toBe(200);
    const update = txSql().find((q) => q.sql.startsWith("update public.job_vacancy set status"));
    expect(update.params).toEqual([VACANCY_ID, "open", true, false]);
    // Phase 3 (decision 17c): pool matching starts after the commit, in the background; the response says so
    expect(res.body.data.poolMatching).toBe("started");
    expect(startPoolMatching.mock.calls).toEqual([[USER_ID, VACANCY_ID]]);
    expect(startPoolMatching.mock.invocationCallOrder[0]).toBeGreaterThan(withTransaction.mock.invocationCallOrder[0]);
  });

  it("only publish starts pool matching (never close or reopen); a refused publish never does", async () => {
    weights = { total: 0, count: 0 };
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/publish`)).status).toBe(422);
    locked.status = "open";
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/close`);
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty("poolMatching");
    expect(startPoolMatching).not.toHaveBeenCalled();
  });

  it("refuses to publish without weights totalling 100", async () => {
    weights = { total: 0, count: 0 };
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/publish`);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/must total 100%/);
  });

  it("refuses to publish an open vacancy (409)", async () => {
    locked.status = "open";
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/publish`)).status).toBe(409);
  });

  it("closes an open vacancy with closed_at", async () => {
    locked.status = "open";
    await as("post", `/api/admin/vacancies/${VACANCY_ID}/close`);
    const update = txSql().find((q) => q.sql.startsWith("update public.job_vacancy set status"));
    expect(update.params).toEqual([VACANCY_ID, "closed", false, true]);
    // Phase 3: the job left "open" → its pending job invitations expire in the same transaction, after the move
    const calls = txSql();
    const expireAt = calls.findIndex((q) => q.sql.startsWith("update public.pool_invitation pi"));
    const moveAt = calls.findIndex((q) => q.sql.startsWith("update public.job_vacancy set status"));
    expect(calls[expireAt].params).toEqual([VACANCY_ID, "job_invitation", "expired", "pending"]);
    expect(expireAt).toBeGreaterThan(moveAt);
  });

  it("reopen (closed → open) never expires invitations", async () => {
    locked = { status: "closed", slotsNeeded: 2, applicationCap: 16, applicationCount: 3 };
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/reopen`)).status).toBe(200);
    expect(txSql().some((q) => q.sql.startsWith("update public.pool_invitation pi"))).toBe(false);
  });

  it("refuses to reopen when applications reached the cap (FR-VAC-07)", async () => {
    locked = { status: "closed", slotsNeeded: 2, applicationCap: 16, applicationCount: 16 };
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/reopen`);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/Raise the application cap to reopen/);
  });

  it("counts only qualified applications toward the cap (prescreen failed / below threshold excluded)", async () => {
    const { lockVacancy, findVacancy } = await import("../src/modules/vacancies/vacancies.repository.js");
    const client = { query: vi.fn().mockResolvedValue({ rows: [locked] }) };
    await lockVacancy(client, VACANCY_ID);
    await findVacancy(VACANCY_ID, client);
    for (const [sql, params] of client.query.mock.calls) {
      expect(sql).toMatch(/a\.status <> all\(\$2::public\.application_status\[\]\)/);
      expect(params).toEqual([VACANCY_ID, ["prescreen_failed", "below_threshold"]]);
    }
  });

  it("raises the cap and reopens in one step", async () => {
    locked = { status: "closed", slotsNeeded: 2, applicationCap: 16, applicationCount: 16 };
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/reopen`).send({ applicationCap: 20 });
    expect(res.status).toBe(200);
    const sql = txSql();
    expect(sql.find((q) => q.sql.startsWith("update public.job_vacancy set application_cap")).params).toEqual([VACANCY_ID, 20]);
    expect(sql.find((q) => q.sql.startsWith("update public.job_vacancy set status")).params[1]).toBe("open");
  });

  it("never lowers the cap when reopening", async () => {
    locked = { status: "closed", slotsNeeded: 2, applicationCap: 16, applicationCount: 3 };
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/reopen`).send({ applicationCap: 10 })).status).toBe(422);
  });

  it("archives a closed vacancy but not an open one", async () => {
    locked.status = "closed";
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/archive`)).status).toBe(200);
    locked.status = "open";
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/archive`)).status).toBe(409);
  });

  it("archive closes out in the same transaction and reports the counts (BR-22, S15)", async () => {
    locked.status = "closed";
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.data.closeOut).toEqual({ notSelected: 0, standby: 0 });
    const sql = txSql().map((q) => q.sql);
    const statusUpdate = sql.findIndex((q) => q.startsWith("update public.job_vacancy set status"));
    const closeOutRead = sql.findIndex((q) => q.includes("status = any($2::public.application_status[]) order by application_id"));
    expect(statusUpdate).toBeGreaterThan(-1);
    expect(closeOutRead).toBeGreaterThan(statusUpdate);
    expect(sql[0]).toMatch(/from public\.job_vacancy v where v\.job_vacancy_id = \$1 for update/); // vacancy lock first
  });

  it("decision 40-3: archives a filled vacancy: status only (its close-out ran at the fill), nothing else written", async () => {
    locked.status = "filled";
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.data.closeOut).toEqual({ notSelected: 0, standby: 0 });
    const calls = txSql();
    expect(calls.find((q) => q.sql.startsWith("update public.job_vacancy set status")).params).toEqual([VACANCY_ID, "archived", false, false]);
    // the with-client guard and the close-out read still run (both find nobody) ...
    expect(calls.some((q) => q.sql.includes('as "endorsed"'))).toBe(true);
    expect(calls.some((q) => q.sql.includes("status = any($2::public.application_status[]) order by application_id"))).toBe(true);
    // ... and nothing else is written: no application, endorsement item, pool, notice or invitation change
    const writes = calls.filter((q) => /^(insert|update|delete)/.test(q.sql)).map((q) => q.sql.split(" set ")[0]);
    expect(writes).toEqual(["update public.job_vacancy"]);
  });

  it("decision 40-3: an endorsing vacancy still cannot be archived (409, nothing written)", async () => {
    locked.status = "endorsing";
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/archive`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("A endorsing vacancy cannot be archived.");
    expect(txSql().find((q) => q.sql.startsWith("update public.job_vacancy set status"))).toBeUndefined();
  });

  it("archive is refused (409) while an endorsed applicant waits for the client's decision", async () => {
    locked.status = "closed";
    endorsed = 1;
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/archive`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("Record the client's decision for every endorsed applicant before archiving this vacancy.");
    expect(txSql().find((q) => q.sql.startsWith("update public.job_vacancy set status"))).toBeUndefined();
  });

  describe("decision 40-5: unarchive goes back to the status the vacancy would have now (never open)", () => {
    const PUBLISHED = "2026-10-20T01:00:00.000Z";

    it.each([
      ["closed: published, Deployed below the slots", PUBLISHED, 1, "closed"],
      ["closed: published, nobody Deployed", PUBLISHED, 0, "closed"],
      ["filled: Deployed = slots", PUBLISHED, 2, "filled"],
      ["draft: never published (posted_at null)", null, 0, "draft"],
    ])("%s", async (_label, postedAt, hiredCount, to) => {
      locked = { status: "archived", slotsNeeded: 2, applicationCap: 16, applicationCount: 3, postedAt };
      hired = hiredCount;
      const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/unarchive`);
      expect(res.status).toBe(200);
      expect(res.body.data).not.toHaveProperty("closeOut");
      expect(res.body.data).not.toHaveProperty("poolMatching");
      const calls = txSql();
      expect(calls[0].sql).toMatch(/from public\.job_vacancy v where v\.job_vacancy_id = \$1 for update/); // vacancy lock first
      expect(calls.find((q) => q.sql.startsWith("update public.job_vacancy set status")).params).toEqual([VACANCY_ID, to, false, false]);
      // only the status is written: no application, close-out, endorsement item, pool, notice or invitation change
      const writes = calls.filter((q) => /^(insert|update|delete)/.test(q.sql)).map((q) => q.sql.split(" set ")[0]);
      expect(writes).toEqual(["update public.job_vacancy"]);
      expect(calls.some((q) => q.sql.includes('as "endorsed"') || q.sql.includes("order by application_id"))).toBe(false);
      expect(startPoolMatching).not.toHaveBeenCalled();
    });

    it.each(["open", "endorsing", "closed", "filled", "draft"])("refuses a %s vacancy (409, nothing written)", async (status) => {
      locked = { status, slotsNeeded: 2, applicationCap: 16, applicationCount: 0, postedAt: PUBLISHED };
      const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/unarchive`);
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: "BUSINESS_RULE", message: `A ${status} vacancy cannot be unarchived.` });
      expect(txSql().some((q) => /^(insert|update|delete)/.test(q.sql))).toBe(false);
    });

    it("is for staff only (applicant 403)", async () => {
      role = "applicant";
      expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/unarchive`)).status).toBe(403);
      expect(withTransaction).not.toHaveBeenCalled();
    });
  });

  it("close (HR pause or cap) never closes out: the waiting pool is kept (BR-22)", async () => {
    locked.status = "open";
    const res = await as("post", `/api/admin/vacancies/${VACANCY_ID}/close`);
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty("closeOut");
    const sql = txSql().map((q) => q.sql);
    expect(sql.some((q) => q.startsWith("update public.job_vacancy set status"))).toBe(true);
    expect(sql.some((q) => q.includes('as "endorsed"') || q.includes("public.application_status[]) order by application_id"))).toBe(false);
  });

  it("is 404 for an unknown vacancy", async () => {
    locked = null;
    expect((await as("post", `/api/admin/vacancies/${VACANCY_ID}/close`)).status).toBe(404);
  });
});

describe("PATCH /api/admin/vacancies/:id", () => {
  const POSTING = {
    jobTitle: "Cashier (Baliuag branch)",
    jobDescription: "Handles payments.",
    keyResponsibilities: "Process payments",
    employmentType: "Full-time",
    applicationCap: 16,
  };

  it("edits everything while the vacancy is a draft", async () => {
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...CASHIER, passingScore: 80 });
    expect(res.status).toBe(200);
    const update = txSql().find((q) => q.sql.startsWith("update public.job_vacancy set company_id"));
    expect(update.params[18]).toBe(80);
    expect(update.params).toHaveLength(20); // vacancy id + 18 fields + the job role (decision 51), no min_years_experience (decision 11)
    expect(update.params.at(-1)).toBe(ROLE_ID);
    expect(update.sql).not.toMatch(/min_years/);
  });

  it("edits the posting text of an open vacancy", async () => {
    locked.status = "open";
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send(POSTING);
    expect(res.status).toBe(200);
    expect(txSql().some((q) => q.sql.startsWith("update public.job_vacancy set job_title"))).toBe(true);
    expect(txSql().some((q) => q.sql.includes("job_section_weight"))).toBe(false);
  });

  it("refuses locked fields after publishing", async () => {
    locked.status = "open";
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...POSTING, passingScore: 60 });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "passingScore", message: "Locked after publishing" }]);
  });

  it("raises but never lowers the cap of a published vacancy", async () => {
    locked.status = "closed";
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...POSTING, applicationCap: 24 })).status).toBe(200);
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...POSTING, applicationCap: 12 })).status).toBe(422);
  });

  it("refuses edits to a filled or archived vacancy", async () => {
    locked.status = "archived";
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send(POSTING)).status).toBe(409);
  });
});

describe("decision 50 Part A: required skills from the skills bank", () => {
  it("create: required_skills = the chosen names in order, one per line; links written after the weights, in order", async () => {
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, skillIds: [skill(3), skill(1), skill(5)] });
    expect(res.status).toBe(201);
    const sql = txSql();
    expect(sql[0].params[4]).toBe("Customer service\nCash handling\nStock counting");
    const weightsDone = sql.findLastIndex((q) => q.sql.startsWith("insert into public.job_section_weight"));
    const linkDelete = sql.findIndex((q) => q.sql.startsWith("delete from public.job_vacancy_skill"));
    expect(linkDelete).toBeGreaterThan(weightsDone);
    expect(sql.filter((q) => q.sql.startsWith("insert into public.job_vacancy_skill")).map((q) => q.params)).toEqual([
      [VACANCY_ID, skill(3), 0],
      [VACANCY_ID, skill(1), 1],
      [VACANCY_ID, skill(5), 2],
    ]);
    // the skills were read before the transaction (no read inside it on create)
    expect(poolQueries.some((q) => q.sql.includes("where s.skill_id = any($1::uuid[])"))).toBe(true);
  });

  it.each([
    ["an inactive skill", () => inactive.push(skill(2))],
    ["a skill not in the bank", () => delete BANK[skill(2)]],
  ])("create with %s → 422 at skillIds, nothing written", async (_label, arrange) => {
    const saved = BANK[skill(2)];
    arrange();
    try {
      const res = await as("post", "/api/admin/vacancies").send(CASHIER);
      expect(res.status).toBe(422);
      expect(res.body.error.details).toEqual([{ path: "skillIds", message: "A chosen skill is no longer in the bank. Choose again." }]);
      expect(withTransaction).not.toHaveBeenCalled();
    } finally {
      BANK[skill(2)] = saved;
    }
  });

  it.each([
    ["no skills", { skillIds: [] }, "Choose at least one skill"],
    ["the same skill twice", { skillIds: [skill(1), skill(1)] }, "Each skill can be chosen once"],
    ["typed text instead of bank skills", { skillIds: undefined, requiredSkills: "Cash handling" }, "Choose at least one skill"],
    ["more than 25 skills", { skillIds: Array.from({ length: 26 }, (_, i) => `88888888-8888-4888-8888-${String(i).padStart(12, "0")}`) }, "At most 25 skills"],
  ])("refuses %s (400 at skillIds)", async (_label, change, message) => {
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path: "skillIds", message });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("draft edit: keeps a skill deactivated after it was picked; the links are replaced in the new order", async () => {
    inactive.push(skill(4));
    linked.push(skill(4), skill(1));
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...CASHIER, skillIds: [skill(4), skill(1)] });
    expect(res.status).toBe(200);
    const sql = txSql();
    const read = sql.find((q) => q.sql.includes("where s.skill_id = any($1::uuid[])"));
    expect(read.params).toEqual([[skill(4), skill(1)], VACANCY_ID]); // checked inside the transaction, after the lock
    const update = sql.find((q) => q.sql.startsWith("update public.job_vacancy set company_id"));
    expect(update.params[5]).toBe("Issuing receipts\nCash handling");
    expect(sql.filter((q) => q.sql.startsWith("insert into public.job_vacancy_skill")).map((q) => q.params.slice(1))).toEqual([
      [skill(4), 0],
      [skill(1), 1],
    ]);
  });

  it("draft edit: a deactivated skill the vacancy did NOT use is refused (422), nothing changed", async () => {
    inactive.push(skill(5));
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...CASHIER, skillIds: [skill(5)] });
    expect(res.status).toBe(422);
    expect(txSql().some((q) => q.sql.startsWith("update public.job_vacancy set company_id"))).toBe(false);
  });

  it("after publishing the skills are locked like the rest of the requirements (422)", async () => {
    locked.status = "open";
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ jobTitle: "Cashier", skillIds: [skill(1)] });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "skillIds", message: "Locked after publishing" }]);
  });

  it("GET returns the bank skills in order and skillsLinked; a vacancy made before the bank has none", async () => {
    linked.push(skill(2), skill(1));
    let res = await as("get", `/api/admin/vacancies/${VACANCY_ID}`);
    expect(res.body.data).toMatchObject({
      skills: [
        { skillId: skill(2), name: "POS system operation", isActive: true },
        { skillId: skill(1), name: "Cash handling", isActive: true },
      ],
      skillsLinked: true,
    });
    linked = [];
    res = await as("get", `/api/admin/vacancies/${VACANCY_ID}`);
    expect(res.body.data).toMatchObject({ skills: [], skillsLinked: false });
  });

  it("a skill deleted between the check and the save (FK) → the same 422, not the company message", async () => {
    txClient.query.mockImplementationOnce(async () => {
      throw Object.assign(new Error("fk"), { code: "23503", constraint: "job_vacancy_skill_skill_fk" });
    });
    const res = await as("post", "/api/admin/vacancies").send(CASHIER);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toBe("A chosen skill is not in the skills bank.");
  });
});

describe("decision 51: job role, template and past postings", () => {
  const usageSql = "update public.vacancy_template set usage_count = usage_count + 1 where vacancy_template_id = $1::uuid";

  it("a new vacancy needs a job role (400 at jobRoleId, nothing written)", async () => {
    const withoutRole = { ...CASHIER };
    delete withoutRole.jobRoleId;
    const res = await as("post", "/api/admin/vacancies").send(withoutRole);
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path: "jobRoleId", message: "Choose a job role" });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["an inactive job role", OTHER_ROLE],
    ["an unknown job role", "44444444-4444-4444-8444-444444444449"],
  ])("create with %s → 422 at jobRoleId, nothing written", async (_label, jobRoleId) => {
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, jobRoleId });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "jobRoleId", message: "This job role is inactive or no longer exists." }]);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("blank start: job role written, no template, no usage update", async () => {
    expect((await as("post", "/api/admin/vacancies").send(CASHIER)).status).toBe(201);
    const [insert] = txSql();
    expect(insert.sql).toContain("matching_threshold, passing_score, job_role_id, created_from_template_id, created_by");
    expect(insert.params.slice(-3)).toEqual([ROLE_ID, null, USER_ID]);
    expect(txSql().some((q) => q.sql.includes("usage_count"))).toBe(false);
  });

  it("from a template: created_from_template_id written and usage_count + 1 in the SAME transaction, right after the vacancy", async () => {
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, createdFromTemplateId: TEMPLATE_ID });
    expect(res.status).toBe(201);
    expect(withTransaction).toHaveBeenCalledOnce();
    const sql = txSql();
    expect(sql[0].params.slice(-3)).toEqual([ROLE_ID, TEMPLATE_ID, USER_ID]);
    expect(sql[1]).toEqual({ sql: usageSql, params: [TEMPLATE_ID] });
    expect(sql.filter((q) => q.sql.includes("usage_count"))).toHaveLength(1);
    expect(poolQueries.some((q) => q.sql.startsWith("update"))).toBe(false); // never written outside the transaction
  });

  it.each([
    ["a deactivated template", () => (templates[TEMPLATE_ID].isActive = false)],
    ["an unknown template", () => delete templates[TEMPLATE_ID]],
  ])("create from %s → 422, nothing written", async (_label, arrange) => {
    arrange();
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, createdFromTemplateId: TEMPLATE_ID });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "createdFromTemplateId", message: "This template was deactivated or removed." }]);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a template removed between the check and the save (FK) → the same 422", async () => {
    txClient.query.mockImplementationOnce(async () => {
      throw Object.assign(new Error("fk"), { code: "23503", constraint: "job_vacancy_template_fk" });
    });
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, createdFromTemplateId: TEMPLATE_ID });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toBe("The template is no longer available. Start again from New vacancy.");
  });

  it("draft edit: writes the job role, never the template; keeps a role deactivated after it was chosen", async () => {
    vacancyRole = OTHER_ROLE; // inactive, but already the vacancy's
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...CASHIER, jobRoleId: OTHER_ROLE, createdFromTemplateId: TEMPLATE_ID });
    expect(res.status).toBe(200);
    const sql = txSql();
    expect(sql.find((q) => q.sql.includes("from public.job_role r")).params).toEqual([OTHER_ROLE, VACANCY_ID]); // after the lock
    const update = sql.find((q) => q.sql.startsWith("update public.job_vacancy set company_id"));
    expect(update.sql).toContain("job_role_id = $20");
    expect(update.sql).not.toContain("created_from_template_id");
    expect(update.params.at(-1)).toBe(OTHER_ROLE);
    expect(sql.some((q) => q.sql.includes("usage_count"))).toBe(false);
  });

  it("draft edit: an inactive role the vacancy did NOT have → 422, nothing changed", async () => {
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...CASHIER, jobRoleId: OTHER_ROLE });
    expect(res.status).toBe(422);
    expect(txSql().some((q) => q.sql.startsWith("update public.job_vacancy set company_id"))).toBe(false);
  });

  it("after publishing the job role is locked like the other requirements", async () => {
    locked.status = "open";
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ jobTitle: "Cashier", jobRoleId: ROLE_ID });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "jobRoleId", message: "Locked after publishing" }]);
  });

  it("GET returns the job role and the template it started from", async () => {
    const res = await as("get", `/api/admin/vacancies/${VACANCY_ID}`);
    expect(res.body.data).toMatchObject({ jobRoleId: ROLE_ID, jobRoleName: "Cashier", createdFromTemplateId: null });
    const read = poolQueries.find((q) => q.sql.includes('as "applicationCount"') && q.sql.includes("where v.job_vacancy_id = $1"));
    expect(read.sql).toContain("left join public.job_role jr on jr.job_role_id = v.job_role_id"); // null for older vacancies
  });

  it("past postings: earlier non-draft vacancies, newest first, at most 50 (not read as /:id)", async () => {
    const res = await as("get", "/api/admin/vacancies/past-postings?search=kaba");
    expect(res.status).toBe(200);
    const q = poolQueries.find((p) => p.sql.includes("limit 50"));
    expect(q.params).toEqual(["%kaba%", "draft"]);
    expect(q.sql).toContain("where v.status <> $2::public.vacancy_status");
    expect(q.sql).toContain("($1::text is null or v.job_title ilike $1 or c.company_name ilike $1)");
    expect(q.sql).toContain("order by coalesce(v.posted_at, v.created_at) desc");
    poolQueries = [];
    await as("get", "/api/admin/vacancies/past-postings");
    expect(poolQueries.find((p) => p.sql.includes("limit 50")).params).toEqual([null, "draft"]);
  });

  it("copy: only the role, title, posting text, experience, education, weights and ACTIVE skills; never company, slots or status", async () => {
    linked.push(skill(2), skill(5), skill(1));
    inactive.push(skill(5));
    const res = await as("get", `/api/admin/vacancies/${VACANCY_ID}/copy`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      ...copyRow,
      sectionWeights: [
        { sectionCode: "A", weight: 30 },
        { sectionCode: "B", weight: 30 },
        { sectionCode: "C", weight: 40 },
      ],
      skills: [
        { skillId: skill(2), name: "POS system operation", isActive: true },
        { skillId: skill(1), name: "Cash handling", isActive: true },
      ],
      cities: [], // decision 47: the posting's deployment cities (none = anywhere)
    });
    for (const key of [
      "companyId", "companyName", "slotsNeeded", "status", "applicationCap", "endorsementCount", "matchingThreshold",
      "passingScore", "minAge", "maxAge", "minHeightCm", "deploymentLocation",
    ]) {
      expect(res.body.data).not.toHaveProperty(key);
    }
    const read = poolQueries.find((q) => q.sql.includes('as "jobRoleId", v.job_title as "jobTitle"'));
    expect(read.sql).toContain('case when r.is_active then v.job_role_id end as "jobRoleId"'); // an inactive role is not copied
    expect(read.sql).not.toMatch(/company|slots|status|application_cap|threshold|passing_score/);
  });

  it("copy of an unknown vacancy → 404", async () => {
    copyRow = null;
    expect((await as("get", `/api/admin/vacancies/${VACANCY_ID}/copy`)).status).toBe(404);
  });

  it("past postings and copy are for staff only (applicant 403)", async () => {
    role = "applicant";
    expect((await as("get", "/api/admin/vacancies/past-postings")).status).toBe(403);
    expect((await as("get", `/api/admin/vacancies/${VACANCY_ID}/copy`)).status).toBe(403);
  });
});

describe("decision 47: deployment cities", () => {
  // tests/fixtures/psgc: City of Baliwag and City of Malolos (Bulacan), Angeles City (Pampanga)
  const BALIWAG = "0301402000";
  const ANGELES = "0330100000";
  const cityInserts = () => txSql().filter((q) => q.sql.startsWith("insert into public.job_vacancy_city"));

  it("create: the cities are stored with their PSGC names and geographic province, in the vacancy's transaction", async () => {
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, cityCodes: [BALIWAG, ANGELES] });
    expect(res.status).toBe(201);
    expect(withTransaction).toHaveBeenCalledOnce();
    const sql = txSql();
    const clear = sql.findIndex((q) => q.sql.startsWith("delete from public.job_vacancy_city"));
    expect(clear).toBeGreaterThan(0); // after the vacancy insert
    expect(cityInserts().map((q) => q.params)).toEqual([
      [VACANCY_ID, BALIWAG, "City of Baliwag", "0301400000", "Bulacan"],
      [VACANCY_ID, ANGELES, "Angeles City", "0305400000", "Pampanga"],
    ]);
  });

  it("no cities = anywhere: the list is cleared and nothing inserted", async () => {
    expect((await as("post", "/api/admin/vacancies").send(CASHIER)).status).toBe(201);
    expect(txSql().some((q) => q.sql.startsWith("delete from public.job_vacancy_city"))).toBe(true);
    expect(cityInserts()).toEqual([]);
  });

  it.each([
    ["an unknown code", ["0999999999"], "cityCodes", "Choose cities from the list"],
    ["a malformed code", ["12345"], "cityCodes.0", "Choose cities from the list"],
    ["the same city twice", [BALIWAG, BALIWAG], "cityCodes", "Each city can be chosen once"],
    ["more than 50 cities", Array.from({ length: 51 }, (_, i) => String(1000000000 + i)), "cityCodes", "At most 50 cities"],
  ])("refuses %s (400 at cityCodes, nothing written)", async (_label, cityCodes, path, message) => {
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, cityCodes });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path, message });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("draft edit replaces the cities inside the transaction, after the vacancy lock", async () => {
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...CASHIER, cityCodes: [ANGELES] });
    expect(res.status).toBe(200);
    const sql = txSql();
    expect(sql[0].sql).toMatch(/for update$/);
    expect(cityInserts().map((q) => q.params.slice(1, 3))).toEqual([[ANGELES, "Angeles City"]]);
  });

  it("after publishing the cities are locked like the other requirements (422)", async () => {
    locked.status = "open";
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ jobTitle: "Cashier", cityCodes: [BALIWAG] });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "cityCodes", message: "Locked after publishing" }]);
    expect(cityInserts()).toEqual([]);
  });

  it("GET and the past-posting copy return the cities", async () => {
    storedCities = [{ cityCode: BALIWAG, cityName: "City of Baliwag", provinceCode: "0301400000", provinceName: "Bulacan" }];
    expect((await as("get", `/api/admin/vacancies/${VACANCY_ID}`)).body.data.cities).toEqual(storedCities);
    expect((await as("get", `/api/admin/vacancies/${VACANCY_ID}/copy`)).body.data.cities).toEqual(storedCities);
    const read = poolQueries.find((q) => q.sql.includes("from public.job_vacancy_city"));
    expect(read.sql).toContain("order by province_name, city_name");
  });
});

describe("decision 67: the location line is written from the cities; the employment type comes from the list", () => {
  // tests/fixtures/psgc: City of Baliwag and City of Malolos (Bulacan), Angeles City (Pampanga)
  const BALIWAG = "0301402000";
  const MALOLOS = "0301410000";
  const ANGELES = "0330100000";
  const insertParams = () => txSql().find((q) => /^insert into public\.job_vacancy \(/.test(q.sql)).params;
  const fullUpdate = () => txSql().find((q) => q.sql.startsWith("update public.job_vacancy set company_id"));
  const postingUpdate = () => txSql().find((q) => q.sql.startsWith("update public.job_vacancy set job_title"));

  it.each([
    ["one city", [BALIWAG], "City of Baliwag, Bulacan"],
    ["two cities of one province, in the chosen order", [MALOLOS, BALIWAG], "City of Malolos, City of Baliwag, Bulacan"],
    ["cities of two provinces", [BALIWAG, ANGELES], "City of Baliwag, Bulacan and 1 more"],
    ["no cities (any location)", [], null],
  ])("create with %s writes deployment_location from the PSGC names", async (_label, cityCodes, line) => {
    expect((await as("post", "/api/admin/vacancies").send({ ...CASHIER, cityCodes })).status).toBe(201);
    expect(insertParams()[11]).toBe(line);
  });

  it("a deploymentLocation sent by an old client is ignored: create and draft edit write the line from the cities", async () => {
    expect((await as("post", "/api/admin/vacancies").send({ ...CASHIER, cityCodes: [BALIWAG], deploymentLocation: "Typed" })).status).toBe(201);
    expect(insertParams()[11]).toBe("City of Baliwag, Bulacan");
    txClient.query.mockClear();
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...CASHIER, cityCodes: [ANGELES], deploymentLocation: "Typed" });
    expect(res.status).toBe(200);
    expect(fullUpdate().sql).toContain("deployment_location = $13, employment_type = $14");
    expect(fullUpdate().params.slice(12, 14)).toEqual(["Angeles City, Pampanga", "Full-time"]);
  });

  it("a draft edit without cities clears the line (any location)", async () => {
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send(CASHIER)).status).toBe(200);
    expect(fullUpdate().params[12]).toBeNull();
  });

  it("after publishing the line is never written, and sending it is refused like the cities (422)", async () => {
    locked.status = "open";
    const POSTING = { jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x", employmentType: "Part-time", applicationCap: 16 };
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send(POSTING)).status).toBe(200);
    expect(postingUpdate().sql).not.toMatch(/deployment_location/);
    expect(postingUpdate().params).toEqual([VACANCY_ID, "Cashier", "x", "x", "Part-time", 16]);
    txClient.query.mockClear();
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ ...POSTING, deploymentLocation: "Baliuag" });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "deploymentLocation", message: "Locked after publishing" }]);
    expect(postingUpdate()).toBeUndefined();
  });

  it("only the posting text, the employment type and the cap stay editable after publishing", async () => {
    const { PUBLISHED_EDITABLE_FIELDS } = await import("../src/modules/vacancies/vacancies.schemas.js");
    expect([...PUBLISHED_EDITABLE_FIELDS]).toEqual(["jobTitle", "jobDescription", "keyResponsibilities", "employmentType", "applicationCap"]);
  });

  it.each(["Full-time", "Part-time", "Contractual", "Project-based", "Seasonal"])("accepts the employment type %s", async (employmentType) => {
    expect((await as("post", "/api/admin/vacancies").send({ ...CASHIER, employmentType })).status).toBe(201);
    expect(insertParams()[12]).toBe(employmentType);
  });

  describe.each([
    ["missing", undefined],
    ["null", null],
    ["empty", ""],
    ["off the list", "Contract"],
    ["in another case", "full-time"],
  ])("an employment type %s", (_label, employmentType) => {
    const body = (base) => ({ ...base, employmentType });
    const refused = (res) => {
      expect(res.status).toBe(400);
      expect(res.body.error.details).toContainEqual({ path: "employmentType", message: "Choose an employment type" });
    };

    it("is refused on create (nothing written)", async () => {
      refused(await as("post", "/api/admin/vacancies").send(body(CASHIER)));
      expect(withTransaction).not.toHaveBeenCalled();
    });

    it("is refused on a draft edit (nothing written)", async () => {
      refused(await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send(body(CASHIER)));
      expect(fullUpdate()).toBeUndefined();
    });

    it("is refused on a published edit (nothing written)", async () => {
      locked.status = "open";
      const posting = { jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x", applicationCap: 16 };
      refused(await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send(body(posting)));
      expect(postingUpdate()).toBeUndefined();
    });
  });
});

describe("decision 52: the vacancy's reapply rule", () => {
  const ruleUpdate = () => txSql().find((q) => q.sql.startsWith("update public.job_vacancy set reapply_wait_value"));
  const SIX_MONTHS = { waitValue: 6, waitUnit: "month", appliesTo: "not_hired", countsFrom: "application_date", allowEarly: true };

  it("create without an override copies the client's own rule, in the vacancy's transaction", async () => {
    companyRule = SIX_MONTHS;
    expect((await as("post", "/api/admin/vacancies").send(CASHIER)).status).toBe(201);
    expect(withTransaction).toHaveBeenCalledOnce();
    expect(ruleUpdate().params).toEqual([VACANCY_ID, 6, "month", "not_hired", "application_date", true, false]);
    const sql = txSql();
    const insertAt = sql.findIndex((q) => /^insert into public\.job_vacancy /.test(q.sql));
    expect(insertAt).toBeGreaterThan(-1);
    expect(sql.findIndex((q) => q.sql.startsWith("update public.job_vacancy set reapply_wait_value"))).toBeGreaterThan(insertAt);
  });

  it("a client without its own rule copies the default rule (system_setting); a missing setting falls back to 1 year", async () => {
    defaultRule = { waitValue: 2, waitUnit: "year", appliesTo: "all_previous", countsFrom: "result_date", allowEarly: false };
    await as("post", "/api/admin/vacancies").send(CASHIER);
    expect(ruleUpdate().params).toEqual([VACANCY_ID, 2, "year", "all_previous", "result_date", false, false]);
    txClient.query.mockClear();
    defaultRule = null;
    await as("post", "/api/admin/vacancies").send(CASHIER);
    expect(ruleUpdate().params).toEqual([VACANCY_ID, 1, "year", "any_failed", "result_date", false, false]);
  });

  it("values sent without overridden: true are ignored (the client rule is copied)", async () => {
    await as("post", "/api/admin/vacancies").send({ ...CASHIER, reapply: { overridden: false, ...SIX_MONTHS } });
    expect(ruleUpdate().params).toEqual([VACANCY_ID, 1, "year", "any_failed", "result_date", false, false]);
  });

  it("an override is stored as sent, overridden = true", async () => {
    companyRule = SIX_MONTHS;
    const override = { overridden: true, waitValue: 3, waitUnit: "month", appliesTo: "not_hired_or_training_failed", countsFrom: "result_date", allowEarly: false };
    expect((await as("post", "/api/admin/vacancies").send({ ...CASHIER, reapply: override })).status).toBe(201);
    expect(ruleUpdate().params).toEqual([VACANCY_ID, 3, "month", "not_hired_or_training_failed", "result_date", false, true]);
  });

  it.each([
    ["a wait of 0", { waitValue: 0 }, "reapply.waitValue"],
    ["a wait over 120", { waitValue: 121 }, "reapply.waitValue"],
    ["an unknown unit", { waitUnit: "week" }, "reapply.waitUnit"],
    ["an unknown scope", { appliesTo: "everyone" }, "reapply.appliesTo"],
  ])("refuses an override with %s (400, nothing written)", async (_label, change, path) => {
    const reapply = { overridden: true, ...SIX_MONTHS, ...change };
    const res = await as("post", "/api/admin/vacancies").send({ ...CASHIER, reapply });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toContain(path);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("an unknown company → 422 at companyId before anything is written", async () => {
    companyExists = false;
    const res = await as("post", "/api/admin/vacancies").send(CASHIER);
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "companyId", message: "Select an existing company" }]);
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("a draft save re-copies the client's current rule, inside the transaction", async () => {
    companyRule = SIX_MONTHS;
    expect((await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send(CASHIER)).status).toBe(200);
    expect(ruleUpdate().params).toEqual([VACANCY_ID, 6, "month", "not_hired", "application_date", true, false]);
    expect(txSql().some((q) => q.sql.includes("left join public.company_reapply_rule r"))).toBe(true); // read under the lock
  });

  it("after publishing the rule is locked like the other requirements (422)", async () => {
    locked.status = "open";
    const res = await as("patch", `/api/admin/vacancies/${VACANCY_ID}`).send({ jobTitle: "Cashier", reapply: { overridden: true, ...SIX_MONTHS } });
    expect(res.status).toBe(422);
    expect(res.body.error.details).toEqual([{ path: "reapply", message: "Locked after publishing" }]);
    expect(ruleUpdate()).toBeUndefined();
  });

  it("GET returns the rule as one object; the past-posting copy carries it only when it was overridden", async () => {
    await as("get", `/api/admin/vacancies/${VACANCY_ID}`);
    const detail = poolQueries.find((q) => q.sql.includes('as "applicationCount"') && q.sql.includes("where v.job_vacancy_id = $1"));
    expect(detail.sql).toContain("json_build_object('waitValue', v.reapply_wait_value, 'waitUnit', v.reapply_wait_unit, 'appliesTo', v.reapply_applies_to, 'countsFrom', v.reapply_counts_from, 'allowEarly', v.reapply_allow_early, 'overridden', v.reapply_rule_overridden) as \"reapply\"");
    await as("get", `/api/admin/vacancies/${VACANCY_ID}/copy`);
    const copy = poolQueries.find((q) => q.sql.includes('as "jobRoleId", v.job_title as "jobTitle"'));
    expect(copy.sql).toContain("case when v.reapply_rule_overridden then json_build_object('waitValue', v.reapply_wait_value");
  });
});
