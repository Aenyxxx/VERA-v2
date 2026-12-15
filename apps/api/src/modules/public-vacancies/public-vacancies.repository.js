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
// location filter), job role (51) and employment type.
// Decision 63: the list, its total and every filter count use the ONE filter below (FILTER). Each count applies every
// other active filter and leaves its own out (standard faceted counts), so a count always equals the list total after
// that choice. Place counts include the vacancies open to any location.
// Item 79: "Recommended for you" first = the vacancies whose bank skills (job_vacancy_skill) include at least one of the
// applicant's own bank skills (applicant_skill = MAT-06 of their current version, never retroactive). Display and order
// only: no score, no threshold, nothing from matching or WSM. The total and every count keep the one filter unchanged.
import { EMPLOYMENT_TYPES } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { notReapplyBlocked, REAPPLY_SCOPES_PARAM } from "../../domain/eligibility.js";

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

const HAS_CITIES = "exists (select 1 from public.job_vacancy_city c where c.job_vacancy_id = v.job_vacancy_id)";
const ANY_LOCATION = `not ${HAS_CITIES}`;
const SORTS = {
  newest: "v.posted_at desc nulls last, lower(v.job_title)",
  title: "lower(v.job_title), v.posted_at desc nulls last",
};

// Item 79: the applicant's own bank skills = applicant_skill (MAT-06 of their current version), by user ($3 in FILTER
// and in the detail). Only this applicant's rows: $3 is always the signed-in user.
const MY_SKILLS = `select s.skill_id from public.applicant_skill s
                     join public.applicant ap on ap.applicant_id = s.applicant_id
                    where ap.user_account_id = $3`;
// Item 79: per vacancy, its bank skills (required) and how many of them the applicant has (matched). A vacancy not
// linked to the bank (pre-bank typed skills) has no rows: 0 / 0, so it is never recommended.
const SKILL_MATCH = `cross join lateral (
    select count(*)::int as required, (count(*) filter (where j.skill_id in (${MY_SKILLS})))::int as matched
      from public.job_vacancy_skill j where j.job_vacancy_id = v.job_vacancy_id) m`;
// Item 79: recommended (matched > 0) first, by matched skills desc, then matched / required desc. Every other job has
// matched 0 and share 0, so they tie here and keep the chosen sort (SORTS) as before.
const RECOMMENDED_FIRST = "m.matched desc, coalesce(m.matched::numeric / nullif(m.required, 0), 0) desc";

/**
 * Decision 63: the one filter of the applicant job list (open, not blocked by the reapply rule, then the applicant's
 * filters; a null filter parameter = no filter). $1 status, $2 title search, $3 user, $4 reapply scopes (RANK-06),
 * $5 province, $6 cities, $7 job role, $8 employment type (exact, one of EMPLOYMENT_TYPES).
 */
const FILTER = `
  v.status = $1 and ${notReapplyBlocked("$3", "$4")}
  and ($2::text is null or v.job_title ilike $2::text)
  and ($5::text is null or ${ANY_LOCATION}
       or exists (select 1 from public.job_vacancy_city c
                   where c.job_vacancy_id = v.job_vacancy_id and c.province_code = $5::text))
  and ($6::text[] is null or ${ANY_LOCATION}
       or exists (select 1 from public.job_vacancy_city c
                   where c.job_vacancy_id = v.job_vacancy_id and c.city_code = any($6::text[])))
  and ($7::uuid is null or v.job_role_id = $7::uuid)
  and ($8::text is null or v.employment_type = $8::text)`;

/**
 * FILTER's eight parameters. A count leaves its own filter out (`leaveOut`): "location" (province and cities: choosing
 * a province clears the cities), "city", "jobRole" or "employmentType". The list and its total leave nothing out.
 */
function filterParams(q, leaveOut = null) {
  const cityCodes = q.cityCodes ?? [];
  return [
    q.openStatus,
    q.search ? `%${escapeLike(q.search)}%` : null,
    q.userId,
    REAPPLY_SCOPES_PARAM,
    leaveOut === "location" ? null : (q.provinceCode ?? null),
    leaveOut === "location" || leaveOut === "city" || cityCodes.length === 0 ? null : cityCodes,
    leaveOut === "jobRole" ? null : (q.jobRoleId ?? null),
    leaveOut === "employmentType" ? null : q.employmentType || null,
  ];
}

/**
 * Open vacancies matching the filters (FILTER), one page, and their total. `openStatus` comes from @vera/shared.
 * Item 79: each row carries matchedSkillCount / requiredSkillCount; the recommended ones come first (RECOMMENDED_FIRST),
 * ordered in SQL so the grouping holds across pages; the job id last keeps page boundaries stable on exact ties.
 */
export async function listOpenVacancies(q, db = pool) {
  const params = filterParams(q);
  const [{ rows }, { rows: totals }] = await Promise.all([
    db.query(
      `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle",
              left(v.job_description, 200) as "summary",
              v.deployment_location as "deploymentLocation", v.employment_type as "employmentType",
              v.slots_needed as "slotsNeeded", ${ANY_LOCATION} as "anyLocation", v.posted_at as "postedAt",
              m.matched as "matchedSkillCount", m.required as "requiredSkillCount"
         from public.job_vacancy v
         ${SKILL_MATCH}
        where ${FILTER}
        order by ${RECOMMENDED_FIRST}, ${SORTS[q.sort] ?? SORTS.newest}, v.job_vacancy_id
        limit $9 offset $10`,
      [...params, q.pageSize, (q.page - 1) * q.pageSize],
    ),
    db.query(`select count(*)::int as total from public.job_vacancy v where ${FILTER}`, params),
  ]);
  return { rows, total: totals[0].total };
}

