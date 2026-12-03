// Matching input from the applicant's confirmed data (v2 decision 44; docs/ALGORITHM.md §4 MAT-01).
// svc /match receives `sections` (the stored split_sections output). Decision 44 keeps that text byte for byte while the
// applicant has not changed what matching reads, so an unedited upload scores exactly as before; a corrected skills
// list or edited work history replaces only that section. Used by the API (versions, recompute) and the web (chips).

const MONTH = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?`;
const POINT = String.raw`(?:${MONTH}\s+\d{4}|\d{1,2}\s*/\s*\d{4}|\d{4})`;
const PRESENT = "present|current|now|to date|ongoing";
// svc app/matchers/rules.py DATE_RANGE_RE, as a whole-line match (a bare date line is not a skill)
const BARE_DATE_RANGE = new RegExp(String.raw`^${POINT}\s*(?:–|—|-|to|until)\s*(?:${POINT}|${PRESENT})$`, "i");

const sameList = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);
const oneLine = (text) =>
  String(text ?? "")
    .split("\n")
    .map((line) => line.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean)
    .join("; ");

// VERA-ALGO[MAT-01] BEGIN Matching input from the confirmed data (decision 44)
// Rule: sections = the resume's stored sections, verbatim; skills = the same text while the confirmed list equals its MAT-01 phrases, else the confirmed phrases joined by ", "; experience = the same text unless the applicant edited the work history, then one line per job "Title, Employer: duties"   Ref: docs/ALGORITHM.md §4 MAT-01
/**
 * The skill phrases of a Skills section: the same rule as svc MAT-01 `_lines(text, split_commas=True)` — bullets
 * removed, blank and bare date-range lines skipped, split at "," and ";", trimmed of spaces and dots, at least 3
 * characters, duplicates (ignoring case) dropped. These are the chips the applicant reviews.
 * @param {string | null | undefined} text
 * @returns {string[]}
 */
export function skillPhrases(text) {
  const out = [];
  const seen = new Set();
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.replace(/^\s*[-•*]\s*/, "").trim();
    if (!line || BARE_DATE_RANGE.test(line)) continue;
    for (const part of line.split(/[,;]/)) {
      const phrase = part.replace(/^[ .]+|[ .]+$/g, "");
      const key = phrase.trim().toLowerCase();
      if ([...phrase].length < 3 || !key || seen.has(key)) continue;
      seen.add(key);
      out.push(phrase.trim());
    }
  }
  return out;
}

/**
 * The sections svc /match receives for a data version.
 * @param {{ resumeSections: Record<string, string>, skills?: string[] | null, workHistoryEdited?: boolean,
 *           jobs?: { jobTitle: string, employer: string, duties?: string | null }[] }} input
 *   skills: the confirmed list (null = not reviewed: the resume's own text); jobs: the employment history.
 * @returns {{ sections: Record<string, string>, matchBasis: { skills: "resume" | "confirmed", experience: "resume" | "jobs" } }}
 */
export function matchSectionsFor({ resumeSections, skills = null, workHistoryEdited = false, jobs = [] }) {
  const sections = { ...(resumeSections ?? {}) };
  const matchBasis = { skills: "resume", experience: "resume" };

  if (skills && !sameList(skills, skillPhrases(sections.skills))) {
    sections.skills = skills.join(", ");
    matchBasis.skills = "confirmed";
  }
  if (workHistoryEdited) {
    sections.experience = jobs
      .map((job) => {
        const head = [job.jobTitle, job.employer].map((s) => String(s ?? "").trim()).filter(Boolean).join(", ");
        const duties = oneLine(job.duties);
        return duties ? `${head}: ${duties}` : head;
      })
      .filter(Boolean)
      .join("\n");
    matchBasis.experience = "jobs";
  }
  return { sections, matchBasis };
}
// VERA-ALGO[MAT-01] END
