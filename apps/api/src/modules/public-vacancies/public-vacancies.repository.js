// Applicant-facing vacancy queries.
//
// What applicants may see is an explicit allow-list of columns:
// - Never the client company (CLAUDE.md rule 4, PRD FR-VAC-04 / BR-16): no company columns, no join to company.
// - Never the age range or gender requirement: RA 10911 (Anti-Age Discrimination in Employment Act) prohibits
//   job notices that state age preferences, and gender preferences raise similar anti-discrimination concerns.
//   Both are still enforced at apply time (prescreen, S11) and named in the prescreen_failed notification.
// - Never a vacancy its reapply rule blocks for this applicant (RANK-06, decision 52; was the 1-year rule of BR-19):
//   it is left out of the list and the counts, and the detail answers like a closed job (no date, no reason: it would
//   tie the job to the client that turned them down). The check compares job_vacancy.company_id only.
// Decision 47 (p5): location filters (deployment cities, job_vacancy_city; no rows = any location, which matches every
// location filter), job role (51) and employment type; facet counts over every vacancy the applicant may see.
import { pool } from "../../db/pool.js";
import { notReapplyBlocked, REAPPLY_SCOPES_PARAM } from "../../domain/eligibility.js";

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

const HAS_CITIES = "exists (select 1 from public.job_vacancy_city c where c.job_vacancy_id = v.job_vacancy_id)";
const ANY_LOCATION = `not ${HAS_CITIES}`;
const SORTS = {
  newest: "v.posted_at desc nulls last, lower(v.job_title)",
  title: "lower(v.job_title), v.posted_at desc nulls last",
};

/**
 * Open vacancies matching the filters, minus failed-company vacancies for this user. `openStatus` comes from
 * @vera/shared. $1 status, $2 title search, $3 user, $4 failed statuses, $5 province, $6 cities, $7 job role,
 * $8 employment type.
 */
export async function listOpenVacancies(q, db = pool) {
  const cityCodes = q.cityCodes ?? [];
  const filter = [
    q.openStatus,
    q.search ? `%${escapeLike(q.search)}%` : null,
    q.userId,
    REAPPLY_SCOPES_PARAM,
    q.provinceCode ?? null,
    cityCodes.length > 0 ? cityCodes : null,
    q.jobRoleId ?? null,
    q.employmentType || null,
  ];
  const where = `
    where v.status = $1 and ${notReapplyBlocked("$3", "$4")}
      and ($2::text is null or v.job_title ilike $2::text)
      and ($5::text is null or ${ANY_LOCATION}
           or exists (select 1 from public.job_vacancy_city c
                       where c.job_vacancy_id = v.job_vacancy_id and c.province_code = $5::text))
      and ($6::text[] is null or ${ANY_LOCATION}
           or exists (select 1 from public.job_vacancy_city c
                       where c.job_vacancy_id = v.job_vacancy_id and c.city_code = any($6::text[])))
      and ($7::uuid is null or v.job_role_id = $7::uuid)
      and ($8::text is null or lower(btrim(v.employment_type)) = lower(btrim($8::text)))`;
  const [{ rows }, { rows: totals }] = await Promise.all([
    db.query(
      `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle",
              left(v.job_description, 200) as "summary",
              v.deployment_location as "deploymentLocation", v.employment_type as "employmentType",
              v.slots_needed as "slotsNeeded", ${ANY_LOCATION} as "anyLocation", v.posted_at as "postedAt"
         from public.job_vacancy v
        ${where}
        order by ${SORTS[q.sort] ?? SORTS.newest}
        limit $9 offset $10`,
      [...filter, q.pageSize, (q.page - 1) * q.pageSize],
    ),
    db.query(`select count(*)::int as total from public.job_vacancy v ${where}`, filter),
  ]);
  return { rows, total: totals[0].total };
}

/**
 * Decision 47: the filter counts, over every open vacancy this applicant may see (the other filters do not change
 * them). Provinces and cities count the vacancies that list them; anyLocation counts those with no cities; total = all.
 * Cities are listed only for the chosen province. $1 status, $2 user, $3 failed statuses, $4 province.
 */
export async function listJobFacets({ openStatus, userId, provinceCode }, db = pool) {
  const visible = `v.status = $1 and ${notReapplyBlocked("$2", "$3")}`;
  const params = [openStatus, userId, REAPPLY_SCOPES_PARAM];
  const [provinces, cities, totals, jobRoles, employmentTypes] = await Promise.all([
    db.query(
      `select c.province_code as "code", min(c.province_name) as "name", count(distinct v.job_vacancy_id)::int as "count"
         from public.job_vacancy v
         join public.job_vacancy_city c on c.job_vacancy_id = v.job_vacancy_id
        where ${visible}
        group by c.province_code
        order by 2`,
      params,
    ),
    provinceCode
      ? db.query(
          `select c.city_code as "code", min(c.city_name) as "name", count(*)::int as "count"
             from public.job_vacancy v
             join public.job_vacancy_city c on c.job_vacancy_id = v.job_vacancy_id
            where ${visible} and c.province_code = $4::text
            group by c.city_code
            order by 2`,
          [...params, provinceCode],
        )
      : { rows: [] },
    db.query(
      `select count(*)::int as "total", (count(*) filter (where ${ANY_LOCATION}))::int as "anyLocation"
         from public.job_vacancy v
        where ${visible}`,
      params,
    ),
    db.query(
      `select r.job_role_id as "jobRoleId", r.name, count(*)::int as "count"
         from public.job_vacancy v
         join public.job_role r on r.job_role_id = v.job_role_id
        where ${visible}
        group by r.job_role_id, r.name
        order by lower(r.name)`,
      params,
    ),
    db.query(
      `select min(btrim(v.employment_type)) as "value", count(*)::int as "count"
         from public.job_vacancy v
        where ${visible} and nullif(btrim(v.employment_type), '') is not null
        group by lower(btrim(v.employment_type))
        order by 1`,
      params,
    ),
  ]);
  return {
    provinces: provinces.rows,
    cities: cities.rows,
    anyLocation: totals.rows[0].anyLocation,
    total: totals.rows[0].total,
    jobRoles: jobRoles.rows,
    employmentTypes: employmentTypes.rows,
  };
}

/**
 * One open vacancy for the job detail page, or null (not open / unknown / failed company for this user). Decision 47:
 * outsideYourCity = the vacancy lists cities and this applicant's city is not one of them (a warning only; the
 * prescreen decides at apply time).
 */
export async function findOpenVacancy(vacancyId, openStatus, userId, db = pool) {
  const { rows } = await db.query(
    `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", v.job_description as "jobDescription",
            v.key_responsibilities as "keyResponsibilities", v.required_skills as "requiredSkills",
            v.experience_requirement as "experienceRequirement",
            v.min_education_level as "minEducationLevel", v.min_height_cm::float as "minHeightCm",
            v.deployment_location as "deploymentLocation", v.employment_type as "employmentType",
            v.posted_at as "postedAt", ${ANY_LOCATION} as "anyLocation",
            (${HAS_CITIES}
             and not exists (select 1 from public.job_vacancy_city c
                               join public.applicant ap on ap.city_code = c.city_code
                              where c.job_vacancy_id = v.job_vacancy_id and ap.user_account_id = $3)) as "outsideYourCity"
       from public.job_vacancy v
      where v.job_vacancy_id = $1 and v.status = $2 and ${notReapplyBlocked("$3", "$4")}`,
    [vacancyId, openStatus, userId, REAPPLY_SCOPES_PARAM],
  );
  return rows[0] ?? null;
}
