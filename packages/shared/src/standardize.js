// EXT-02 spelling and abbreviation standardization, ported from svc app/standardizers/resume.py (the svc keeps the
// VERA-ALGO[EXT-02] block). Decision 50 Part B: MAT-06 normalizes chips and bank names / aliases with the same map, so
// "point of sale" and "POS" meet. Cross-checked against the svc by apps/svc/tests/fixtures/standardize_terms.json
// (tests/test_standardize_terms.py and apps/api/tests/skillMapping.test.js). Change both together.
const REPLACEMENTS = [
  ["python", "Python"],
  ["javascript", "JavaScript"],
  ["node js", "Node.js"],
  ["nodejs", "Node.js"],
  ["reactjs", "React.js"],
  ["point-of-sale", "POS"],
  ["point of sale", "POS"],
];

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The svc's standardize_text: each variant (whole word, any case) becomes its canonical form, in order. */
export function standardizeText(text) {
  let out = String(text ?? "");
  for (const [original, standardized] of REPLACEMENTS) {
    out = out.replace(new RegExp(`\\b${escape(original)}\\b`, "gi"), standardized);
  }
  return out;
}
