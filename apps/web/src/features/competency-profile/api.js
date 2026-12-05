import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 54 (p10; A14 HR and admin): the editable Competency Profile and its edit log.
export const competencyProfileKey = ["competency-profile"];

/** GET /api/admin/competency-profile → { sections: [{ sectionCode, sectionName, defaultWeight, items: [{ competencyId, name }] }], version }. */
export function useCompetencyProfile() {
  return useQuery({ queryKey: competencyProfileKey, queryFn: () => api.get("/admin/competency-profile") });
}

/**
 * PUT /api/admin/competency-profile { version, sections } (one save for the whole page). Afterwards the page, its log,
 * the rubric the vacancy form reads ("competencies") and every open evaluation page are read again.
 */
export function useSaveCompetencyProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.put("/admin/competency-profile", body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: competencyProfileKey });
      queryClient.invalidateQueries({ queryKey: ["competencies"] });
      queryClient.invalidateQueries({ queryKey: ["evaluations"] });
    },
  });
}

/** GET /api/admin/competency-profile/log?page= → newest first, 20 per page; "Show more" loads the next page. */
export function useCompetencyLog() {
  return useInfiniteQuery({
    queryKey: [...competencyProfileKey, "log"],
    queryFn: ({ pageParam }) => api.list(`/admin/competency-profile/log?page=${pageParam}`),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page * last.meta.pageSize < last.meta.total ? last.meta.page + 1 : undefined),
  });
}
