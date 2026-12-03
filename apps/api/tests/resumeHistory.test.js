// Decision 44 (p6): HR's Resume history — GET /api/admin/applications/:id/history and /history/resume-url.
// Staff only; tiles, the timeline (newest first), What changed (v1 → latest), the flags, short signed links.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({ signedUrl: vi.fn(async (bucket, path) => `https://storage.test/${bucket}/${path}`), signedUrls: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { signedUrl } = await import("../src/lib/storage.js");
const { app } = await import("../src/app.js");

const APP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const PROFILE = { firstName: "Juan", lastName: "Dela Cruz", contactNumber: "0917-123-4567", addressLine: "Blk 5", city: "Baliwag", province: "Bulacan", educationLevel: "senior_high" };
const v = (n, kind, resumeId, fileName, snapshot, changedFields = [], at = `2026-11-0${n}T02:00:00Z`) => ({
  dataVersionId: `v${n}`, applicantId: "p1", versionNumber: n, kind, resumeId, fileName, createdAt: at, changedFields,
  snapshot: { profile: PROFILE, employment: [], gapNotes: [], resume: { resumeId, fileName }, ...snapshot },
  matchSections: { skills: "Cash handling, POS system" },
});
const VERSIONS = [
  v(1, "upload", "r1", "Juan.pdf", { skills: null }), // backfilled v1: skills from the resume text
  v(2, "edit", "r1", "Juan.pdf", { skills: ["Cash handling", "Inventory"] }, ["skills"]),
  v(3, "upload", "r2", "Juan_2026.pdf", { skills: ["Cash handling", "Inventory"], profile: { ...PROFILE, contactNumber: "0918-000-0000" } }, ["contactNumber", "resume"]),
];

let state;
beforeEach(() => {
  vi.clearAllMocks();
  state = {
    role: "hr",
    app: {
      applicationId: APP_ID, applicantId: "p1", vacancyId: "vac1", status: "shortlisted", appliedAt: "2026-11-01T09:00:00Z",
      jobTitle: "Cashier", applicantName: "Juan Dela Cruz", matchingScore: 71.5, matchedVersionNumber: 3, matchedVersionAt: "2026-11-03T02:00:00Z",
      changedAfterInterview: false, newResumeToVerify: true,
    },
    versions: VERSIONS,
  };
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role: state.role })] };
    if (sql.includes('as "matchedVersionNumber"')) return { rows: state.app ? [state.app] : [] };
    if (sql.includes("from public.applicant_data_version v") && sql.includes("order by v.version_number")) return { rows: state.versions };
    if (sql.includes('select file_path as "filePath" from public.resume')) return { rows: params[1] === "p1" ? [{ filePath: `p1/${params[0]}.pdf` }] : [] };
    return { rows: [] };
  });
});

const history = () => request(app).get(`/api/admin/applications/${APP_ID}/history`).set("Authorization", "Bearer t");
const resumeUrl = (version) => request(app).get(`/api/admin/applications/${APP_ID}/history/resume-url?version=${version}`).set("Authorization", "Bearer t");

describe("GET /api/admin/applications/:id/history", () => {
  it("tiles: first upload, latest version, changes since the first upload, and the matching score's source", async () => {
    const res = await history();
    expect(res.status).toBe(200);
    expect(res.body.data.tiles).toEqual({
      firstUploaded: { at: "2026-11-01T02:00:00Z", fileName: "Juan.pdf" },
      latestVersion: { versionNumber: 3, at: "2026-11-03T02:00:00Z", kind: "upload" },
      changes: { fields: 3, versions: 2 }, // 3 changed fields across 2 versions after v1
      matching: { score: 71.5, state: "recomputed", label: "Recomputed after v3", versionNumber: 3 },
    });
    expect(res.body.data.flags).toEqual({ changedAfterInterview: false, newResumeToVerify: true, warning: null });
  });

  it("the timeline is newest first with labels; What changed compares v1 (resume phrases) with the latest", async () => {
    const { timeline, whatChanged } = (await history()).body.data;
    expect(timeline.map((t) => [t.versionNumber, t.kind, t.fileName, t.changedFields])).toEqual([
      [3, "upload", "Juan_2026.pdf", ["Contact number", "Resume file"]],
      [2, "edit", "Juan.pdf", ["Skills"]],
      [1, "upload", "Juan.pdf", []],
    ]);
    expect(whatChanged).toEqual([
      { field: "contactNumber", label: "Contact number", before: "0917-123-4567", now: "0918-000-0000" },
      { field: "skills", label: "Skills", before: ["Cash handling", "POS system"], now: ["Cash handling", "Inventory"], added: ["Inventory"], removed: ["POS system"] },
      { field: "resume", label: "Resume file", before: "Juan.pdf", now: "Juan_2026.pdf" },
    ]);
  });

  it.each([
    ["interview_confirmed", "frozen", "Frozen since interview"],
    ["passed", "frozen", "Frozen since interview"],
  ])("%s → %s", async (status, state_, label) => {
    state.app = { ...state.app, status, changedAfterInterview: true };
    const { tiles, flags } = (await history()).body.data;
    expect(tiles.matching).toMatchObject({ state: state_, label });
    expect(flags.warning).toMatch(/^Changed after interview scheduled/);
  });

  it("an application matched on the version it applied with → 'From the application'", async () => {
    state.app = { ...state.app, matchedVersionNumber: 1, matchedVersionAt: "2026-11-01T02:00:00Z" };
    expect((await history()).body.data.tiles.matching).toEqual({ score: 71.5, state: "original", label: "From the application" });
  });

  it("only v1: no changes, nothing in What changed", async () => {
    state.versions = [VERSIONS[0]];
    const { tiles, whatChanged } = (await history()).body.data;
    expect(tiles.changes).toEqual({ fields: 0, versions: 0 });
    expect(whatChanged).toEqual([]);
  });

  it("staff only: an applicant gets 403; unknown application 404", async () => {
    state.role = "applicant";
    expect((await history()).status).toBe(403);
    state.role = "admin";
    state.app = null;
    expect((await history()).status).toBe(404);
  });
});

describe("GET /api/admin/applications/:id/history/resume-url", () => {
  it.each([
    ["first", "p1/r1.pdf"],
    ["latest", "p1/r2.pdf"],
  ])("%s → a 10-minute signed link to that version's file (the applicant's own resume only)", async (version, path) => {
    const res = await resumeUrl(version);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: `https://storage.test/resumes/${path}` });
    expect(signedUrl).toHaveBeenCalledWith("resumes", path); // default expiry: 600 s
  });

  it("an unknown version name → 400; an applicant → 403", async () => {
    expect((await resumeUrl("v2")).status).toBe(400);
    state.role = "applicant";
    expect((await resumeUrl("first")).status).toBe(403);
  });
});
