import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

/**
 * Decision 56: GET /api/admin/applications/:id/score-sheet → the sheet's content (HR and admin; stored scores only).
 * 409 when the application has no evaluation yet (the page then shows its not-evaluated state).
 */
export function useScoreSheet(applicationId) {
  return useQuery({
    queryKey: ["score-sheet", applicationId],
    queryFn: () => api.get(`/admin/applications/${applicationId}/score-sheet`),
    enabled: Boolean(applicationId),
  });
}

/** GET /api/admin/applications/:id/score-sheet.pdf → { blob, filename } (built on request, never stored). */
export function downloadScoreSheet(applicationId) {
  return api.download(`/admin/applications/${applicationId}/score-sheet.pdf`);
}
