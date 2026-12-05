// Decision 54 (p10): the Competency Profile save. One PUT holds the whole page: the 3 fixed sections, each with its
// default weight and its active items in order (an item without competencyId is new; an active item left out is
// removed = deactivated). The rules the database cannot hold are checked here and in competencies.service.js.
import { ITEM_NAME_MAX, MAX_ITEMS_PER_SECTION, SECTION_CODES } from "@vera/shared";
import { z } from "zod";

const hundredths = (value) => Math.round(value * 100);

const itemSchema = z.object({
  competencyId: z.uuid("Unknown item. Reload the page.").optional(),
  name: z
    .string()
    .trim()
    .min(1, "Enter the item's name.")
    .max(ITEM_NAME_MAX, `Use at most ${ITEM_NAME_MAX} characters.`)
    .refine((name) => !name.startsWith("~"), "An item's name cannot start with ~."),
});

const sectionSchema = z.object({
  sectionCode: z.enum(SECTION_CODES),
  defaultWeight: z
    .number()
    .min(0, "Use 0 to 100.")
    .max(100, "Use 0 to 100.")
    .refine((w) => Math.abs(w * 100 - hundredths(w)) < 1e-9, "Use at most 2 decimals."),
  items: z
    .array(itemSchema)
    .min(1, "Each section keeps at least one item.")
    .max(MAX_ITEMS_PER_SECTION, `A section has at most ${MAX_ITEMS_PER_SECTION} items.`),
});

export const profileSchema = z
  .object({
    version: z.string().regex(/^[0-9a-f]{64}$/, "Reload the page."),
    sections: z.array(sectionSchema).length(SECTION_CODES.length, "Send the sections A, B and C."),
  })
  .superRefine((body, ctx) => {
    const codes = body.sections.map((s) => s.sectionCode);
    if (SECTION_CODES.some((code) => !codes.includes(code))) {
      ctx.addIssue({ code: "custom", path: ["sections"], message: "Send the sections A, B and C." });
      return;
    }
    const total = body.sections.reduce((sum, s) => sum + hundredths(s.defaultWeight), 0);
    if (total !== 10000) ctx.addIssue({ code: "custom", path: ["sections"], message: "Default weights must total 100%." });

    // Names unique ignoring case across the whole profile; an item listed once.
    const names = new Map();
    const ids = new Set();
    body.sections.forEach((section, s) =>
      section.items.forEach((item, i) => {
        const key = item.name.toLowerCase();
        if (names.has(key)) {
          ctx.addIssue({ code: "custom", path: ["sections", s, "items", i, "name"], message: "Each item needs its own name." });
        }
        names.set(key, true);
        if (item.competencyId) {
          if (ids.has(item.competencyId)) {
            ctx.addIssue({ code: "custom", path: ["sections", s, "items", i, "competencyId"], message: "An item is listed twice." });
          }
          ids.add(item.competencyId);
        }
      }),
    );
  });

export const logQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
});
