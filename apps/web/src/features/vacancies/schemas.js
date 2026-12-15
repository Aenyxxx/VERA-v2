// Vacancy form (FR-VAC-01, BR-01..03). Mirrors apps/api/src/modules/vacancies/vacancies.schemas.js.
// Inputs hold strings; the transforms produce the API payload. Weights are kept per section code (A, B, C; S9b).
import { EDUCATION_LEVELS, EMPLOYMENT_TYPES, GENDER_REQUIREMENT, MAX_VACANCY_SKILLS, REAPPLY_WAIT_MAX, SECTION_CODES } from "@vera/shared";
import { z } from "zod";

const text = (label, max) => z.string().trim().min(1, `Enter the ${label}`).max(max);
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null);
const number = (message) =>
  z
    .string()
    .trim()
    .min(1, message)
    .refine((value) => !Number.isNaN(Number(value)), message)
    .transform(Number);
const optionalNumber = z
  .string()
  .trim()
  .refine((value) => value === "" || !Number.isNaN(Number(value)), "Enter a number")
  .transform((value) => (value === "" ? null : Number(value)));

/** Weights in percent, added in cents so 33.33 + 33.33 + 33.34 = 100 exactly. */
export function weightTotal(weights) {
  return (
    Object.values(weights ?? {}).reduce((sum, value) => {
      const n = Number(value);
      return sum + (value !== "" && !Number.isNaN(n) ? Math.round(n * 100) : 0);
    }, 0) / 100
  );
}

// Decision 67: no Deployment location field (the API writes it from the cities); the employment type is required and
// one of EMPLOYMENT_TYPES ("" = the "Select an employment type" placeholder).
const postingFields = {
  jobTitle: text("job title", 150),
  jobDescription: text("job description", 5000),
  keyResponsibilities: text("key responsibilities", 5000),
  employmentType: z.string().refine((value) => EMPLOYMENT_TYPES.includes(value), "Choose an employment type"),
};

export const vacancyFormSchema = z
  .object({
    companyId: z.string().min(1, "Select a company"),
    jobRoleId: z.string().min(1, "Choose a job role"), // decision 51
    ...postingFields,
    // decision 50 Part A: picked from the skills bank (the API writes required_skills from the names)
    skillIds: z
      .array(z.string())
      .min(1, "Choose at least one skill")
      .max(MAX_VACANCY_SKILLS, `At most ${MAX_VACANCY_SKILLS} skills`)
      .refine((ids) => new Set(ids).size === ids.length, "Each skill can be chosen once"), // item 77, as the API
    experienceRequirement: optionalText(3000),
    // decision 47: deployment cities (names kept for the chips; the payload sends the codes); none = any location
    cities: z
      .array(z.object({ cityCode: z.string(), cityName: z.string(), provinceCode: z.string(), provinceName: z.string() }))
      .max(50, "At most 50 cities"),
    // decision 52: { overridden: false } = the client's rule; { overridden: true, ...rule } = this vacancy's own rule
    reapply: z
      .object({ overridden: z.boolean() })
      .loose()
      .superRefine((r, ctx) => {
        if (r.overridden && !(Number.isInteger(r.waitValue) && r.waitValue >= 1 && r.waitValue <= REAPPLY_WAIT_MAX)) {
          ctx.addIssue({ code: "custom", path: ["waitValue"], message: `Use a whole number from 1 to ${REAPPLY_WAIT_MAX}` });
        }
      }),
    minAge: optionalNumber,
    maxAge: optionalNumber,
    genderRequirement: z.enum(Object.values(GENDER_REQUIREMENT)),
    minEducationLevel: z
      .string()
      .refine((value) => value === "" || EDUCATION_LEVELS.includes(value))
      .transform((value) => value || null),
    minHeightCm: optionalNumber,
    slotsNeeded: number("Enter the number of slots"),
    applicationCap: number("Enter the application cap"),
    endorsementCount: number("Enter the endorsement count"),
    matchingThreshold: number("Enter the matching threshold"),
    passingScore: number("Enter the passing score"),
    weights: z.record(z.string(), z.string()),
  })
  .superRefine((v, ctx) => {
    const issue = (path, message) => ctx.addIssue({ code: "custom", path: [path], message });
    if (!Number.isInteger(v.slotsNeeded) || v.slotsNeeded < 1) issue("slotsNeeded", "At least 1 slot");
    if (v.minAge !== null && v.minAge < 15) issue("minAge", "Minimum age is 15");
    if (v.minAge !== null && v.maxAge !== null && v.maxAge < v.minAge) issue("maxAge", "Maximum age must be at least the minimum age");
    if (v.minHeightCm !== null && (v.minHeightCm < 100 || v.minHeightCm > 250)) issue("minHeightCm", "Height must be 100–250 cm");
    if (v.applicationCap < v.slotsNeeded * 4) issue("applicationCap", `Application cap must be at least ${v.slotsNeeded * 4} (slots × 4)`);
    if (v.endorsementCount < v.slotsNeeded) issue("endorsementCount", `Endorsement count must be at least ${v.slotsNeeded} (the number of slots)`);
    if (v.matchingThreshold < 0 || v.matchingThreshold > 100) issue("matchingThreshold", "Use 0–100");
    if (v.passingScore < 0 || v.passingScore > 100) issue("passingScore", "Use 0–100");
    for (const [id, value] of Object.entries(v.weights)) {
      const n = Number(value);
      if (value !== "" && (Number.isNaN(n) || n < 0 || n > 100)) issue(`weights.${id}`, "Use 0 to 100");
    }
    const total = weightTotal(v.weights);
    if (total !== 0 && total !== 100) issue("weights", `Weights must total 100%; now ${total}%`);
  });

