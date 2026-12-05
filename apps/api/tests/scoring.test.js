// Interview and final scores (docs/ALGORITHM.md §4 WSM-01, WSM-02, FIN-01, §6 worked example; TC-48, TC-49, TC-78).
// The formulas are in @vera/shared scoring.js; domain/scoring.js checks the 15 ratings and calls them.
import { createHash } from "node:crypto";

import {
  COMPETENCY_SECTIONS,
  finalScore,
  interviewScore,
  isPassed,
  overallRating,
  scoreEvaluation,
  sectionScores,
} from "@vera/shared";
import { describe, expect, it } from "vitest";

import { buildEvaluation, buildReusedEvaluation } from "../src/domain/scoring.js";

// ALGORITHM.md §6: A = 5, 4, 4 · B = 4, 4, 4, 4, 5, 4, 3, 4, 4 · C = 4, 4, 4
const WORKED = { A: [5, 4, 4], B: [4, 4, 4, 4, 5, 4, 3, 4, 4], C: [4, 4, 4] };
const CASHIER = { A: 30, B: 30, C: 40 };
const STORE_CREW = { A: 20, B: 80, C: 0 };

describe("WSM-01 section scores (level 1)", () => {
  it("worked example: A 83.33, B 75.00, C 75.00 (hundredths 8333.3 → 8333)", () => {
    expect(sectionScores(WORKED)).toEqual({ A: 83.33, B: 75, C: 75 });
  });

  it("1 → 0%, 3 → 50%, 5 → 100%", () => {
    expect(sectionScores({ A: [1, 1, 1], B: [3, 3, 3], C: [5, 5, 5] })).toEqual({ A: 0, B: 50, C: 100 });
  });
});

describe("WSM-01 interview score (level 2)", () => {
  it("worked example on Cashier (A 30 / B 30 / C 40): 77.50 (hundredths 7749.9 → 7750)", () => {
    expect(interviewScore(CASHIER, sectionScores(WORKED))).toBe(77.5);
  });

  it("rating reuse on Store Crew (A 20 / B 80 / C 0): 76.67 (hundredths 7666.6 → 7667; TC-78)", () => {
    expect(interviewScore(STORE_CREW, sectionScores(WORKED))).toBe(76.67);
  });

  it("a 0% section with ratings present counts nothing and gives no NaN", () => {
    const score = interviewScore({ A: 20, B: 80, C: 0 }, sectionScores({ A: [5, 5, 5], B: [3, 3, 3, 3, 3, 3, 3, 3, 3], C: [1, 1, 1] }));
    expect(Number.isNaN(score)).toBe(false);
    expect(score).toBe(60); // 20 × 100% + 80 × 50% + 0 × 0%
  });

  it("rounds half up in exact hundredths: 50 × 83.33 + 50 × 75 → 7916.5 → 79.17", () => {
    expect(interviewScore({ A: 50, B: 50, C: 0 }, { A: 83.33, B: 75, C: 75 })).toBe(79.17);
  });
});

describe("WSM-02 overall rating of probability of success", () => {
  it("worked example 77.50 → 4", () => {
    expect(overallRating(77.5)).toBe(4);
  });

  it("band edges: 79.99 → 4, 80.00 → 5, 60.00 → 4, 59.99 → 3, 0 → 1", () => {
    expect(overallRating(79.99)).toBe(4);
    expect(overallRating(80)).toBe(5);
    expect(overallRating(60)).toBe(4);
    expect(overallRating(59.99)).toBe(3);
    expect(overallRating(0)).toBe(1);
  });

  it("matches the SQL generated column at every threshold (80 / 60 / 40 / 20)", () => {
    const sqlBand = (s) => (s >= 80 ? 5 : s >= 60 ? 4 : s >= 40 ? 3 : s >= 20 ? 2 : 1);
    for (const s of [0, 19.99, 20, 39.99, 40, 59.99, 60, 79.99, 80, 100]) expect(overallRating(s)).toBe(sqlBand(s));
  });
});

