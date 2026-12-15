// Decision 61 (p15): the job list's count line. Only the cities the applicant chose are named; none → the plain count;
// three or more → the first two and "and N more".
import { describe, expect, it } from "vitest";

import { hasSkillLine, skillMatchLine, vacancyCountLine } from "./text";

const PLACES = ["Baliuag", "Marilao", "Malolos", "Pulilan"];

describe("vacancyCountLine", () => {
  it.each([
    // total, number of chosen places, line
    [0, 0, "0 vacancies"],
    [1, 0, "1 vacancy"],
    [5, 0, "5 vacancies"],
    [0, 1, "0 vacancies in Baliuag"],
    [1, 1, "1 vacancy in Baliuag"],
    [5, 1, "5 vacancies in Baliuag"],
    [0, 2, "0 vacancies in Baliuag, Marilao"],
    [1, 2, "1 vacancy in Baliuag, Marilao"],
    [5, 2, "5 vacancies in Baliuag, Marilao"],
    [0, 3, "0 vacancies in Baliuag, Marilao and 1 more"],
    [1, 3, "1 vacancy in Baliuag, Marilao and 1 more"],
    [5, 3, "5 vacancies in Baliuag, Marilao and 1 more"],
    [0, 4, "0 vacancies in Baliuag, Marilao and 2 more"],
    [1, 4, "1 vacancy in Baliuag, Marilao and 2 more"],
    [5, 4, "5 vacancies in Baliuag, Marilao and 2 more"],
  ])("%i vacancies, %i places → %s", (total, places, line) => {
    expect(vacancyCountLine(total, PLACES.slice(0, places))).toBe(line);
  });

  it("no places argument = the plain count; the first two keep the chosen order", () => {
    expect(vacancyCountLine(3)).toBe("3 vacancies");
    expect(vacancyCountLine(2, ["Pulilan", "Baliuag", "Marilao"])).toBe("2 vacancies in Pulilan, Baliuag and 1 more");
  });
});

// Item 79: the recommended card's line (a count only) and the job page's "you have this skill" check.
describe("skillMatchLine", () => {
  it.each([
    [1, 1, "Matches 1 of 1 required skill"],
    [1, 3, "Matches 1 of 3 required skills"],
    [2, 3, "Matches 2 of 3 required skills"],
    [5, 5, "Matches 5 of 5 required skills"],
  ])("%i of %i → %s", (matched, required, line) => {
    const text = skillMatchLine(matched, required);
    expect(text).toBe(line);
    expect(text).not.toMatch(/%|score/i);
  });
});

describe("hasSkillLine", () => {
  it("matches a line to a skill name ignoring case and outer spaces; anything else is not a match", () => {
    expect(hasSkillLine("Cash handling", ["Cash handling"])).toBe(true);
    expect(hasSkillLine("  cash HANDLING ", ["Cash handling "])).toBe(true);
    expect(hasSkillLine("Cash handling and counting", ["Cash handling"])).toBe(false);
    expect(hasSkillLine("POS system operation", ["Cash handling"])).toBe(false);
    expect(hasSkillLine("Cash handling", [])).toBe(false);
    expect(hasSkillLine("Cash handling")).toBe(false);
  });
});
