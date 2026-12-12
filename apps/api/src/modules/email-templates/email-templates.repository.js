// SQL for the applicant email templates (decision 55 remainder). Staff only. Functions that write take the transaction
// client first.
import { pool } from "../../db/pool.js";
import { EMAIL_FOOTER_SETTING } from "../../lib/mailer.js";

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

// ---------------------------------------------------------------- item 65: the footer (system_setting email_footer)
// One key, a jsonb string; no row = the default EMAIL_FOOTER (@vera/shared). The table has no updated_at trigger, so
// the upsert sets it.

/** The saved footer with who saved it and when, or null when none is saved (the default applies). */
export async function readFooter(db = pool) {
  const { rows } = await db.query(
    `select s.setting_value #>> '{}' as "footer", s.updated_at as "updatedAt", u.full_name as "updatedByName"
       from public.system_setting s
       left join public.user_account u on u.user_account_id = s.updated_by
      where s.setting_key = $1`,
    [EMAIL_FOOTER_SETTING],
  );
  return rows[0] ?? null;
}

/** The saved footer text, locked for the rest of the transaction, or null when no row exists (nothing to lock). */
export async function lockFooter(client) {
  const { rows } = await client.query(
    `select setting_value #>> '{}' as "footer" from public.system_setting where setting_key = $1 for update`,
    [EMAIL_FOOTER_SETTING],
  );
  return rows[0]?.footer ?? null;
}

/** Saves the footer (creates the key the first time; no migration needed). */
export async function upsertFooter(client, footer, actorId) {
  await client.query(
    `insert into public.system_setting (setting_key, setting_value, description, updated_by)
     values ($1, to_jsonb($2::text), $3, $4::uuid)
     on conflict (setting_key) do update
       set setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = now()`,
    [EMAIL_FOOTER_SETTING, footer, "Item 65: footer under every applicant email; no row = the default text", actorId],
  );
}

/** Restore default: removes the saved footer, so the default from code applies again. */
export async function deleteFooter(client) {
  await client.query(`delete from public.system_setting where setting_key = $1`, [EMAIL_FOOTER_SETTING]);
}
