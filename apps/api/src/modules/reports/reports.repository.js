// SQL for Recruitment Reports (decision 57; HR and admin). Read-only. One whitelisted query per report type; the text
// is built ONLY from the constants below (the base query of the type + the group map), never from the request, and
// every value is a $n parameter (rule 9). Staff only, so the client company may show (rule 4); no applicant name,
// email, contact number or address is ever selected, except the Deployed list's DEPLOYED_LIST_COLUMNS (decision 64:
// the applicant's full name, nothing else personal). Dates are Philippine calendar days.
import {
  ACCOUNT_STATUS,
  APPLICATION_STATUS,
  BLOCKS_APPLYING_STATUSES,
  ENDORSEMENT_STATUS,
  POOL_AVAILABILITY,
  REPORT_GROUP as G,
  REPORT_NONE,
  REPORT_TYPE as T,
} from "@vera/shared";

import { LONG_QUERY } from "../../db/limits.js";
import { pool } from "../../db/pool.js";
import { freePoolEntry } from "../../domain/pool.js";

// One application → its applicant, vacancy, client and job role (a vacancy made before decision 51 has no job role).
const APPLICATION_JOINS = `
      join public.applicant p on p.applicant_id = a.applicant_id
      join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
      join public.company c on c.company_id = v.company_id
      left join public.job_role jr on jr.job_role_id = v.job_role_id`;

/**
 * The report types. `event` = the date the range and the Month group read; `fixed` = the values bound first
 * ($1, $2, …) for the type's own `where`; `dated` = whether From / To narrow the count.
 */
export const TYPES = {
  // Endorsed applicants: every item of a sent batch counts once, whatever happened to it later (it was sent to the
  // client). endorsement_item has no created_at: its batch's sent_at is written in the same Notify transaction.
  [T.ENDORSED]: {
    event: "e.sent_at",
    from: `public.endorsement_item ei
      join public.endorsement e on e.endorsement_id = ei.endorsement_id
      join public.application a on a.application_id = ei.application_id${APPLICATION_JOINS}`,
    where: "e.status = $1::public.endorsement_status",
    fixed: [ENDORSEMENT_STATUS.SENT],
    // Endorsed = every item; the average is over the items WITH a stored final score (A22), summed in hundredths so
    // it is rounded once, exactly
    measures: `count(*)::int as "count", count(ei.final_score)::int as "scored", coalesce(sum(ei.final_score * 100), 0)::bigint as "finalCents"`,
    dated: true,
  },

  // Prospect pool (A8, A15): free, available pool entries of active, opted-in accounts, NOW (a snapshot; From / To do
  // not apply). The vacancy is the applicant's LAST application's (latest applied_at, ties: application_id desc);
  // LEFT JOIN LATERAL keeps an entry without an application row (it falls under "No job role" / "No client").
  [T.PROSPECT_POOL]: {
    event: "tp.added_at",
    from: `public.talent_pool tp
      join public.applicant p on p.applicant_id = tp.applicant_id
      join public.user_account u on u.user_account_id = p.user_account_id
      left join lateral (select la.job_vacancy_id
                           from public.application la
                          where la.applicant_id = tp.applicant_id
                          order by la.applied_at desc, la.application_id desc
                          limit 1) last on true
      left join public.job_vacancy v on v.job_vacancy_id = last.job_vacancy_id
      left join public.company c on c.company_id = v.company_id
      left join public.job_role jr on jr.job_role_id = v.job_role_id`,
    where: `${freePoolEntry("tp", "$1")}
      and tp.availability = $2::public.pool_availability
      and u.account_status = $3::public.account_status
      and u.talent_pool_opt_in`,
    fixed: [BLOCKS_APPLYING_STATUSES, POOL_AVAILABILITY.AVAILABLE, ACCOUNT_STATUS.ACTIVE],
    measures: `count(*)::int as "count"`,
    dated: false,
  },

  // Deployed: hired applications by the status-change date (the trigger sets it only on a status change, and
  // Deployed is final, decision 37C).
  [T.HIRES]: {
    event: "a.status_changed_at",
    from: `public.application a${APPLICATION_JOINS}`,
    where: "a.status = $1::public.application_status",
    fixed: [APPLICATION_STATUS.HIRED],
    measures: `count(*)::int as "count"`,
    dated: true,
  },

  // Applications (A34): every application made in the range, any status.
  [T.APPLICATIONS]: {
    event: "a.applied_at",
    from: `public.application a${APPLICATION_JOINS}`,
    where: "true",
    fixed: [],
    measures: `count(*)::int as "count"`,
    dated: true,
  },
};

const CITY_LABEL = "case when p.city_code is null then null else concat_ws(', ', p.city, p.province) end";

