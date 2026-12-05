// SQL for the applicant email templates (decision 55 remainder). Staff only. Functions that write take the transaction
// client first.
import { pool } from "../../db/pool.js";

const COLUMNS = `t.template_key as "templateKey", t.subject, t.body, t.is_active as "isActive", t.updated_at as "updatedAt"`;

/** The templates of the given types, with the name of the staff member who last edited each (null = never / removed). */
export async function listTemplates(keys, db = pool) {
  const { rows } = await db.query(
    `select ${COLUMNS}, u.full_name as "updatedByName"
       from public.email_template t
       left join public.user_account u on u.user_account_id = t.updated_by
      where t.template_key = any($1::text[])`,
    [keys],
  );
  return rows;
}

/** One template, locked for the rest of the transaction (a save, a reset and an on / off never interleave). */
export async function lockTemplate(client, key) {
  const { rows } = await client.query(
    `select ${COLUMNS} from public.email_template t where t.template_key = $1 for update`,
    [key],
  );
  return rows[0] ?? null;
}

/** New subject and body (the save and the reset). updated_at comes from the set_updated_at trigger. */
export async function updateTemplate(client, key, { subject, body }, actorId) {
  await client.query(
    `update public.email_template set subject = $2, body = $3, updated_by = $4::uuid where template_key = $1`,
    [key, subject, body, actorId],
  );
}

/** Active / Off. Off = notify() queues no email for this type and the worker skips the ones already pending. */
export async function setTemplateActive(client, key, isActive, actorId) {
  await client.query(`update public.email_template set is_active = $2, updated_by = $3::uuid where template_key = $1`, [
    key,
    isActive,
    actorId,
  ]);
}

/** Emails of this type still waiting to be sent (turned Off, they are not sent: the worker marks them not_required). */
export async function countPending(client, key) {
  const { rows } = await client.query(
    `select count(*)::int as pending from public.notification where notification_type = $1 and email_status = 'pending'`,
    [key],
  );
  return rows[0]?.pending ?? 0;
}
