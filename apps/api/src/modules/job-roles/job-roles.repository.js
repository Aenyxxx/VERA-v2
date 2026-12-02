// SQL for job roles (decision 51). Writes take the transaction client first.
import { pool } from "../../db/pool.js";

const ROLE_COLUMNS = `
  r.job_role_id as "jobRoleId", r.name, r.is_active as "isActive",
  (select count(*)::int from public.vacancy_template t where t.job_role_id = r.job_role_id) as "templateCount",
  (select count(*)::int from public.job_vacancy v where v.job_role_id = r.job_role_id) as "vacancyCount"`;

/** Every job role (or only active / inactive ones), by name, with how many templates and vacancies use it. */
export async function listJobRoles({ status }, db = pool) {
  const { rows } = await db.query(
    `select ${ROLE_COLUMNS}
       from public.job_role r
      where ($1::boolean is null or r.is_active = $1::boolean)
      order by lower(r.name)`,
    [status === "all" ? null : status === "active"],
  );
  return rows;
}

export async function findJobRoleRow(jobRoleId, db = pool) {
  const { rows } = await db.query(`select ${ROLE_COLUMNS} from public.job_role r where r.job_role_id = $1::uuid`, [jobRoleId]);
  return rows[0] ?? null;
}

/** The role's name and whether it is active (vacancy and template checks), or null. */
export async function findJobRole(db, jobRoleId) {
  const { rows } = await db.query(
    `select job_role_id as "jobRoleId", name, is_active as "isActive" from public.job_role where job_role_id = $1::uuid`,
    [jobRoleId],
  );
  return rows[0] ?? null;
}

export async function findJobRoleByName(db, name) {
  const { rows } = await db.query(
    `select job_role_id as "jobRoleId", name from public.job_role where lower(name) = lower($1)`,
    [name],
  );
  return rows[0] ?? null;
}

export async function insertJobRole(client, { name, createdBy }) {
  const { rows } = await client.query(
    `insert into public.job_role (name, created_by) values ($1, $2::uuid) returning job_role_id as "jobRoleId"`,
    [name, createdBy],
  );
  return rows[0].jobRoleId;
}

export async function renameJobRole(client, jobRoleId, name) {
  const { rowCount } = await client.query("update public.job_role set name = $2 where job_role_id = $1::uuid", [jobRoleId, name]);
  return rowCount > 0;
}

export async function setJobRoleActive(client, jobRoleId, isActive) {
  const { rowCount } = await client.query("update public.job_role set is_active = $2 where job_role_id = $1::uuid", [
    jobRoleId,
    isActive,
  ]);
  return rowCount > 0;
}
