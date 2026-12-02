-- =============================================================================
-- VERA v2 — applicant profile photo (decision 48; part of the planned #19, now #19b; approved by the owner on Dec 2, 2026)
--   1. applicant.photo_path (path in the private photos bucket: <applicant_id>/<uuid>.jpg|png) and
--      applicant.photo_updated_at (both null = no photo, initials are shown; set and cleared together);
--   2. private storage bucket photos (2 MB, image/jpeg and image/png), served only through short signed URLs.
-- Existing applicants: no photo. v_applicant_profile is unchanged (the photo is not profile data). Idempotent.
-- Run in the SQL Editor, restart pnpm dev. Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

-- 1. applicant photo columns
alter table public.applicant
  add column if not exists photo_path       text,
  add column if not exists photo_updated_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'applicant_photo_path_format') then
    alter table public.applicant
      add constraint applicant_photo_path_format
      check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png)$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'applicant_photo_set_together') then
    alter table public.applicant
      add constraint applicant_photo_set_together check ((photo_path is null) = (photo_updated_at is null));
  end if;
end $$;

comment on column public.applicant.photo_path is
  'Decision 48: profile photo, path in the private photos bucket (<applicant_id>/<uuid>.jpg|png); null = initials.';
comment on column public.applicant.photo_updated_at is
  'Decision 48: when the current photo was uploaded; null when there is no photo.';

-- 2. private bucket for profile photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('photos', 'photos', false, 2097152, array['image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

commit;
