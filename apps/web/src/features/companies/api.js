import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { vacanciesKey } from "@/features/vacancies/api";
import { api } from "@/lib/apiClient";

export const companiesKey = ["companies"];
const companyKey = (id) => ["companies", "detail", id];

/** GET /api/admin/companies?search= → { data, meta }. pageSize 100: the table paginates on the client. */
export function useCompanies(search) {
  return useQuery({
    queryKey: [...companiesKey, "list", search],
    queryFn: () => api.list(`/admin/companies?search=${encodeURIComponent(search)}&pageSize=100`),
    placeholderData: keepPreviousData, // keep the rows visible while a new search loads
  });
}

const ALL_PAGE_SIZE = 100; // the largest pageSize the API allows (companies.schemas.js listCompaniesQuery)
const ALL_MAX_PAGES = 100; // a guard: never loop forever on a wrong total

/**
 * Every company (decision 59: the Add client account select), by reading GET /api/admin/companies page by page
 * (pageSize 100, the API's maximum) until meta.total rows are in; no API change. Sorted by name like the API; a
 * company seen twice (a row shifting between pages) is kept once. Under ["companies"], so company changes refresh it.
 */
export function useAllCompanies() {
  return useQuery({
    queryKey: [...companiesKey, "all"],
    queryFn: async () => {
      const byId = new Map();
      for (let page = 1; page <= ALL_MAX_PAGES; page += 1) {
        const { data, meta } = await api.list(`/admin/companies?search=&page=${page}&pageSize=${ALL_PAGE_SIZE}`);
        for (const company of data) byId.set(company.companyId, company);
        if (data.length < ALL_PAGE_SIZE || page * ALL_PAGE_SIZE >= meta.total) break;
      }
      return [...byId.values()];
    },
  });
}

/** GET /api/admin/companies/:id → company + counts (FR-COMP-03). */
export function useCompany(id) {
  return useQuery({ queryKey: companyKey(id), queryFn: () => api.get(`/admin/companies/${id}`), enabled: Boolean(id) });
}

export function useCreateCompany() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (company) => api.post("/admin/companies", company),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: companiesKey }),
  });
}

export function useUpdateCompany(id) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (company) => api.patch(`/admin/companies/${id}`, company),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: companiesKey }),
  });
}

/**
 * PATCH /api/admin/companies/:id/client-approval { requiresClientApproval } → { companyId, requiresClientApproval,
 * withdrawn } (decision 59). Refreshes the companies (badge, drawer) and every vacancy query (draft badges, detail
 * cards, Publish): turning it off takes drafts back.
 */
export function useSetClientApproval(id) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requiresClientApproval) => api.patch(`/admin/companies/${id}/client-approval`, { requiresClientApproval }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: companiesKey });
      queryClient.invalidateQueries({ queryKey: vacanciesKey });
    },
  });
}
