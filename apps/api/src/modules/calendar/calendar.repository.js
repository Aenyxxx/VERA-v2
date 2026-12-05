// SQL for decision 53 (Google Calendar connection and the calendar / interview-default settings). The connection is
// one row (connection_id = 1). The encrypted refresh token is read only by calendar.service, never returned to a route.
import { pool } from "../../db/pool.js";

/** The one connection row with the name of the admin who connected it, or null. */
export async function findConnection(db = pool) {
  const { rows } = await db.query(
    `select c.account_email as "accountEmail", c.refresh_token_encrypted as "refreshTokenEncrypted",
            c.calendar_id as "calendarId", c.scopes, c.connected_by as "connectedBy",
            coalesce(u.full_name, u.email) as "connectedByName", c.connected_at as "connectedAt",
            c.last_ok_at as "lastOkAt", c.last_error as "lastError"
       from public.google_calendar_connection c
       left join public.user_account u on u.user_account_id = c.connected_by
      where c.connection_id = 1`,
  );
  return rows[0] ?? null;
}

/** Connect or Change account: replaces the row (new token, new time, errors cleared). */
export async function saveConnection({ accountEmail, refreshTokenEncrypted, scopes, connectedBy }, db = pool) {
  await db.query(
    `insert into public.google_calendar_connection
       (connection_id, account_email, refresh_token_encrypted, calendar_id, scopes, connected_by, connected_at, last_ok_at, last_error)
     values (1, $1, $2, 'primary', $3, $4::uuid, now(), now(), null)
     on conflict (connection_id) do update
       set account_email = excluded.account_email, refresh_token_encrypted = excluded.refresh_token_encrypted,
           calendar_id = excluded.calendar_id, scopes = excluded.scopes, connected_by = excluded.connected_by,
           connected_at = excluded.connected_at, last_ok_at = excluded.last_ok_at, last_error = null`,
    [accountEmail, refreshTokenEncrypted, scopes, connectedBy],
  );
}

export async function deleteConnection(db = pool) {
  const { rowCount } = await db.query("delete from public.google_calendar_connection where connection_id = 1");
  return rowCount === 1;
}

/** A Google call worked: last_ok_at = now, the last error is cleared. */
export async function markCalendarOk(db = pool) {
  await db.query("update public.google_calendar_connection set last_ok_at = now(), last_error = null where connection_id = 1");
}

/** A Google call failed: a short code only (e.g. "invalid_grant", "unreachable 503"), never a message or a token. */
export async function markCalendarError(code, db = pool) {
  await db.query("update public.google_calendar_connection set last_error = $1 where connection_id = 1", [
    String(code).slice(0, 200),
  ]);
}

/** One system_setting value, or null when the row is missing. */
export async function readSetting(key, db = pool) {
  const { rows } = await db.query('select setting_value as "value" from public.system_setting where setting_key = $1', [key]);
  return rows[0]?.value ?? null;
}

/**
 * Merges keys into a jsonb object setting (one statement, so two saves never undo each other's other keys).
 * `base` is the full default object used when the row is missing.
 */
export async function mergeSetting(key, patch, base, description, userId, db = pool) {
  await db.query(
    `insert into public.system_setting (setting_key, setting_value, description, updated_by)
     values ($1, $2::jsonb || $3::jsonb, $4, $5::uuid)
     on conflict (setting_key) do update
       set setting_value = public.system_setting.setting_value || $3::jsonb,
           updated_by = excluded.updated_by, updated_at = now()`,
    [key, JSON.stringify(base), JSON.stringify(patch), description, userId],
  );
}

/** Replaces a setting value (the reminder list). */
export async function replaceSetting(key, value, description, userId, db = pool) {
  await db.query(
    `insert into public.system_setting (setting_key, setting_value, description, updated_by)
     values ($1, $2::jsonb, $3, $4::uuid)
     on conflict (setting_key) do update
       set setting_value = excluded.setting_value, updated_by = excluded.updated_by, updated_at = now()`,
    [key, JSON.stringify(value), description, userId],
  );
}

/** The account that started the connection, read again at the callback (still an active admin?). */
export async function findAccount(userId, db = pool) {
  const { rows } = await db.query(
    'select role, account_status as "accountStatus" from public.user_account where user_account_id = $1::uuid',
    [userId],
  );
  return rows[0] ?? null;
}

/**
 * Owner change 1 (own link, after the commit): writes the attempt's event id only while the attempt is still live and
 * still has the id read before (compare-and-set, one statement, so it needs no application lock: a concurrent edit or
 * cancel makes it a no-op). Returns true when the row was updated.
 */
export async function setAttemptEvent(interviewId, eventId, expectedEventId, liveStatuses, db = pool) {
  const { rowCount } = await db.query(
    `update public.interview_schedule
        set calendar_event_id = $2, calendar_synced_at = now()
      where interview_schedule_id = $1::uuid
        and calendar_event_id is not distinct from $3::text
        and status = any($4::public.interview_status[])`,
    [interviewId, eventId, expectedEventId, liveStatuses],
  );
  return rowCount === 1;
}
