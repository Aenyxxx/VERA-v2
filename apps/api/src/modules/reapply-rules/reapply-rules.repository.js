// SQL for reapply rules (decision 52). Writes take the transaction client first.
import { pool } from "../../db/pool.js";

const RULE_COLUMNS = `
  r.wait_value as "waitValue", r.wait_unit as "waitUnit", r.applies_to as "appliesTo",
  r.counts_from as "countsFrom", r.allow_early_reapply as "allowEarly"`;

/** The stored default rule (system_setting default_reapply_rule), or null when the row is missing. */
export async function findDefaultRuleRow(db = pool) {
  const { rows } = await db.query(
    "select setting_value as \"value\" from public.system_setting where setting_key = 'default_reapply_rule'",
  );
  return rows[0]?.value ?? null;
}

export async function saveDefaultRule(client, rule, userId) {
  await client.query(
    `insert into public.system_setting (setting_key, setting_value, description, updated_by)
     values ('default_reapply_rule', $1::jsonb,
             'Decision 52: reapply rule for clients without their own rule; copied into each new vacancy', $2::uuid)
     on conflict (setting_key) do update
       set setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = now()`,
    [JSON.stringify(rule), userId],
  );
}

/** Every client with its own rule, or rule null (= the default), by name. */
export async function listCompanyRules(db = pool) {
  const { rows } = await db.query(
    `select c.company_id as "companyId", c.company_name as "companyName", (r.company_id is not null) as "hasRule",
            ${RULE_COLUMNS}
       from public.company c
       left join public.company_reapply_rule r on r.company_id = c.company_id
      order by lower(c.company_name)`,
  );
  return rows;
}

/** One client and its own rule (hasRule false = uses the default), or null for an unknown company. */
export async function findCompanyRule(companyId, db = pool) {
  const { rows } = await db.query(
    `select c.company_id as "companyId", c.company_name as "companyName", (r.company_id is not null) as "hasRule",
            ${RULE_COLUMNS}
       from public.company c
       left join public.company_reapply_rule r on r.company_id = c.company_id
      where c.company_id = $1::uuid`,
    [companyId],
  );
  return rows[0] ?? null;
}

export async function upsertCompanyRule(client, companyId, rule, userId) {
  await client.query(
    `insert into public.company_reapply_rule
       (company_id, wait_value, wait_unit, applies_to, counts_from, allow_early_reapply, updated_by)
     values ($1::uuid, $2, $3::public.reapply_wait_unit, $4::public.reapply_scope, $5::public.reapply_counts_from, $6, $7::uuid)
     on conflict (company_id) do update
       set wait_value = excluded.wait_value, wait_unit = excluded.wait_unit, applies_to = excluded.applies_to,
           counts_from = excluded.counts_from, allow_early_reapply = excluded.allow_early_reapply,
           updated_by = excluded.updated_by`,
    [companyId, rule.waitValue, rule.waitUnit, rule.appliesTo, rule.countsFrom, rule.allowEarly, userId],
  );
}

export async function deleteCompanyRule(client, companyId) {
  await client.query("delete from public.company_reapply_rule where company_id = $1::uuid", [companyId]);
}
