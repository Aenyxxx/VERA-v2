-- =============================================================================
-- VERA v2 — skills bank, Part A (decision 50; part of the planned #20, now #20a; approved by the owner on Dec 2, 2026)
--   skill_category; skill (name unique ignoring case; active / inactive); skill_alias ("Also read as" resume wording,
--   unique ignoring case; never equal to a skill name: checked by the API under one lock); job_vacancy_skill (the
--   vacancy's required skills picked from the bank, in order; job_vacancy.required_skills is still written from their
--   names, one per line, so the matching input is unchanged). No seed rows (HR imports; seed:demo adds the demo
--   skills). RLS on, no policies. Part B (with decision 44): applicant_skill, unmapped_skill_term, MAT-06.
-- Idempotent. Run in the SQL Editor, restart pnpm dev. Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

-- 1. categories
create table if not exists public.skill_category (
  skill_category_id uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(name) between 1 and 60),
  sort_order        smallint not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists skill_category_name_key on public.skill_category (lower(name));

-- 2. skills
create table if not exists public.skill (
  skill_id          uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(name) between 1 and 100),
  skill_category_id uuid not null references public.skill_category (skill_category_id) on delete restrict,
  is_active         boolean not null default true,
  created_by        uuid references public.user_account (user_account_id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists skill_name_key on public.skill (lower(name));
create index if not exists skill_category_idx on public.skill (skill_category_id);

-- 3. "Also read as" (resume wording mapped to the skill; used by MAT-06 in Part B)
create table if not exists public.skill_alias (
  skill_alias_id uuid primary key default gen_random_uuid(),
  skill_id       uuid not null references public.skill (skill_id) on delete cascade,
  alias          text not null check (char_length(alias) between 1 and 100),
  created_at     timestamptz not null default now()
);
create unique index if not exists skill_alias_alias_key on public.skill_alias (lower(alias));
create index if not exists skill_alias_skill_idx on public.skill_alias (skill_id);

-- 4. a vacancy's required skills (a used skill cannot be deleted, only deactivated)
create table if not exists public.job_vacancy_skill (
  job_vacancy_id uuid not null references public.job_vacancy (job_vacancy_id) on delete cascade,
  skill_id       uuid not null constraint job_vacancy_skill_skill_fk references public.skill (skill_id) on delete restrict,
  sort_order     smallint not null default 0 check (sort_order >= 0),
  primary key (job_vacancy_id, skill_id)
);
create index if not exists job_vacancy_skill_skill_idx on public.job_vacancy_skill (skill_id);

drop trigger if exists skill_category_set_updated_at on public.skill_category;
create trigger skill_category_set_updated_at
  before update on public.skill_category for each row execute function public.set_updated_at();
drop trigger if exists skill_set_updated_at on public.skill;
create trigger skill_set_updated_at
  before update on public.skill for each row execute function public.set_updated_at();

alter table public.skill_category    enable row level security;
alter table public.skill             enable row level security;
alter table public.skill_alias       enable row level security;
alter table public.job_vacancy_skill enable row level security;

comment on table public.skill_category is 'Decision 50: skills bank categories (e.g. Customer-facing, Operations).';
comment on table public.skill is 'Decision 50: the standard skills list; an inactive skill is not offered for new picks.';
comment on table public.skill_alias is 'Decision 50: resume wording read as the skill (Part B, MAT-06); never equal to a skill name.';
comment on table public.job_vacancy_skill is
  'Decision 50: the vacancy''s required skills from the bank, in order; job_vacancy.required_skills is written from their names.';

commit;
