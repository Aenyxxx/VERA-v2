-- =============================================================================
-- ONE-OFF RESET (v2, Dec 2026): after the team test, before real-data testing and the defense.
-- NOT a migration: never copy this into supabase/migrations/. Run it yourself in the Supabase SQL Editor
-- (Claude never runs it).
--
-- Leaves a clean start. KEPT:
--   - the two staff accounts admin@vera.test (admin) and hr.vera@email.test (hr): their auth.users rows (passwords
--     unchanged), their auth identities / sessions, and their user_account rows (and their consent_record rows, if any);
--   - the Competency Profile (competency, competency_section with its default section weights), system_setting,
--     email_template, and google_calendar_connection (the agency Google Calendar stays connected);
--   - the storage bucket definitions (resumes, documents, endorsements, photos, logos);
--   - the schema itself (tables, enums, functions, triggers, views, RLS).
-- DELETED: every other row in the public schema and every other account (all applicants, all client accounts, every
-- other HR / admin account) with its auth.users row (auth.identities, sessions and refresh tokens cascade).
-- Owner answers (Dec 9, 2026): unmapped_skill_term is emptied; every other admin / HR account is deleted; the skills
-- bank, job roles and vacancy templates are emptied (seed:demo recreates only the demo ones: the Retail skills,
-- Cashier, Store Crew; templates are NOT recreated); application_status_history.history_id restarts at 1.
--
-- Every public table (47), accounted for:
--   kept (5):      competency, competency_section, system_setting, email_template, google_calendar_connection
--   filtered (2):  user_account (only the two accounts above), consent_record (only rows of those two)
--   emptied (40):  notification (also the email outbox), application_document, document_request, endorsement_item,
--                  endorsement, pool_invitation, final_evaluation, competency_rating, post_hiring_details,
--                  talent_pool, interview_schedule, matching_result, application_status_history (+ history_id
--                  restarts at 1), reapply_exception, application, vacancy_approval_event, job_vacancy_city,
--                  job_vacancy_skill, job_section_weight, job_vacancy, company_user, company_reapply_rule, company,
--                  vacancy_template_skill, vacancy_template, job_role, applicant_skill, unmapped_skill_term,
--                  skill_alias, skill, skill_category, employment_gap_note, employment_history,
--                  applicant_data_version, resume_extraction, resume, supporting_document, resume_draft, applicant,
--                  audit_log
--   (job_competency was dropped by 20261007000000; the views v_applicant_profile / v_latest_competency_rating hold
--   no data.) auth.users is filtered to the same two accounts.
--
-- Delete order: children first, so no RESTRICT / NO ACTION foreign key blocks a delete. The ones that matter:
--   application_document.supporting_document_id (restrict), document_request.requested_by (restrict),
--   endorsement.job_vacancy_id / company_id (restrict), final_evaluation.ratings_source_application_id (no action),
--   competency_rating.rated_by (restrict), reapply_exception.granted_by (restrict), application.resume_id /
--   data_version_id (no action), application.job_vacancy_id (restrict), job_vacancy_skill.skill_id (restrict),
--   job_vacancy.company_id / job_role_id (restrict), company_user.company_id (restrict), vacancy_template_skill.skill_id
--   (restrict), vacancy_template.job_role_id (restrict), skill.skill_category_id (restrict),
--   applicant_data_version.resume_id (no action).
-- Foreign keys from KEPT rows to accounts being deleted are all ON DELETE SET NULL; they are set to null explicitly
-- so the report says what happened: system_setting.updated_by, email_template.updated_by,
-- google_calendar_connection.connected_by, user_account.created_by (the two kept rows).
--
-- Usage:
--   0. Stop pnpm dev on EVERY machine (laptop and PC), so no API or email worker writes during the reset.
--      Restart it only after step 5 passes.
--   1. Storage FIRST, in the Supabase dashboard (SQL does not delete files): empty these five buckets
--      (select all -> Delete; do NOT delete the buckets themselves):
--        Storage -> resumes      (incl. the drafts/ folder)
--        Storage -> documents
--        Storage -> photos
--        Storage -> logos        (item 82: company logos; the company rows are deleted below)
--        Storage -> endorsements (normally already empty: packets are never stored)
--      The script refuses to run while any file is left in these five buckets.
--   2. Type the confirmation phrase into v_confirm below (exactly: RESET EVERYTHING EXCEPT ADMIN AND HR).
--   3. Run the whole file. One transaction: if a guard or the final check fails, NOTHING is changed.
--   4. The SQL Editor hides NOTICE output, so the script ends with ONE result: rows deleted / cleared per table,
--      then the remaining counts with the expected value.
--   5. Run the read-only checks at the end of this header (separately), then restart pnpm dev and run
--      `pnpm --filter api seed:demo` (demo companies, Retail skills, Cashier / Store Crew, two open vacancies).
--   Google Calendar events created for test interviews stay in the agency calendar: delete them by hand in Google
--   Calendar if wanted (the connection itself is kept).
--
-- Read-only checks after the script (run them on their own; they change nothing):
--   -- the two kept accounts (2 rows)
--   select u.email, ua.role
--     from auth.users u join public.user_account ua on ua.user_account_id = u.id order by 1;
--   -- kept configuration (weights_total = 100; calendar_connected = true if it was connected before)
--   select (select count(*) from public.competency)                          as competency,
--          (select count(*) from public.competency where is_active)          as competency_active,
--          (select sum(default_weight) from public.competency_section)        as weights_total,
--          (select count(*) from public.system_setting)                      as settings,
--          (select count(*) from public.email_template)                      as templates,
--          (select count(*) = 1 from public.google_calendar_connection)      as calendar_connected;
--   -- a sample of emptied tables (each 0; the script's own report lists all 40)
--   select 'application' as t, count(*) from public.application
--   union all select 'company', count(*) from public.company
--   union all select 'job_vacancy', count(*) from public.job_vacancy
--   union all select 'applicant', count(*) from public.applicant
--   union all select 'skill', count(*) from public.skill
--   union all select 'job_role', count(*) from public.job_role
--   union all select 'vacancy_template', count(*) from public.vacancy_template
--   union all select 'notification', count(*) from public.notification
--   union all select 'audit_log', count(*) from public.audit_log
--   union all select 'company_user', count(*) from public.company_user
--   union all select 'unmapped_skill_term', count(*) from public.unmapped_skill_term;
--   -- buckets kept, no files left (5 rows, files = 0)
--   select b.id, count(o.id) as files
--     from storage.buckets b left join storage.objects o on o.bucket_id = b.id group by b.id order by 1;
-- =============================================================================
begin;

do $$
declare
  v_confirm constant text := '';   -- <-- type: RESET EVERYTHING EXCEPT ADMIN AND HR
  c_phrase  constant text := 'RESET EVERYTHING EXCEPT ADMIN AND HR';
  c_buckets constant text[] := array['resumes', 'documents', 'photos', 'logos', 'endorsements'];
  v_admin   uuid;
  v_hr      uuid;
  v_role    public.user_role;
  v_count   bigint;
  v_before  bigint;
  v_seq     text;
  v_ok      boolean;
  v_table   text;
  v_step    int := 0;
  v_bad     text := '';
  -- Delete order: children first (see the header for the foreign keys that decide it).
  v_emptied constant text[] := array[
    'notification',                 -- the email outbox too; application_id is SET NULL
    'application_document',         -- restrict towards supporting_document
    'document_request',             -- requested_by is restrict
    'endorsement_item',
    'endorsement',                  -- restrict towards job_vacancy and company
    'pool_invitation',              -- rematch offers and job invitations
    'final_evaluation',             -- ratings_source_application_id is no action
    'competency_rating',            -- rated_by is restrict
    'post_hiring_details',
    'talent_pool',
    'interview_schedule',
    'matching_result',
    'application_status_history',   -- history_id restarts at 1 below
    'reapply_exception',            -- granted_by is restrict
    'application',                  -- resume_id / data_version_id no action; job_vacancy restrict
    'vacancy_approval_event',
    'job_vacancy_city',
    'job_vacancy_skill',            -- skill_id is restrict
    'job_section_weight',           -- the deferred total check accepts 0 rows
    'job_vacancy',                  -- restrict towards company and job_role
    'company_user',                 -- company_id is restrict
    'company_reapply_rule',
    'company',
    'vacancy_template_skill',       -- skill_id is restrict
    'vacancy_template',             -- job_role_id is restrict
    'job_role',
    'applicant_skill',
    'unmapped_skill_term',
    'skill_alias',
    'skill',                        -- skill_category_id is restrict
    'skill_category',
    'employment_gap_note',
    'employment_history',
    'applicant_data_version',       -- resume_id is no action: before resume
    'resume_extraction',
    'resume',
    'supporting_document',
    'resume_draft',
    'applicant',
    'audit_log'];
  -- Kept tables: same row count before and after.
  v_kept constant text[] := array[
    'competency', 'competency_section', 'system_setting', 'email_template', 'google_calendar_connection'];
  v_kept_before bigint[] := '{}';
begin
  -- ---------------------------------------------------------------- guards: before ANY write
  if v_confirm is distinct from c_phrase then
    raise exception 'Confirmation missing: set v_confirm to ''%'' at the top of the script. Nothing changed.', c_phrase;
  end if;

  select count(*) into v_count from storage.objects where bucket_id = any (c_buckets);
  if v_count > 0 then
    raise exception 'Empty the resumes, documents, photos, logos and endorsements buckets in the dashboard first (% files left). Nothing changed.', v_count;
  end if;

  select user_account_id, role into v_admin, v_role
    from public.user_account where lower(email) = 'admin@vera.test';
  if v_admin is null then
    raise exception 'admin@vera.test does not exist in user_account. Nothing changed.';
  end if;
  if v_role <> 'admin' then
    raise exception 'admin@vera.test has role %, expected admin. Nothing changed.', v_role;
  end if;

  select user_account_id, role into v_hr, v_role
    from public.user_account where lower(email) = 'hr.vera@email.test';
  if v_hr is null then
    raise exception 'hr.vera@email.test does not exist in user_account. Nothing changed.';
  end if;
  if v_role <> 'hr' then
    raise exception 'hr.vera@email.test has role %, expected hr. Nothing changed.', v_role;
  end if;

  if (select count(*) from auth.users where id in (v_admin, v_hr)) <> 2 then
    raise exception 'admin@vera.test or hr.vera@email.test has no auth.users row. Nothing changed.';
  end if;

  if (select coalesce(sum(default_weight), 0) from public.competency_section) <> 100 then
    raise exception 'competency_section default weights do not total 100. Nothing changed.';
  end if;

  foreach v_table in array v_kept loop
    execute format('select count(*) from public.%I', v_table) into v_count;
    v_kept_before := v_kept_before || v_count;
  end loop;

  drop table if exists pg_temp.final_reset_report;
  create temp table final_reset_report (step int not null, section text not null, item text not null,
                                        value bigint not null, expected text not null);

  -- ---------------------------------------------------------------- deletes, children first (explicit + counted)
  foreach v_table in array v_emptied loop
    execute format('delete from public.%I', v_table);
    get diagnostics v_count = row_count;
    v_step := v_step + 1;
    insert into pg_temp.final_reset_report values (v_step, 'deleted', v_table, v_count, '');
  end loop;

  -- The only identity column in the schema: the next status-history row gets history_id 1.
  alter table public.application_status_history alter column history_id restart with 1;

  -- Consent evidence of the accounts being deleted (would cascade from user_account; deleted here so it is counted).
  delete from public.consent_record where user_account_id not in (v_admin, v_hr);
  get diagnostics v_count = row_count;
  insert into pg_temp.final_reset_report values (50, 'deleted', 'consent_record (all but admin + hr)', v_count, '');

  -- ---------------------------------------------------------------- kept rows that point at accounts being deleted
  update public.system_setting set updated_by = null
   where updated_by is not null and updated_by not in (v_admin, v_hr);
  get diagnostics v_count = row_count;
  insert into pg_temp.final_reset_report values (51, 'cleared', 'system_setting.updated_by -> null', v_count, '');

  update public.email_template set updated_by = null
   where updated_by is not null and updated_by not in (v_admin, v_hr);
  get diagnostics v_count = row_count;
  insert into pg_temp.final_reset_report values (52, 'cleared', 'email_template.updated_by -> null', v_count, '');

  update public.google_calendar_connection set connected_by = null
   where connected_by is not null and connected_by not in (v_admin, v_hr);
  get diagnostics v_count = row_count;
  insert into pg_temp.final_reset_report values (53, 'cleared', 'google_calendar_connection.connected_by -> null', v_count, '');

  update public.user_account set created_by = null
   where user_account_id in (v_admin, v_hr) and created_by is not null and created_by not in (v_admin, v_hr);
  get diagnostics v_count = row_count;
  insert into pg_temp.final_reset_report values (54, 'cleared', 'user_account.created_by (kept rows) -> null', v_count, '');

  -- ---------------------------------------------------------------- accounts: everyone except the two
  delete from public.user_account where user_account_id not in (v_admin, v_hr);
  get diagnostics v_count = row_count;
  insert into pg_temp.final_reset_report values (55, 'deleted', 'user_account (all but admin + hr)', v_count, '');

  select count(*) into v_count from auth.identities where user_id not in (v_admin, v_hr);
  insert into pg_temp.final_reset_report values (56, 'deleted', 'auth.identities (cascade from auth.users)', v_count, '');

  delete from auth.users where id not in (v_admin, v_hr);   -- identities, sessions, refresh tokens cascade
  get diagnostics v_count = row_count;
  insert into pg_temp.final_reset_report values (57, 'deleted', 'auth.users (all but admin + hr)', v_count, '');

  -- ---------------------------------------------------------------- remaining counts + final check (rolls back on failure)
  select count(*) into v_count from public.user_account;
  insert into pg_temp.final_reset_report values (100, 'remaining', 'user_account', v_count, '2');
  if v_count <> 2 then v_bad := v_bad || ' user_account=' || v_count; end if;

  select count(*) into v_count from auth.users;
  insert into pg_temp.final_reset_report values (101, 'remaining', 'auth.users', v_count, '2');
  if v_count <> 2 then v_bad := v_bad || ' auth.users=' || v_count; end if;

  select count(*) into v_count from auth.identities;
  insert into pg_temp.final_reset_report values (102, 'remaining', 'auth.identities (of admin + hr)', v_count, 'kept');

  select count(*) into v_count from public.consent_record where user_account_id not in (v_admin, v_hr);
  insert into pg_temp.final_reset_report values (103, 'remaining', 'consent_record (other accounts)', v_count, '0');
  if v_count <> 0 then v_bad := v_bad || ' consent_record=' || v_count; end if;

  for i in 1 .. array_length(v_emptied, 1) loop
    v_table := v_emptied[i];
    execute format('select count(*) from public.%I', v_table) into v_count;
    insert into pg_temp.final_reset_report values (110 + i, 'remaining', v_table, v_count, '0');
    if v_count <> 0 then v_bad := v_bad || ' ' || v_table || '=' || v_count; end if;
  end loop;

  v_seq := pg_get_serial_sequence('public.application_status_history', 'history_id');
  execute format('select last_value = 1 and not is_called from %s', v_seq) into v_ok;
  insert into pg_temp.final_reset_report values (190, 'reset', 'application_status_history next history_id = 1',
                                                 case when v_ok then 1 else 0 end, '1');
  if not v_ok then v_bad := v_bad || ' history_id not restarted'; end if;

  for i in 1 .. array_length(v_kept, 1) loop
    v_table := v_kept[i];
    v_before := v_kept_before[i];
    execute format('select count(*) from public.%I', v_table) into v_count;
    insert into pg_temp.final_reset_report values (200 + i, 'remaining', v_table, v_count, 'kept (' || v_before || ')');
    if v_count <> v_before then v_bad := v_bad || ' ' || v_table || '=' || v_count || ' (was ' || v_before || ')'; end if;
  end loop;

  if v_bad <> '' then
    raise exception 'Final check failed (rolled back, nothing changed):%', v_bad;
  end if;
end
$$;

commit;

-- The ONE result: rows deleted / cleared per table, then the remaining counts with the expected value.
select section, item, value, expected from pg_temp.final_reset_report order by step;
