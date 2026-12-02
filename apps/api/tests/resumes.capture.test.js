// Decision 45: the Capture check's "Reason for leaving" item (found.reasonForLeaving) on POST /api/applicant/resume/parse.
// A file of its own: the parse route allows 20 uploads per minute per IP (TRD §7.3), and resumes.parse.test.js uses them.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeQueries, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({
  uploadFile: vi.fn(async () => {}),
  moveFile: vi.fn(async () => {}),
  removeFiles: vi.fn(async () => {}),
}));
vi.mock("../src/lib/svcClient.js", () => ({ extractResume: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { extractResume } = await import("../src/lib/svcClient.js");
const { app } = await import("../src/app.js");

const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(100)]);
const EXTRACTION = {
  pageCount: 1,
  rawText: "JUAN DELA CRUZ ...",
  standardizedText: "JUAN DELA CRUZ ...",
  sections: { skills: "Cash handling", experience: "Cashier - Kabayan Mart" },
  skillsText: "Cash handling",
  experienceText: "Cashier - Kabayan Mart",
  yearsExperience: 3.3,
  profile: { firstName: "JUAN", lastName: "DELA CRUZ", email: "juan@resume.test", educationLevel: "senior_high" },
  warnings: [],
  extractorVersion: "1.2.0",
};

const upload = () =>
  request(app)
    .post("/api/applicant/resume/parse")
    .set("Authorization", "Bearer token")
    .attach("resume", PDF, { filename: "resume.pdf", contentType: "application/pdf" });

describe("found.reasonForLeaving", () => {
  const WORK = [{ title: "Cashier", employer: "Kabayan Mart", start: "2022-03", end: "2025-06", duties: "" }];
  const SAVED_CURRENT = { employmentId: "e1", startMonth: "2022-03", endMonth: null, reasonForLeaving: "still_employed" };
  const SAVED_PREVIOUS = { employmentId: "e2", startMonth: "2020-01", endMonth: "2021-12", reasonForLeaving: null };

  function db({ hasProfile, saved = [] }) {
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes('select applicant_id as "applicantId" from public.applicant')) return { rows: hasProfile ? [{ applicantId: "a-1" }] : [] };
      if (sql.includes("from public.employment_history")) return { rows: saved };
      return fakeQueries({ hasProfile })(sql, params);
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  });

  it.each([
    ["Setup, the resume lists jobs: missing until the applicant adds the reasons", false, WORK, [], false],
    ["Setup, no jobs in the resume: the item is hidden", false, [], [], null],
    ["Setup, an extraction without workHistory: hidden", false, undefined, [], null],
    ["Replace, every previous job has its reason", true, WORK, [SAVED_CURRENT, { ...SAVED_PREVIOUS, reasonForLeaving: "end_of_contract" }], true],
    ["Replace, a previous job has no reason", true, [], [SAVED_CURRENT, SAVED_PREVIOUS], false],
    ["Replace, nothing saved but the new resume lists jobs", true, WORK, [], false],
    ["Replace, no jobs anywhere", true, [], [], null],
  ])("%s", async (_label, hasProfile, workHistory, saved, expected) => {
    db({ hasProfile, saved });
    extractResume.mockResolvedValue({ ...EXTRACTION, workHistory });
    const res = await upload();
    expect(res.status).toBe(200);
    expect(res.body.data.capture.found.reasonForLeaving).toBe(expected);
    expect(res.body.data.capture.jobsFound).toBe(workHistory?.length ?? 0);
  });
});
