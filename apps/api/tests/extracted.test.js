// Decision 44: Review extracted details — GET / PUT /api/applicant/extracted (skills as chips, education, contact; low-
// confidence OCR words). Save = declaration (49) + a data version (edit) in one transaction; changed skills recompute an
// application still in waiting_pool / shortlisted (svc before the transaction).
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID, versionQueries } from "./helpers.js";

const txClient = { query: vi.fn() };
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/db/tx.js", () => ({ withTransaction: vi.fn(async (_actor, fn) => fn(txClient)) }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/svcClient.js", () => ({ matchResume: vi.fn(), extractResume: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { matchResume } = await import("../src/lib/svcClient.js");
const { app } = await import("../src/app.js");

const SECTIONS = { skills: "Cash handling, POS system", experience: "Cashier" };
const PROFILE = { applicantId: "a1", educationLevel: "senior_high", contactNumber: "0917-123-4567", email: "applicant@vera.test" };
const BODY = { skills: ["Cash handling", "Inventory"], educationLevel: "college_graduate", contactNumber: "0918-000-0000", declarationAccepted: true };

let state;
function route(sql) {
  if (sql.includes("from public.pool_invitation pi")) return { rows: state.pendingOffer ? [{ "?column?": 1 }] : [] };
  if (sql.includes("join public.user_account u on u.user_account_id = a.user_account_id")) return { rows: state.profile ? [state.profile] : [] };
  if (sql.includes("from public.user_account")) return { rows: [state.account] };
  if (sql.includes('x.ocr_confidence as "ocr"')) {
    return { rows: [{ resumeId: "r1", fileName: "scan.png", sections: SECTIONS, ocr: state.ocr }] };
  }
  if (sql.includes("a.status = any($2::public.application_status[])") && sql.includes("m.weights")) {
    return { rows: state.application ? [state.application] : [] };
  }
  return versionQueries({ sections: SECTIONS })(sql) ?? { rows: [], rowCount: 1 };
}

const get = () => request(app).get("/api/applicant/extracted").set("Authorization", "Bearer t");
const put = (body) => request(app).put("/api/applicant/extracted").set("Authorization", "Bearer t").send(body);
const txSql = () => txClient.query.mock.calls.map(([sql, params]) => [sql.replace(/\s+/g, " ").trim(), params]);

beforeEach(() => {
  vi.clearAllMocks();
  state = { account: account(), profile: PROFILE, ocr: null, application: null, pendingOffer: false };
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => route(sql));
  txClient.query.mockImplementation(async (sql) => route(sql));
});

describe("GET /api/applicant/extracted", () => {
  it("the confirmed skills (a v1 not reviewed yet: the resume's phrases), education, contact and the OCR words to check", async () => {
    state.ocr = { meanConfidence: 71, lowConfidenceWords: [{ text: "Kabayam", confidence: 40, page: 1, line: 2 }] };
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      skills: ["Cash handling", "POS system"],
      skillsFromResume: ["Cash handling", "POS system"],
      educationLevel: "senior_high",
      contactNumber: "0917-123-4567",
      email: "applicant@vera.test",
      lowConfidenceWords: ["Kabayam"],
    });
  });

  it("404 before the profile; HR 403", async () => {
    state.profile = null;
    expect((await get()).status).toBe(404);
    state.account = account({ role: "hr" });
    expect((await get()).status).toBe(403);
  });
});

describe("PUT /api/applicant/extracted", () => {
  it("one transaction: locks, the applicant's education + contact, the declaration, then the version (edit) with the skills", async () => {
    const res = await put(BODY);
    expect(res.status).toBe(200);
    expect(withTransaction).toHaveBeenCalledOnce();
    const sql = txSql();
    const at = (prefix) => sql.findIndex(([s]) => s.startsWith(prefix));
    expect(at("select 1 from public.applicant where applicant_id = $1 for update")).toBe(0);
    const update = at("update public.applicant set education_level");
    expect(sql[update][1]).toEqual(["a1", "college_graduate", "0918-000-0000"]);
    expect(at("insert into public.consent_record")).toBeGreaterThan(update);
    const version = sql[at("insert into public.applicant_data_version")][1];
    expect(version[2]).toBe("edit");
    expect(JSON.parse(version[4]).skills).toEqual(["Cash handling", "Inventory"]);
    expect(JSON.parse(version[5])).toEqual({ ...SECTIONS, skills: "Cash handling, Inventory" });
    expect(matchResume).not.toHaveBeenCalled(); // no application in waiting_pool / shortlisted
  });

  it("changed skills + an application in waiting_pool → svc /match before the transaction, then the recompute", async () => {
    state.application = {
      applicationId: "app1", vacancyId: "vac1", status: "waiting_pool", applicantType: "first_time", jobTitle: "Cashier",
      requiredSkills: "Cash handling", experienceRequirement: "", matchingThreshold: 40, weights: { skills: 1, experience: 0 },
    };
    matchResume.mockResolvedValue({ matchScore: 66, scores: {}, modelName: "m" });
    txClient.query.mockImplementation(async (sql) => {
      if (sql.includes("for update of a")) return { rows: [{ applicationId: "app1", status: "waiting_pool", applicantType: "first_time", vacancyId: "vac1", applicantId: "a1", verificationStartedAt: null, userId: USER_ID }] };
      if (sql.includes("shortlist_per_group")) return { rows: [{ quota: 4, jobTitle: "Cashier" }] };
      if (sql.includes('as "occupied"')) return { rows: [{ occupied: 0 }] };
      if (sql.includes("application_cap")) return { rows: [{ status: "open", applicationCount: 1, applicationCap: 8 }] };
      return route(sql);
    });
    const res = await put(BODY);
    expect(res.status).toBe(200);
    expect(matchResume.mock.invocationCallOrder[0]).toBeLessThan(withTransaction.mock.invocationCallOrder[0]);
    expect(txSql().some(([s]) => s.startsWith("insert into public.matching_result"))).toBe(true);
  });

  it.each([
    ["a skill with a comma", { skills: ["Cash handling, POS"] }, "skills.0", "Add one skill at a time (no commas or semicolons)."],
    ["a skill under 3 characters", { skills: ["Go"] }, "skills.0", "A skill needs at least 3 characters."],
    ["51 skills", { skills: Array.from({ length: 51 }, (_, i) => `Skill ${i}`) }, "skills", "List at most 50 skills."],
    ["a bad contact number", { contactNumber: "call me" }, "contactNumber", "Enter a valid contact number"],
    ["no declaration", { declarationAccepted: undefined }, "declarationAccepted", "Confirm the declaration first."],
  ])("400 for %s; nothing written", async (_label, change, path, message) => {
    const res = await put({ ...BODY, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details).toContainEqual({ path, message });
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("409 while a job offer or invitation is pending (audit M2(a)); no svc call, nothing written", async () => {
    state.pendingOffer = true;
    state.application = { applicationId: "app1", vacancyId: "v1", status: "waiting_pool", weights: { skills: 1, experience: 0 } };
    const res = await put(BODY);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(
      "You have a pending job offer or invitation. Answer it first, then update your skills or work history.",
    );
    expect(matchResume).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it("an empty skill list is allowed (svc then reads the whole resume for skills, decision 12)", async () => {
    const res = await put({ ...BODY, skills: [] });
    expect(res.status).toBe(200);
    const version = txSql().find(([s]) => s.startsWith("insert into public.applicant_data_version"))[1];
    expect(JSON.parse(version[5]).skills).toBe("");
  });
});
