-- =============================================================================
-- VERA v2 — applicant address codes (decision 46; part of the planned #19, now #19c; approved by the owner on Dec 2, 2026)
--   applicant.province_code, city_code, barangay_code: PSGC 10-digit codes (A10: whole Philippines; NCR = one
--   province-level choice "Metro Manila", code 1300000000); applicant.barangay: the barangay name, written by the API
--   from the code (like city / province, which now also come from the codes); applicant.zip_code: 4 digits.
--   address_line keeps meaning house no. / street. Existing applicants: all null → "Complete your address" before the
--   next apply (A9). v_applicant_profile is unchanged (readers join applicant). Idempotent.
-- Run in the SQL Editor, restart pnpm dev. Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

alter table public.applicant
  add column if not exists province_code text,
  add column if not exists city_code     text,
  add column if not exists barangay_code text,
  add column if not exists barangay      text,
  add column if not exists zip_code      text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'applicant_zip_code_format') then
    alter table public.applicant
      add constraint applicant_zip_code_format check (zip_code is null or zip_code ~ '^[0-9]{4}$');
  end if;
end $$;

create index if not exists applicant_city_code_idx on public.applicant (city_code);

comment on column public.applicant.province_code is
  'Decision 46: PSGC code of the province (1300000000 = Metro Manila, A10); null until the address is completed.';
comment on column public.applicant.city_code is
  'Decision 46: PSGC code of the city / municipality (decision 47 matches vacancies on it).';
comment on column public.applicant.barangay_code is
  'Decision 46: PSGC code of the barangay.';
comment on column public.applicant.barangay is
  'Decision 46: barangay name, written by the API from barangay_code.';
comment on column public.applicant.zip_code is
  'Decision 46: 4-digit ZIP code typed by the applicant.';

commit;