/** After publishing only posting text and a higher cap (PRD FR-VAC-03). */
export const publishedFormSchema = (currentCap) =>
  z
    .object({ ...postingFields, applicationCap: number("Enter the application cap") })
    .refine((v) => v.applicationCap >= currentCap, {
      path: ["applicationCap"],
      message: `The cap can only be raised (now ${currentCap})`,
    });

/** Form values (strings) → API payload. All 3 sections are sent once any weight is set (empty = 0%). */
/** Decision 52: the five rule fields (a template stores no "overridden" flag). */
const ruleOnly = ({ waitValue, waitUnit, appliesTo, countsFrom, allowEarly }) => ({ waitValue, waitUnit, appliesTo, countsFrom, allowEarly });

/** Decision 52: the reapply rule as the API takes it ({ overridden: false } or the full override). */
export function reapplyPayload(reapply) {
  if (!reapply?.overridden) return { overridden: false };
  return { overridden: true, ...ruleOnly(reapply) };
}

export function toPayload({ weights, cities, reapply, ...values }) {
  const anySet = SECTION_CODES.some((code) => (weights[code] ?? "") !== "");
  return {
    ...values,
    reapply: reapplyPayload(reapply), // decision 52
    cityCodes: (cities ?? []).map((c) => c.cityCode), // decision 47
    sectionWeights: anySet
      ? SECTION_CODES.map((code) => ({ sectionCode: code, weight: Number(weights[code] || 0) }))
      : [],
  };
}

const str = (value) => (value === null || value === undefined ? "" : String(value));

/**
 * Defaults for a new vacancy; the cap follows slots × capMultiplier until HR edits it. Decision 54 (Q32): the weights
 * start at the Competency Profile's default section weights (GET /admin/vacancies/defaults → sectionWeights); a
 * template's or past posting's weights replace them (startValues). The vacancy then keeps its own weights.
 */
