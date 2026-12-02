import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 52: reapply rules (System Settings → Reapply rules) and HR's early reapply.

/** GET /api/admin/reapply-rules → { default, companies: [{ companyId, companyName, rule | null }] }. */
export function useReapplyRules() {
  return useQuery({ queryKey: ["reapply-rules"], queryFn: () => api.get("/admin/reapply-rules") });
}

/** GET /api/admin/reapply-rules/companies/:id → { source: "company" | "default", companyName, rule }. */
export function useEffectiveReapplyRule(companyId) {
  return useQuery({
    queryKey: ["reapply-rules", "company", companyId],
    queryFn: () => api.get(`/admin/reapply-rules/companies/${companyId}`),
    enabled: Boolean(companyId),
  });
}

/** PUT the default (companyId null) or a client's rule; `remove` puts a client back on the default rule. */
export function useSaveReapplyRule(companyId) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["reapply-rules"] });
  const path = companyId ? `/admin/reapply-rules/companies/${companyId}` : "/admin/reapply-rules/default";
  return {
    save: useMutation({ mutationFn: (rule) => api.put(path, rule), onSuccess: refresh }),
    remove: useMutation({ mutationFn: () => api.delete(path), onSuccess: refresh }),
  };
}

/** GET /api/admin/applicants/:id/reapply → { companies: [{ companyId, companyName, allowEarly, opensOn, pending }] }. */
export function useApplicantReapply(applicantId) {
  return useQuery({
    queryKey: ["reapply", "applicant", applicantId],
    queryFn: () => api.get(`/admin/applicants/${applicantId}/reapply`),
    enabled: Boolean(applicantId),
  });
}

/** POST /api/admin/applicants/:id/reapply-exceptions { companyId, reason }. */
export function useGrantEarlyReapply(applicantId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.post(`/admin/applicants/${applicantId}/reapply-exceptions`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["reapply", "applicant", applicantId] }),
  });
}
