-- =============================================================================
-- VERA v2 — vacancy deployment cities (decision 47; part of the planned #20, now #20c; approved by the owner on Dec 2, 2026)
--   job_vacancy_city: the cities / municipalities a vacancy deploys to (PSGC codes from decision 46, with the names
--   written by the API from the PSGC data). No rows = anywhere (every vacancy made before 47). RANK-01 checks the
--   applicant's applicant.city_code against this list; the applicant job list filters by it. RLS on, no policies.
-- Idempotent. Run in the SQL Editor, restart pnpm dev. Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

create table if not exists public.job_vacancy_city (
  job_vacancy_id uuid not null references public.job_vacancy (job_vacancy_id) on delete cascade,
  city_code      text not null check (city_code ~ '^[0-9]{10}$'),
  city_name      text not null check (char_length(city_name) between 1 and 200),
  province_code  text not null check (province_code ~ '^[0-9]{10}$'),
  province_name  text not null check (char_length(province_name) between 1 and 200),
  primary key (job_vacancy_id, city_code)
);
create index if not exists job_vacancy_city_city_code_idx on public.job_vacancy_city (city_code);

alter table public.job_vacancy_city enable row level security;

comment on table public.job_vacancy_city is
  'Decision 47: the cities / municipalities a vacancy deploys to (PSGC). No rows = anywhere. Read by RANK-01 and the applicant job filters.';
comment on column public.job_vacancy_city.province_code is
  'Decision 47: the geographic province of the city, as in applicant.province_code (VERA''s HUC mapping; Metro Manila = 1300000000).';

commit;
