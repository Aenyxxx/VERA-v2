// Builds one evaluation from Competency Profile item ratings (PRD FR-INT-06, FR-INT-08, BR-06, BR-07).
// - buildEvaluation: a new interview, rated on the profile's active items.
// - buildReusedEvaluation: reused ratings (WSM-03), scored on the source interview's own items (decision 54).
// The formulas live in @vera/shared scoring.js (VERA-ALGO WSM-01, FIN-01) and competencies.js (WSM-02), so the
// evaluation page shows the same numbers live. The server always recomputes from the ratings here; a score sent
// by the browser is never used.
import { scoreEvaluation } from "@vera/shared";

import { businessRule } from "../lib/errors.js";

/**
 * The vacancy's section weights as { A: 30, … }, checked against the rubric's section codes: one weight per
 * section, nothing else (a stray code would add an unrated section to the sum), total exactly 100%.
 * @param {{ sectionCode: string, weight: number|null }[]} sectionWeights
 * @param {string[]} sectionCodes
 */
function checkedWeights(sectionWeights, sectionCodes) {
  const weights = Object.fromEntries(sectionWeights.map((w) => [w.sectionCode, Number(w.weight ?? 0)]));
  const sameSections =
    sectionWeights.length === sectionCodes.length && Object.keys(weights).every((code) => sectionCodes.includes(code));
  if (!sameSections) throw businessRule("This vacancy's section weights do not match the Competency Profile sections.");
  const weightTotal = Object.values(weights).reduce((sum, w) => sum + Math.round(w * 100), 0);
  if (weightTotal !== 10000) throw businessRule("This vacancy's section weights do not total 100%.");
  return weights;
}

/** Each rating a whole number 1–5 (pg returns smallint as a string, hence Number()). */
function checkRatingValues(values) {
  if (values.some((rating) => !Number.isInteger(rating) || rating < 1 || rating > 5)) {
    throw businessRule("Each rating must be a whole number from 1 to 5.");
  }
}

/**
 * A new interview: checks the ratings against the active rubric and scores them.
 * @param {{ rubric: { sectionCode: string, items: { competencyId: string }[] }[],
 *           ratings: { competencyId: string, rating: number }[],
 *           sectionWeights: { sectionCode: string, weight: number|null }[],
 *           matchingScore: number, passingScore: number, incompleteMessage?: string }} input
 *   rubric = listRubric() (active items by section); sectionWeights = the vacancy's weights in percent.
 * @returns {{ sectionScores: Record<string, number>, interviewScore: number, overallRating: number,
 *             finalScore: number, passed: boolean }}
 */
export function buildEvaluation({ rubric, ratings, sectionWeights, matchingScore, passingScore, incompleteMessage }) {
  if (matchingScore == null) throw businessRule("This application has no matching score.");
  const itemIds = rubric.flatMap((section) => section.items.map((item) => item.competencyId));
  const byItem = new Map(ratings.map((r) => [r.competencyId, Number(r.rating)]));

  // Every active item rated exactly once (TC-49), nothing else, each 1–5.
  const complete =
    byItem.size === ratings.length && ratings.length === itemIds.length && itemIds.every((id) => byItem.has(id));
  if (!complete) {
    throw businessRule(incompleteMessage ?? `Rate each of the ${itemIds.length} Competency Profile items once.`);
  }
  checkRatingValues([...byItem.values()]);

  const weights = checkedWeights(
    sectionWeights,
    rubric.map((section) => section.sectionCode),
  );

  return scoreEvaluation({
    ratingsBySection: Object.fromEntries(
      rubric.map((section) => [section.sectionCode, section.items.map((item) => byItem.get(item.competencyId))]),
    ),
    sectionWeights: weights,
    matchingScore: Number(matchingScore),
    passingScore: Number(passingScore),
  });
}

// VERA-ALGO[WSM-03] BEGIN Rating reuse: score the source interview's own ratings with this vacancy's section weights
// Rule: rₛ = the source interview's own ratings of section s (whatever items it had);  I = WSM-01(rₛ, this vacancy's wₛ)   Ref: docs/ALGORITHM.md §4 WSM-03
/**
 * Reused ratings (BR-21, the rematch scan and its accept). Each rating counts in the section of the item it was
 * given for, so a later change to the Competency Profile (an item added, renamed or removed) never changes a reused
 * score: the section mean is over the items the original interview had. Sections are fixed (A, B, C) and every
 * section always keeps at least one item, so every interview has a rating in every section.
 * @param {{ ratings: { sectionCode: string, rating: number }[],
 *           sectionWeights: { sectionCode: string, weight: number|null }[],
 *           matchingScore: number, passingScore: number }} input
 *   ratings = listSourceRatings(source) (the original interview); sectionWeights = THIS vacancy's weights.
 */
export function buildReusedEvaluation({ ratings, sectionWeights, matchingScore, passingScore }) {
  if (matchingScore == null) throw businessRule("This application has no matching score.");
  const ratingsBySection = {};
  for (const { sectionCode } of sectionWeights) ratingsBySection[sectionCode] = [];
  for (const r of ratings) ratingsBySection[r.sectionCode]?.push(Number(r.rating));

  const empty = Object.keys(ratingsBySection).find((code) => ratingsBySection[code].length === 0);
  if (empty) throw businessRule(`The earlier evaluation has no rating in section ${empty}.`);
  // A rating whose section the vacancy does not weight would be dropped silently: refuse instead.
  if (ratings.some((r) => !(r.sectionCode in ratingsBySection))) {
    throw businessRule("This vacancy's section weights do not match the Competency Profile sections.");
  }
  checkRatingValues(Object.values(ratingsBySection).flat());

  return scoreEvaluation({
    ratingsBySection,
    sectionWeights: checkedWeights(sectionWeights, Object.keys(ratingsBySection)),
    matchingScore: Number(matchingScore),
    passingScore: Number(passingScore),
  });
}
// VERA-ALGO[WSM-03] END
