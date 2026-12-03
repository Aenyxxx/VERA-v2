import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { profileKey } from "@/features/profile/api";
import { api } from "@/lib/apiClient";

export const extractedKey = ["applicant", "extracted"];

/** GET /api/applicant/extracted → { skills, skillsFromResume, educationLevel, contactNumber, email, lowConfidenceWords } (decision 44). */
export function useExtracted() {
  return useQuery({ queryKey: extractedKey, queryFn: () => api.get("/applicant/extracted") });
}

/** PUT /api/applicant/extracted { skills, educationLevel, contactNumber, declarationAccepted: true } → a new data version. */
export function useSaveExtracted() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.put("/applicant/extracted", body),
    onSuccess: (data) => {
      queryClient.setQueryData(extractedKey, data);
      queryClient.invalidateQueries({ queryKey: profileKey }); // education and contact show on My Profile
    },
  });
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
