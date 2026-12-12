// Decision 44 (MAT-01 input from the confirmed data): an unedited upload sends svc /match the SAME sections as before
// decision 44, byte for byte, so its scores are identical. Proven on the svc's text-PDF golden snapshot (the /extract
// output of two real PDFs) and the shared skill-phrase fixture that svc MAT-01 also passes (tests/test_skill_phrases.py).
import { readFileSync } from "node:fs";

import { matchSectionsFor, skillPhrases } from "@vera/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/svcClient.js", () => ({ matchResume: vi.fn(), extractResume: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { matchResume } = await import("../src/lib/svcClient.js");
const { prepareVersion, prepareEdit, sameSections } = await import("../src/domain/dataVersions.js");
const { jobsFromResume, reviewedJobs } = await import("../src/modules/employment/employment.service.js"); // decision 66

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const GOLDEN = json("../../svc/tests/fixtures/text_pdf_golden.json");
const PHRASES = json("../../svc/tests/fixtures/skill_phrases.json").cases;
const RESUMES = Object.entries(GOLDEN);

describe("MAT-01 input identity (decision 44)", () => {
  it("covers both golden resumes", () => {
    expect(RESUMES.map(([name]) => name)).toEqual(["one_column.pdf", "two_column.pdf"]);
  });

  it.each(RESUMES)("%s: an unedited upload's sections are byte-identical to the stored /extract sections", (_name, golden) => {
    for (const skills of [null, skillPhrases(golden.sections.skills)]) {
      const { sections, matchBasis } = matchSectionsFor({ resumeSections: golden.sections, skills });
      expect(JSON.stringify(sections)).toBe(JSON.stringify(golden.sections));
      expect(matchBasis).toEqual({ skills: "resume", experience: "resume" });
    }
  });

  it.each(RESUMES)("%s: a version prepared from the upload stores those same sections and calls no svc", async (_name, golden) => {
    pool.query.mockResolvedValue({ rows: [] }); // a first version: nothing before it
    const plan = await prepareVersion(null, { kind: "upload", resumeSections: golden.sections });
    expect(JSON.stringify(plan.matchSections)).toBe(JSON.stringify(golden.sections));
    expect(plan.skills).toEqual(skillPhrases(golden.sections.skills));
    expect(plan.recompute).toBeNull();
    expect(matchResume).not.toHaveBeenCalled();
  });

  it.each(RESUMES)("decision 66: %s: skills and jobs sent back from the review as read (jobs reordered, reasons added) → the same sections, byte for byte, no svc", async (_name, golden) => {
    matchResume.mockClear();
    pool.query.mockResolvedValue({ rows: [] }); // a first version (Setup confirm): nothing before it, an empty skills bank
    const shown = jobsFromResume(golden.workHistory); // the parse response's `jobs`
    expect(shown).toHaveLength(golden.workHistory.length);
    const sentBack = [...shown].reverse().map((job) => (job.endMonth ? { ...job, reasonForLeaving: "end_of_contract" } : job));
    const { reviewed, workHistoryEdited } = reviewedJobs({ workHistory: golden.workHistory, jobs: sentBack });
    expect(workHistoryEdited).toBe(false);

    const plan = await prepareVersion(null, {
      kind: "upload",
      resumeSections: golden.sections,
      skills: skillPhrases(golden.sections.skills),
      workHistoryEdited,
      jobs: reviewed,
      mapSkills: true,
    });
    expect(JSON.stringify(plan.matchSections)).toBe(JSON.stringify(golden.sections));
    expect(plan.matchBasis).toEqual({ skills: "resume", experience: "resume" });
    expect(matchResume).not.toHaveBeenCalled();

    // the counterpart: one job's duties changed at the review → only `experience` changes (one line per job)
    const edited = reviewedJobs({ workHistory: golden.workHistory, jobs: [{ ...shown[0], duties: "Opened the store" }, ...shown.slice(1)] });
    expect(edited.workHistoryEdited).toBe(true);
    const { sections } = matchSectionsFor({ resumeSections: golden.sections, workHistoryEdited: true, jobs: edited.reviewed });
    expect({ ...sections, experience: golden.sections.experience }).toEqual(golden.sections);
    expect(sections.experience.split("\n")[0]).toBe(`${shown[0].jobTitle}, ${shown[0].employer}: Opened the store`);
  });

  it.each(PHRASES)("skillPhrases agrees with svc MAT-01 _lines(split_commas=True): %j", ({ text, phrases }) => {
    expect(skillPhrases(text)).toEqual(phrases);
  });
});

describe("MAT-01 input after the applicant's corrections", () => {
  const [, golden] = RESUMES[0];

  it("a changed skill list replaces only the skills text (joined with ', '); every other section is untouched", () => {
    const { sections, matchBasis } = matchSectionsFor({ resumeSections: golden.sections, skills: ["Cash handling", "Inventory"] });
    expect(sections.skills).toBe("Cash handling, Inventory");
    expect({ ...sections, skills: golden.sections.skills }).toEqual(golden.sections);
    expect(matchBasis.skills).toBe("confirmed");
    // svc splits the joined text back into exactly the confirmed chips
    expect(skillPhrases(sections.skills)).toEqual(["Cash handling", "Inventory"]);
  });

  it("the same chips in another order count as a change (the order is the applicant's)", () => {
    const reordered = [...skillPhrases(golden.sections.skills)].reverse();
    expect(matchSectionsFor({ resumeSections: golden.sections, skills: reordered }).matchBasis.skills).toBe("confirmed");
  });

  it("no skills left: empty text, so svc falls back to the whole resume (decision 12)", () => {
    expect(matchSectionsFor({ resumeSections: golden.sections, skills: [] }).sections.skills).toBe("");
  });

  it("edited work history: one line per job 'Title, Employer: duties'", () => {
    const { sections, matchBasis } = matchSectionsFor({
      resumeSections: golden.sections,
      workHistoryEdited: true,
      jobs: [
        { jobTitle: "Barista", employer: "Kape Co.", duties: "- Made drinks\n- Cleaned the bar" },
        { jobTitle: "Cashier", employer: "Kabayan Mart", duties: null },
      ],
    });
    expect(sections.experience).toBe("Barista, Kape Co.: Made drinks; Cleaned the bar\nCashier, Kabayan Mart");
    expect(matchBasis.experience).toBe("jobs");
    expect(sections.skills).toBe(golden.sections.skills);
  });

  it("sections from jsonb (keys re-ordered by Postgres) still count as the same input", () => {
    const reversed = Object.fromEntries(Object.entries(golden.sections).reverse());
    expect(sameSections(reversed, golden.sections)).toBe(true);
    expect(sameSections({ ...golden.sections, skills: "x" }, golden.sections)).toBe(false);
  });
});

describe("an edit that does not touch skills or work history keeps the input (no recompute)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a v1 from the backfill (skills not reviewed) + a profile edit → the same sections, no svc call", async () => {
    const [, golden] = RESUMES[1];
    pool.query.mockImplementation(async (sql) => {
      if (sql.includes("join public.applicant_data_version v")) {
        return { rows: [{ dataVersionId: "v1", versionNumber: 1, snapshot: { skills: null, employment: [], matchBasis: { skills: "resume", experience: "resume" } }, matchSections: golden.sections }] };
      }
      if (sql.includes("from public.resume r")) return { rows: [{ resumeId: "r1", fileName: "two_column.pdf", sections: golden.sections, ocr: null }] };
      return { rows: [] };
    });
    const plan = await prepareEdit("a1");
    expect(JSON.stringify(plan.matchSections)).toBe(JSON.stringify(golden.sections));
    expect(plan.recompute).toBeNull();
    expect(matchResume).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- decision 50 Part B (MAT-06)
describe("MAT-06 identity: only an ALIAS hit changes the matching input (owner)", () => {
  const BANK_SKILL = 'select s.skill_id as "skillId", s.name from public.skill s where s.is_active';
  const BANK_ALIAS = 'select a.skill_id as "skillId", a.alias from public.skill_alias a';
  function bank({ skills = [], aliases = [] }) {
    pool.query.mockImplementation(async (sql) => {
      if (sql.includes(BANK_SKILL)) return { rows: skills };
      if (sql.includes(BANK_ALIAS)) return { rows: aliases };
      return { rows: [] }; // a first version: nothing before it
    });
  }
  beforeEach(() => vi.clearAllMocks());

  // each golden resume's chips, and bank names equal to them except for case / spacing / EXT-02 spelling
  const nameVariants = {
    "one_column.pdf": [["Cash handling", "CASH HANDLING"], ["POS system", "point of sale system"], ["MS Office", "ms   office"]],
    "two_column.pdf": [["Customer service", "customer SERVICE"], ["Stock counting", "Stock  Counting"], ["Cash handling", "cash handling"]],
  };

  it.each(RESUMES)("%s: empty bank, unrelated bank, exact names, and names differing only by case/spacing/EXT-02 → byte-identical, no svc call", async (name, golden) => {
    const chips = skillPhrases(golden.sections.skills);
    const banks = {
      empty: { skills: [], aliases: [] },
      unrelated: { skills: [{ skillId: "x1", name: "Forklift operation" }], aliases: [{ skillId: "x1", alias: "Forklift" }] },
      exactNames: { skills: chips.map((c, i) => ({ skillId: `e${i}`, name: c })), aliases: [] },
      nameVariants: { skills: nameVariants[name].map(([, variant], i) => ({ skillId: `n${i}`, name: variant })), aliases: [] },
    };
    for (const [label, b] of Object.entries(banks)) {
      bank(b);
      const plan = await prepareVersion(null, { kind: "upload", resumeSections: golden.sections, mapSkills: true });
      expect(JSON.stringify(plan.matchSections), label).toBe(JSON.stringify(golden.sections));
      expect(plan.skills, label).toEqual(chips);
      if (label === "exactNames" || label === "nameVariants") {
        expect(plan.skillMapping.mapped.map((m) => m.via), label).toEqual(chips.map(() => "name")); // recorded, labelled mapped
        expect(plan.skillMapping.unmapped, label).toEqual([]);
      }
    }
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("an ALIAS hit replaces that chip with the skill's name: only `skills` changes, every other section verbatim", async () => {
    const [, golden] = RESUMES[0];
    bank({ skills: [{ skillId: "s1", name: "Handling cash" }], aliases: [{ skillId: "s1", alias: "cash handling" }] });
    const plan = await prepareVersion(null, { kind: "upload", resumeSections: golden.sections, mapSkills: true });
    expect(plan.matchSections.skills).toBe("Handling cash, POS system, MS Office");
    expect({ ...plan.matchSections, skills: golden.sections.skills }).toEqual(golden.sections);
    expect(plan.matchBasis.skills).toBe("confirmed");
    expect(plan.skillMapping.mapped).toEqual([{ text: "Cash handling", skillId: "s1", name: "Handling cash", via: "alias" }]);
    expect(plan.skillMapping.unmapped.map((u) => u.term)).toEqual(["pos system", "ms office"]);
  });

  it("without mapSkills (profile / employment saves) the bank is not even read", async () => {
    const [, golden] = RESUMES[0];
    bank({ skills: [{ skillId: "s1", name: "Handling cash" }], aliases: [{ skillId: "s1", alias: "cash handling" }] });
    const plan = await prepareVersion(null, { kind: "upload", resumeSections: golden.sections });
    expect(JSON.stringify(plan.matchSections)).toBe(JSON.stringify(golden.sections));
    expect(pool.query.mock.calls.some(([sql]) => sql.includes("public.skill"))).toBe(false);
  });
});
