import { pool } from "../../db/pool.js";

/**
 * The Competency Profile rubric: 3 sections with their items, in display order.
 * HR rates every active item at each interview; vacancies weight the sections (S9b).
 */
export async function listRubric(db = pool) {
  const { rows } = await db.query(
    `select s.section_code as "sectionCode", s.section_name as "sectionName",
            c.competency_id as "competencyId", c.competency_name as "competencyName"
       from public.competency_section s
       join public.competency c on c.section_id = s.competency_section_id and c.is_active
      order by s.sort_order, c.sort_order, c.competency_name`,
  );

  const sections = [];
  for (const row of rows) {
    let section = sections.at(-1);
    if (section?.sectionCode !== row.sectionCode) {
      section = { sectionCode: row.sectionCode, sectionName: row.sectionName, items: [] };
      sections.push(section);
    }
    section.items.push({ competencyId: row.competencyId, competencyName: row.competencyName });
  }
  return sections;
}

// ---------------------------------------------------------------- decision 54: the editable profile (p10)

/**
 * The profile lock (DATABASE_SCHEMA §8). The profile save holds it EXCLUSIVELY and locks no other row of the
 * job_vacancy → applicant → application order; an evaluation takes it SHARED after its application lock, so a save
 * and an evaluation never interleave and cannot deadlock.
 */
export async function lockProfile(client) {
  await client.query("select pg_advisory_xact_lock(hashtext('vera.competency_profile'))");
}

/** Shared form of the profile lock: many evaluations at once, never during a profile save. */
export async function lockProfileShared(client) {
  await client.query("select pg_advisory_xact_lock_shared(hashtext('vera.competency_profile'))");
}

/** The 3 sections with their default weight and active items in order: [{ sectionCode, sectionName, defaultWeight, items: [{ competencyId, name }] }]. */
export async function listProfile(db = pool) {
  const { rows } = await db.query(
    `select s.section_code as "sectionCode", s.section_name as "sectionName", s.default_weight::float as "defaultWeight",
            i.competency_id as "competencyId", i.competency_name as "name"
       from public.competency_section s
       left join public.competency i on i.section_id = s.competency_section_id and i.is_active
      order by s.sort_order, i.sort_order, i.competency_name`,
  );
  const sections = [];
  for (const row of rows) {
    let section = sections.at(-1);
    if (section?.sectionCode !== row.sectionCode) {
      section = { sectionCode: row.sectionCode, sectionName: row.sectionName, defaultWeight: row.defaultWeight, items: [] };
      sections.push(section);
    }
    if (row.competencyId) section.items.push({ competencyId: row.competencyId, name: row.name });
  }
  return sections;
}

/** Every item, active or removed, with its section (competency_name_key is unique ignoring case over all of them). */
export async function listAllItems(client) {
  const { rows } = await client.query(
    `select i.competency_id as "competencyId", i.competency_name as "name", i.is_active as "isActive",
            s.section_code as "sectionCode"
       from public.competency i
       join public.competency_section s on s.competency_section_id = i.section_id`,
  );
  return rows;
}

/** Delete = deactivate: the ratings keep the item (and their own wording). */
export async function deactivateItems(client, ids) {
  await client.query(`update public.competency set is_active = false where competency_id = any($1::uuid[]) and is_active`, [ids]);
}

/**
 * Renames in two steps so a swap of two names never trips competency_name_key: first a temporary name unique to the
 * row ('~tmp:' + its own id; an item's name cannot start with "~"), then the new names. Both statements run in the
 * save's transaction, so a temporary name never survives the commit.
 * @param {{ competencyId: string, name: string }[]} renames
 */
export async function renameItems(client, renames) {
  const ids = renames.map((r) => r.competencyId);
  await client.query(
    `update public.competency set competency_name = '~tmp:' || competency_id::text where competency_id = any($1::uuid[])`,
    [ids],
  );
  await client.query(
    `update public.competency c set competency_name = r.name
       from unnest($1::uuid[], $2::text[]) as r (competency_id, name)
      where c.competency_id = r.competency_id`,
    [ids, renames.map((r) => r.name)],
  );
}

/**
 * New items (one statement). Returns their ids by name (names are unique ignoring case).
 * @param {{ sectionCode: string, name: string, sortOrder: number }[]} items
 */
export async function insertItems(client, items) {
  const { rows } = await client.query(
    `insert into public.competency (competency_name, section_id, sort_order)
     select r.name, s.competency_section_id, r.sort_order
       from unnest($1::text[], $2::text[], $3::smallint[]) as r (section_code, name, sort_order)
       join public.competency_section s on s.section_code = r.section_code
     returning competency_id as "competencyId", competency_name as "name"`,
    [items.map((i) => i.sectionCode), items.map((i) => i.name), items.map((i) => i.sortOrder)],
  );
  return rows;
}

/** The display order of the kept items (one statement; only the rows whose order changes). */
export async function setSortOrders(client, orders) {
  await client.query(
    `update public.competency c set sort_order = r.sort_order
       from unnest($1::uuid[], $2::smallint[]) as r (competency_id, sort_order)
      where c.competency_id = r.competency_id and c.sort_order <> r.sort_order`,
    [orders.map((o) => o.competencyId), orders.map((o) => o.sortOrder)],
  );
}

/** competency_section.default_weight for A, B, C (total 100, checked by the schema). */
export async function setDefaultWeights(client, weights) {
  const codes = Object.keys(weights);
  await client.query(
    `update public.competency_section s set default_weight = r.weight
       from unnest($1::text[], $2::numeric[]) as r (section_code, weight)
      where s.section_code = r.section_code`,
    [codes, codes.map((code) => weights[code])],
  );
}

/**
 * The edit log rows of one save (audit_log, area competency_profile), one statement.
 * @param {{ entityId: string|null, action: string, before: object|null, after: object|null }[]} rows
 */
export async function insertAuditRows(client, { area, actorId, rows }) {
  const json = (value) => (value == null ? null : JSON.stringify(value));
  await client.query(
    `insert into public.audit_log (area, entity_id, action, before_value, after_value, actor_id)
     select $1::text, r.entity_id, r.action, r.before_value, r.after_value, $2::uuid
       from unnest($3::text[], $4::text[], $5::jsonb[], $6::jsonb[]) as r (entity_id, action, before_value, after_value)`,
    [area, actorId, rows.map((r) => r.entityId), rows.map((r) => r.action), rows.map((r) => json(r.before)), rows.map((r) => json(r.after))],
  );
}

/** One page of the edit log, newest first, with the staff member's name (null when the account is gone). */
export async function listAuditLog({ area, limit, offset }, db = pool) {
  const { rows } = await db.query(
    `select l.audit_log_id as "auditLogId", l.action, l.entity_id as "entityId", l.before_value as "before",
            l.after_value as "after", l.created_at as "createdAt", u.full_name as "actorName"
       from public.audit_log l
       left join public.user_account u on u.user_account_id = l.actor_id
      where l.area = $1
      order by l.created_at desc, l.audit_log_id
      limit $2 offset $3`,
    [area, limit, offset],
  );
  const { rows: count } = await db.query(`select count(*)::int as total from public.audit_log where area = $1`, [area]);
  return { rows, total: count[0]?.total ?? 0 };
}
