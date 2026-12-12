import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

export const extractedKey = ["applicant", "extracted"];

/**
 * GET /api/applicant/extracted → { skills, skillsFromResume, educationLevel, contactNumber, email, lowConfidenceWords }
 * (decision 44). Decision 66: read-only (My Profile's chips); skills change only in the review right after an upload.
 */
export function useExtracted() {
  return useQuery({ queryKey: extractedKey, queryFn: () => api.get("/applicant/extracted") });
}

/**
 * POST /api/applicant/skills/lookup { skills } → [{ text, skillName, via }] (decision 50 Part B): which chips the skills
 * bank knows, for their labels. Nothing is stored; the save maps again (MAT-06).
 */
export function useSkillLookup(skills) {
  return useQuery({
    queryKey: ["applicant", "skills", "lookup", skills],
    queryFn: () => api.post("/applicant/skills/lookup", { skills }),
    enabled: skills.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
    select: (data) => (Array.isArray(data) ? data : []),
  });
}
