// SQL for the skills bank (decision 50 Part A). Writes take the transaction client first.
import { VACANCY_STATUS } from "@vera/shared";

import { pool } from "../../db/pool.js";

const escapeLike = (text) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/** Every write starts with this lock, so the name / alias rules that span two tables cannot race. */
export async function lockSkillsBank(client) {
  await client.query("select pg_advisory_xact_lock(hashtext('vera.skills_bank'))");
}

const SKILL_COLUMNS = `
  s.skill_id as "skillId", s.name, s.skill_category_id as "categoryId", c.name as "categoryName",
  s.is_active as "isActive",
  coalesce((select array_agg(a.alias order by lower(a.alias)) from public.skill_alias a where a.skill_id = s.skill_id),
           '{}') as aliases,
  (select count(*)::int from public.job_vacancy_skill j where j.skill_id = s.skill_id) as "vacancyCount"`;

/**
 * One page of skills (name or alias contains the search, ignoring case) with their category, aliases, how many
 * vacancies use them and up to 3 of those job titles.
 * @param {{ search: string, categoryId?: string, status: "active"|"inactive"|"all", page: number, pageSize: number }} q
 */
export async function listSkills(q, db = pool) {
  const filters = [
    q.search ? `%${escapeLike(q.search)}%` : null,
    q.categoryId ?? null,
    q.status === "all" ? null : q.status === "active",
  ];
  const where = `
     from public.skill s
     join public.skill_category c on c.skill_category_id = s.skill_category_id
    where ($1::text is null or s.name ilike $1
           or exists (select 1 from public.skill_alias a where a.skill_id = s.skill_id and a.alias ilike $1))
      and ($2::uuid is null or s.skill_category_id = $2::uuid)
      and ($3::boolean is null or s.is_active = $3::boolean)`;
  const [page, count] = await Promise.all([
    db.query(
      `select ${SKILL_COLUMNS},
              array(select t.job_title from (select distinct v.job_title
                                               from public.job_vacancy_skill j
                                               join public.job_vacancy v on v.job_vacancy_id = j.job_vacancy_id
                                              where j.skill_id = s.skill_id) t
                     order by t.job_title limit 3) as "jobTitles"
       ${where}
        order by lower(s.name)
        limit $4 offset $5`,
      [...filters, q.pageSize, (q.page - 1) * q.pageSize],
    ),
    db.query(`select count(*)::int as total ${where}`, filters),
  ]);
  return { rows: page.rows, total: count.rows[0].total };
}

/** The page's tiles. A vacancy "not linked" has no bank skill yet (made before the bank); archived ones are left out. */
export async function skillsSummary(db = pool) {
  const { rows } = await db.query(
    `select (select count(*)::int from public.skill where is_active) as "activeSkills",
            (select count(*)::int from public.skill where not is_active) as "inactiveSkills",
            (select count(*)::int from public.skill_category) as categories,
            (select count(distinct job_vacancy_id)::int from public.job_vacancy_skill) as "vacanciesUsing",
            (select count(*)::int from public.job_vacancy v
              where v.status <> $1::public.vacancy_status
                and not exists (select 1 from public.job_vacancy_skill j where j.job_vacancy_id = v.job_vacancy_id))
              as "vacanciesNotLinked"`,
    [VACANCY_STATUS.ARCHIVED],
  );
  return rows[0];
}

/** Active skills for the vacancy picker: all of them (browse) or those whose name or alias contains the search. */
export async function listSkillOptions({ search, limit }, db = pool) {
  const { rows } = await db.query(
    `select s.skill_id as "skillId", s.name, c.skill_category_id as "categoryId", c.name as "categoryName"
       from public.skill s
       join public.skill_category c on c.skill_category_id = s.skill_category_id
      where s.is_active
        and ($1::text is null or s.name ilike $1
             or exists (select 1 from public.skill_alias a where a.skill_id = s.skill_id and a.alias ilike $1))
      order by lower(c.name), lower(s.name)
      limit $2`,
    [search ? `%${escapeLike(search)}%` : null, limit + 1], // one extra row tells whether the list was cut
  );
  return rows;
}

export async function findSkill(skillId, db = pool) {
  const { rows } = await db.query(
    `select ${SKILL_COLUMNS}
       from public.skill s
       join public.skill_category c on c.skill_category_id = s.skill_category_id
      where s.skill_id = $1::uuid`,
    [skillId],
  );
  return rows[0] ?? null;
}