describe("FIN-01 final score and pass rule", () => {
  it("worked example (decision 11, S_exp = R): experienced (88.19 + 77.50) / 2 = 8284.5 → 82.85; first-time (87.50 + 77.50) / 2 = 82.50", () => {
    expect(finalScore(88.19, 77.5)).toBe(82.85);
    expect(finalScore(87.5, 77.5)).toBe(82.5);
    expect(isPassed(82.85, 75)).toBe(true);
  });

  it("pre-decision-11 fixture kept as plain FIN-01 arithmetic: (79.31 + 77.50) / 2 = 7840.5 → 78.41", () => {
    expect(finalScore(79.31, 77.5)).toBe(78.41);
  });

  it("reuse: (80.00 + 76.67) / 2 = 7833.5 → 78.34 from the stored, rounded interview hundredths (TC-78)", () => {
    expect(finalScore(80, 76.67)).toBe(78.34);
  });

  it("half-up on the decimal value, not the binary float: (39.99 + 40) / 2 → 40.00; (0.01 + 0) / 2 → 0.01", () => {
    expect(finalScore(39.99, 40)).toBe(40);
    expect(finalScore(0.01, 0)).toBe(0.01);
  });

  it("passed = final ≥ passing score (inclusive, PRD BR-07)", () => {
    expect(isPassed(75, 75)).toBe(true);
    expect(isPassed(74.99, 75)).toBe(false);
    expect(isPassed(78.41, 75)).toBe(true);
  });
});

describe("scoreEvaluation (all steps in order)", () => {
  it("worked example, experienced on Cashier: 83.33 / 75 / 75 → 77.50, rating 4, final 78.41, passed (TC-48)", () => {
    expect(scoreEvaluation({ ratingsBySection: WORKED, sectionWeights: CASHIER, matchingScore: 79.31, passingScore: 75 })).toEqual({
      sectionScores: { A: 83.33, B: 75, C: 75 },
      interviewScore: 77.5,
      overallRating: 4,
      finalScore: 78.41,
      passed: true,
    });
  });

  it("worked example, first-time on Cashier: final 82.50 (applicant type only changes matching, MAT-04)", () => {
    expect(scoreEvaluation({ ratingsBySection: WORKED, sectionWeights: CASHIER, matchingScore: 87.5, passingScore: 75 }).finalScore).toBe(82.5);
  });

  // Demo script §5 step 8 with Juan's real matching scores (pinned so the rehearsal numbers never drift).
  describe("Juan demo ratings: A 5,4,4 · B 5,5,5,4,4,4,4,4,4 · C 4,4,4", () => {
    const JUAN = { A: [5, 4, 4], B: [5, 5, 5, 4, 4, 4, 4, 4, 4], C: [4, 4, 4] };

    it("sections 83.33 / 83.33 / 75.00", () => {
      expect(sectionScores(JUAN)).toEqual({ A: 83.33, B: 83.33, C: 75 });
    });

    it("Cashier (A 30 / B 30 / C 40), matching 99.38: interview 80.00 (7999.8 → 8000), rating 5, final 89.69, passed at 75", () => {
      expect(scoreEvaluation({ ratingsBySection: JUAN, sectionWeights: CASHIER, matchingScore: 99.38, passingScore: 75 })).toEqual({
        sectionScores: { A: 83.33, B: 83.33, C: 75 },
        interviewScore: 80,
        overallRating: 5,
        finalScore: 89.69,
        passed: true,
      });
    });

    it("Store Crew (A 20 / B 80 / C 0), matching 71.15: interview 83.33 (≥ 80.85), final 77.24 (≥ 76.00), passed at 75", () => {
      const result = scoreEvaluation({ ratingsBySection: JUAN, sectionWeights: STORE_CREW, matchingScore: 71.15, passingScore: 75 });
      expect(result).toEqual({
        sectionScores: { A: 83.33, B: 83.33, C: 75 },
        interviewScore: 83.33,
        overallRating: 5,
        finalScore: 77.24,
        passed: true,
      });
      expect(result.interviewScore).toBeGreaterThanOrEqual(80.85);
      expect(result.finalScore).toBeGreaterThanOrEqual(76);
    });
  });
});

