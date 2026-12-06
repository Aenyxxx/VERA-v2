// Decision 55 remainder: the email log's SQL is only run against mocks in emailLog.test.js, which cannot catch a column
// that does not exist. This static test reads the repository's SQL, takes every alias.column it names (n = notification,
// u = user_account, p = applicant, a = application, v = job_vacancy) and checks each column is created by a migration
// (create table … or every add column of an alter table; helpers/migrationColumns.js, shared with decision 57).
import { describe, expect, it } from "vitest";

import { aliasColumnsIn, columnsOf } from "./helpers/migrationColumns.js";

const ALIASES = { n: "notification", u: "user_account", p: "applicant", a: "application", v: "job_vacancy" };

describe("every column the email-log SQL names exists in the migrations", () => {
  const used = aliasColumnsIn("apps/api/src/modules/email-log/email-log.repository.js", Object.keys(ALIASES));

  it("finds the columns it should (the test reads the real SQL)", () => {
    expect(used).toEqual(
      expect.arrayContaining(["n.email_status", "n.email_error", "n.email_attempts", "p.middle_name", "p.suffix", "u.email", "v.job_title"]),
    );
  });

  it.each(used)("%s", (ref) => {
    const [alias, column] = ref.split(".");
    expect(columnsOf(ALIASES[alias])).toContain(column);
  });
});
