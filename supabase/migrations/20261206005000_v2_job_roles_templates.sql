-- =============================================================================
-- VERA v2 — job roles and vacancy templates (decision 51; part of the planned #20, now #20b; approved by the owner on Dec 2, 2026)
--   job_role (name unique ignoring case; active / inactive; required on new vacancies by the API, used by 47 / 57);
--   vacancy_template (a job role's reusable posting: description, responsibilities, experience text, minimum
--   education, section weights {A,B,C} = 100 checked by the API, usage_count; never a company, slots or status);
--   vacancy_template_skill (its skills from the bank, in order); job_vacancy.job_role_id (null for old rows) and
--   job_vacancy.created_from_template_id. Reapply fields come with decision 52. RLS on, no policies. No seed rows.
-- Idempotent. Run in the SQL Editor, restart pnpm dev. Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

-- 1. job roles (Settings → Job roles and skills)
create table if not exists public.job_role (
  job_role_id uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 100),
  is_active   boolean not null default true,
  created_by  uuid references public.user_account (user_account_id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists job_role_name_key on public.job_role (lower(name));

-- 2. vacancy templates (never a company, slots or status)
create table if not exists public.vacancy_template (
  vacancy_template_id    uuid primary key default gen_random_uuid(),
  job_role_id            uuid not null references public.job_role (job_role_id) on delete restrict,
  name                   text not null check (char_length(name) between 1 and 100),
  job_description        text check (job_description is null or char_length(job_description) <= 5000),
  key_responsibilities   text check (key_responsibilities is null or char_length(key_responsibilities) <= 5000),
  experience_requirement text check (experience_requirement is null or char_length(experience_requirement) <= 3000),
  min_education_level    public.education_level,
  section_weights        jsonb not null check (jsonb_typeof(section_weights) = 'object'),
  usage_count            integer not null default 0 check (usage_count >= 0),
  is_active              boolean not null default true,
  created_by             uuid references public.user_account (user_account_id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create unique index if not exists vacancy_template_name_key on public.vacancy_template (job_role_id, lower(name));

-- 3. a template's skills from the bank, in order (a used skill cannot be deleted)
create table if not exists public.vacancy_template_skill (
  vacancy_template_id uuid not null references public.vacancy_template (vacancy_template_id) on delete cascade,
  skill_id            uuid not null constraint vacancy_template_skill_skill_fk references public.skill (skill_id) on delete restrict,
  sort_order          smallint not null default 0 check (sort_order >= 0),
  primary key (vacancy_template_id, skill_id)
);
create index if not exists vacancy_template_skill_skill_idx on public.vacancy_template_skill (skill_id);

-- 4. the vacancy's role and the template it started from
alter table public.job_vacancy
  add column if not exists job_role_id              uuid,
  add column if not exists created_from_template_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'job_vacancy_job_role_fk') then
    alter table public.job_vacancy add constraint job_vacancy_job_role_fk
      foreign key (job_role_id) references public.job_role (job_role_id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'job_vacancy_template_fk') then
    alter table public.job_vacancy add constraint job_vacancy_template_fk
      foreign key (created_from_template_id) references public.vacancy_template (vacancy_template_id) on delete set null;
  end if;
end $$;
create index if not exists job_vacancy_job_role_idx on public.job_vacancy (job_role_id);

drop trigger if exists job_role_set_updated_at on public.job_role;
create trigger job_role_set_updated_at
  before update on public.job_role for each row execute function public.set_updated_at();
drop trigger if exists vacancy_template_set_updated_at on public.vacancy_template;
create trigger vacancy_template_set_updated_at
  before update on public.vacancy_template for each row execute function public.set_updated_at();

alter table public.job_role               enable row level security;
alter table public.vacancy_template       enable row level security;
alter table public.vacancy_template_skill enable row level security;

comment on table public.job_role is 'Decision 51: job roles (Settings); required on new vacancies; 47 filters and 57 reports group by it.';
comment on table public.vacancy_template is
  'Decision 51: a job role''s reusable posting (never company, slots or status); usage_count = vacancies created from it.';
comment on table public.vacancy_template_skill is 'Decision 51: the template''s skills from the bank, in order.';
comment on column public.job_vacancy.job_role_id is 'Decision 51: required by the API for new vacancies; null for vacancies made before 51.';
comment on column public.job_vacancy.created_from_template_id is 'Decision 51: the template the vacancy started from (null = blank or a past posting).';

commit;