// ---------------------------------------------------------------- domain/scoring.js (API side)

// The active rubric as listRubric returns it, with readable ids: A1..A3, B1..B9, C1..C3.
const RUBRIC = COMPETENCY_SECTIONS.map((s) => ({
  sectionCode: s.code,
  items: s.items.map((_, i) => ({ competencyId: `${s.code}${i + 1}` })),
}));
const WEIGHTS = [
  { sectionCode: "A", weight: 30 },
  { sectionCode: "B", weight: 30 },
  { sectionCode: "C", weight: 40 },
];
const ratingsFor = (bySection) =>
  Object.entries(bySection).flatMap(([code, list]) => list.map((rating, i) => ({ competencyId: `${code}${i + 1}`, rating })));
const build = (overrides = {}) =>
  buildEvaluation({ rubric: RUBRIC, ratings: ratingsFor(WORKED), sectionWeights: WEIGHTS, matchingScore: 79.31, passingScore: 75, ...overrides });

describe("buildEvaluation (server-side check + recompute)", () => {
  it("scores the 15 ratings in any order (TC-48)", () => {
    expect(build({ ratings: ratingsFor(WORKED).reverse() })).toMatchObject({ interviewScore: 77.5, finalScore: 78.41, passed: true });
  });

  it("accepts pg strings for numbers (numeric and smallint columns)", () => {
    const stringy = ratingsFor(WORKED).map((r) => ({ ...r, rating: String(r.rating) }));
    expect(build({ ratings: stringy, matchingScore: "79.31", passingScore: "75.00", sectionWeights: WEIGHTS.map((w) => ({ ...w, weight: `${w.weight}.00` })) }))
      .toMatchObject({ interviewScore: 77.5, finalScore: 78.41 });
  });

  it("one item unrated → 422, nothing scored (TC-49)", () => {
    expect(() => build({ ratings: ratingsFor(WORKED).slice(1) })).toThrow(/Rate each of the 15 Competency Profile items once/);
  });

  it("an item rated twice, or an unknown item → 422", () => {
    const ratings = ratingsFor(WORKED);
    expect(() => build({ ratings: [...ratings.slice(1), ratings[1]] })).toThrow(/Rate each of the 15/);
    expect(() => build({ ratings: [...ratings.slice(1), { competencyId: "X1", rating: 4 }] })).toThrow(/Rate each of the 15/);
  });

  it("ratings outside 1–5 or not whole → 422", () => {
    for (const bad of [0, 6, 2.5]) {
      const ratings = ratingsFor(WORKED);
      ratings[0] = { ...ratings[0], rating: bad };
      expect(() => build({ ratings })).toThrow(/whole number from 1 to 5/);
    }
  });

  it("section weights not totalling 100 → 422", () => {
    expect(() => build({ sectionWeights: WEIGHTS.map((w) => ({ ...w, weight: w.sectionCode === "C" ? 30 : w.weight })) })).toThrow(/total 100%/);
  });

  it("a missing section weight, or a section code not in the rubric → 422", () => {
    expect(() => build({ sectionWeights: [{ sectionCode: "A", weight: 30 }, { sectionCode: "B", weight: 70 }] })).toThrow(/do not match/);
    expect(() => build({ sectionWeights: [...WEIGHTS.slice(0, 2), { sectionCode: "D", weight: 40 }] })).toThrow(/do not match/);
    expect(() => build({ sectionWeights: [...WEIGHTS, { sectionCode: "D", weight: 0 }] })).toThrow(/do not match/);
  });

  it("no matching score → 422 (never scored as 0)", () => {
    expect(() => build({ matchingScore: null })).toThrow(/no matching score/);
  });

  it("the incomplete message can name the earlier evaluation (reuse)", () => {
    expect(() => build({ ratings: [], incompleteMessage: "The earlier evaluation does not have all Competency Profile ratings." }))
      .toThrow(/earlier evaluation/);
  });
});

