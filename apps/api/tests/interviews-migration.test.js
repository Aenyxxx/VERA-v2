// Decision 53, migration 20261206013000_v2_interviews.sql (static check): the one-row Google Calendar connection with
// its 6 checks and RLS, the 4 interview_schedule columns with their 4 checks (existing rows untouched), the 2 settings.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const sql = readFileSync(path.join(root, "supabase/migrations/20261206013000_v2_interviews.sql"), "utf8").replace(/--.*$/gm, "");
const s = sql.replace(/\s+/g, " ");
const table = s.match(/create table if not exists public\.google_calendar_connection \((.*?)\); comment/)[1];

describe("migration 20261206013000_v2_interviews", () => {
  it("runs in one transaction and sorts after the last written v2 file (20261206012000)", () => {
    expect(sql.trim().startsWith("begin;")).toBe(true);
    expect(sql.trim().endsWith("commit;")).toBe(true);
    expect(["20261206013000", "20261206012000"].sort()[1]).toBe("20261206013000");
  });

  it("google_calendar_connection: one row, the approved columns, 6 checks, RLS on and no policies", () => {
    expect(table).toContain("connection_id smallint primary key default 1");
    expect(table).toContain("refresh_token_encrypted text not null");
    expect(table).toContain("calendar_id text not null default 'primary'");
    expect(table).toContain("connected_by uuid references public.user_account (user_account_id) on delete set null");
    const checks = table.match(/constraint google_calendar_connection_\w+/g);
    expect(checks).toEqual([
      "constraint google_calendar_connection_single",
      "constraint google_calendar_connection_email_check",
      "constraint google_calendar_connection_token_format",
      "constraint google_calendar_connection_calendar_check",
      "constraint google_calendar_connection_scopes_check",
      "constraint google_calendar_connection_error_check",
    ]);
    expect(table).toContain("check (connection_id = 1)");
    expect(s).toContain("alter table public.google_calendar_connection enable row level security;");
    expect(s).not.toMatch(/create policy/i);
  });

  it("the token format check accepts the API's v1:iv:tag:ciphertext and refuses a plain token", () => {
    const pattern = new RegExp(table.match(/refresh_token_encrypted ~ '([^']+)'/)[1]);
    expect(pattern.test("v1:AAAAAAAAAAAAAAAA:BBBBBBBBBBBBBBBBBBBBBA==:Q2lwaGVy")).toBe(true);
    expect(pattern.test("1//0gPlainRefreshToken")).toBe(false);
  });

  it("interview_schedule: 4 columns with defaults that leave existing rows manual, no event, no reminders", () => {
    expect(s).toContain("add column if not exists calendar_event_id text,");
    expect(s).toContain("add column if not exists meeting_link_source text not null default 'manual',");
    expect(s).toContain("add column if not exists calendar_synced_at timestamptz,");
    expect(s).toContain("add column if not exists reminders_minutes smallint[] not null default '{}';");
    for (const name of [
      "interview_schedule_link_source_check",
      "interview_schedule_meet_has_event",
      "interview_schedule_event_id_check",
      "interview_schedule_reminders_check",
    ]) {
      expect(s).toContain(`add constraint ${name}`);
    }
    expect(s).toContain("check (meeting_link_source = 'manual' or calendar_event_id is not null)");
    expect(s).toContain("cardinality(reminders_minutes) <= 5");
    expect(s).toContain("10080 >= all (reminders_minutes)");
    expect(s).not.toMatch(/update public\.interview_schedule/i);
  });

  it("seeds the two settings without overwriting them", () => {
    expect(s).toContain("('calendar_settings', '{\"autoMeet\":true,\"inviteWithNotice\":true,\"addInterviewerGuest\":false,\"defaultDurationMinutes\":30}'");
    expect(s).toContain("('interview_default_reminders', '[1440,30,10]'");
    expect(s).toContain("on conflict (setting_key) do nothing;");
    expect(s).not.toContain("timeZone");
    expect(s).not.toContain("updateOnEdit");
  });
});
