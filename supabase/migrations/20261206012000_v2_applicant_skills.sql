-- =============================================================================
-- VERA v2 — applicant skills and unmapped resume terms (decision 50 Part B; the rest of #20e; approved by the owner on
-- Dec 3, 2026)
--   applicant_skill = the bank skills of the applicant's latest version that mapped skills (MAT-06: confirm, resume
--   replace, Review extracted details), for the Skills Bank counts and "Applicants with this skill"; rebuilt on each such
--   version, never retroactively. unmapped_skill_term = resume skill terms (normalized: EXT-02 standardized, trimmed,
--   lowercase) no bank skill name or alias matched, for HR's Review terms (map to a skill = becomes an alias; add as
--   a new skill; ignore).
-- RLS on, no policies (only the API touches them). Idempotent. Run in the SQL Editor, restart pnpm dev.
-- Verification query: docs/DATABASE_SCHEMA.md §7.
-- =============================================================================
begin;

create table if not exists public.applicant_skill (
  applicant_id    uuid not null references public.applicant (applicant_id) on delete cascade,
  skill_id        uuid not null references public.skill (skill_id) on delete cascade,
  data_version_id uuid not null references public.applicant_data_version (data_version_id) on delete cascade,
  primary key (applicant_id, skill_id)
);
create index if not exists applicant_skill_skill_idx on public.applicant_skill (skill_id);
alter table public.applicant_skill enable row level security;

create table if not exists public.unmapped_skill_term (
  term            text primary key check (char_length(term) between 1 and 100),
  display_term    text not null check (char_length(display_term) between 1 and 100),
  occurrences     integer not null default 1 check (occurrences > 0),
  status          text not null default 'new' check (status in ('new', 'mapped', 'ignored')),
  mapped_skill_id uuid references public.skill (skill_id) on delete set null,
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now()
);
create index if not exists unmapped_skill_term_status_idx on public.unmapped_skill_term (status, last_seen_at desc);
alter table public.unmapped_skill_term enable row level security;

comment on table public.applicant_skill is
  'Decision 50 Part B: bank skills of the applicant''s latest skill-mapping data version (MAT-06); counts only, never matching input.';
comment on table public.unmapped_skill_term is
  'Decision 50 Part B: resume skill terms no bank name or alias matched (term = normalized), for HR''s Review terms.';

commit;
