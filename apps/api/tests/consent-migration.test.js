// Decisions 42 / 49 Part B, migration 20261205000000_v2_applicant_consent.sql (static check, like
// competency-rubric.test.js): the consent table, the opt-in column, and the replaced account trigger function, which
// must keep today's behaviour (role from app_metadata, provider, full_name, on conflict do nothing) and only ADD the
// sign-up consent rows for a newly created account.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const read = (file) => readFileSync(path.join(root, "supabase/migrations", file), "utf8").replace(/--.*$/gm, "");
const sql = read("20261205000000_v2_applicant_consent.sql");
const squash = (text) => text.replace(/\s+/g, " ");
const fn = squash(sql.match(/create or replace function public\.handle_confirmed_auth_user\(\)([\s\S]*?)\$\$;/)[1]);
const original = squash(
  read("20261006000000_initial_schema.sql").match(/create or replace function public\.handle_confirmed_auth_user\(\)([\s\S]*?)\$\$;/)[1],
);

describe("migration 20261205000000_v2_applicant_consent", () => {
  it("runs in one transaction and adds the consent_kind enum", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    expect(squash(sql)).toContain(
      "create type public.consent_kind as enum ('privacy_notice', 'terms', 'talent_pool', 'profile_declaration');",
    );
  });

  it("creates consent_record with the approved columns, checks, cascade, index and RLS (no policies)", () => {
    const table = squash(sql.match(/create table if not exists public\.consent_record \(([\s\S]*?)\n\);/)[1]);
    for (const part of [
      "consent_record_id uuid primary key default gen_random_uuid()",
      "user_account_id uuid not null references public.user_account (user_account_id) on delete cascade",
      "kind public.consent_kind not null",
      "granted boolean not null",
      "document_version text check (document_version is null or char_length(document_version) between 1 and 20)",
      "consent_text_hash text check (consent_text_hash is null or consent_text_hash ~ '^[0-9a-f]{64}$')",
      "source text not null check (source in ('signup', 'profile', 'apply'))",
      "user_agent text check (user_agent is null or char_length(user_agent) <= 500)",
      "ip_address inet",
      "created_at timestamptz not null default now()",
    ]) {
      expect(table).toContain(part);
    }
    expect(squash(sql)).toContain("on public.consent_record (user_account_id, kind, created_at desc);");
    expect(sql).toMatch(/alter table public\.consent_record enable row level security;/);
    expect(sql).not.toMatch(/create policy/i);
  });

  it("adds user_account.talent_pool_opt_in boolean not null default false, with no backfill (owner)", () => {
    expect(squash(sql)).toContain("alter table public.user_account add column if not exists talent_pool_opt_in boolean not null default false;");
    expect(sql).not.toMatch(/update public\.user_account/i);
    expect(sql).not.toMatch(/insert into public\.consent_record[\s\S]*select/i); // no rows for existing users
  });

  it("the replaced function keeps today's account insert (role, provider, full_name, on conflict do nothing)", () => {
    for (const kept of [
      "security definer set search_path = ''",
      "coalesce((new.raw_app_meta_data ->> 'vera_role')::public.user_role, 'applicant')",
      "coalesce(new.raw_app_meta_data ->> 'provider', 'email')",
      "new.raw_user_meta_data ->> 'full_name'",
      "on conflict (user_account_id) do nothing;",
      "return new;",
    ]) {
      expect(original).toContain(kept);
      expect(fn).toContain(kept);
    }
  });

  it("writes the 3 sign-up consent rows only for a newly created account that came with the form's consent", () => {
    expect(fn).toContain("get diagnostics inserted = row_count;");
    expect(fn).toContain("if inserted = 1 and has_form then insert into public.consent_record");
    expect(fn).toMatch(/'privacy_notice'.*'terms'.*'talent_pool'/);
    expect(fn.match(/'signup'/g)).toHaveLength(3);
    expect(fn).toContain("has_form and opt_in"); // the account's opt-in
    // defensive reads: no cast of user-controlled metadata that could fail and block the confirmation
    expect(fn).not.toMatch(/->>\s*'talent_pool_opt_in'\)::boolean/);
    expect(fn).toContain("case when consent ->> 'privacy_hash' ~ '^[0-9a-f]{64}$' then consent ->> 'privacy_hash' end");
  });

  it("does not touch the triggers (same on_auth_user_created / on_auth_user_confirmed)", () => {
    expect(sql).not.toMatch(/create trigger|drop trigger/i);
  });
});
