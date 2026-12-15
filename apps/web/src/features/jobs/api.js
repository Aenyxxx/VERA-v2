import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/apiClient";

/**
 * GET /api/applicant/vacancies → open vacancies, agency-branded (no company fields), with meta.facets (decision 47:
 * province / city / job role / employment type counts). Filters: { search, provinceCode, cityCodes, jobRoleId,
 * employmentType, sort }. `enabled` waits for the applicant's profile (the default province).
 * Item 79: recommended jobs come first (rows carry matchedSkillCount / requiredSkillCount); meta.recommended = how many,
 * meta.hasSkills = the applicant has any skill.
 */
export function useJobs({ search = "", provinceCode = "", cityCodes = [], jobRoleId = "", employmentType = "", sort = "newest" }, enabled = true) {
  const query = new URLSearchParams({ search });
  if (provinceCode) query.set("provinceCode", provinceCode);
  if (cityCodes.length > 0) query.set("cityCodes", cityCodes.join(","));
  if (jobRoleId) query.set("jobRoleId", jobRoleId);
  if (employmentType) query.set("employmentType", employmentType);
  query.set("sort", sort);
  query.set("pageSize", "100");
  return useQuery({
    queryKey: ["jobs", "list", query.toString()],
    queryFn: () => api.list(`/applicant/vacancies?${query}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** GET /api/applicant/vacancies/:id → 404 once the vacancy is no longer open. */
export function useJob(id) {
  return useQuery({ queryKey: ["jobs", "detail", id], queryFn: () => api.get(`/applicant/vacancies/${id}`) });
}
