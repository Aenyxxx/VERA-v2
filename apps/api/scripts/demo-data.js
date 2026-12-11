// Demo data for `pnpm --filter api seed:demo` (ROADMAP §5 demo script, docs/test-cases.md standard data).
// Kept apart from seed-demo.js so the tests can check the values and the insert-only logic without a database.
import { CLIENT_APPROVAL_STATUS, deploymentLocationLine, publishBlockReason, VACANCY_STATUS } from "@vera/shared";

import { assertTransition } from "../src/domain/vacancyStatus.js";
import { insertCompany } from "../src/modules/companies/companies.repository.js";
import { companySchema } from "../src/modules/companies/companies.schemas.js";
import { findCity, findProvince } from "../src/modules/geo/geo.data.js";
import { findJobRoleByName, insertJobRole } from "../src/modules/job-roles/job-roles.repository.js";
import { findCategoryByName, insertCategory, insertSkill, lockSkillsBank } from "../src/modules/skills/skills.repository.js";
import {
  insertVacancy,
  replaceSectionWeights,
  replaceVacancyCities,
  replaceVacancySkills,
  setVacancyStatus,
} from "../src/modules/vacancies/vacancies.repository.js";
import { vacancySchema } from "../src/modules/vacancies/vacancies.schemas.js";

// Fictional client companies; contact details use the reserved .example domain.
export const DEMO_COMPANIES = [
  {
    companyName: "Kabayan Mart",
    industry: "Retail (grocery and supermarket)",
    description: "Neighborhood grocery and supermarket chain in Bulacan.",
    website: null,
    contactPersonName: "Kabayan Mart HR Officer",
    contactPersonPosition: "HR Officer",
    contactEmail: "hr@kabayanmart.example",
    contactNumber: null,
  },
  {
    companyName: "ClayGo",
    industry: "Food service (quick-service restaurant)",
    description: "Quick-service restaurant and convenience store in Bulacan.",
    website: null,
    contactPersonName: "ClayGo HR Officer",
    contactPersonPosition: "HR Officer",
    contactEmail: "hr@claygo.example",
    contactNumber: null,
  },
];

/**
 * Vacancy fields as the vacancy form sends them (validated with the same vacancySchema), plus the
 * company they belong to (`companyName`, one of DEMO_COMPANIES) instead of a companyId, and the job role by name
 * (`jobRole`, decision 51) instead of a jobRoleId. Decision 63: real PSGC deployment cities (`cityCodes`, from
 * apps/api/data/psgc/cities.json), so the applicant filters count them. Decision 67: no deploymentLocation (the seed
 * writes it from the cities, like the API) and employmentType is one of EMPLOYMENT_TYPES.
 */
export const DEMO_VACANCIES = [
  {
    companyName: "Kabayan Mart",
    jobRole: "Cashier",
    jobTitle: "Cashier",
    jobDescription: "Handles payments at the counter and serves customers in a busy supermarket.",
    keyResponsibilities:
      "Process cash and cashless payments\nIssue receipts and give correct change\nCount and balance the cash drawer at the end of each shift\nAssist customers at the counter",
    requiredSkills:
      "Handling cash and giving correct change\nOperating a cash register or POS\nServing and assisting customers\nCounting and balancing the cash drawer",
    experienceRequirement:
      "Experience as a cashier or sales staff in a retail store, grocery or supermarket, handling payments and serving customers",
    minAge: 18,
    maxAge: 35,
    genderRequirement: "any",
    minEducationLevel: "senior_high",
    minHeightCm: 150,
    cityCodes: ["0301403000"], // City of Baliwag, Bulacan
    employmentType: "Full-time",
    slotsNeeded: 2, // shortlist 4 per group
    applicationCap: 16, // BR-02: ≥ slots × 4 = 8; default slots × 8
    endorsementCount: 3, // BR-03: ≥ slots
    matchingThreshold: 40,
    passingScore: 75,
    sectionWeights: [
      { sectionCode: "A", weight: 30 },
      { sectionCode: "B", weight: 30 },
      { sectionCode: "C", weight: 40 },
    ],
  },
  {
    companyName: "ClayGo",
    jobRole: "Store Crew",
    jobTitle: "Store Crew",
    jobDescription: "Keeps the store stocked, clean and organized, and helps customers during busy hours.",
    keyResponsibilities:
      "Stock and arrange items on shelves\nKeep the store and dining area clean\nAssist customers in finding items\nHelp with food preparation when needed",
    requiredSkills:
      "Stocking and arranging items on shelves\nKeeping the store clean and organized\nAssisting customers in finding items\nWorking under pressure during busy hours",
    experienceRequirement:
      "Experience as store crew, stock clerk or helper in a retail store, grocery or fast-food restaurant",
    minAge: 18,
    maxAge: 35,
    genderRequirement: "any",
    minEducationLevel: "senior_high",
    minHeightCm: 150,
    cityCodes: ["0301404000"], // Bocaue, Bulacan
    employmentType: "Full-time",
    slotsNeeded: 1, // shortlist 2 per group
    applicationCap: 8, // BR-02: ≥ slots × 4 = 4; default slots × 8
    endorsementCount: 1, // BR-03: ≥ slots
    matchingThreshold: 40,
    passingScore: 75,
    sectionWeights: [
      { sectionCode: "A", weight: 20 },
      { sectionCode: "B", weight: 80 },
      { sectionCode: "C", weight: 0 },
    ],
  },
];

