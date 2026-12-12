// Decision 57: the report SQL is only run against mocks in reports.test.js, which cannot catch a column that does not
// exist (it once read c.name; the column is company.company_name). This static test reads the repository's SQL, takes
// every alias.column it names and checks each column is created by a migration (helpers/migrationColumns.js, shared
// with email-log-columns.test.js). Decision 64: the Deployed list's columns are checked the same way.
import { describe, expect, it } from "vitest";

import { aliasColumnsIn, columnsOf } from "./helpers/migrationColumns.js";

const ALIASES = {
  ei: "endorsement_item",
  e: "endorsement",
  a: "application",
  la: "application",
  p: "applicant",
  v: "job_vacancy",
  c: "company",
  jr: "job_role",
  tp: "talent_pool",
  u: "user_account",
};

describe("every column the report SQL names exists in the migrations", () => {
  const used = aliasColumnsIn("apps/api/src/modules/reports/reports.repository.js", Object.keys(ALIASES));

  it("finds the columns it should (the test reads the real SQL)", () => {
    expect(used).toEqual(
      expect.arrayContaining([
        "ei.final_score",
        "e.sent_at",
        "e.status",
        "a.status_changed_at",
        "a.applied_at",
        "la.applied_at",
        "la.application_id",
        "p.city_code",
        "v.job_role_id",
        "v.company_id",
        "c.company_name",
        "jr.name",
        "tp.added_at",
        "tp.availability",
        "u.account_status",
        "u.talent_pool_opt_in",
        // decision 64: the Deployed list's select and order
        "p.first_name",
        "p.middle_name",
        "p.last_name",
        "p.suffix",
        "v.job_title",
        "a.application_id",
      ]),
    );
  });

  it("every alias maps to a table the migrations create", () => {
    for (const table of new Set(Object.values(ALIASES))) expect(columnsOf(table).size).toBeGreaterThan(2);
  });

  it("a multi-column alter table counts every column (decision 46 adds province_code … zip_code in one statement)", () => {
    expect([...columnsOf("applicant")]).toEqual(expect.arrayContaining(["province_code", "city_code", "barangay_code", "barangay", "zip_code"]));
    expect(columnsOf("company").has("name")).toBe(false); // the bug this test was written for
  });

  it.each(used)("%s", (ref) => {
    const [alias, column] = ref.split(".");
    expect(columnsOf(ALIASES[alias])).toContain(column);
  });
});
