// Item 87: POST /api/applicant/resume/parse when the draft row's write fails. Its own file: resumes.parse.test.js
// already uses most of the 20 uploads per minute.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeQueries, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({ uploadFile: vi.fn(async () => {}), removeFiles: vi.fn(async () => {}) }));
vi.mock("../src/lib/svcClient.js", () => ({ extractResume: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const storage = await import("../src/lib/storage.js");
const { extractResume } = await import("../src/lib/svcClient.js");
const { app } = await import("../src/app.js");

const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(100)]);
const OLD = `drafts/${USER_ID}/old.pdf`;
const upload = () =>
  request(app).post("/api/applicant/resume/parse").set("Authorization", "Bearer t").attach("resume", PDF, { filename: "resume.pdf", contentType: "application/pdf" });
const newFile = () => storage.uploadFile.mock.calls[0][1];

// The draft upsert fails; `after` = what the draft read returns afterwards (`fail` = the read fails too).
function draftUpsertFails(error, after) {
  let reads = 0;
  const base = fakeQueries();
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("insert into public.resume_draft")) throw error;
    if (sql.includes("from public.resume_draft")) {
      reads += 1;
      if (reads === 1) return { rows: [{ filePath: OLD }] }; // the previous draft, read before the upsert
      if (after === "fail") throw new Error("Connection terminated unexpectedly");
      return { rows: after === "new" ? [{ filePath: newFile() }] : [{ filePath: OLD }] };
    }
    return base(sql, params);
  });
}
const lost = () => Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006", commitUnknown: true });

describe("item 87: the draft row's write fails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    extractResume.mockResolvedValue({ rawText: "x", sections: { skills: "Cash handling" }, profile: {}, warnings: [], extractorVersion: "1.0.0" });
  });

  it("a known failure (a server error) → the new file removed as before, the previous draft file kept", async () => {
    draftUpsertFails(Object.assign(new Error("check violation"), { code: "23514" }), "old");
    const res = await upload();
    expect(res.status).toBe(500);
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [newFile()]);
  });

  it("the answer was lost but the row points at the new file → 200 as usual; the PREVIOUS draft file removed", async () => {
    draftUpsertFails(lost(), "new");
    const res = await upload();
    expect(res.status).toBe(200);
    expect(res.body.data.fileName).toBe("resume.pdf");
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("resumes", [OLD]);
  });

  it.each([
    ["still the previous file", "old"],
    ["the read fails too", "fail"],
  ])("the answer was lost and the row shows %s → 503 (uploading again is safe); NO file removed (the row may point at either)", async (_label, after) => {
    draftUpsertFails(lost(), after);
    const res = await upload();
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual({ code: "CONNECTION", message: "Connection problem. Please try again." });
    expect(storage.removeFiles).not.toHaveBeenCalled();
  });
});
