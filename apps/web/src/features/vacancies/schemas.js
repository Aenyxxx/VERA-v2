// Vacancy form (FR-VAC-01, BR-01..03). Mirrors apps/api/src/modules/vacancies/vacancies.schemas.js.
// Inputs hold strings; the transforms produce the API payload. Weights are kept per section code (A, B, C; S9b).
import { EDUCATION_LEVELS, GENDER_REQUIREMENT, MAX_VACANCY_SKILLS, SECTION_CODES } from "@vera/shared";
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

const postingFields = {
  jobTitle: text("job title", 150),
  jobDescription: text("job description", 5000),
  keyResponsibilities: text("key responsibilities", 5000),
  deploymentLocation: optionalText(200),
  employmentType: optionalText(100),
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
      .max(MAX_VACANCY_SKILLS, `At most ${MAX_VACANCY_SKILLS} skills`),
    experienceRequirement: optionalText(3000),
    // decision 47: deployment cities (names kept for the chips; the payload sends the codes); none = any location
    cities: z
      .array(z.object({ cityCode: z.string(), cityName: z.string(), provinceCode: z.string(), provinceName: z.string() }))
      .max(50, "At most 50 cities"),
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
export function toPayload({ weights, cities, ...values }) {
  const anySet = SECTION_CODES.some((code) => (weights[code] ?? "") !== "");
  return {
    ...values,
    cityCodes: (cities ?? []).map((c) => c.cityCode), // decision 47
    sectionWeights: anySet
      ? SECTION_CODES.map((code) => ({ sectionCode: code, weight: Number(weights[code] || 0) }))
      : [],
  };
}

const str = (value) => (value === null || value === undefined ? "" : String(value));

/** Defaults for a new vacancy; the cap follows slots × capMultiplier until HR edits it. */
export function newVacancyValues({ matchingThreshold, capMultiplier }) {
  return {
    companyId: "",
    jobRoleId: "",
    jobTitle: "",
    jobDescription: "",
    keyResponsibilities: "",
    deploymentLocation: "",
    employmentType: "",
    skillIds: [],
    experienceRequirement: "",
    cities: [],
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
    weights: { A: "", B: "", C: "" },
  };
}

/** API vacancy → form values. */
export function toFormValues(vacancy) {
  const keys = Object.keys(newVacancyValues({}));
  const values = Object.fromEntries(
    keys.filter((k) => !["weights", "skillIds", "cities"].includes(k)).map((k) => [k, str(vacancy[k])]),
  );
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
  };
}