export function newVacancyValues({ matchingThreshold, capMultiplier, sectionWeights }) {
  return {
    companyId: "",
    jobRoleId: "",
    jobTitle: "",
    jobDescription: "",
    keyResponsibilities: "",
    employmentType: "",
    skillIds: [],
    experienceRequirement: "",
    cities: [],
    reapply: { overridden: false },
    minAge: "",
    maxAge: "",
    genderRequirement: GENDER_REQUIREMENT.ANY,
    minEducationLevel: "",
    minHeightCm: "",
    slotsNeeded: "1",
    applicationCap: str(capMultiplier),
    endorsementCount: "1",
    matchingThreshold: str(matchingThreshold),
    passingScore: "",
    weights: sectionWeights?.length ? weightValues(sectionWeights) : { A: "", B: "", C: "" },
  };
}

/** API vacancy → form values. */
export function toFormValues(vacancy) {
  const keys = Object.keys(newVacancyValues({}));
  const values = Object.fromEntries(
    keys.filter((k) => !["weights", "skillIds", "cities", "reapply"].includes(k)).map((k) => [k, str(vacancy[k])]),
  );
  values.reapply = vacancy.reapply?.overridden ? { ...vacancy.reapply } : { overridden: false }; // decision 52
  // decision 67: a type saved before the list (or none) starts empty, so HR must choose one on the next save
  if (!EMPLOYMENT_TYPES.includes(values.employmentType)) values.employmentType = "";
  values.skillIds = (vacancy.skills ?? []).map((s) => s.skillId); // decision 50: [] for a vacancy made before the bank
  values.cities = vacancy.cities ?? []; // decision 47: [] = any location
  values.weights = Object.fromEntries(SECTION_CODES.map((code) => [code, str(vacancy.sectionWeights.find((w) => w.sectionCode === code)?.weight)]));
  return values;
}

export const POSTING_FIELDS = Object.keys(postingFields);

const weightValues = (sectionWeights) =>
  Object.fromEntries(SECTION_CODES.map((code) => [code, str(sectionWeights.find((w) => w.sectionCode === code)?.weight)]));

/**
 * Decision 51 (p14): a new vacancy's form values from what New vacancy chose: a template or a past posting
 * ({ jobRoleId, jobTitle, jobDescription, keyResponsibilities, experienceRequirement, minEducationLevel,
 * sectionWeights, skills }), or nothing (Start blank). The company and slots are never filled: HR sets them.
 * Decision 54 (Q32): the weights come from the template / past posting when it has them, else the profile's defaults.
 */
export function startValues(defaults, start) {
  const values = newVacancyValues(defaults);
  if (!start) return values;
  return {
    ...values,
    jobRoleId: str(start.jobRoleId),
    jobTitle: str(start.jobTitle),
    jobDescription: str(start.jobDescription),
    keyResponsibilities: str(start.keyResponsibilities),
    experienceRequirement: str(start.experienceRequirement),
    minEducationLevel: str(start.minEducationLevel),
    skillIds: (start.skills ?? []).map((s) => s.skillId),
    cities: start.cities ?? [], // decision 47: a past posting's cities (a template has none)
    // decision 52: a template's rule or an overridden past posting's rule becomes this vacancy's override
    reapply: start.reapply ? { overridden: true, ...start.reapply } : { overridden: false },
    weights: start.sectionWeights?.length ? weightValues(start.sectionWeights) : values.weights,
  };
}

/**
 * Decision 51: "Save my changes as a new template": the form's role, posting text, experience, education, weights
 * and skills. Never the company, slots or any screening setting.
 */
export function toTemplateBody(values, name) {
  const { sectionWeights } = toPayload({ weights: values.weights });
  const text = (value) => value.trim() || null;
  return {
    jobRoleId: values.jobRoleId,
    name: name.trim(),
    jobDescription: text(values.jobDescription),
    keyResponsibilities: text(values.keyResponsibilities),
    experienceRequirement: text(values.experienceRequirement),
    minEducationLevel: values.minEducationLevel || null,
    sectionWeights,
    skillIds: values.skillIds,
    reapply: values.reapply?.overridden ? ruleOnly(values.reapply) : null, // decision 52: the override, else none
  };
}
