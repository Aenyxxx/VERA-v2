// Guards against drift: @vera/shared values must equal the SQL enums: created in the initial migration,
// extended by `alter type … add value` in later migrations (appended in file order, like Postgres does).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import * as shared from "@vera/shared";
import { describe, expect, it } from "vitest";

const migrationsDir = path.join(import.meta.dirname, "../../../supabase/migrations");
const read = (file) => readFileSync(path.join(migrationsDir, file), "utf8").replace(/--.*$/gm, ""); // drop SQL comments
const sql = read("20261006000000_initial_schema.sql");

// Types created in ANY migration (Phase 3 adds invitation_kind in 20261020010000), in file order.
const sqlEnums = {};
for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
  for (const [, name, body] of read(file).matchAll(/create type public\.(\w+)\s+as enum\s*\(([^;]*?)\);/g)) {
    sqlEnums[name] = [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  }
}
for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
  for (const [, name, value] of read(file).matchAll(/alter type public\.(\w+) add value (?:if not exists )?'([^']+)'/g)) {
    if (!sqlEnums[name].includes(value)) sqlEnums[name].push(value);
  }
}

// The LAST definition across the migrations (file order) is the one in force: Phase 2 (20261019010000) replaces the
// function and rebuilds the index with the final-interview statuses.
const migrationFiles = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
function lastMatch(pattern) {
  let found = null;
  for (const file of migrationFiles) {
    for (const match of read(file).matchAll(pattern)) found = match[1];
  }
  return [...found.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

const cases = {
  user_role: shared.ROLES,
  account_status: shared.ACCOUNT_STATUS,
  gender_type: shared.GENDER,
  gender_requirement: shared.GENDER_REQUIREMENT,
  education_level: shared.EDUCATION_LEVELS,
  vacancy_status: shared.VACANCY_STATUS,
  applicant_type: shared.APPLICANT_TYPE,
  application_source: shared.APPLICATION_SOURCE,
  application_status: shared.APPLICATION_STATUS,
  verification_status: shared.VERIFICATION_STATUS,
  document_type: shared.DOCUMENT_TYPE,
  request_status: shared.REQUEST_STATUS,
  interview_status: shared.INTERVIEW_STATUS,
  endorsement_status: shared.ENDORSEMENT_STATUS,
  endorsement_outcome: shared.ENDORSEMENT_OUTCOME,
  training_status: shared.TRAINING_STATUS,
  pool_reason: shared.POOL_REASON,
  pool_availability: shared.POOL_AVAILABILITY,
  invitation_status: shared.INVITATION_STATUS,
  invitation_kind: shared.INVITATION_KIND, // Phase 3
  email_status: shared.EMAIL_STATUS,
  consent_kind: shared.CONSENT_KIND, // decision 42 (20261205000000)
  reapply_wait_unit: shared.REAPPLY_WAIT_UNIT, // decision 52 (20261206009000)
  reapply_scope: shared.REAPPLY_SCOPE,
  reapply_counts_from: shared.REAPPLY_COUNTS_FROM,
  data_version_kind: shared.DATA_VERSION_KIND, // decision 44 (20261206011000)
  client_approval_status: shared.CLIENT_APPROVAL_STATUS, // decision 59 (20261206016000; user_role + client: 20261206015000)
};

describe("@vera/shared mirrors the SQL enums", () => {
  it("covers every enum in the migration", () => {
    expect(Object.keys(cases).sort()).toEqual(Object.keys(sqlEnums).sort());
  });

  it.each(Object.entries(cases))("%s", (name, values) => {
    expect(Object.values(values)).toEqual(sqlEnums[name]);
  });

  it("ACTIVE_APPLICATION_STATUSES equals the latest is_active_application_status()", () => {
    const active = lastMatch(/function public\.is_active_application_status[\s\S]*?select s in \(([^)]*)\)/g);
    expect([...shared.ACTIVE_APPLICATION_STATUSES]).toEqual(active);
    expect(active).toEqual(expect.arrayContaining(["endorsed", "final_interview_scheduled", "for_hiring"]));
  });

  it("decision 33: PACKET_STATUSES = passed onward through the client's decision, never a neutral or pre-pass end", () => {
    expect([...shared.PACKET_STATUSES]).toEqual([
      "passed", "passed_awaiting_confirmation", "for_endorsement", "endorsed", "final_interview_scheduled", "for_hiring",
      "for_training", "for_requirements", "for_orientation", "hired", "not_hired", // decision 37C stages
    ]);
    for (const s of ["did_not_pass", "standby", "archived", "training_failed", "not_selected", "dropped", "waiting_pool", "shortlisted"]) {
      expect(shared.PACKET_STATUSES).not.toContain(s);
    }
    for (const s of shared.PACKET_STATUSES) expect(Object.values(shared.APPLICATION_STATUS)).toContain(s);
  });

  it("WITH_CLIENT_STATUSES are endorsed, final_interview_scheduled, for_hiring and the 37C stages (all ongoing)", () => {
    expect([...shared.WITH_CLIENT_STATUSES]).toEqual([
      "endorsed", "final_interview_scheduled", "for_hiring", "for_training", "for_requirements", "for_orientation",
    ]);
    for (const s of shared.WITH_CLIENT_STATUSES) expect(shared.ACTIVE_APPLICATION_STATUSES).toContain(s);
  });

  it("decision 37C: CLIENT_STAGES is the fixed order ending at hired; NEXT_CLIENT_STAGE moves one stage forward", () => {
    expect([...shared.CLIENT_STAGES]).toEqual(["final_interview_scheduled", "for_training", "for_requirements", "for_orientation", "hired"]);
    expect({ ...shared.NEXT_CLIENT_STAGE }).toEqual({
      final_interview_scheduled: "for_training",
      for_training: "for_requirements",
      for_requirements: "for_orientation",
    });
    for (const s of shared.CLIENT_STAGES) expect(Object.values(shared.APPLICATION_STATUS)).toContain(s);
  });

  it("POOL_TABS (decision 18) cover every pool reason exactly once: Waiting and Returned by Client", () => {
    const all = Object.values(shared.POOL_TABS).flatMap((tab) => tab.reasons);
    expect([...all].sort()).toEqual([...sqlEnums.pool_reason].sort());
    expect(new Set(all).size).toBe(all.length);
    expect(shared.POOL_TABS.client.reasons).toEqual(["not_hired", "training_failed"]);
    expect([shared.POOL_TABS.waiting.label, shared.POOL_TABS.client.label]).toEqual(["Waiting", "Returned by Client"]);
  });

  it("every application status has HR and applicant labels and a tone", () => {
    for (const status of Object.values(shared.APPLICATION_STATUS)) {
      expect(shared.APPLICATION_STATUS_LABELS[status]).toMatchObject({
        hr: expect.any(String),
        applicant: expect.any(String),
        tone: expect.any(String),
      });
    }
  });

  it("decision 58: every application status is in exactly one board column; the columns keep the stage order", () => {
    const placed = shared.BOARD_COLUMNS.flatMap((column) => column.statuses);
    expect([...placed].sort()).toEqual(Object.values(shared.APPLICATION_STATUS).sort());
    expect(new Set(placed).size).toBe(placed.length);
    expect(shared.BOARD_COLUMNS.map((c) => c.id)).toEqual([
      "applied", "shortlisted", "interview", "evaluated", "endorsed", "training", "requirements", "orientation", "deployed", "closed",
    ]);
    expect(Object.values(shared.BOARD_COLUMN_LABELS)).toEqual([
      "Applied", "Shortlisted", "Initial interview", "Evaluated", "Endorsed / Final interview", "For training", "For requirements",
      "For orientation", "Deployed", "Closed",
    ]);
    for (const status of Object.values(shared.APPLICATION_STATUS)) {
      expect(shared.BOARD_COLUMNS.find((c) => c.id === shared.boardColumnOf(status)).statuses).toContain(status);
    }
    expect(shared.boardColumnOf("unknown")).toBeNull();
    // the stage columns hold exactly the 37C client stages, one each
    expect(["training", "requirements", "orientation", "deployed"].map((id) => shared.BOARD_COLUMNS.find((c) => c.id === id).statuses[0])).toEqual(
      shared.CLIENT_STAGES.slice(1),
    );
    // the Closed column = every final status but Deployed and the two not-shortlisted ends (shown under Applied)
    const closed = shared.BOARD_COLUMNS.find((c) => c.id === "closed").statuses;
    expect([...closed].sort()).toEqual(
      [...shared.APPLICATION_OUTCOME.FAILED, ...shared.APPLICATION_OUTCOME.NEUTRAL]
        .filter((s) => s !== "prescreen_failed" && s !== "below_threshold")
        .sort(),
    );
  });

  it("every application status has exactly one outcome class (BR-17..BR-19)", () => {
    const classes = Object.values(shared.APPLICATION_OUTCOME).flat();
    expect([...classes].sort()).toEqual(Object.values(shared.APPLICATION_STATUS).sort());
    expect(new Set(classes).size).toBe(classes.length);
  });

  it("BLOCKS_APPLYING_STATUSES equals the latest predicate of application_one_ongoing_per_applicant", () => {
    const blocking = lastMatch(
      /create unique index (?:if not exists )?application_one_ongoing_per_applicant[\s\S]*?where status in \(([^)]*)\)/g,
    );
    expect([...shared.BLOCKS_APPLYING_STATUSES]).toEqual(blocking);
    expect(blocking.at(-1)).toBe("hired");
  });

  it("application_active_idx (latest) lists exactly the active statuses", () => {
    const active = lastMatch(/create index (?:if not exists )?application_active_idx[\s\S]*?where status in \(([^)]*)\)/g);
    expect(active).toEqual([...shared.ACTIVE_APPLICATION_STATUSES]);
  });
});