/** Item 79: how many of the listed vacancies (FILTER, all pages) are recommended; the same definition as the list. */
export async function countRecommended(q, db = pool) {
  const { rows } = await db.query(
    `select count(*)::int as "recommended"
       from public.job_vacancy v
       ${SKILL_MATCH}
      where ${FILTER} and m.matched > 0`,
    filterParams(q),
  );
  return rows[0].recommended;
}

/**
 * Item 79 (decision E): the skills of the applicant's current data version, as stored (snapshot skills; a backfilled
 * v1 has null skills and its resume's skills section), or null without a version. The caller reads them with
 * versionSkills (domain/dataVersions.js).
 */
export async function findMySkills(userId, db = pool) {
  const { rows } = await db.query(
    `select d.snapshot->'skills' as "skills", d.match_sections->'skills' as "sectionSkills"
       from public.applicant ap
       join public.applicant_data_version d on d.data_version_id = ap.current_data_version_id
      where ap.user_account_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

/**
 * Decision 63: the filter counts, each = the list total after choosing that value.
 * - provinces / cities: the places a vacancy lists, + anyLocation (an any-location vacancy lists no place, so it is
 *   never counted twice); a place without a row counts anyLocation. Cities only for the chosen province.
 * - anyLocation, total: without the location filters (total = "All provinces").
 * - jobRoles: the chosen role stays listed even at 0. employmentTypes: the fixed list only, in its order.
 */
export async function listJobFacets(q, db = pool) {
  const [provinces, cities, totals, jobRoles, employmentTypes] = await Promise.all([
    db.query(
      `select c.province_code as "code", min(c.province_name) as "name", count(distinct v.job_vacancy_id)::int as "count"
         from public.job_vacancy v
         join public.job_vacancy_city c on c.job_vacancy_id = v.job_vacancy_id
        where ${FILTER}
        group by c.province_code
        order by 2`,
      filterParams(q, "location"),
    ),
    q.provinceCode
      ? db.query(
          `select c.city_code as "code", min(c.city_name) as "name", count(*)::int as "count"
             from public.job_vacancy v
             join public.job_vacancy_city c on c.job_vacancy_id = v.job_vacancy_id
            where ${FILTER} and c.province_code = $5::text
            group by c.city_code
            order by 2`,
          filterParams(q, "city"),
        )
      : { rows: [] },
    db.query(
      `select count(*)::int as "total", (count(*) filter (where ${ANY_LOCATION}))::int as "anyLocation"
         from public.job_vacancy v
        where ${FILTER}`,
      filterParams(q, "location"),
    ),
    db.query(
      `with matched as (select v.job_role_id from public.job_vacancy v where ${FILTER})
       select r.job_role_id as "jobRoleId", r.name, count(m.job_role_id)::int as "count"
         from public.job_role r
         left join matched m on m.job_role_id = r.job_role_id
        where m.job_role_id is not null or r.job_role_id = $9::uuid
        group by r.job_role_id, r.name
        order by lower(r.name)`,
      [...filterParams(q, "jobRole"), q.jobRoleId ?? null],
    ),
    db.query(
      `select v.employment_type as "value", count(*)::int as "count"
         from public.job_vacancy v
        where ${FILTER} and v.employment_type = any($9::text[])
        group by v.employment_type
        order by array_position($9::text[], v.employment_type)`,
      [...filterParams(q, "employmentType"), EMPLOYMENT_TYPES],
    ),
  ]);
  const { total, anyLocation } = totals.rows[0];
  const withAnyLocation = (rows) => rows.map((row) => ({ ...row, count: row.count + anyLocation }));
  return {
    provinces: withAnyLocation(provinces.rows),
    cities: withAnyLocation(cities.rows),
    anyLocation,
    total,
    jobRoles: jobRoles.rows,
    employmentTypes: employmentTypes.rows,
  };
}

/**
 * One open vacancy for the job detail page, or null (not open / unknown / failed company for this user). Decision 47:
 * outsideYourCity = the vacancy lists cities and this applicant's city is not one of them (a warning only; the
 * prescreen decides at apply time).
 * Item 79: skillsYouHave = the names of the vacancy's bank skills this applicant has (MY_SKILLS), in the vacancy's order;
 * the page marks those lines of requiredSkills (its text and order stay the same).
 */
export async function findOpenVacancy(vacancyId, openStatus, userId, db = pool) {
  const { rows } = await db.query(
    `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", v.job_description as "jobDescription",
            v.key_responsibilities as "keyResponsibilities", v.required_skills as "requiredSkills",
            coalesce((select array_agg(k.name order by j.sort_order)
                        from public.job_vacancy_skill j
                        join public.skill k on k.skill_id = j.skill_id
                       where j.job_vacancy_id = v.job_vacancy_id and j.skill_id in (${MY_SKILLS})), '{}') as "skillsYouHave",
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
