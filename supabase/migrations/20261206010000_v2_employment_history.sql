-- =============================================================================
-- VERA v2 — employment history and gap notes (decision 45; part of the planned #19d; approved by the owner on Dec 3, 2026)
--   employment_history = the applicant's jobs (live data; decision 44 will snapshot it): title, employer, start / end month
--   (first of the month; end null = current job), reason for leaving (the A11 list, in that order) + optional detail,
--   duties, source (resume = pre-filled at Setup from the svc's workHistory, EXT-07; applicant = added by hand).
--   employment_gap_note = the applicant's optional note for a gap of 2+ months between jobs (first and last gap month).
-- RLS on, no policies (only the API touches them). Idempotent. Run in the SQL Editor, restart pnpm dev.
-- Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

create table if not exists public.employment_history (
  employment_id      uuid primary key default gen_random_uuid(),
  applicant_id       uuid not null references public.applicant (applicant_id) on delete cascade,
  job_title          text not null,
  employer           text not null,
  start_month        date not null,
  end_month          date,
  reason_for_leaving text check (reason_for_leaving in ('still_employed', 'end_of_contract', 'better_opportunity',
                                                       'resigned_personal', 'relocation', 'health', 'company_closed',
                                                       'other')),
  reason_detail      text check (reason_detail is null or char_length(reason_detail) <= 500),
  duties             text,
  source             text not null default 'resume' check (source in ('resume', 'applicant')),
  sort_order         smallint not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint employment_history_months_check check (end_month is null or end_month >= start_month),
  constraint employment_history_first_of_month_check
    check (extract(day from start_month) = 1 and (end_month is null or extract(day from end_month) = 1)),
  constraint employment_history_still_employed_check
    check (reason_for_leaving is distinct from 'still_employed' or end_month is null)
);
create index if not exists employment_history_applicant_idx on public.employment_history (applicant_id, sort_order);

drop trigger if exists set_updated_at on public.employment_history;
create trigger set_updated_at before update on public.employment_history
  for each row execute function public.set_updated_at();

alter table public.employment_history enable row level security;

create table if not exists public.employment_gap_note (
  gap_note_id  uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references public.applicant (applicant_id) on delete cascade,
  gap_start    date not null,
  gap_end      date not null,
  note         text not null check (char_length(note) between 1 and 500),
  created_at   timestamptz not null default now(),
  constraint employment_gap_note_unique unique (applicant_id, gap_start, gap_end),
  constraint employment_gap_note_months_check check (gap_end >= gap_start)
);

alter table public.employment_gap_note enable row level security;

comment on table public.employment_history is
  'Decision 45: the applicant''s jobs (live data). end_month null = current job (reason still_employed). source resume = pre-filled from EXT-07.';
comment on column public.employment_history.reason_for_leaving is
  'Decision 45 / A11: still_employed, end_of_contract, better_opportunity, resigned_personal, relocation, health, company_closed, other.';
comment on table public.employment_gap_note is
  'Decision 45: the applicant''s optional note for a gap of 2+ months between jobs (gap_start / gap_end = first / last gap month).';

commit;
