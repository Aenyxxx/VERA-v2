// Decision 43: the Capture check's checklist and completeness (A21: equal weight per item shown).

/**
 * The checklist (equal weight each, A21): what VERA can check today; the OCR item only for an OCR read. Decision 45:
 * "Reason for leaving" when there are jobs (found.reasonForLeaving null = no jobs, the item is hidden); it is missing
 * until the applicant gives a reason for every previous job on My Profile → Employment history.
 */
export function captureChecklist(capture) {
  const items = [
    { key: "personalInfo", label: "Personal information (name and email or contact number)", ok: capture.found.personalInfo },
    { key: "education", label: "Education", ok: capture.found.education },
    { key: "experience", label: "Work experience", ok: capture.found.experience },
    { key: "skills", label: "Skills", ok: capture.found.skills },
  ];
  if (capture.found.reasonForLeaving != null) {
    items.push({
      key: "reasonForLeaving",
      label: "Reason for leaving",
      ok: capture.found.reasonForLeaving,
      hint: "add it on My Profile → Employment history.",
    });
  }
  if (capture.source === "ocr") {
    const low = capture.ocr?.lowConfidenceWords.length ?? 0;
    items.push({
      key: "lowConfidence",
      label: low === 0 ? "No low-confidence words" : `${low} low-confidence ${low === 1 ? "word" : "words"} (highlighted below)`,
      ok: low === 0,
    });
  }
  const completeness = Math.round((items.filter((item) => item.ok).length / items.length) * 100);
  return { items, completeness };
}
