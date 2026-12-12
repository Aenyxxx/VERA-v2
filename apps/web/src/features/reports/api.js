import { useMutation, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

/**
 * GET /api/admin/reports?… → { tiles, chart, rows, totals } (decision 57; HR and admin). No placeholder data: the
 * previous report's rows have the previous group's fields, so a new report shows the loading state until it arrives.
 */
export function useReport(queryString) {
  return useQuery({
    queryKey: ["reports", queryString],
    queryFn: () => api.get(`/admin/reports?${queryString}`),
  });
}

/** GET /api/admin/reports/export.csv?… → { blob, filename } (the same report; no applicant data at all). */
export function useExportReport() {
  return useMutation({ mutationFn: (queryString) => api.download(`/admin/reports/export.csv?${queryString}`) });
}

/**
 * Decision 64: GET /api/admin/reports/deployed?… → { rows, total }, every deployed applicant of the report's range and
 * filters (names; HR and admin). Only asked for when the report type is Deployed (`enabled`).
 */
export function useDeployedList(queryString, enabled) {
  return useQuery({
    queryKey: ["reports", "deployed", queryString],
    queryFn: () => api.get(`/admin/reports/deployed?${queryString}`),
    enabled,
  });
}

/** Decision 64: GET /api/admin/reports/deployed.csv?… → { blob, filename } (every row of the Deployed list). */
export function useExportDeployed() {
  return useMutation({ mutationFn: (queryString) => api.download(`/admin/reports/deployed.csv?${queryString}`) });
}
