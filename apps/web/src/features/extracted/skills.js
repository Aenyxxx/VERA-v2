// Decision 44: the rules for one skill chip. Mirrors apps/api/src/modules/extracted/extracted.schemas.js (the API checks
// again): each chip must stay ONE phrase for svc MAT-01 — at least 3 characters, no "," or ";" — and the list holds at
// most 50 (duplicates ignoring case are refused here; the API drops them).
export const SKILLS_MAX = 50;

/** "" when the skill can be added, else the message. */
export function skillProblem(text, skills) {
  const skill = text.trim();
  if (!skill) return "Type a skill first.";
  if (/[,;]/.test(skill)) return "Add one skill at a time (no commas or semicolons).";
  if ([...skill].length < 3) return "A skill needs at least 3 characters.";
  if (skill.length > 100) return "Use at most 100 characters.";
  if (skills.some((s) => s.toLowerCase() === skill.toLowerCase())) return "This skill is already listed.";
  if (skills.length >= SKILLS_MAX) return `List at most ${SKILLS_MAX} skills.`;
  return "";
}

/** True when the chip holds a word OCR was unsure of (decision 43), so the applicant checks it. */
export function needsCheck(skill, lowConfidenceWords = []) {
  const words = skill.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return lowConfidenceWords.some((w) => words.includes(String(w).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")));
}
