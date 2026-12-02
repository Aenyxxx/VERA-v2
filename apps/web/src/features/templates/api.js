import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 51: job roles and vacancy templates (Settings → Job roles and skills; New vacancy, p14).

/** After any change: roles, templates and the role counts are read again. */
function useRefresh(...keys) {
  const queryClient = useQueryClient();
  return () => keys.forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
}

/** GET /api/admin/job-roles?status= → [{ jobRoleId, name, isActive, templateCount, vacancyCount }] by name. */
export function useJobRoles(status = "all") {
  return useQuery({ queryKey: ["job-roles", status], queryFn: () => api.get(`/admin/job-roles?status=${status}`) });
}

/** POST /api/admin/job-roles { name } (no jobRoleId) or PATCH /api/admin/job-roles/:id { name } (rename). */
export function useSaveJobRole(jobRoleId) {
  const refresh = useRefresh(["job-roles"], ["templates"]);
  return useMutation({
    mutationFn: (name) => (jobRoleId ? api.patch(`/admin/job-roles/${jobRoleId}`, { name }) : api.post("/admin/job-roles", { name })),
    onSuccess: refresh,
  });
}

/** PATCH /api/admin/job-roles/:id/status { isActive }. */
export function useSetJobRoleStatus() {
  const refresh = useRefresh(["job-roles"], ["templates"]);
  return useMutation({
    mutationFn: ({ jobRoleId, isActive }) => api.patch(`/admin/job-roles/${jobRoleId}/status`, { isActive }),
    onSuccess: refresh,
  });
}

/** GET /api/admin/vacancy-templates?search=&status= → templates (role name, skill count, usage). */
export function useTemplates({ search = "", status = "all" } = {}) {
  const query = new URLSearchParams({ search, status });
  return useQuery({
    queryKey: ["templates", "list", search, status],
    queryFn: () => api.get(`/admin/vacancy-templates?${query}`),
    placeholderData: keepPreviousData,
  });
}

/** GET /api/admin/vacancy-templates/:id → the template with its skills in order. */
export function useTemplate(templateId) {
  return useQuery({
    queryKey: ["templates", "detail", templateId],
    queryFn: () => api.get(`/admin/vacancy-templates/${templateId}`),
    enabled: Boolean(templateId),
  });
}

/** POST /api/admin/vacancy-templates (no templateId) or PATCH /api/admin/vacancy-templates/:id. Never a company or slots. */
export function useSaveTemplate(templateId) {
  const refresh = useRefresh(["templates"], ["job-roles"]);
  return useMutation({
    mutationFn: (body) =>
      templateId ? api.patch(`/admin/vacancy-templates/${templateId}`, body) : api.post("/admin/vacancy-templates", body),
    onSuccess: refresh,
  });
}

/** PATCH /api/admin/vacancy-templates/:id/status { isActive }. */
export function useSetTemplateStatus() {
  const refresh = useRefresh(["templates"]);
  return useMutation({
    mutationFn: ({ templateId, isActive }) => api.patch(`/admin/vacancy-templates/${templateId}/status`, { isActive }),
    onSuccess: refresh,
  });
}

/** GET /api/admin/vacancies/past-postings?search= → up to 50 earlier vacancies (HR's list only). */
export function usePastPostings(search, enabled = true) {
  const query = search ? `?${new URLSearchParams({ search })}` : "";
  return useQuery({
    queryKey: ["vacancies", "past-postings", search],
    queryFn: () => api.get(`/admin/vacancies/past-postings${query}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** GET /api/admin/vacancies/:id/copy → what a past posting fills (never company, slots or status). */
export function useVacancyCopy(vacancyId) {
  return useQuery({
    queryKey: ["vacancies", "copy", vacancyId],
    queryFn: () => api.get(`/admin/vacancies/${vacancyId}/copy`),
    enabled: Boolean(vacancyId),
  });
}
