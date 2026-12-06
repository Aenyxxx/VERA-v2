// Decision 59 (#22, changed for the client screen; owner yes 2026-12-06): static checks of
// 20261206016000_v2_client_accounts.sql. It must hold exactly the approved list: company_user, the company flag
// (default false), the enum client_approval_status (default not_sent), the four job_vacancy columns with their check
// and index, and the append-only vacancy_approval_event (4 actions, 3 withdraw reasons, comment rules), RLS on, no
// policies. Existing rows are unchanged (defaults only, no update, no backfill).
import { readFileSync } from "node:fs";
import path from "node:path";

import { APPROVAL_EVENT_ACTION, CLIENT_APPROVAL_STATUS, CLIENT_COMMENT_LIMITS, WITHDRAW_REASON } from "@vera/shared";
import { describe, expect, it } from "vitest";

const raw = readFileSync(path.join(import.meta.dirname, "../../../supabase/migrations/20261206016000_v2_client_accounts.sql"), "utf8");
const sql = raw.replace(/--.*$/gm, "");
const flat = sql.replace(/\s+/g, " ");
const table = (name) => sql.match(new RegExp(`create table public\\.${name} \\(([\\s\\S]*?)\\n\\);`))[1];
const columnNames = (body) => [...body.matchAll(/^\s{2}(\w+)\s+(uuid|text|timestamptz)/gm)].map(([, name]) => name);

describe("20261206016000_v2_client_accounts.sql", () => {
  it("runs in one transaction, sorts after the role file, and records the owner's yes", () => {
    expect(sql.trim()).toMatch(/^begin;[\s\S]*commit;$/);
    expect("20261206016000" > "20261206015000").toBe(true);
    expect(raw).toContain("owner yes: 2026-12-06");
  });

  it("company_user: one company per client account (the user is the key), RLS on", () => {
    const body = table("company_user");
    expect(columnNames(body)).toEqual(["user_account_id", "company_id", "created_by", "created_at"]);
    expect(body).toContain("user_account_id uuid primary key references public.user_account (user_account_id) on delete cascade");
    expect(body).toContain("company_id      uuid not null references public.company (company_id) on delete restrict");
    expect(body).toContain("created_by      uuid references public.user_account (user_account_id) on delete set null");
    expect(sql).toContain("create index company_user_company_idx on public.company_user (company_id);");
    expect(sql).toContain("alter table public.company_user enable row level security;");
  });

  it("company.requires_client_approval defaults to false (every existing company unchanged)", () => {
    expect(flat).toContain("alter table public.company add column requires_client_approval boolean not null default false;");
  });

  it("client_approval_status = @vera/shared CLIENT_APPROVAL_STATUS, in order (not_sent, no 'rejected')", () => {
    const values = [...flat.match(/create type public\.client_approval_status as enum \(([^)]*)\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(values).toEqual(Object.values(CLIENT_APPROVAL_STATUS));
    expect(values).toEqual(["not_sent", "pending", "approved", "changes_requested"]);
  });

  it("job_vacancy: the 4 approval columns (default not_sent), the state check and the partial index", () => {
    expect(flat).toContain("add column client_approval_status public.client_approval_status not null default 'not_sent'");
    expect(flat).toContain("add column client_approval_requested_at timestamptz");
    expect(flat).toContain("add column client_approval_decided_at timestamptz");
    expect(flat).toContain("add column client_approval_decided_by uuid references public.user_account (user_account_id) on delete set null");
    const check = flat.match(/add constraint job_vacancy_client_approval_check check \((.*?) end\)/)[1];
    expect(check).toContain(
      "when 'not_sent' then client_approval_requested_at is null and client_approval_decided_at is null and client_approval_decided_by is null",
    );
    expect(check).toContain(
      "when 'pending' then client_approval_requested_at is not null and client_approval_decided_at is null and client_approval_decided_by is null",
    );
    expect(check).toContain("else client_approval_requested_at is not null and client_approval_decided_at is not null");
    expect(flat).toContain(
      "create index job_vacancy_client_approval_idx on public.job_vacancy (company_id, client_approval_status) where client_approval_status <> 'not_sent';",
    );
  });

  it("vacancy_approval_event: the 7 columns, the 4 actions, the 3 withdraw reasons, the comment rules, RLS on", () => {
    const body = table("vacancy_approval_event");
    expect(columnNames(body)).toEqual(["approval_event_id", "job_vacancy_id", "action", "withdraw_reason", "comment", "actor_id", "created_at"]);
    expect(body).toContain("job_vacancy_id    uuid not null references public.job_vacancy (job_vacancy_id) on delete cascade");
    expect(body).toContain("actor_id          uuid references public.user_account (user_account_id) on delete set null");
    const actions = [...body.match(/vacancy_approval_event_action_check check \(action in \(([^)]*)\)\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(actions).toEqual(Object.values(APPROVAL_EVENT_ACTION));
    const reasons = [...body.match(/withdraw_reason in \(([^)]*)\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(reasons).toEqual(Object.values(WITHDRAW_REASON));
    const bodyFlat = body.replace(/\s+/g, " ");
    expect(bodyFlat).toContain("or (action <> 'withdrawn' and withdraw_reason is null)");
    expect(bodyFlat).toContain(
      `when 'changes_requested' then comment is not null and char_length(comment) between ${CLIENT_COMMENT_LIMITS.min} and ${CLIENT_COMMENT_LIMITS.max}`,
    );
    expect(bodyFlat).toContain(`when 'approved' then comment is null or char_length(comment) between 1 and ${CLIENT_COMMENT_LIMITS.max}`);
    expect(bodyFlat).toContain("else comment is null");
    expect(sql).toContain("create index vacancy_approval_event_vacancy_idx on public.vacancy_approval_event (job_vacancy_id, created_at desc);");
    expect(sql).toContain("alter table public.vacancy_approval_event enable row level security;");
  });

  it("changes nothing else: no policy, no drop, no update or backfill, no trigger, no other table", () => {
    expect(sql).not.toMatch(/create policy|drop |update public\.|insert into|create trigger|create or replace function/i);
    expect([...sql.matchAll(/create table public\.(\w+)/g)].map((m) => m[1])).toEqual(["company_user", "vacancy_approval_event"]);
    expect([...sql.matchAll(/alter table public\.(\w+)/g)].map((m) => m[1])).toEqual([
      "company_user",
      "company",
      "job_vacancy",
      "vacancy_approval_event",
    ]);
    expect([...sql.matchAll(/create type public\.(\w+)/g)].map((m) => m[1])).toEqual(["client_approval_status"]);
  });
});