/**
 * Decision 63: the demo cities with their PSGC names, as the vacancy form saves them (vacancies.service.js
 * resolveCities, not imported here: that module loads notify.js). An unknown code stops the seed.
 */
function demoCities(cityCodes) {
  return cityCodes.map((code) => {
    const city = findCity(code);
    const province = city && findProvince(city.provinceCode);
    if (!province) throw new Error(`seed:demo: unknown PSGC city code ${code}`);
    return { cityCode: city.code, cityName: city.name, provinceCode: province.code, provinceName: province.name };
  });
}

/** Existing company id (same name, case-insensitive) or a new company. Never updates an existing company. */
/** @returns {Promise<{ companyId: string, requiresClientApproval: boolean }>} (decision 59: a new company is false) */
async function ensureCompany(client, demo, hrUserId, log) {
  const company = companySchema.parse(demo);
  const { rows } = await client.query(
    `select company_id as "companyId", requires_client_approval as "requiresClientApproval"
       from public.company where lower(company_name) = lower($1)`,
    [company.companyName],
  );
  if (rows[0]) {
    log.push(`company ${company.companyName}: exists, left unchanged`);
    return rows[0];
  }
  const companyId = await insertCompany(company, hrUserId, client);
  log.push(`company ${company.companyName}: created`);
  return { companyId, requiresClientApproval: false };
}

export const DEMO_SKILL_CATEGORY = "Retail";
const skillLines = (text) => text.split("\n").map((line) => line.trim()).filter(Boolean);

/**
 * Decision 50 Part A: the skills bank entries of the demo vacancies (one skill per line of their required skills, in
 * the category "Retail"). Insert-only: an existing category or skill (same name, ignoring case) is reused, never
 * changed. Returns lower-case name → skill_id.
 */
async function ensureDemoSkills(client, hrUserId, log) {
  await lockSkillsBank(client);
  let category = await findCategoryByName(client, DEMO_SKILL_CATEGORY);
  if (category) log.push(`skill category ${DEMO_SKILL_CATEGORY}: exists, left unchanged`);
  else {
    category = await insertCategory(client, DEMO_SKILL_CATEGORY);
    log.push(`skill category ${DEMO_SKILL_CATEGORY}: created`);
  }

  const ids = new Map();
  let created = 0;
  for (const name of DEMO_VACANCIES.flatMap((v) => skillLines(v.requiredSkills))) {
    if (ids.has(name.toLowerCase())) continue;
    const { rows } = await client.query(`select skill_id as "skillId" from public.skill where lower(name) = lower($1)`, [name]);
    if (rows[0]) ids.set(name.toLowerCase(), rows[0].skillId);
    else {
      ids.set(name.toLowerCase(), await insertSkill(client, { name, categoryId: category.categoryId, createdBy: hrUserId }));
      created += 1;
    }
  }
  log.push(`skills: ${created} created, ${ids.size - created} existing`);
  return ids;
}

/**
 * Decision 51: the demo vacancies' job roles ("Cashier", "Store Crew"). Insert-only: an existing role (same name,
 * ignoring case) is reused, never changed. Returns lower-case name → job_role_id.
 */
