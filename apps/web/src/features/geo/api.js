import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

// Decision 46: PSGC reference lists (they change once a quarter at most), kept for the whole session.
const forever = { staleTime: Infinity, gcTime: Infinity };

/** GET /api/geo/provinces → [{ code, name }] (Metro Manila = NCR, A10). */
export function useProvinces() {
  return useQuery({ queryKey: ["geo", "provinces"], queryFn: () => api.get("/geo/provinces"), ...forever });
}

/** GET /api/geo/provinces/:code/cities → [{ code, name }], once a province is chosen. */
export function useCities(provinceCode) {
  return useQuery({
    queryKey: ["geo", "cities", provinceCode],
    queryFn: () => api.get(`/geo/provinces/${provinceCode}/cities`),
    enabled: Boolean(provinceCode),
    ...forever,
  });
}

/** GET /api/geo/cities/:code/barangays → [{ code, name }], once a city / municipality is chosen. */
export function useBarangays(cityCode) {
  return useQuery({
    queryKey: ["geo", "barangays", cityCode],
    queryFn: () => api.get(`/geo/cities/${cityCode}/barangays`),
    enabled: Boolean(cityCode),
    ...forever,
  });
}
