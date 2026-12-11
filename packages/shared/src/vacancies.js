// Decision 63: the fixed employment types. The applicant job list filters and counts them by exact value; the vacancy
// form chooses from them (decision 67). A vacancy saved before the list keeps its text, but never shows as a filter.
export const EMPLOYMENT_TYPES = Object.freeze(["Full-time", "Part-time", "Contractual", "Project-based", "Seasonal"]);