/** The vacancies that use a skill (newest first), for the panel. */
export async function listSkillVacancies(skillId, db = pool) {
  const { rows } = await db.query(
    `select v.job_vacancy_id as "vacancyId", v.job_title as "jobTitle", co.company_name as "companyName", v.status
       from public.job_vacancy_skill j
       join public.job_vacancy v on v.job_vacancy_id = j.job_vacancy_id
       join public.company co on co.company_id = v.company_id
      where j.skill_id = $1::uuid
      order by v.created_at desc`,
    [skillId],
  );
  return rows;
}

export async function listCategories(db = pool) {
  const { rows } = await db.query(
    `select c.skill_category_id as "categoryId", c.name,
            (select count(*)::int from public.skill s where s.skill_category_id = c.skill_category_id) as "skillCount"
       from public.skill_category c
      order by c.sort_order, lower(c.name)`,
  );
  return rows;
}

export async function findCategoryByName(db, name) {
  const { rows } = await db.query(
    `select skill_category_id as "categoryId", name from public.skill_category where lower(name) = lower($1)`,
    [name],
  );
  return rows[0] ?? null;
}

export async function categoryExists(db, categoryId) {
  const { rows } = await db.query("select 1 from public.skill_category where skill_category_id = $1::uuid", [categoryId]);
  return rows.length > 0;
}

export async function insertCategory(client, name) {
  const { rows } = await client.query(
    `insert into public.skill_category (name) values ($1) returning skill_category_id as "categoryId", name`,
    [name],
  );
  return rows[0];
}

/** Skill names (lower case) among `keys`, other than `exceptSkillId`. */
export async function skillNamesIn(db, keys, exceptSkillId = null) {
  if (keys.length === 0) return [];
  const { rows } = await db.query(
    `select lower(name) as key from public.skill where lower(name) = any($1::text[]) and skill_id is distinct from $2::uuid`,
    [keys, exceptSkillId],
  );
  return rows.map((r) => r.key);
}

/** Aliases (lower case) among `keys` that belong to a skill other than `exceptSkillId`. */
export async function aliasesIn(db, keys, exceptSkillId = null) {
  if (keys.length === 0) return [];
  const { rows } = await db.query(
    `select lower(alias) as key from public.skill_alias
      where lower(alias) = any($1::text[]) and skill_id is distinct from $2::uuid`,
    [keys, exceptSkillId],
  );
  return rows.map((r) => r.key);
}

export async function insertSkill(client, { name, categoryId, createdBy }) {
  const { rows } = await client.query(
    `insert into public.skill (name, skill_category_id, created_by) values ($1, $2::uuid, $3::uuid)
     returning skill_id as "skillId"`,
    [name, categoryId, createdBy],
  );
  return rows[0].skillId;
}

export async function updateSkill(client, skillId, { name, categoryId }) {
  const { rowCount } = await client.query(
    `update public.skill set name = $2, skill_category_id = $3::uuid where skill_id = $1::uuid`,
    [skillId, name, categoryId],
  );
  return rowCount > 0;
}

export async function insertAliases(client, skillId, aliases) {
  for (const alias of aliases) {
    await client.query("insert into public.skill_alias (skill_id, alias) values ($1::uuid, $2)", [skillId, alias]);
  }
}

export async function deleteAliases(client, skillId) {
  await client.query("delete from public.skill_alias where skill_id = $1::uuid", [skillId]);
}

export async function setSkillActive(client, skillId, isActive) {
  const { rowCount } = await client.query("update public.skill set is_active = $2 where skill_id = $1::uuid", [skillId, isActive]);
  return rowCount > 0;
}

export async function countSkillVacancies(client, skillId) {
  const { rows } = await client.query("select count(*)::int as n from public.job_vacancy_skill where skill_id = $1::uuid", [skillId]);
  return rows[0].n;
}

/** Decision 51: how many vacancy templates use the skill (their FK is restrict too). */
export async function countSkillTemplates(client, skillId) {
  const { rows } = await client.query(
    "select count(*)::int as n from public.vacancy_template_skill where skill_id = $1::uuid",
    [skillId],
  );
  return rows[0].n;
}

export async function deleteSkill(client, skillId) {
  const { rowCount } = await client.query("delete from public.skill where skill_id = $1::uuid", [skillId]);
  return rowCount > 0;
}

/** The whole bank in lower-case lookups, for the import plan. */
export async function loadBank(db = pool) {
  const [skills, aliases, categories] = await Promise.all([
    db.query(
      `select s.skill_id as "skillId", s.name, c.name as "categoryName" from public.skill s
         join public.skill_category c on c.skill_category_id = s.skill_category_id`,
    ),
    db.query(`select skill_id as "skillId", alias from public.skill_alias`),
    db.query(`select skill_category_id as "categoryId", name from public.skill_category`),
  ]);
  return { skills: skills.rows, aliases: aliases.rows, categories: categories.rows };
}
