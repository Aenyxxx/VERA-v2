// Decision 58: the board SQL is only run against mocks in board.test.js, which cannot catch a column that does not exist.
// This static test checks every alias.column against the migrations (helpers/migrationColumns.js, as reports-columns and
// email-log-columns do), twice: in the repository file itself, and in the SQL text the repository really sends, which
// also holds the decision 44 fragments it embeds from data-versions.repository.js (changedAfterInterviewSql,
// newResumeToVerifySql; that file's other SQL uses the same aliases for other tables, so it is not scanned as a file).
import { describe, expect, it, vi } from "vitest";

import { aliasColumnsIn, aliasColumnsInText, columnsOf } from "./helpers/migrationColumns.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));

const { listBoardCards, listBoardVacancies } = await import("../src/modules/board/board.repository.js");

const ALIASES = {
  v: "job_vacancy",
  c: "company",
  h: "application", // the Deployed count
  a: "application",
  o: "application", // ratings on file: the applicant's other applications
  p: "applicant",
  m: "matching_result",
  fe: "final_evaluation",
  x: "final_evaluation",
  r: "resume",
  d: "supporting_document",
  q: "document_request",
  s: "interview_schedule",
  i: "endorsement_item",
  dv: "applicant_data_version", // decision 44 fragments
  nr: "resume",
  u: "user_account", // decision 74: email, account status, HR's reason
  ca: "application", // decision 74: the applicant's current application (any vacancy)
  cv: "job_vacancy",
};

/** The SQL each repository function sends (a fake db records it). */
async function sentSql() {
  const texts = [];
  const db = { query: async (sql) => (texts.push(sql), { rows: [] }) };
  await listBoardVacancies(["open"], db);
  await listBoardCards("77777777-7777-4777-8777-777777777701", db);
  return texts.join("\n");
}

const inFile = aliasColumnsIn("apps/api/src/modules/board/board.repository.js", Object.keys(ALIASES));
const inSent = aliasColumnsInText(await sentSql(), Object.keys(ALIASES));

describe("every column the board SQL names exists in the migrations", () => {
  it("finds the columns it should (the tests read the real SQL)", () => {
    expect(inFile).toEqual(
      expect.arrayContaining([
        "v.posted_at",
        "v.slots_needed",
        "c.company_name",
        "h.job_vacancy_id",
        "a.applied_at",
        "a.resume_id",
        "p.photo_path",
        "p.city_code",
        "m.matching_score",
        "fe.final_score",
        "x.application_id",
        "o.applicant_id",
        "d.is_current",
        "q.status",
        "s.attempt_number",
        "s.confirm_due_at",
        "i.outcome",
        // decision 74
        "a.applicant_id",
        "a.updated_at",
        "p.user_account_id",
        "u.user_account_id",
        "u.email",
        "u.account_status",
        "u.deactivation_reason",
        "ca.applicant_id",
        "ca.updated_at",
        "cv.job_title",
      ]),
    );
    // the decision 44 fragments are only in the sent text
    expect(inSent).toEqual(expect.arrayContaining(["dv.created_at", "dv.applicant_id", "s.created_at", "nr.uploaded_at", "nr.verification_status"]));
    expect(inFile).not.toContain("dv.created_at");
    for (const ref of inFile) expect(inSent).toContain(ref);
  });

  it("every alias maps to a table the migrations create", () => {
    for (const table of new Set(Object.values(ALIASES))) expect(columnsOf(table).size).toBeGreaterThan(2);
  });

  it.each(inSent)("%s", (ref) => {
    const [alias, column] = ref.split(".");
    expect(columnsOf(ALIASES[alias])).toContain(column);
  });
});
