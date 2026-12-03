// MAT-06 — alias mapping of the applicant's skill chips to the skills bank (v2 decision 50 Part B; docs/ALGORITHM.md §4).
// Used by the API when a data version builds the skill list (confirm, resume replace, Review extracted details; never
// retroactively) and by the web to label chips. Pure: the caller loads the bank (active skills and their aliases).
import { standardizeText } from "./standardize.js";

/** MAT-01 keeps a phrase whole only when it has ≥ 3 characters and no "," or ";" (skillPhrases). */
const isOnePhrase = (text) => [...text].length >= 3 && !/[,;]/.test(text);

// VERA-ALGO[MAT-06] BEGIN Alias mapping of skill chips to the skills bank
// Rule: key(t) = lowercase(trim(collapse spaces(EXT-02(t)))); a chip whose key equals an active skill's alias key is matched as the skill's name (canonical text); a chip whose key equals a skill's own name key keeps its own text (no change to the matching input) and is recorded as that skill; any other chip stays as written and is recorded as an unmapped term   Ref: docs/ALGORITHM.md §4 MAT-06
/** The comparison key of a chip, a skill name or an alias. */
export function normalizeSkillTerm(text) {
  return standardizeText(text).trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * key → { skillId, name, via } for the active skills: every name first (a name wins a key that is also an alias, e.g.
 * after EXT-02 merges two spellings), then the aliases not already taken.
 * @param {{ skills: { skillId: string, name: string }[], aliases: { skillId: string, alias: string }[] }} bank
 */
export function buildSkillIndex({ skills = [], aliases = [] }) {
  const index = new Map();
  const names = new Map(skills.map((s) => [s.skillId, s.name]));
  for (const s of [...skills].sort((a, b) => a.name.localeCompare(b.name))) {
    const key = normalizeSkillTerm(s.name);
    if (key && !index.has(key)) index.set(key, { skillId: s.skillId, name: s.name, via: "name" });
  }
  for (const a of aliases) {
    const key = normalizeSkillTerm(a.alias);
    if (key && names.has(a.skillId) && !index.has(key)) index.set(key, { skillId: a.skillId, name: names.get(a.skillId), via: "alias" });
  }
  return index;
}

/**
 * Maps chips to the bank.
 * - alias hit → the chip becomes the skill's name in `skills` (unless MAT-01 would split that name);
 * - name hit → the chip keeps its own text (owner: no change to the matching input), recorded as the skill;
 * - no hit → kept as written, listed as an unmapped term (normalized key + the text as typed; ≤ 100 characters).
 * `skills` drops duplicates ignoring case and keeps the order.
 * @returns {{ skills: string[], mapped: { text: string, skillId: string, name: string, via: "name" | "alias" }[],
 *             unmapped: { term: string, display: string }[] }}
 */
export function mapSkills(chips, index) {
  const skills = [];
  const mapped = [];
  const unmapped = [];
  for (const chip of chips) {
    const hit = index.get(normalizeSkillTerm(chip));
    const text = hit?.via === "alias" && isOnePhrase(hit.name) ? hit.name : chip;
    if (!skills.some((s) => s.toLowerCase() === text.toLowerCase())) skills.push(text);
    if (hit) mapped.push({ text: chip, skillId: hit.skillId, name: hit.name, via: hit.via });
    else {
      const term = normalizeSkillTerm(chip);
      if (term && term.length <= 100 && !unmapped.some((u) => u.term === term)) unmapped.push({ term, display: chip.trim() });
    }
  }
  return { skills, mapped, unmapped };
}
// VERA-ALGO[MAT-06] END
