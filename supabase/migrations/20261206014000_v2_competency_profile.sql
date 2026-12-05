-- VERA v2 — decision 54: editable Competency Profile (part of #20e). Owner yes: 2026-12-05.
-- 1. competency_section.default_weight (A32 backfill A 30 / B 30 / C 40; total 100 checked by the API)
-- 2. competency_rating.competency_label (saved ratings keep their wording; backfilled, then not null)
-- 3. audit_log (shared with decision 55's templates tab; RLS on, no policies)
-- Run in the Supabase SQL Editor; verification: docs/DATABASE_SCHEMA.md §7.
begin;

alter table public.competency_section
  add column default_weight numeric(5, 2) not null default 0,
  add constraint competency_section_default_weight_check check (default_weight >= 0 and default_weight <= 100);

update public.competency_section
   set default_weight = case section_code when 'A' then 30 when 'B' then 30 when 'C' then 40 end;

do $$
begin
  if (select count(*) from public.competency_section) <> 3
     or (select sum(default_weight) from public.competency_section) <> 100 then
    raise exception 'expected sections A, B, C with default weights totalling 100';
  end if;
end;
$$;

alter table public.competency_rating add column competency_label text;

update public.competency_rating r
   set competency_label = c.competency_name
  from public.competency c
 where c.competency_id = r.competency_id;

alter table public.competency_rating alter column competency_label set not null;

comment on column public.competency_rating.competency_label is
  'Decision 54: the item wording when it was rated; packets, the evaluation page and the score sheet read it, never competency.competency_name';

create table public.audit_log (
  audit_log_id uuid primary key default gen_random_uuid(),
  area         text not null,
  entity_id    text,
  action       text not null,
  before_value jsonb,
  after_value  jsonb,
  actor_id     uuid references public.user_account (user_account_id) on delete set null,
  created_at   timestamptz not null default now(),
  constraint audit_log_area_check check (area in ('competency_profile', 'system_setting', 'reapply_rule', 'email_template', 'skills_bank')),
  constraint audit_log_action_check check (action ~ '^[a-z][a-z_]{2,39}$'),
  constraint audit_log_entity_id_check check (entity_id is null or char_length(entity_id) between 1 and 100),
  constraint audit_log_has_value check (before_value is not null or after_value is not null)
);
create index audit_log_area_created_idx on public.audit_log (area, created_at desc);
alter table public.audit_log enable row level security;

commit;
