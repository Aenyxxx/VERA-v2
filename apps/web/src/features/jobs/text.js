/** Lines of a multi-line field ("one per line"), without bullets or blanks. */
export function linesOf(text) {
  return (text ?? "")
    .split("\n")
    .map((line) => line.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean);
}

/**
 * Decision 61 (p15): the job list's count line, e.g. "5 vacancies in Baliuag, Marilao". `placeNames` are only the
 * cities and municipalities the applicant chose (never the default province, never a company). None → "5 vacancies";
 * three or more → the first two and "and N more".
 */
export function vacancyCountLine(total, placeNames = []) {
  const count = `${total} ${total === 1 ? "vacancy" : "vacancies"}`;
  if (placeNames.length === 0) return count;
  const shown = placeNames.slice(0, 2).join(", ");
  const more = placeNames.length - 2;
  return more > 0 ? `${count} in ${shown} and ${more} more` : `${count} in ${shown}`;
}

/**
 * Item 79: a recommended card's line, e.g. "Matches 2 of 3 required skills": `required` = the job's bank skills. A count
 * only (no percentage, no score).
 */
export function skillMatchLine(matched, required) {
  return `Matches ${matched} of ${required} required ${required === 1 ? "skill" : "skills"}`;
}

/** Item 79: whether a required-skills line names one of the skills the applicant has (`skillsYouHave`, ignoring case). */
export function hasSkillLine(line, skillsYouHave = []) {
  const key = line.trim().toLowerCase();
  return skillsYouHave.some((name) => name.trim().toLowerCase() === key);
}
