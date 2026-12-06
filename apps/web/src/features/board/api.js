import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 58: the Application board (HR and admin, read-only). Moves use the existing routes (moves.js).
export const boardKey = ["board"];

/** Every view a board move can change: the board itself and the pages of the existing actions. */
export const BOARD_MOVE_KEYS = [boardKey, ["endorsements"], ["ranking"], ["vacancies"], ["screening"], ["interviews"]];

/**
 * GET /api/admin/board?vacancyId&companyId&cityCode → { vacancy, vacancies, clients, cities, applicantCount, columns }.
 * Without vacancyId the API shows the newest open vacancy (of the client, when chosen).
 */
export function useBoard({ vacancyId, companyId, cityCode }) {
  const params = new URLSearchParams();
  if (vacancyId) params.set("vacancyId", vacancyId);
  if (companyId) params.set("companyId", companyId);
  if (cityCode) params.set("cityCode", cityCode);
  const query = params.toString();
  return useQuery({
    queryKey: [...boardKey, { vacancyId, companyId, cityCode }],
    queryFn: () => api.get(`/admin/board${query ? `?${query}` : ""}`),
  });
}
