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
