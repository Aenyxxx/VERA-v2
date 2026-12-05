-- =============================================================================
-- VERA v2 — #21 v2_interviews: Google Calendar + Meet (decision 53, approved by the owner Dec 5, 2026)
--   1. public.google_calendar_connection: the ONE agency Google account (A5); refresh token AES-256-GCM encrypted by
--      the API (TOKEN_ENCRYPTION_KEY); never readable by the browser (RLS on, no policies, rule 6).
--   2. public.interview_schedule: calendar_event_id, meeting_link_source, calendar_synced_at, reminders_minutes.
--      Existing rows: manual, no event, no reminders (no backfill).
--   3. public.system_setting rows calendar_settings, interview_default_reminders.
-- No enum, bucket or trigger change. Idempotent. Run once in the SQL Editor, then restart pnpm dev.
-- Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

-- 1. google_calendar_connection (one row: connection_id is always 1)
create table if not exists public.google_calendar_connection (
  connection_id           smallint primary key default 1,
  account_email           text not null,
  refresh_token_encrypted text not null,
  calendar_id             text not null default 'primary',
  scopes                  text not null,
  connected_by            uuid references public.user_account (user_account_id) on delete set null,
  connected_at            timestamptz not null default now(),
  last_ok_at              timestamptz,
  last_error              text,
  constraint google_calendar_connection_single check (connection_id = 1),
  constraint google_calendar_connection_email_check check (char_length(account_email) between 3 and 320),
  constraint google_calendar_connection_token_format
    check (refresh_token_encrypted ~ '^v1:[A-Za-z0-9+/]+=*:[A-Za-z0-9+/]+=*:[A-Za-z0-9+/]+=*$'),
  constraint google_calendar_connection_calendar_check check (char_length(calendar_id) between 1 and 255),
  constraint google_calendar_connection_scopes_check check (char_length(scopes) between 1 and 1000),
  constraint google_calendar_connection_error_check check (last_error is null or char_length(last_error) <= 200)
);

comment on table public.google_calendar_connection is
  'Decision 53: the one agency Google Calendar account (A5). Refresh token encrypted by the API (AES-256-GCM); only the admin connects.';

alter table public.google_calendar_connection enable row level security;

-- 2. interview_schedule
alter table public.interview_schedule
  add column if not exists calendar_event_id   text,
  add column if not exists meeting_link_source text not null default 'manual',
  add column if not exists calendar_synced_at  timestamptz,
  add column if not exists reminders_minutes   smallint[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'interview_schedule_link_source_check') then
    alter table public.interview_schedule add constraint interview_schedule_link_source_check
      check (meeting_link_source in ('manual', 'google_meet'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'interview_schedule_meet_has_event') then
    alter table public.interview_schedule add constraint interview_schedule_meet_has_event
      check (meeting_link_source = 'manual' or calendar_event_id is not null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'interview_schedule_event_id_check') then
    alter table public.interview_schedule add constraint interview_schedule_event_id_check
      check (calendar_event_id is null or char_length(calendar_event_id) between 1 and 1024);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'interview_schedule_reminders_check') then
    alter table public.interview_schedule add constraint interview_schedule_reminders_check
      check (cardinality(reminders_minutes) <= 5
             and array_position(reminders_minutes, null) is null
             and 0 <= all (reminders_minutes) and 10080 >= all (reminders_minutes));
  end if;
end $$;

comment on column public.interview_schedule.calendar_event_id is
  'Decision 53: the Google Calendar event of this attempt in the agency calendar (null = no event).';
comment on column public.interview_schedule.meeting_link_source is
  'Decision 53: manual = HR typed the link; google_meet = the Meet link VERA created with the event.';
comment on column public.interview_schedule.calendar_synced_at is
  'Decision 53: when the Google event last matched this attempt (insert or patch).';
comment on column public.interview_schedule.reminders_minutes is
  'Decision 53: reminders in minutes before the interview (Google event and .ics VALARMs), at most 5, 0..10080.';

-- 3. system_setting rows (HR and admin edit them; A14)
insert into public.system_setting (setting_key, setting_value, description) values
  ('calendar_settings',
   '{"autoMeet":true,"inviteWithNotice":true,"addInterviewerGuest":false,"defaultDurationMinutes":30}',
   'Decision 53: Google Calendar options and the default interview duration'),
  ('interview_default_reminders', '[1440,30,10]',
   'Decision 53: default interview reminders, minutes before (1 day, 30 min, 10 min)')
on conflict (setting_key) do nothing;

commit;
