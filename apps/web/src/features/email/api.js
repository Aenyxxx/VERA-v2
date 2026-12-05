import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 55 remainder (A14 HR and admin): System Settings → Email templates and Email log.
export const emailTemplatesKey = ["email-templates"];

/** GET /api/admin/email-templates → the 27 applicant notice types with their wrapper text and Active / Off. */
export function useEmailTemplates() {
  return useQuery({ queryKey: emailTemplatesKey, queryFn: () => api.get("/admin/email-templates") });
}

function useTemplateMutation(mutationFn) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: emailTemplatesKey }) });
}

/** PUT /api/admin/email-templates/:key { subject, body } */
export function useSaveEmailTemplate() {
  return useTemplateMutation(({ templateKey, subject, body }) => api.put(`/admin/email-templates/${templateKey}`, { subject, body }));
}

/** POST /api/admin/email-templates/:key/reset → the default wrapper (@vera/shared DEFAULT_EMAIL_TEMPLATE). */
export function useResetEmailTemplate() {
  return useTemplateMutation((templateKey) => api.post(`/admin/email-templates/${templateKey}/reset`, {}));
}

/** PATCH /api/admin/email-templates/:key/status { isActive } → { …, pendingNotSent } */
export function useSetEmailTemplateStatus() {
  return useTemplateMutation(({ templateKey, isActive }) => api.patch(`/admin/email-templates/${templateKey}/status`, { isActive }));
}

/** POST /api/admin/email-templates/:key/preview { subject, body } → { subject, text } (read-only, sample values). */
export function usePreviewEmailTemplate() {
  return useMutation({ mutationFn: ({ templateKey, subject, body }) => api.post(`/admin/email-templates/${templateKey}/preview`, { subject, body }) });
}

/** The query string of the log filters (empty values left out); the list adds page and pageSize. */
export function logQueryString({ status, from, to, vacancyId, applicationId, q }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ status, from, to, vacancyId, applicationId, q })) {
    if (value) query.set(key, value);
  }
  return query;
}

/** GET /api/admin/email-log?…&page=&pageSize= → { data, meta: { page, pageSize, total } } */
export function useEmailLog(filters, { page, pageSize }) {
  const query = logQueryString(filters);
  query.set("page", String(page));
  query.set("pageSize", String(pageSize));
  return useQuery({
    queryKey: ["email-log", { ...filters, page, pageSize }],
    queryFn: () => api.list(`/admin/email-log?${query}`),
    placeholderData: keepPreviousData,
  });
}

/** GET /api/admin/email-log/export.csv?… → { blob, filename } (the same filters; no email column). */
export function useExportEmailLog() {
  return useMutation({
    mutationFn: (filters) => {
      const query = logQueryString(filters).toString();
      return api.download(`/admin/email-log/export.csv${query ? `?${query}` : ""}`);
    },
  });
}
