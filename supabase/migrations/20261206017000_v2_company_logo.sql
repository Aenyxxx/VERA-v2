-- =============================================================================
-- VERA v2 — company logo (item 82, adviser revision 8 of 9; approved by the owner on Dec 16, 2026)
--   1. company.logo_path (path in the private logos bucket: <company_id>/<uuid>.png|jpg|webp); null = initials;
--   2. private storage bucket logos (1 MB, image/png, image/jpeg, image/webp), served only through short signed URLs.
-- Existing companies: no logo. No view, trigger or policy. Idempotent.
-- Run in the SQL Editor, restart pnpm dev. Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

-- 1. company logo column
alter table public.company
  add column if not exists logo_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'company_logo_path_format') then
    alter table public.company
      add constraint company_logo_path_format
      check (logo_path is null or logo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$');
  end if;
end $$;

comment on column public.company.logo_path is
  'Item 82: company logo, path in the private logos bucket (<company_id>/<uuid>.png|jpg|webp); null = initials. Staff and the company''s client only, never applicants (rule 4).';

-- 2. private bucket for company logos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('logos', 'logos', false, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

commit;
