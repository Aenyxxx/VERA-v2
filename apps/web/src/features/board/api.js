import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 58: the Application board (HR and admin, read-only). Moves use the existing routes (moves.js).
export const boardKey = ["board"];

/** Every view a board move can change: the board itself and the pages of the existing actions. */
export const BOARD_MOVE_KEYS = [boardKey, ["endorsements"], ["ranking"], ["vacancies"], ["screening"], ["interviews"]];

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