// Decision 29: the SQL enum keeps its older values, but applicants upload and HR requests only these three.
describe("supporting document types (decision 29)", () => {
  it("upload and request offer Certificate, Diploma, Other, in that order", () => {
    expect([...shared.SUPPORTING_DOCUMENT_TYPES]).toEqual(["certificate", "diploma", "other"]);
    expect([...shared.REQUESTABLE_DOCUMENT_TYPES]).toEqual(["certificate", "diploma", "other"]);
    expect(shared.SUPPORTING_DOCUMENT_TYPES.map((t) => shared.DOCUMENT_TYPE_LABELS[t])).toEqual(["Certificate", "Diploma", "Other"]);
  });

  it("Certificate and Other may have several copies; Diploma is one current document", () => {
    expect([...shared.MULTI_DOCUMENT_TYPES]).toEqual(["certificate", "other"]);
  });
});

// Phase 4 (decision 19): one FR-AUTH-02 password rule for seed:admin, the User Management API, and its web form.
describe("PASSWORD_PATTERN (FR-AUTH-02)", () => {
  it("needs 8+ characters with a letter and a number", () => {
    expect(["Temp1234", "abcdefg1", "1234567a"].every((p) => shared.PASSWORD_PATTERN.test(p))).toBe(true);
    expect(["abcdefgh", "12345678", "abc123", ""].some((p) => shared.PASSWORD_PATTERN.test(p))).toBe(false);
  });

  it("seed:admin and the users schema import it instead of keeping their own regex", () => {
    for (const file of ["scripts/seed-admin.js", "src/modules/users/users.schemas.js"]) {
      const text = readFileSync(path.join(import.meta.dirname, "..", file), "utf8");
      expect(text).toMatch(/import \{[^}]*PASSWORD_PATTERN[^}]*\} from "@vera\/shared"/);
      expect(text).not.toMatch(/\(\?=\.\*\[A-Za-z\]\)/);
    }
  });
});