/** The group map: what each group key selects and groups by (aliases v, c, jr, p). */
export function dimension(key, event) {
  switch (key) {
    case G.JOB_ROLE:
      return { select: `v.job_role_id as "jobRoleId", jr.name as "jobRole"`, groupBy: "v.job_role_id, jr.name" };
    case G.CLIENT:
      return { select: `v.company_id as "companyId", c.company_name as "client"`, groupBy: "v.company_id, c.company_name" };
    case G.CITY:
      return { select: `p.city_code as "cityCode", ${CITY_LABEL} as "city"`, groupBy: `p.city_code, ${CITY_LABEL}` };
    case G.MONTH: {
      const month = `to_char(${event} at time zone 'Asia/Manila', 'YYYY-MM')`;
      return { select: `${month} as "month"`, groupBy: month };
    }
    default:
      throw new Error(`Unknown report group: ${key}`); // unreachable: zod allows only the keys above
  }
}

/** The shared filters, from placeholder $n on: client, "No job role", job role, "No city on profile", city. */
function filterSql(n) {
  return `
      and ($${n}::uuid is null or v.company_id = $${n}::uuid)
      and (not $${n + 1}::boolean or v.job_role_id is null)
      and ($${n + 2}::uuid is null or v.job_role_id = $${n + 2}::uuid)
      and (not $${n + 3}::boolean or p.city_code is null)
      and ($${n + 4}::text is null or p.city_code = $${n + 4}::text)`;
}

function filterValues({ companyId, jobRoleId, cityCode }) {
  return [
    companyId ?? null,
    jobRoleId === REPORT_NONE,
    jobRoleId && jobRoleId !== REPORT_NONE ? jobRoleId : null,
    cityCode === REPORT_NONE,
    cityCode && cityCode !== REPORT_NONE ? cityCode : null,
  ];
}

/**
 * The FROM, WHERE and values of one report type with the filters (its own conditions, the date range when dated, then
 * the shared filters). The count (reportQuery) and the Deployed list (deployedListQuery) both use it, so the list has
 * exactly the records the Deployed count counts (decision 64). Exported for the tests.
 */
export function reportBase(type, filters) {
  const t = TYPES[type];
  let n = t.fixed.length + 1;
  let range = "";
  const values = [...t.fixed];
  if (t.dated) {
    range = `
      and ${t.event} >= ($${n}::date at time zone 'Asia/Manila')
      and ${t.event} < (($${n + 1}::date + 1) at time zone 'Asia/Manila')`;
    values.push(filters.from, filters.to);
    n += 2;
  }
  values.push(...filterValues(filters));
  return { from: t.from, where: `${t.where}${range}${filterSql(n)}`, values };
}

/**
 * The text and values of one report query: `type` counted per combination of `keys` (the group first, then any
 * split column), with the filters. Exported for the tests.
 */
export function reportQuery(type, filters, keys) {
  const t = TYPES[type];
  const dims = keys.map((key) => dimension(key, t.event));
  const base = reportBase(type, filters);
  const sql = `select ${[...dims.map((d) => d.select), t.measures].join(", ")}
     from ${base.from}
    where ${base.where}
    group by ${dims.map((d) => d.groupBy).join(", ")}`;
  return { sql, values: base.values };
}

/**
 * Runs one report query → rows of the group keys + count (+ finalCents for endorsed). Item 87: the 60 s limit, given
 * as pool.query's third argument, which only the pool understands (a transaction client would take it as a callback),
 * so this function takes no db.
 */
export async function countReport(type, filters, keys) {
  const { sql, values } = reportQuery(type, filters, keys);
  const { rows } = await pool.query(sql, values, LONG_QUERY);
  return rows;
}

// Decision 64: the ONLY applicant data the reports select (Deployed list; HR and admin). The full name as the email log
// writes it, the job title, the client and the Philippine day of the deployment; no email, phone, address or ids.
const DEPLOYED_LIST_COLUMNS = `trim(concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.suffix)) as "applicantName",
           v.job_title as "jobTitle", c.company_name as "client",
           to_char(a.status_changed_at at time zone 'Asia/Manila', 'YYYY-MM-DD') as "deployedOn"`;

/**
 * The Deployed list (decision 64): one row per application the Deployed count counts (the same FROM, WHERE and values,
 * from reportBase), newest deployment first. Exported for the tests.
 */
export function deployedListQuery(filters) {
  const base = reportBase(T.HIRES, filters);
  const sql = `select ${DEPLOYED_LIST_COLUMNS}
     from ${base.from}
    where ${base.where}
    order by a.status_changed_at desc, a.application_id`;
  return { sql, values: base.values };
}

/** Runs the Deployed list → [{ applicantName, jobTitle, client, deployedOn }]. Item 87: the 60 s limit (the pool only). */
export async function listDeployed(filters) {
  const { sql, values } = deployedListQuery(filters);
  const { rows } = await pool.query(sql, values, LONG_QUERY);
  return rows;
}
