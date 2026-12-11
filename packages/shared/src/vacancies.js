// Decision 63: the fixed employment types. The applicant job list filters and counts them by exact value; the vacancy
// form chooses from them and the API accepts only these (decision 67). A vacancy saved before the list keeps its text
// until its next save, but never shows under a filter.
export const EMPLOYMENT_TYPES = Object.freeze(["Full-time", "Part-time", "Contractual", "Project-based", "Seasonal"]);

/**
 * Decision 67: the deployment location line, from the vacancy's deployment cities (decision 47). The API writes it to
 * job_vacancy.deployment_location when a draft is saved; the vacancy form shows the same line as a preview. Built from
 * the PSGC city and province names only, never the company (CLAUDE.md rule 4).
 * "City of Baliwag, Bulacan" for one city; "A, B, Bulacan" for up to 3 in one province; else "A, Bulacan and N more";
 * null for no cities (any location: the applicant card shows its own "Any location" tag).
 * @param {{ cityName: string, provinceCode: string, provinceName: string }[]} cities in the chosen order
 * @returns {string | null}
 */
export function deploymentLocationLine(cities) {
  if (cities.length === 0) return null;
  const [first] = cities;
  const oneProvince = cities.every((c) => c.provinceCode === first.provinceCode);
  if (oneProvince && cities.length <= 3) return `${cities.map((c) => c.cityName).join(", ")}, ${first.provinceName}`;
  return `${first.cityName}, ${first.provinceName} and ${cities.length - 1} more`;
}
