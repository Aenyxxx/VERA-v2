-- =============================================================================
-- VERA v2 — applicant consent evidence (decisions 42 and 49 Part B; part of the planned #19; approved by the owner Dec 2, 2026)
--   1. enum consent_kind; 2. table consent_record (append-only evidence: sign-up privacy notice, terms, talent-pool
--   opt-in, and the declaration on profile save / apply); 3. user_account.talent_pool_opt_in (current value, default
--   false; A8: RANK-05 invites only opted-in applicants); 4. handle_confirmed_auth_user() also copies the sign-up
--   consent from raw_user_meta_data.consent into consent_record (3 rows) when it creates the account.
-- Existing users: talent_pool_opt_in false, no consent rows (owner). Idempotent. Run in the SQL Editor, restart pnpm dev.
-- Verification queries: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

-- 1. consent kinds
do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                  where t.typname = 'consent_kind' and n.nspname = 'public') then
    create type public.consent_kind as enum ('privacy_notice', 'terms', 'talent_pool', 'profile_declaration');
  end if;
end $$;

-- 2. consent_record
create table if not exists public.consent_record (
  consent_record_id uuid primary key default gen_random_uuid(),
  user_account_id   uuid not null references public.user_account (user_account_id) on delete cascade,
  kind              public.consent_kind not null,
  granted           boolean not null,
  document_version  text check (document_version is null or char_length(document_version) between 1 and 20),
  consent_text_hash text check (consent_text_hash is null or consent_text_hash ~ '^[0-9a-f]{64}$'),
  source            text not null check (source in ('signup', 'profile', 'apply')),
  user_agent        text check (user_agent is null or char_length(user_agent) <= 500),
  ip_address        inet,
  created_at        timestamptz not null default now()
);
create index if not exists consent_record_user_kind_idx
  on public.consent_record (user_account_id, kind, created_at desc);
alter table public.consent_record enable row level security;

comment on table public.consent_record is
  'Decisions 42 / 49: consent evidence (append-only). Sign-up rows come from the auth trigger; profile / apply rows from the API.';

-- 3. user_account.talent_pool_opt_in
alter table public.user_account
  add column if not exists talent_pool_opt_in boolean not null default false;

comment on column public.user_account.talent_pool_opt_in is
  'Decision 42 / A8: the applicant keeps the profile in the talent pool (RANK-05 invites only when true). History in consent_record.';

-- 4. The account trigger also records the sign-up consent (same triggers on_auth_user_created / on_auth_user_confirmed)
create or replace function public.handle_confirmed_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  consent   jsonb   := new.raw_user_meta_data -> 'consent';
  has_form  boolean := coalesce(jsonb_typeof(new.raw_user_meta_data -> 'consent') = 'object', false);
  opt_in    boolean := coalesce((new.raw_user_meta_data -> 'consent' -> 'talent_pool_opt_in') = 'true'::jsonb, false);
  agent     text    := left(new.raw_user_meta_data -> 'consent' ->> 'user_agent', 500);
  inserted  integer;
begin
  insert into public.user_account (user_account_id, email, role, auth_provider, full_name, talent_pool_opt_in)
  values (
    new.id,
    new.email,
    coalesce((new.raw_app_meta_data ->> 'vera_role')::public.user_role, 'applicant'),
    coalesce(new.raw_app_meta_data ->> 'provider', 'email'),
    new.raw_user_meta_data ->> 'full_name',
    has_form and opt_in
  )
  on conflict (user_account_id) do nothing;
  get diagnostics inserted = row_count;

  -- Only for a new account made by the VERA sign-up form (Google, admin-created and older users carry no consent).
  -- Values are read defensively (no cast can fail), so a crafted payload never blocks the confirmation.
  if inserted = 1 and has_form then
    insert into public.consent_record (user_account_id, kind, granted, document_version, consent_text_hash, source, user_agent)
    values
      (new.id, 'privacy_notice', coalesce((consent -> 'privacy_accepted') = 'true'::jsonb, false),
       nullif(left(consent ->> 'privacy_version', 20), ''),
       case when consent ->> 'privacy_hash' ~ '^[0-9a-f]{64}$' then consent ->> 'privacy_hash' end,
       'signup', agent),
      (new.id, 'terms', coalesce((consent -> 'terms_accepted') = 'true'::jsonb, false),
       nullif(left(consent ->> 'terms_version', 20), ''),
       case when consent ->> 'terms_hash' ~ '^[0-9a-f]{64}$' then consent ->> 'terms_hash' end,
       'signup', agent),
      (new.id, 'talent_pool', opt_in, null, null, 'signup', agent);
  end if;
  return new;
end;
$$;

commit;
