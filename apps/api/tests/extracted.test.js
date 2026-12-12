// Decision 44: GET /api/applicant/extracted (skills as chips, education, contact; low-confidence OCR words).
// Decision 66 (Dec 12, 2026): skills change only in the review after an upload (confirm, resume replace), so the PUT
// (Review extracted details) is removed and answers 404; its rules are tested on confirm and replace
// (profile.confirm.test.js, resumes.replace.test.js) and in dataVersions.test.js (recompute, M2(a)).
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
let poolSql;
function route(sql) {
  if (sql.includes("join public.user_account u on u.user_account_id = a.user_account_id")) return { rows: state.profile ? [state.profile] : [] };
  if (sql.includes("from public.user_account")) return { rows: [state.account] };
  if (sql.includes('x.ocr_confidence as "ocr"')) {
    return { rows: [{ resumeId: "r1", fileName: "scan.png", sections: SECTIONS, ocr: state.ocr }] };
  }
  return versionQueries({ sections: SECTIONS })(sql) ?? { rows: [], rowCount: 1 };
}

const get = () => request(app).get("/api/applicant/extracted").set("Authorization", "Bearer t");
const put = (body) => request(app).put("/api/applicant/extracted").set("Authorization", "Bearer t").send(body);

beforeEach(() => {
  vi.clearAllMocks();
  state = { account: account(), profile: PROFILE, ocr: null };
  poolSql = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => {
    poolSql.push(sql);
    return route(sql);
  });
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

describe("decision 66: PUT /api/applicant/extracted is removed", () => {
  it("404 NOT_FOUND (no such route); nothing read beyond the sign-in, nothing written, no svc call", async () => {
    const res = await put(BODY);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "Route PUT /api/applicant/extracted not found" } });
    expect(poolSql.every((sql) => sql.includes("from public.user_account"))).toBe(true); // only the auth / role lookup
    expect(withTransaction).not.toHaveBeenCalled();
    expect(txClient.query).not.toHaveBeenCalled();
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("an empty skill list or no body: still 404", async () => {
    expect((await put({ ...BODY, skills: [] })).status).toBe(404);
    expect((await request(app).put("/api/applicant/extracted").set("Authorization", "Bearer t")).status).toBe(404);
    expect(withTransaction).not.toHaveBeenCalled();
  });
});