// Decision 67: the deployment location line, written by the API (and seed:demo) from the cities, previewed by the form.
describe("deploymentLocationLine (decision 67)", () => {
  const city = (cityName, provinceName = "Bulacan", provinceCode = "0301400000") => ({ cityCode: "x", cityName, provinceCode, provinceName });

  it("no cities = null (any location; the applicant card shows its own Any location tag)", () => {
    expect(shared.deploymentLocationLine([])).toBeNull();
  });

  it("one city, or up to 3 of one province: the names in the chosen order, then the province", () => {
    expect(shared.deploymentLocationLine([city("City of Baliwag")])).toBe("City of Baliwag, Bulacan");
    expect(shared.deploymentLocationLine([city("Bocaue"), city("City of Baliwag"), city("City of Malolos")])).toBe(
      "Bocaue, City of Baliwag, City of Malolos, Bulacan",
    );
  });

  it("more than 3, or more than one province: the first city and how many more", () => {
    const four = ["Bocaue", "City of Baliwag", "City of Malolos", "Guiguinto"].map((name) => city(name));
    expect(shared.deploymentLocationLine(four)).toBe("Bocaue, Bulacan and 3 more");
    expect(shared.deploymentLocationLine([city("City of Baliwag"), city("Angeles City", "Pampanga", "0305400000")])).toBe(
      "City of Baliwag, Bulacan and 1 more",
    );
  });

  it("uses the city and province names only, never anything else on the row (rule 4)", () => {
    const row = { ...city("Bocaue"), companyName: "Kabayan Mart", companyId: "c1" };
    expect(shared.deploymentLocationLine([row])).toBe("Bocaue, Bulacan");
  });

  it("the API and seed:demo import it from @vera/shared (one helper, no copy of their own)", () => {
    for (const file of ["src/modules/vacancies/vacancies.service.js", "scripts/demo-data.js"]) {
      const text = readFileSync(path.join(import.meta.dirname, "..", file), "utf8");
      expect(text).toMatch(/import \{[^}]*\bdeploymentLocationLine\b[^}]*\} from "@vera\/shared"/);
      expect(text).not.toMatch(/function deploymentLocationLine|function locationLine/);
    }
  });
});
