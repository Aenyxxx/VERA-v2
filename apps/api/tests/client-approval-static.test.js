// Decision 59 static checks (owner conditions 2 and 6, the append-only history, the column names):
// - every job_vacancy column is classified "counted" or "internal" (a new unclassified column fails);
// - vacancy_approval_event is append-only: no update / delete of it anywhere in apps/api;
// - every path that can set a vacancy to published (open) is listed and goes through the guard;
// - the client SQL names only columns the migrations create.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { CLIENT_APPROVAL_STATUS as CA, publishBlockReason, VACANCY_STATUS as V, WAITING_FOR_CLIENT_APPROVAL } from "@vera/shared";
import { describe, expect, it, vi } from "vitest";

import { aliasColumnsIn, columnsOf, repoRoot } from "./helpers/migrationColumns.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
const { approvalSnapshot, COUNTED_COLUMNS, JOB_VACANCY_COLUMN_CLASS } = await import("../src/domain/clientApproval.js");

const apiDir = path.join(repoRoot, "apps/api");
function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : jsFiles(full);
    return name.endsWith(".js") ? [full] : [];
  });
}
const sourceFiles = [...jsFiles(path.join(apiDir, "src")), ...jsFiles(path.join(apiDir, "scripts"))];
const rel = (file) => path.relative(apiDir, file).split(path.sep).join("/");
const read = (file) => readFileSync(file, "utf8");

describe("owner condition 6: every job_vacancy column is classified", () => {
  it("the map's keys are exactly the job_vacancy columns of the migrations (42), each counted or internal", () => {
    const columns = [...columnsOf("job_vacancy")].sort();
    expect(columns).toHaveLength(42);
    expect(Object.keys(JOB_VACANCY_COLUMN_CLASS).sort()).toEqual(columns);
    expect(new Set(Object.values(JOB_VACANCY_COLUMN_CLASS))).toEqual(new Set(["counted", "internal"]));
  });

  it("the counted columns are what the client approves (page fields + who may apply + the company)", () => {
    expect([...COUNTED_COLUMNS].sort()).toEqual(
      [
        "company_id", "deployment_location", "employment_type", "experience_requirement", "gender_requirement",
        "job_description", "job_title", "key_responsibilities", "max_age", "min_age", "min_education_level",
        "min_height_cm", "required_skills", "slots_needed",
      ].sort(),
    );
  });

  it("approvalSnapshot selects exactly the counted columns plus the deployment city codes", async () => {
    const client = { query: vi.fn(async () => ({ rows: [{ job_title: "Cashier" }] })) };
    await approvalSnapshot(client, "v1");
    const [sql, params] = client.query.mock.calls[0];
    const selected = [...sql.split(/\bfrom public\.job_vacancy v\b/)[0].matchAll(/\bv\.([a-z_]+)/g)].map((m) => m[1]);
    expect(selected.filter((c) => c !== "job_vacancy_id").sort()).toEqual([...COUNTED_COLUMNS].sort());
    expect(sql).toContain("array_agg(c.city_code order by c.city_code) from public.job_vacancy_city c");
    expect(params).toEqual(["v1"]);
  });
});

