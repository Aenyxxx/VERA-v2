-- =============================================================================
-- VERA v2 — #18 v2_foundation: applicant email outbox (decision 55 core, approved by the owner Dec 2, 2026)
--
--   1. public.email_template: one row per applicant notification type (template_key = notification.notification_type).
--      subject / body use merge fields {title} {message} {first_name} {link}; the code always appends the fixed footer
--      ("This is an automated message. Please do not reply to this email." + "Confiable Manpower Solutions Inc.").
--      {client_name} is refused by a check (A2: applicants never see the company). RLS on, no policies (rule 6).
--   2. public.notification.email_attempts: send attempts of the email worker (failed after 3).
--   3. Seed: the 27 applicant notice types sent today; subject {title}, body = greeting + {message} + link.
-- Staff notices have no template, so they stay in-app only. No enum, bucket or setting change.
-- Idempotent (if not exists / on conflict do nothing). Run once in the Supabase SQL Editor, then restart pnpm dev.
-- Verification queries: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

-- 1. email_template
create table if not exists public.email_template (
  template_key text primary key,
  subject      text not null check (char_length(subject) between 1 and 200),
  body         text not null check (char_length(body) between 1 and 5000),
  is_active    boolean not null default true,
  updated_by   uuid references public.user_account (user_account_id) on delete set null,
  updated_at   timestamptz not null default now(),
  constraint email_template_no_client_name
    check (position('{client_name}' in subject) = 0 and position('{client_name}' in body) = 0)
);

comment on table public.email_template is
  'Decision 55: applicant email per notification type (template_key = notification.notification_type). Footer added by the API.';

drop trigger if exists email_template_set_updated_at on public.email_template;
create trigger email_template_set_updated_at
  before update on public.email_template
  for each row execute function public.set_updated_at();

alter table public.email_template enable row level security;

-- 2. notification.email_attempts
alter table public.notification
  add column if not exists email_attempts smallint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'notification_email_attempts_range') then
    alter table public.notification
      add constraint notification_email_attempts_range check (email_attempts between 0 and 10);
  end if;
end $$;

comment on column public.notification.email_attempts is
  'Decision 55: email send attempts by the API worker; email_status becomes failed after 3.';

-- 3. Seed: every applicant notice type sent today (staff hr_* types are never emailed)
insert into public.email_template (template_key, subject, body)
select key, '{title}', E'Hello {first_name},\n\n{message}\n\nSee it in VERA: {link}'
  from unnest(array[
    'application_submitted', 'prescreen_failed', 'below_threshold', 'shortlisted', 'shortlist_displaced',
    'document_requested', 'application_dropped', 'interview_scheduled', 'interview_rescheduled',
    'reschedule_declined', 'evaluation_did_not_pass', 'endorsement_notice', 'endorsement_removed',
    'moved_to_standby', 'not_selected', 'final_interview_scheduled', 'final_interview_rescheduled',
    'for_training', 'for_requirements', 'for_orientation', 'hired', 'not_hired', 'training_failed',
    'rematch_offer', 'rematch_offer_expired', 'job_invitation', 'job_invitation_expired'
  ]) as key
on conflict (template_key) do nothing;

commit;
