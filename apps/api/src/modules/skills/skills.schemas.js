// Decision 50 Part A: skills bank (HR and admin, A14). Names and aliases are trimmed with inner spaces collapsed;
// uniqueness ignores case (unique indexes on lower(...), plus the cross-table rules in skills.service.js).
import { z } from "zod";

export const SKILLS_PAGE_MAX = 50;
export const MAX_ALIASES = 20;
export const OPTIONS_SEARCH_LIMIT = 50;
export const OPTIONS_BROWSE_LIMIT = 500; // the picker's grouped list of every active skill

/** "  Cash   handling " → "Cash handling" */
export const cleanName = (text) => String(text ?? "").trim().replace(/\s+/g, " ");

const name = (label, max) =>
  z
    .string(`Enter the ${label}`)
    .transform(cleanName)
    .pipe(z.string().min(1, `Enter the ${label}`).max(max, `At most ${max} characters`));

export const skillName = name("skill name", 100);
export const categoryName = name("category name", 60);
const aliasName = name("wording", 100);

export const skillBodySchema = z
  .object({
    name: skillName,
    categoryId: z.uuid("Choose a category").optional(),
    newCategory: categoryName.optional(),
    aliases: z.array(aliasName).max(MAX_ALIASES, `At most ${MAX_ALIASES} wordings`).default([]),
  })
  .superRefine((body, ctx) => {
    if (!body.categoryId === !body.newCategory) {
      ctx.addIssue({ code: "custom", path: ["categoryId"], message: "Choose a category" });
    }
  })
  // the same wording twice (ignoring case) is kept once
  .transform((body) => ({
    ...body,
    aliases: body.aliases.filter((alias, i, all) => all.findIndex((a) => a.toLowerCase() === alias.toLowerCase()) === i),
  }));

export const skillStatusSchema = z.strictObject({ isActive: z.boolean("Choose active or inactive") });
export const categoryBodySchema = z.object({ name: categoryName });
export const skillParams = z.object({ id: z.uuid("Skill not found") });

export const listSkillsQuery = z.object({
  search: z.string().trim().max(100).optional().default(""),
  categoryId: z.uuid().optional(),
  jobRoleId: z.uuid().optional(), // decision 50 Part B: skills the job role uses (51)
  status: z.enum(["active", "inactive", "all"]).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .default(20)
    .transform((n) => Math.min(n, SKILLS_PAGE_MAX)),
});

// The vacancy picker: no search = every active skill (browse, grouped by category on the page); search = matches.
export const skillOptionsQuery = z.object({ search: z.string().trim().max(100).optional().default("") });

export const importBodySchema = z.object({
  csv: z.string("Choose a CSV file").min(1, "The file is empty").max(200_000, "The file is larger than 200 KB"),
});

// ---------------------------------------------------------------- decision 50 Part B

export const TERM_STATUSES = ["new", "ignored", "mapped"];
// Decision 74: "Show all (N)" in the skill panel asks for up to 200 (it replaced View all → Applicant Management).
export const skillApplicantsQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(5) });

export const termsQuery = z.object({
  status: z.enum(TERM_STATUSES).default("new"),
  search: z.string().trim().max(100).optional().default(""),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .default(20)
    .transform((n) => Math.min(n, SKILLS_PAGE_MAX)),
});

// the normalized term (the row's key) travels in the body, never in the URL
const termKey = z.string("Choose a term").trim().min(1, "Choose a term").max(100);
export const termBodySchema = z.strictObject({ term: termKey });
export const termMapSchema = z.strictObject({ term: termKey, skillId: z.uuid("Choose a skill") });
export const termAddSchema = z
  .strictObject({
    term: termKey,
    name: skillName.optional(), // defaults to the term as it was written
    categoryId: z.uuid("Choose a category").optional(),
    newCategory: categoryName.optional(),
  })
  .superRefine((body, ctx) => {
    if (!body.categoryId === !body.newCategory) {
      ctx.addIssue({ code: "custom", path: ["categoryId"], message: "Choose a category" });
    }
  });