describe("vacancy_approval_event is append-only", () => {
  it("no file in apps/api updates, deletes or truncates it", () => {
    const offenders = sourceFiles.filter((file) =>
      /(update\s+(public\.)?vacancy_approval_event|delete\s+from\s+(public\.)?vacancy_approval_event|truncate[^;]*vacancy_approval_event)/i.test(read(file)),
    );
    expect(sourceFiles.length).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });

  it("only domain/clientApproval.js inserts into it", () => {
    const writers = sourceFiles.filter((file) => /insert\s+into\s+public\.vacancy_approval_event/i.test(read(file))).map(rel);
    expect(writers).toEqual(["src/domain/clientApproval.js"]);
  });

  it("no route can change it: the client and vacancy routers have no PATCH / DELETE on an event", () => {
    const client = read(path.join(apiDir, "src/modules/client-vacancies/client-vacancies.routes.js"));
    expect(client).toMatch(/clientVacanciesRouter\.get\("\/"/);
    expect(client).not.toMatch(/\.(patch|put|delete)\(/);
    const code = (file) => read(file).replace(/\/\/.*$/gm, ""); // comments may say "append-only"
    const routers = sourceFiles.filter((f) => f.endsWith(".routes.js")).map(code).join("\n");
    expect(routers).toContain("clientVacanciesRouter.post(");
    expect(routers).not.toMatch(/approval[-_ ]?event/i);
  });
});

describe("owner condition 2: every code path that can publish", () => {
  it("only setVacancyStatus writes job_vacancy.status", () => {
    const statusWriters = [];
    for (const file of sourceFiles) {
      for (const [, setClause] of read(file).matchAll(/update public\.job_vacancy\s+set([\s\S]*?)\bwhere\b/g)) {
        if (/(^|[\s,])status\s*=/.test(setClause)) statusWriters.push(rel(file));
      }
    }
    expect(statusWriters).toEqual(["src/modules/vacancies/vacancies.repository.js"]);
    const repo = read(path.join(apiDir, "src/modules/vacancies/vacancies.repository.js"));
    expect(repo.match(/export async function setVacancyStatus[\s\S]*?\n}/)[0]).toContain("set status = $2");
  });

  it("the exact callers of setVacancyStatus, and the only ones that can reach open are guarded or reopen", () => {
    const calls = sourceFiles.flatMap((file) =>
      read(file)
        .split("\n")
        .filter((line) => line.includes("setVacancyStatus(") && !line.includes("export async function"))
        .map((line) => `${rel(file)}: ${line.trim()}`),
    );
    expect(calls.sort()).toEqual([
      'scripts/demo-data.js: await setVacancyStatus(client, vacancyId, assertTransition(VACANCY_STATUS.DRAFT, "publish"), { posted: true });',
      'src/modules/applications/applications.service.js: await setVacancyStatus(client, vacancyId, assertVacancyTransition(locked.status, "close"), { closed: true });',
      "src/modules/endorsements/endorsements.service.js: await setVacancyStatus(client, item.vacancyId, vacancyStatus);",
      'src/modules/invitations/invitations.service.js: await setVacancyStatus(client, offer.vacancyId, assertVacancyTransition(locked.status, "close"), { closed: true });',
      "src/modules/ranking/ranking.service.js: await setVacancyStatus(client, vacancyId, nextStatus);",
      'src/modules/vacancies/vacancies.service.js: await setVacancyStatus(client, vacancyId, nextStatus, { posted: action === "publish", closed: action === "close" });',
    ]);
    // system moves never reach open: fill / endorse
    expect(read(path.join(apiDir, "src/modules/endorsements/endorsements.service.js"))).toContain('vacancyStatus = assertSystemMove(vacancy.status, "fill");');
    expect(read(path.join(apiDir, "src/modules/ranking/ranking.service.js"))).toContain('const nextStatus = assertSystemMove(vacancy.status, "endorse");');
  });

  it("the publish action locks the company, then the vacancy, then asks the guard; the seed asks the same guard", () => {
    const service = read(path.join(apiDir, "src/modules/vacancies/vacancies.service.js"));
    const body = service.match(/export async function changeVacancyStatus[\s\S]*?\n}/)[0];
    const company = body.indexOf('action === "publish" ? await lockVacancyCompany(client, vacancyId)');
    const vacancy = body.indexOf("await lockVacancy(client, vacancyId)");
    const guard = body.indexOf("publishBlockReason({");
    expect(company).toBeGreaterThan(-1);
    expect(vacancy).toBeGreaterThan(company);
    expect(guard).toBeGreaterThan(vacancy);
    expect(body).toContain("if (blocked) throw conflict(blocked);");
    const seed = read(path.join(apiDir, "scripts/demo-data.js"));
    expect(seed).toContain("if (requiresClientApproval) {");
    expect(seed).toContain("publishBlockReason({ requiresClientApproval, clientApprovalStatus: CLIENT_APPROVAL_STATUS.NOT_SENT })");
    expect(seed).not.toContain("src/domain/clientApproval.js"); // review fix 2: the seed takes the pure guard from @vera/shared
  });

  it("PATCH cannot publish: the draft schema drops a status key, the published path refuses it", async () => {
    const { vacancySchema, PUBLISHED_EDITABLE_FIELDS } = await import("../src/modules/vacancies/vacancies.schemas.js");
    expect(vacancySchema.shape.status).toBeUndefined();
    expect(PUBLISHED_EDITABLE_FIELDS).not.toContain("status");
  });
});

describe("publishBlockReason (@vera/shared, pure)", () => {
  it("blocks only a company that requires approval and a vacancy that is not approved", () => {
    for (const status of [CA.NOT_SENT, CA.PENDING, CA.CHANGES_REQUESTED]) {
      expect(publishBlockReason({ requiresClientApproval: true, clientApprovalStatus: status })).toBe(WAITING_FOR_CLIENT_APPROVAL);
    }
    expect(WAITING_FOR_CLIENT_APPROVAL).toBe("Waiting for client approval.");
    expect(publishBlockReason({ requiresClientApproval: true, clientApprovalStatus: CA.APPROVED })).toBeNull();
    for (const status of Object.values(CA)) {
      expect(publishBlockReason({ requiresClientApproval: false, clientApprovalStatus: status })).toBeNull();
    }
    expect(V.OPEN).toBe("open");
  });
});

describe("the decision 59 SQL names only columns the migrations create", () => {
  const files = {
    "apps/api/src/modules/client-vacancies/client-vacancies.repository.js": { v: "job_vacancy", e: "vacancy_approval_event" },
    "apps/api/src/modules/client-accounts/client-accounts.repository.js": { u: "user_account", cu: "company_user", c: "company" },
    "apps/api/src/domain/clientApproval.js": { e: "vacancy_approval_event", u: "user_account", cu: "company_user", v: "job_vacancy" },
    "apps/api/src/modules/me/me.repository.js": { cu: "company_user", u: "user_account", c: "company" },
  };
  it.each(Object.entries(files))("%s", (file, aliases) => {
    const used = aliasColumnsIn(file, Object.keys(aliases));
    expect(used.length).toBeGreaterThan(3);
    for (const ref of used) {
      const [alias, column] = ref.split(".");
      expect(columnsOf(aliases[alias]).has(column), ref).toBe(true);
    }
  });
});