// ---------------------------------------------------------------- golden pins (decision 54, batch 1)
// The exact JSON buildEvaluation returns today on the 15-item default rubric, pinned BEFORE the competency profile
// becomes editable. Decision 54 changes how reused ratings are grouped (the source's own items, WSM-03); these pins and
// the sweep digest must stay byte-identical through that change (V2 Q31). The values are ALGORITHM.md §6's.
describe("golden: current buildEvaluation outputs (decision 54 identity pins)", () => {
  const W = (a, b, c) => [
    { sectionCode: "A", weight: a },
    { sectionCode: "B", weight: b },
    { sectionCode: "C", weight: c },
  ];
  const JUAN = { A: [5, 4, 4], B: [5, 5, 5, 4, 4, 4, 4, 4, 4], C: [4, 4, 4] };
  const ALL = (r) => ({ A: [r, r, r], B: Array(9).fill(r), C: [r, r, r] });
  const golden = (bySection, sectionWeights, matchingScore) =>
    JSON.stringify(buildEvaluation({ rubric: RUBRIC, ratings: ratingsFor(bySection), sectionWeights, matchingScore, passingScore: 75 }));

  it.each([
    ["worked example, experienced, Cashier (71.13)", WORKED, W(30, 30, 40), 71.13,
      '{"sectionScores":{"A":83.33,"B":75,"C":75},"interviewScore":77.5,"overallRating":4,"finalScore":74.32,"passed":false}'],
    ["worked example, first-time, Cashier (75.25)", WORKED, W(30, 30, 40), 75.25,
      '{"sectionScores":{"A":83.33,"B":75,"C":75},"interviewScore":77.5,"overallRating":4,"finalScore":76.38,"passed":true}'],
    ["worked example reused on Store Crew (80.00)", WORKED, W(20, 80, 0), 80,
      '{"sectionScores":{"A":83.33,"B":75,"C":75},"interviewScore":76.67,"overallRating":4,"finalScore":78.34,"passed":true}'],
    ["Juan, Cashier (99.38)", JUAN, W(30, 30, 40), 99.38,
      '{"sectionScores":{"A":83.33,"B":83.33,"C":75},"interviewScore":80,"overallRating":5,"finalScore":89.69,"passed":true}'],
    ["Juan, Cashier (78.95)", JUAN, W(30, 30, 40), 78.95,
      '{"sectionScores":{"A":83.33,"B":83.33,"C":75},"interviewScore":80,"overallRating":5,"finalScore":79.48,"passed":true}'],
    ["Juan, Store Crew (71.15)", JUAN, W(20, 80, 0), 71.15,
      '{"sectionScores":{"A":83.33,"B":83.33,"C":75},"interviewScore":83.33,"overallRating":5,"finalScore":77.24,"passed":true}'],
    ["Juan, Store Crew (63.16)", JUAN, W(20, 80, 0), 63.16,
      '{"sectionScores":{"A":83.33,"B":83.33,"C":75},"interviewScore":83.33,"overallRating":5,"finalScore":73.25,"passed":false}'],
    ["every rating 1, A 50 / B 50 / C 0 (40.00)", ALL(1), W(50, 50, 0), 40,
      '{"sectionScores":{"A":0,"B":0,"C":0},"interviewScore":0,"overallRating":1,"finalScore":20,"passed":false}'],
    ["every rating 5, A 0 / B 0 / C 100 (100.00)", ALL(5), W(0, 0, 100), 100,
      '{"sectionScores":{"A":100,"B":100,"C":100},"interviewScore":100,"overallRating":5,"finalScore":100,"passed":true}'],
  ])("%s", (_label, bySection, sectionWeights, matchingScore, expected) => {
    expect(golden(bySection, sectionWeights, matchingScore)).toBe(expected);
  });

  it("sweep: 500 seeded 15-rating sets × 4 weight sets (2,000 results) hash to the pinned digest", () => {
    const results = goldenSweep().map(({ bySection, sectionWeights, matchingScore }) => golden(bySection, sectionWeights, matchingScore));
    expect(results).toHaveLength(2000);
    expect(createHash("sha256").update(results.join("\n")).digest("hex")).toBe(
      "9c6b0c69094e114044e5e31cad7d42dd3b186d294d4095aaca2ea2fb5c28d9ee",
    );
  });
});

