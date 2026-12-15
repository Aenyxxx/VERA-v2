import { VACANCY_STATUS } from "@vera/shared";

import { versionSkills } from "../../domain/dataVersions.js";
import { notFound } from "../../lib/errors.js";

import {
  countRecommended,
  findMySkills,
  findOpenVacancy,
  listJobFacets,
  listOpenVacancies,
} from "./public-vacancies.repository.js";

/**
 * Applicants see only open vacancies (FR-VAC-04), never one at a company where they failed (BR-19). Decision 47:
 * filters (location, job role, employment type), sort, and meta.facets with the filter counts. Decision 63: the counts
 * take the same filters as the list (each leaves its own out).
 * Item 79: recommended jobs first (the list's order); meta.recommended = how many of the listed jobs are recommended,
 * meta.hasSkills = the applicant's current version has any skill (false = the "Upload a resume" line).
 */
export async function searchOpenVacancies(query, userId) {
  const q = { ...query, openStatus: VACANCY_STATUS.OPEN, userId };
  const [{ rows, total }, recommended, mine, facets] = await Promise.all([
    listOpenVacancies(q),
    countRecommended(q),
    findMySkills(userId),
    listJobFacets(q),
  ]);
  const current = mine && { snapshot: { skills: mine.skills }, matchSections: { skills: mine.sectionSkills } };
  const hasSkills = Boolean(current) && versionSkills(current).length > 0;
  return { data: rows, meta: { page: query.page, pageSize: query.pageSize, total, recommended, hasSkills, facets } };
}

/** A failed-company vacancy answers exactly like a closed one: no hint about the company or the reason. */
export async function getOpenVacancy(vacancyId, userId) {
  const vacancy = await findOpenVacancy(vacancyId, VACANCY_STATUS.OPEN, userId);
  if (!vacancy) throw notFound("This job is no longer open.");
  return vacancy;
}
