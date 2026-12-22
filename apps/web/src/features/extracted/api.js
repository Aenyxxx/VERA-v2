import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

export const extractedKey = ["applicant", "extracted"];

/**
 * GET /api/applicant/extracted → { skills, skillsFromResume, educationLevel, contactNumber, email, lowConfidenceWords }
 * (decision 44). Decision 66: read-only (My Profile's chips); skills change only in the review right after an upload.
 */
export function useExtracted() {
  return useQuery({ queryKey: extractedKey, queryFn: () => api.get("/applicant/extracted") });
}

// Item 88: the chips show the skill names only, so the web no longer asks POST /api/applicant/skills/lookup (the
// endpoint stays in the API; the save maps the skills to the bank as before, MAT-06).