/** Deterministic inputs for the sweep: mulberry32(54), ratings 1–5 on 3 / 9 / 3 items, matching 0.00–100.00. */
function goldenSweep() {
  let seed = 54;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const weightSets = [
    [30, 30, 40],
    [20, 80, 0],
    [50, 50, 0],
    [0, 0, 100],
  ].map(([a, b, c]) => [
    { sectionCode: "A", weight: a },
    { sectionCode: "B", weight: b },
    { sectionCode: "C", weight: c },
  ]);
  const inputs = [];
  for (let k = 0; k < 500; k++) {
    const bySection = { A: [], B: [], C: [] };
    for (const [code, count] of [["A", 3], ["B", 9], ["C", 3]]) {
      for (let i = 0; i < count; i++) bySection[code].push(1 + Math.floor(random() * 5));
    }
    const matchingScore = Math.round(random() * 10000) / 100;
    for (const sectionWeights of weightSets) inputs.push({ bySection, sectionWeights, matchingScore });
  }
  return inputs;
}

// ---------------------------------------------------------------- WSM-03 on the source's own items (decision 54)
// buildReusedEvaluation groups the source interview's ratings by the section of the item each was given for. On
// today's 15-item interviews it must be byte-identical to buildEvaluation (V2 Q31): the same digest as the golden sweep.
describe("buildReusedEvaluation (WSM-03 on the source interview's own items, decision 54)", () => {
  const sourceRows = (bySection) =>
    Object.entries(bySection).flatMap(([sectionCode, list]) => list.map((rating) => ({ sectionCode, rating })));
  const reused = (bySection, sectionWeights, matchingScore, passingScore = 75) =>
    buildReusedEvaluation({ ratings: sourceRows(bySection), sectionWeights, matchingScore, passingScore });

  it("identity: the 2,000 sweep results are byte-identical to buildEvaluation and hash to the same pinned digest", () => {
    const results = goldenSweep().map(({ bySection, sectionWeights, matchingScore }) => {
      const viaRubric = JSON.stringify(buildEvaluation({ rubric: RUBRIC, ratings: ratingsFor(bySection), sectionWeights, matchingScore, passingScore: 75 }));
      const viaSource = JSON.stringify(reused(bySection, sectionWeights, matchingScore));
      expect(viaSource).toBe(viaRubric);
      return viaSource;
    });
    expect(results).toHaveLength(2000);
    expect(createHash("sha256").update(results.join("\n")).digest("hex")).toBe(
      "9c6b0c69094e114044e5e31cad7d42dd3b186d294d4095aaca2ea2fb5c28d9ee",
    );
  });

  it("the order of the source rows does not matter (only each section's sum and count do)", () => {
    const rows = sourceRows(WORKED);
    const forward = buildReusedEvaluation({ ratings: rows, sectionWeights: W_STORE_CREW, matchingScore: 80, passingScore: 75 });
    const backward = buildReusedEvaluation({ ratings: [...rows].reverse(), sectionWeights: W_STORE_CREW, matchingScore: 80, passingScore: 75 });
    expect(JSON.stringify(backward)).toBe(JSON.stringify(forward));
    expect(forward).toEqual({ sectionScores: { A: 83.33, B: 75, C: 75 }, interviewScore: 76.67, overallRating: 4, finalScore: 78.34, passed: true });
  });

  it("an older interview with 2 items in A (one since added to the profile) is scored on its own items", () => {
    // A (8 − 2) × 2500 / 2 = 7500 → 75; Cashier (3000 × 7500 + 3000 × 7500 + 4000 × 7500) / 10000 = 7500 → 75.00
    expect(reused({ A: [4, 4], B: WORKED.B, C: WORKED.C }, WEIGHTS, 79.31)).toEqual({
      sectionScores: { A: 75, B: 75, C: 75 },
      interviewScore: 75,
      overallRating: 4, // 60–<80 (WSM-02)
      finalScore: 77.16, // (7931 + 7500) / 2 = 7715.5 → 77.16
      passed: true,
    });
  });

  it("an interview with more items than today's profile (an item since removed) keeps every one of its ratings", () => {
    // A = 5, 4, 4, 1 → (14 − 4) × 2500 / 4 = 6250; Cashier (3000 × 6250 + 3000 × 7500 + 4000 × 7500) / 10000 = 7125 → 71.25
    expect(reused({ A: [5, 4, 4, 1], B: WORKED.B, C: WORKED.C }, WEIGHTS, 79.31)).toMatchObject({
      sectionScores: { A: 62.5, B: 75, C: 75 },
      interviewScore: 71.25,
    });
  });

  it("accepts pg strings for numbers (smallint ratings, numeric weights and scores)", () => {
    const ratings = sourceRows(WORKED).map((r) => ({ ...r, rating: String(r.rating) }));
    const sectionWeights = WEIGHTS.map((w) => ({ ...w, weight: `${w.weight}.00` }));
    expect(buildReusedEvaluation({ ratings, sectionWeights, matchingScore: "79.31", passingScore: "75.00" })).toMatchObject({
      interviewScore: 77.5,
      finalScore: 78.41,
    });
  });

  it("a section without any rating → 422 naming the section (never scored as 0)", () => {
    expect(() => reused({ A: WORKED.A, B: WORKED.B }, WEIGHTS, 79.31)).toThrow("The earlier evaluation has no rating in section C.");
  });

  it("ratings outside 1–5 or not whole → 422", () => {
    for (const bad of [0, 6, 2.5]) {
      expect(() => reused({ A: [bad, 4, 4], B: WORKED.B, C: WORKED.C }, WEIGHTS, 79.31)).toThrow(/whole number from 1 to 5/);
    }
  });

  it("section weights not totalling 100, missing, or for an unknown section → 422", () => {
    expect(() => reused(WORKED, WEIGHTS.map((w) => ({ ...w, weight: w.sectionCode === "C" ? 30 : w.weight })), 79.31)).toThrow(/total 100%/);
    expect(() => reused(WORKED, [{ sectionCode: "A", weight: 30 }, { sectionCode: "B", weight: 70 }], 79.31)).toThrow(/do not match/);
    expect(() => reused(WORKED, [...WEIGHTS, { sectionCode: "D", weight: 0 }], 79.31)).toThrow("The earlier evaluation has no rating in section D.");
    expect(() => reused({ ...WORKED, D: [4] }, WEIGHTS, 79.31)).toThrow(/do not match/);
  });

  it("no matching score → 422 (never scored as 0)", () => {
    expect(() => reused(WORKED, WEIGHTS, null)).toThrow(/no matching score/);
  });
});

const W_STORE_CREW = [
  { sectionCode: "A", weight: 20 },
  { sectionCode: "B", weight: 80 },
  { sectionCode: "C", weight: 0 },
];
