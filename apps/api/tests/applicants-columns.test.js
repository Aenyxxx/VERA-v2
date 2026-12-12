// Decision 74: the Applicant Management list SQL is only run against mocks in applicants.test.js, which cannot catch a
// column that does not exist (decision 74 adds a.job_vacancy_id, v.status and the Not applied filter). This static test
// takes the SQL listApplicants really sends (with the freePoolEntry fragment it embeds from domain/pool.js) and checks
// every alias.column against the migrations (helpers/migrationColumns.js, as board-columns and reports-columns do).
import { describe, expect, it, vi } from "vitest";

import { aliasColumnsInText, columnsOf } from "./helpers/migrationColumns.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));

const { listApplicants } = await import("../src/modules/applicants/applicants.repository.js");

const ALIASES = {
  a: "application", // the current application
  v: "job_vacancy",
  c: "company",
  p: "applicant",
  u: "user_account",
  tp: "talent_pool",
  b: "application", // freePoolEntry: the blocking applications
  x: "applicant_skill",
  n: "application", // decision 74: Not applied to a job
  nv: "job_vacancy",
};

/** The SQL listApplicants sends (a fake db records both statements). */
async function sentSql() {
  const texts = [];
  const db = { query: async (sql) => (texts.push(sql), { rows: [{ total: 0 }] }) };
  await listApplicants({ search: "", statuses: null, poolOnly: false, skillId: null, notApplied: true, page: 1, pageSize: 20 }, db);
  return texts.join("\n");
}

const inSent = aliasColumnsInText(await sentSql(), Object.keys(ALIASES));

describe("every column the Applicant Management list SQL names exists in the migrations", () => {
  it("finds the columns it should (the test reads the real SQL)", () => {
    expect(inSent).toEqual(
      expect.arrayContaining([
        "a.job_vacancy_id",
        "a.updated_at",
        "v.status",
        "v.job_title",
        "c.company_name",
        "p.photo_path",
        "p.user_account_id",
        "u.email",
        "u.account_status",
        "u.deactivation_reason",
        "tp.removed_at",
        "b.status",
        "x.skill_id",
        "n.applicant_id",
        "n.job_vacancy_id",
        "nv.status",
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
