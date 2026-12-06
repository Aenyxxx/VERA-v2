-- VERA v2 — decision 59 (#22, changed to fit the client screen; owner yes: 2026-12-06):
-- 1. company_user: a client account belongs to exactly one company
-- 2. company.requires_client_approval (default false: every existing company unchanged)
-- 3. enum client_approval_status = not_sent | pending | approved | changes_requested
-- 4. job_vacancy.client_approval_status (+ requested_at, decided_at, decided_by): the current state (default not_sent)
-- 5. vacancy_approval_event: append-only history (sent | approved | changes_requested | withdrawn + reason)
-- Needs 20261206015000 committed first. RLS on, no policies (rule 6). Verification: docs/DATABASE_SCHEMA.md §7.
begin;

create table public.company_user (
  user_account_id uuid primary key references public.user_account (user_account_id) on delete cascade,
  company_id      uuid not null references public.company (company_id) on delete restrict,
  created_by      uuid references public.user_account (user_account_id) on delete set null,
  created_at      timestamptz not null default now()
);
create index company_user_company_idx on public.company_user (company_id);
alter table public.company_user enable row level security;
comment on table public.company_user is
  'Decision 59: the one company of a client account (user_account.role = client, checked by the API)';

alter table public.company
  add column requires_client_approval boolean not null default false;

create type public.client_approval_status as enum ('not_sent', 'pending', 'approved', 'changes_requested');

alter table public.job_vacancy
  add column client_approval_status       public.client_approval_status not null default 'not_sent',
  add column client_approval_requested_at timestamptz,
  add column client_approval_decided_at   timestamptz,
  add column client_approval_decided_by   uuid references public.user_account (user_account_id) on delete set null,
  add constraint job_vacancy_client_approval_check check (
    case client_approval_status
      when 'not_sent' then client_approval_requested_at is null and client_approval_decided_at is null
                           and client_approval_decided_by is null
      when 'pending'  then client_approval_requested_at is not null and client_approval_decided_at is null
                           and client_approval_decided_by is null
      else client_approval_requested_at is not null and client_approval_decided_at is not null
    end);
create index job_vacancy_client_approval_idx on public.job_vacancy (company_id, client_approval_status)
  where client_approval_status <> 'not_sent';

create table public.vacancy_approval_event (
  approval_event_id uuid primary key default gen_random_uuid(),
  job_vacancy_id    uuid not null references public.job_vacancy (job_vacancy_id) on delete cascade,
  action            text not null,
  withdraw_reason   text,
  comment           text,
  actor_id          uuid references public.user_account (user_account_id) on delete set null,
  created_at        timestamptz not null default now(),
  constraint vacancy_approval_event_action_check check (action in ('sent', 'approved', 'changes_requested', 'withdrawn')),
  constraint vacancy_approval_event_reason_check check (
    (action = 'withdrawn' and withdraw_reason in ('edited', 'archived', 'flag_off'))
    or (action <> 'withdrawn' and withdraw_reason is null)),
  constraint vacancy_approval_event_comment_check check (
    case action
      when 'changes_requested' then comment is not null and char_length(comment) between 5 and 1000
      when 'approved'          then comment is null or char_length(comment) between 1 and 1000
      else comment is null
    end)
);
create index vacancy_approval_event_vacancy_idx on public.vacancy_approval_event (job_vacancy_id, created_at desc);
alter table public.vacancy_approval_event enable row level security;
comment on table public.vacancy_approval_event is
  'Decision 59: append-only history of client approval rounds; the API only inserts (never update / delete)';

commit;
