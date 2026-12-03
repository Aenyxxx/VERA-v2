import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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
