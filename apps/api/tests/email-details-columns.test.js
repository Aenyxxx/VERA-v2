// Decision 73: the email worker's detail lookup (EMAIL_DETAILS_SQL) is only run against mocks in emailWorker.test.js,
// which cannot catch a column that does not exist. This static test takes the SQL findDetailsFor really sends and
// checks every alias.column against the migrations (helpers/migrationColumns.js, as applicants-columns does). Each
// alias names one table: a lateral uses the same alias inside and outside (s, ei, r, pi).
import { describe, expect, it } from "vitest";

import { findDetailsFor } from "../src/jobs/emailWorker.js";
import { aliasColumnsInText, columnsOf } from "./helpers/migrationColumns.js";

const ALIASES = {
  n: "notification",
  a: "application",
  v: "job_vacancy",
  s: "interview_schedule", // the latest attempt
  iu: "user_account", // its interviewer
  ei: "endorsement_item", // the board's endorsement item (the pending one first)
  r: "document_request",
  pi: "pool_invitation", // the invitation notices (no application_id)
  tp: "talent_pool",
  ap: "applicant",
  pv: "job_vacancy", // the invitation's vacancy
};

/** The SQL findDetailsFor sends (a fake db records it). */
async function sentSql() {
  const texts = [];
  const db = { query: async (sql) => (texts.push(sql), { rows: [] }) };
  await findDetailsFor(db, { notification_id: "11111111-1111-4111-8111-111111111111", notification_type: "job_invitation" });
  return texts.join("\n");
}

const inSent = aliasColumnsInText(await sentSql(), Object.keys(ALIASES));

describe("every column the email details SQL names exists in the migrations", () => {
  it("finds the columns it should (the test reads the real SQL)", () => {
    expect(inSent).toEqual(
      expect.arrayContaining([
        "n.notification_id",
        "n.application_id",
        "n.user_account_id",
        "n.created_at",
        "a.application_id",
        "a.job_vacancy_id",
        "v.job_vacancy_id",
        "v.job_title",
        "s.scheduled_at",
        "s.meeting_link",
        "s.interviewer_id",
        "s.application_id",
        "s.attempt_number",
        "iu.user_account_id",
        "iu.full_name",
        "ei.client_interview_at",
        "ei.application_id",
        "ei.outcome",
        "ei.endorsement_item_id",
        "r.document_type",
        "r.due_at",
        "r.application_id",
        "r.created_at",
        "pi.job_vacancy_id",
        "pi.due_at",
        "pi.talent_pool_id",
        "pi.kind",
        "pi.invited_at",
        "tp.talent_pool_id",
        "tp.applicant_id",
        "ap.applicant_id",
        "ap.user_account_id",
        "pv.job_vacancy_id",
        "pv.job_title",
      ]),
    );
  });

  it("every alias maps to a table the migrations create", () => {
    for (const table of new Set(Object.values(ALIASES))) expect(columnsOf(table).size).toBeGreaterThan(2);
  });

  it.each(inSent)("%s", (ref) => {
    const [alias, column] = ref.split(".");
    expect(columnsOf(ALIASES[alias])).toContain(column);
  });
});
