import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 58: the Application board (HR and admin, read-only). Moves use the existing routes (moves.js).
// Item 85: every move runs through an endorsement mutation (features/endorsements/api.js refreshes the other views);
// the board refetches itself when the move's dialog closes (BoardView).
export const boardKey = ["board"];

/**
 * GET /api/admin/board?vacancyId → { vacancy, vacancies, clients, cities, applicantCount, columns }.
 * Item 81: the board is the Board view of one vacancy's endorsement page, so the web always sends that vacancy (the
 * API's companyId / cityCode filters and default vacancy are no longer used by the web).
 */
export function useBoard(vacancyId) {
  return useQuery({
    queryKey: [...boardKey, { vacancyId }],
    queryFn: () => api.get(`/admin/board?${new URLSearchParams({ vacancyId })}`),
    enabled: Boolean(vacancyId),
  });
}
