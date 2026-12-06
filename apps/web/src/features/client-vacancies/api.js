import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 59: the client's "Approve job vacancies" page (GET/POST /api/client/vacancies; role client, one company).
export const clientVacanciesKey = ["client-vacancies"];

/** GET /api/client/vacancies?tab= → { data: the tab's rows, meta: { counts: { pending, approved, changesRequested } } }. */
export function useClientVacancies(tab) {
  return useQuery({
    queryKey: [...clientVacanciesKey, "list", tab],
    queryFn: () => api.list(`/client/vacancies?tab=${tab}`),
  });
}

/** GET /api/client/vacancies/:id → the client view of one vacancy (404 once taken back or another company's). */
export function useClientVacancy(vacancyId) {
  return useQuery({
    queryKey: [...clientVacanciesKey, "detail", vacancyId],
    queryFn: () => api.get(`/client/vacancies/${vacancyId}`),
    enabled: Boolean(vacancyId),
  });
}

/**
 * POST /api/client/vacancies/:id/approve { comment? } or …/request-changes { comment }. Success or failure (a 409:
 * no longer waiting) refreshes every list, the tab counts and the detail.
 */
export function useClientDecision() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ vacancyId, decision, comment }) => api.post(`/client/vacancies/${vacancyId}/${decision}`, { comment }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: clientVacanciesKey }),
  });
}
