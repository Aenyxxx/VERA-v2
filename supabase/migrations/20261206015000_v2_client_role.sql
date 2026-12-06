-- VERA v2 — decision 59 (#17, renamed to sort after 20261206014000: V2 Q36): the 'client' user role, ALONE.
-- Postgres cannot use a new enum value in the transaction that adds it, so 20261206016000_v2_client_accounts.sql and
-- every API use of 'client' come after this file is committed (same pattern as 20261024000000_outcome_stage_values.sql).
-- No existing row changes. handle_confirmed_auth_user() already reads app_metadata.vera_role, so 'client' needs no
-- trigger change. Run in the Supabase SQL Editor, then 20261206016000. Verification: docs/DATABASE_SCHEMA.md §7.
begin;

alter type public.user_role add value if not exists 'client';

commit;