async function ensureDemoJobRoles(client, hrUserId, log) {
  const ids = new Map();
  for (const name of DEMO_VACANCIES.map((v) => v.jobRole)) {
    if (ids.has(name.toLowerCase())) continue;
    const existing = await findJobRoleByName(client, name);
    if (existing) {
      ids.set(name.toLowerCase(), existing.jobRoleId);
      log.push(`job role ${name}: exists, left unchanged`);
    } else {
      ids.set(name.toLowerCase(), await insertJobRole(client, { name, createdBy: hrUserId }));
      log.push(`job role ${name}: created`);
    }
  }
  return ids;
}

/**
 * Inserts the demo companies and vacancies when they are missing. Never updates an existing row:
 * an existing company (same name) is reused, and an existing vacancy (same title at that company) is left as is.
 * New vacancies are published (open) by the HR user, like HR would in the app. Decision 59: never for a company that
 * requires client approval (its vacancy is skipped: not created, not published). Decision 50 Part A: the demo skills are
 * added to the skills bank (insert-only) and each NEW vacancy is linked to its skills, in order. Decision 51: the job
 * roles are added the same way (insert-only) and each NEW vacancy gets its role. Decision 63: each NEW vacancy gets its
 * deployment cities (an existing one keeps none: cities are locked after publishing). Decision 67: and the deployment
 * location line written from them (deploymentLocationLine, as the API does).
 * @param {import("pg").PoolClient} client inside withTransaction(hrUserId)
 * @param {string} hrUserId user_account_id of the seeded HR account (created_by)
 * @returns {Promise<string[]>} one log line per row
 */
export async function seedDemo(client, hrUserId) {
  const log = [];

  const companies = {};
  for (const demo of DEMO_COMPANIES) {
    companies[demo.companyName] = await ensureCompany(client, demo, hrUserId, log);
  }
  const skillIds = await ensureDemoSkills(client, hrUserId, log);
  const jobRoleIds = await ensureDemoJobRoles(client, hrUserId, log);

  for (const { companyName, jobRole, requiredSkills, ...demo } of DEMO_VACANCIES) {
    const { companyId, requiresClientApproval } = companies[companyName];
    const label = `vacancy ${demo.jobTitle} (${companyName})`;
    // Decision 59: the demo never creates or publishes a vacancy for a company that requires client approval (the
    // client approves it in the app; HR then publishes it).
    if (requiresClientApproval) {
      log.push(`${label}: skipped: client approval required`);
      continue;
    }
    const { rows: existing } = await client.query(
      `select 1 from public.job_vacancy where company_id = $1 and lower(job_title) = lower($2)`,
      [companyId, demo.jobTitle],
    );
    if (existing.length > 0) {
      log.push(`${label}: exists, left unchanged`);
      continue;
    }

    // Decision 50 Part A: the vacancy's skills come from the bank; required_skills is the same text as before.
    const lines = skillLines(requiredSkills);
    const fields = vacancySchema.parse({
      ...demo,
      companyId,
      jobRoleId: jobRoleIds.get(jobRole.toLowerCase()),
      skillIds: lines.map((name) => skillIds.get(name.toLowerCase())),
    });
    const cities = demoCities(fields.cityCodes);
    const deploymentLocation = deploymentLocationLine(cities); // decision 67: as the API writes it
    const vacancyId = await insertVacancy(client, { ...fields, requiredSkills: lines.join("\n"), deploymentLocation }, hrUserId);
    await replaceSectionWeights(client, vacancyId, fields.sectionWeights);
    await replaceVacancySkills(client, vacancyId, fields.skillIds);
    await replaceVacancyCities(client, vacancyId, cities);
    // Decision 59: the same publish guard as the app (a new vacancy is not_sent).
    if (publishBlockReason({ requiresClientApproval, clientApprovalStatus: CLIENT_APPROVAL_STATUS.NOT_SENT })) {
      throw new Error(`${label}: client approval required`);
    }
    await setVacancyStatus(client, vacancyId, assertTransition(VACANCY_STATUS.DRAFT, "publish"), { posted: true });
    log.push(`${label}: created and published`);
  }

  return log;
}
