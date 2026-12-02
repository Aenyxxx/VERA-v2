import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 50 Part A: Skills Bank (HR and admin, A14).

/** After any change: the list, tiles, categories, picker options and the open skill are read again. */
function useRefreshSkills() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["skills"] });
}

/** GET /api/admin/skills → { data, meta } (server paging). */
export function useSkills({ search, categoryId, status, page, pageSize }) {
  const query = new URLSearchParams({ search, status, page: String(page), pageSize: String(pageSize) });
  if (categoryId) query.set("categoryId", categoryId);
  return useQuery({
    queryKey: ["skills", "list", { search, categoryId, status, page, pageSize }],
    queryFn: () => api.list(`/admin/skills?${query}`),
    placeholderData: keepPreviousData,
  });
}

/** GET /api/admin/skills/summary → the tiles. */
export function useSkillsSummary() {
  return useQuery({ queryKey: ["skills", "summary"], queryFn: () => api.get("/admin/skills/summary") });
}

/** GET /api/admin/skill-categories → [{ categoryId, name, skillCount }]. */
export function useSkillCategories() {
  return useQuery({ queryKey: ["skills", "categories"], queryFn: () => api.get("/admin/skill-categories") });
}

/**
 * GET /api/admin/skills/options → { data: active skills ordered by category then name, meta: { truncated } }.
 * No search = every active skill (the vacancy picker's browse list); a search = the skills whose name or wording
 * contains it.
 */
export function useSkillOptions(search) {
  const query = search ? `?${new URLSearchParams({ search })}` : "";
  return useQuery({
    queryKey: ["skills", "options", search],
    queryFn: () => api.list(`/admin/skills/options${query}`),
    placeholderData: keepPreviousData,
  });
}

/** GET /api/admin/skills/:id → the skill with its wording and the vacancies that use it. */
export function useSkill(skillId) {
  return useQuery({
    queryKey: ["skills", "detail", skillId],
    queryFn: () => api.get(`/admin/skills/${skillId}`),
    enabled: Boolean(skillId),
  });
}

/** POST /api/admin/skills (no skillId) or PATCH /api/admin/skills/:id → the saved skill. */
export function useSaveSkill(skillId) {
  const refresh = useRefreshSkills();
  return useMutation({
    mutationFn: (body) => (skillId ? api.patch(`/admin/skills/${skillId}`, body) : api.post("/admin/skills", body)),
    onSuccess: refresh,
  });
}

/** PATCH /api/admin/skills/:id/status { isActive }. */
export function useSetSkillStatus(skillId) {
  const refresh = useRefreshSkills();
  return useMutation({ mutationFn: (isActive) => api.patch(`/admin/skills/${skillId}/status`, { isActive }), onSuccess: refresh });
}

/** DELETE /api/admin/skills/:id (only when no vacancy uses it). */
export function useDeleteSkill(skillId) {
  const refresh = useRefreshSkills();
  return useMutation({ mutationFn: () => api.delete(`/admin/skills/${skillId}`), onSuccess: refresh });
}

/** POST /api/admin/skills/import/preview { csv } → { rows, summary } (nothing saved). */
export function useImportPreview() {
  return useMutation({ mutationFn: (csv) => api.post("/admin/skills/import/preview", { csv }) });
}

/** POST /api/admin/skills/import { csv } → { added, aliasesAdded, unchanged, skipped, categoriesAdded }. */
export function useImportSkills() {
  const refresh = useRefreshSkills();
  return useMutation({ mutationFn: (csv) => api.post("/admin/skills/import", { csv }), onSuccess: refresh });
}
