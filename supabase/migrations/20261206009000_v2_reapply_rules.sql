-- =============================================================================
-- VERA v2 — reapply rules (decision 52; part of the planned #20, now #20d; approved by the owner on Dec 2, 2026)
--   Replaces the fixed 1-year company block (decision 5). Rule = wait (value + month/year) · applies to · counts from ·
--   allow one early reapply with a reason. Default (system_setting default_reapply_rule) → per client
--   (company_reapply_rule) → copied into each new vacancy (job_vacancy.reapply_*; HR may override). Every existing
--   vacancy gets the column defaults = today's rule (1 year, any failed result, from the result date, no early reapply),
--   so RANK-06 answers exactly as before. vacancy_template.reapply_* (nullable = use the client's rule).
--   reapply_exception: HR's one-use early reapply (reason 5–500), consumed by the next application to that company.
--   RLS on, no policies.
-- Idempotent. Run in the SQL Editor, restart pnpm dev. Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

-- 1. enums
do $$
begin
  if not exists (select 1 from pg_type where typname = 'reapply_wait_unit') then
    create type public.reapply_wait_unit as enum ('month', 'year');
  end if;
  if not exists (select 1 from pg_type where typname = 'reapply_scope') then
    create type public.reapply_scope as enum ('any_failed', 'not_hired_or_training_failed', 'not_hired', 'all_previous');
  end if;
  if not exists (select 1 from pg_type where typname = 'reapply_counts_from') then
    create type public.reapply_counts_from as enum ('result_date', 'application_date');
  end if;
end $$;

-- 2. per-client rule (no row = the default rule)
create table if not exists public.company_reapply_rule (
  company_id          uuid primary key references public.company (company_id) on delete cascade,
  wait_value          smallint not null check (wait_value between 1 and 120),
  wait_unit           public.reapply_wait_unit not null,
  applies_to          public.reapply_scope not null,
  counts_from         public.reapply_counts_from not null default 'result_date',
  allow_early_reapply boolean not null default false,
  updated_by          uuid references public.user_account (user_account_id) on delete set null,
  updated_at          timestamptz not null default now()
);

-- 3. the vacancy's own copy (defaults = today's rule for every existing row)
alter table public.job_vacancy
  add column if not exists reapply_wait_value      smallint not null default 1,
  add column if not exists reapply_wait_unit       public.reapply_wait_unit not null default 'year',
  add column if not exists reapply_applies_to      public.reapply_scope not null default 'any_failed',
  add column if not exists reapply_counts_from     public.reapply_counts_from not null default 'result_date',
  add column if not exists reapply_allow_early     boolean not null default false,
  add column if not exists reapply_rule_overridden boolean not null default false;

-- 4. a template may carry a rule (all five set) or none (all null = use the client's rule)
alter table public.vacancy_template
  add column if not exists reapply_wait_value  smallint,
  add column if not exists reapply_wait_unit   public.reapply_wait_unit,
  add column if not exists reapply_applies_to  public.reapply_scope,
  add column if not exists reapply_counts_from public.reapply_counts_from,
  add column if not exists reapply_allow_early boolean;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'job_vacancy_reapply_wait_check') then
    alter table public.job_vacancy add constraint job_vacancy_reapply_wait_check
      check (reapply_wait_value between 1 and 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'vacancy_template_reapply_check') then
    alter table public.vacancy_template add constraint vacancy_template_reapply_check check (
      (reapply_wait_value is null and reapply_wait_unit is null and reapply_applies_to is null
        and reapply_counts_from is null and reapply_allow_early is null)
      or (reapply_wait_value between 1 and 120 and reapply_wait_unit is not null and reapply_applies_to is not null
        and reapply_counts_from is not null and reapply_allow_early is not null));
  end if;
end $$;

-- 5. HR's early reapply: one use per applicant and client at a time
create table if not exists public.reapply_exception (
  reapply_exception_id uuid primary key default gen_random_uuid(),
  applicant_id         uuid not null references public.applicant (applicant_id) on delete cascade,
  company_id           uuid not null references public.company (company_id) on delete cascade,
  reason               text not null check (char_length(reason) between 5 and 500),
  granted_by           uuid not null references public.user_account (user_account_id) on delete restrict,
  granted_at           timestamptz not null default now(),
  used_application_id  uuid references public.application (application_id) on delete set null,
  used_at              timestamptz
);
create unique index if not exists reapply_exception_open_key
  on public.reapply_exception (applicant_id, company_id) where used_at is null;

drop trigger if exists company_reapply_rule_set_updated_at on public.company_reapply_rule;
create trigger company_reapply_rule_set_updated_at
  before update on public.company_reapply_rule for each row execute function public.set_updated_at();

alter table public.company_reapply_rule enable row level security;
alter table public.reapply_exception    enable row level security;

-- 6. the default rule (= today's rule)
insert into public.system_setting (setting_key, setting_value, description) values
  ('default_reapply_rule',
   '{"waitValue":1,"waitUnit":"year","appliesTo":"any_failed","countsFrom":"result_date","allowEarly":false}',
   'Decision 52: reapply rule for clients without their own rule; copied into each new vacancy')
on conflict (setting_key) do nothing;

comment on table public.company_reapply_rule is 'Decision 52: a client''s reapply rule (no row = default_reapply_rule).';
comment on table public.reapply_exception is
  'Decision 52: HR''s one-use early reapply for an applicant at a client; used_at set by the next application there.';
comment on column public.job_vacancy.reapply_rule_overridden is
  'Decision 52: true = HR overrode the client rule for this vacancy; false = copied from the client / default rule.';

commit;
