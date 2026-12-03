-- =============================================================================
-- VERA v2 — applicant data versions (decision 44; the rest of #19d; approved by the owner on Dec 3, 2026)
--   applicant_data_version = a snapshot of the applicant's confirmed data (profile card, skills, employment history,
--   gap notes, the resume file) + match_sections (the exact sections svc /match receives, MAT-01) + changed_fields
--   (the diff vs the previous version, computed by the API). v1 = first confirm (upload); every confirmed save adds
--   vN+1 (edit; a resume replace = upload). applicant.current_data_version_id = the latest version.
--   application.data_version_id = the version its matching used (null = applications from before decision 44).
--   Backfill: one v1 (upload) per applicant from the current resume and its extraction (match_sections = the stored
--   sections, so matching input is unchanged); existing applications keep data_version_id null.
--   resume_id / application.data_version_id use NO ACTION (checked at statement end, like application.resume_id) so a
--   cascading delete of an applicant still works; a plain delete of a referenced row is refused.
-- RLS on, no policies (only the API touches it). Idempotent. Run in the SQL Editor, restart pnpm dev.
-- Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                  where t.typname = 'data_version_kind' and n.nspname = 'public') then
    create type public.data_version_kind as enum ('upload', 'edit');
  end if;
end $$;

create table if not exists public.applicant_data_version (
  data_version_id uuid primary key default gen_random_uuid(),
  applicant_id    uuid not null references public.applicant (applicant_id) on delete cascade,
  version_number  integer not null check (version_number > 0),
  kind            public.data_version_kind not null,
  resume_id       uuid not null references public.resume (resume_id),      -- no action: checked at statement end
  snapshot        jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  match_sections  jsonb not null check (jsonb_typeof(match_sections) = 'object'),
  changed_fields  jsonb not null default '[]'::jsonb check (jsonb_typeof(changed_fields) = 'array'),
  created_by      uuid references public.user_account (user_account_id) on delete set null,
  created_at      timestamptz not null default now(),
  constraint applicant_data_version_number_unique unique (applicant_id, version_number)
);
create index if not exists applicant_data_version_applicant_idx
  on public.applicant_data_version (applicant_id, created_at desc);
alter table public.applicant_data_version enable row level security;

alter table public.applicant
  add column if not exists current_data_version_id uuid
    references public.applicant_data_version (data_version_id) on delete set null;
alter table public.application
  add column if not exists data_version_id uuid
    references public.applicant_data_version (data_version_id);              -- no action: checked at statement end
create index if not exists application_data_version_idx
  on public.application (data_version_id) where data_version_id is not null;

-- Backfill: v1 for every applicant with a current resume (none exists yet).
insert into public.applicant_data_version
  (applicant_id, version_number, kind, resume_id, snapshot, match_sections, changed_fields, created_by, created_at)
select a.applicant_id, 1, 'upload', r.resume_id,
       jsonb_build_object(
         'profile', jsonb_build_object(
           'firstName', a.first_name, 'middleName', a.middle_name, 'lastName', a.last_name, 'suffix', a.suffix,
           'contactNumber', a.contact_number, 'birthdate', to_char(a.birthdate, 'YYYY-MM-DD'), 'gender', a.gender,
           'heightCm', a.height_cm, 'addressLine', a.address_line, 'barangay', a.barangay, 'city', a.city,
           'province', a.province, 'zipCode', a.zip_code, 'provinceCode', a.province_code, 'cityCode', a.city_code,
           'barangayCode', a.barangay_code, 'educationLevel', a.education_level),
         'skills', null,                                   -- not reviewed yet: the chips come from the resume text
         'employment', coalesce((
           select jsonb_agg(jsonb_build_object(
                    'jobTitle', e.job_title, 'employer', e.employer,
                    'startMonth', to_char(e.start_month, 'YYYY-MM'), 'endMonth', to_char(e.end_month, 'YYYY-MM'),
                    'reasonForLeaving', e.reason_for_leaving, 'reasonDetail', e.reason_detail, 'duties', e.duties)
                  order by e.sort_order)
             from public.employment_history e where e.applicant_id = a.applicant_id), '[]'::jsonb),
         'gapNotes', coalesce((
           select jsonb_agg(jsonb_build_object('gapStart', to_char(g.gap_start, 'YYYY-MM'),
                                               'gapEnd', to_char(g.gap_end, 'YYYY-MM'), 'note', g.note)
                  order by g.gap_start)
             from public.employment_gap_note g where g.applicant_id = a.applicant_id), '[]'::jsonb),
         'resume', jsonb_build_object('resumeId', r.resume_id, 'fileName', r.original_filename),
         'matchBasis', jsonb_build_object('skills', 'resume', 'experience', 'resume')),
       coalesce(x.sections, '{}'::jsonb),
       '[]'::jsonb, null, r.uploaded_at
  from public.applicant a
  join public.resume r on r.applicant_id = a.applicant_id and r.is_current
  left join public.resume_extraction x on x.resume_id = r.resume_id
 where not exists (select 1 from public.applicant_data_version v where v.applicant_id = a.applicant_id);

-- The backfill is not a profile edit: the trigger from 20261006000000_initial_schema.sql:654
-- ("create trigger set_updated_at before update on public.applicant ...") is off while the column is set.
alter table public.applicant disable trigger set_updated_at;
update public.applicant a
   set current_data_version_id = v.data_version_id
  from public.applicant_data_version v
 where v.applicant_id = a.applicant_id and v.version_number = 1 and a.current_data_version_id is null;
alter table public.applicant enable trigger set_updated_at;

comment on table public.applicant_data_version is
  'Decision 44: a snapshot of the applicant''s confirmed data per save (v1 = first confirm; upload = new resume file, edit = corrected data). match_sections = the sections svc /match receives (MAT-01).';
comment on column public.applicant_data_version.changed_fields is
  'Decision 44: field keys changed vs the previous version (profile fields, skills, employment, gapNotes, resume), computed by the API.';
comment on column public.applicant.current_data_version_id is 'Decision 44: the applicant''s latest data version.';
comment on column public.application.data_version_id is
  'Decision 44: the data version its matching used (set at apply, updated by a recompute before the interview); null = before decision 44.';

commit;
