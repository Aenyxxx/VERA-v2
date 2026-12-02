import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

export const employmentKey = ["applicant", "employment"];

/** GET /api/applicant/employment → { jobs, gapNotes, summary: { totalMonths, jobCount, gaps } } (decision 45). */
export function useEmployment() {
  return useQuery({ queryKey: employmentKey, queryFn: () => api.get("/applicant/employment") });
}

/** PUT /api/applicant/employment { jobs, gapNotes, declarationAccepted: true } → the saved history. */
export function useSaveEmployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.put("/applicant/employment", body),
    onSuccess: (data) => queryClient.setQueryData(employmentKey, data),
  });
}
