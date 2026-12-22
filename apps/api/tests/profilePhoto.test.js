// Decision 48: profile photo upload / remove / signed URLs (applicant and staff). The real withTransaction runs on a mocked
// client so BEGIN / COMMIT and the storage calls land in ONE ordered event list (the old file goes only after COMMIT).
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

const events = [];
const client = { query: vi.fn(), release: vi.fn(), on: vi.fn(), removeListener: vi.fn() }; // withTransaction's 'error' guard
vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({
  uploadFile: vi.fn(),
  moveFile: vi.fn(),
  removeFiles: vi.fn(),
  signedUrl: vi.fn(async (bucket, path) => `https://storage.test/${bucket}/${path}?token=t`),
  signedUrls: vi.fn(),
}));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const storage = await import("../src/lib/storage.js");
const { logger } = await import("../src/lib/logger.js");
const { app } = await import("../src/app.js");
vi.spyOn(logger, "error"); // the real (silent) logger, so the ids passed to it can be checked

const APPLICANT_ID = "22222222-2222-4222-8222-222222222222";
const OLD_PATH = `${APPLICANT_ID}/aaaaaaaa-0000-4000-8000-000000000000.jpg`;
const UPDATED_AT = "2026-12-02T06:00:00.000Z";

/** PNG header: magic + IHDR with the given size (the API reads headers only). */
function png(width, height) {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, Buffer.alloc(100)]);
}

/** JPEG: SOI, an APP0 segment, then a SOF0 frame header with the given size. */
function jpeg(width, height) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, ...Buffer.from("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 3]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(100)]);
}

/** Item 82: a valid WebP header (VP8X, the given size). imageInfo reads it, but photos stay JPG / PNG only. */
function webp(width, height) {
  const b = Buffer.alloc(120);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WEBPVP8X", 8, "ascii");
  b.writeUInt32LE(10, 16);
  b.writeUIntLE(width - 1, 24, 3);
  b.writeUIntLE(height - 1, 27, 3);
  return b;
}

let role;
let own; // the applicant row as findOwnPhoto / lockOwnPhoto return it (null = no profile)
let staffRow; // findPhotoByApplicant

beforeEach(() => {
  vi.clearAllMocks();
  events.length = 0;
  role = "applicant";
  own = { applicantId: APPLICANT_ID, photoPath: OLD_PATH };
  staffRow = { photoPath: OLD_PATH };
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => {
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    if (sql.includes("where user_account_id = $1")) return { rows: own ? [own] : [] };
    if (sql.includes("where applicant_id = $1::uuid")) return { rows: staffRow ? [staffRow] : [] };
    return { rows: [] };
  });
  pool.connect.mockResolvedValue(client);
  client.query.mockImplementation(async (sql, params) => {
    const text = sql.replace(/\s+/g, " ").trim();
    events.push(text.startsWith("update public.applicant") ? ["update", params] : text.split(" ")[0]);
    if (text.includes("for update")) return { rows: own ? [own] : [] };
    if (text.startsWith("update public.applicant")) return { rows: [{ photoUpdatedAt: params[1] ? UPDATED_AT : null }] };
    return { rows: [] };
  });
  storage.uploadFile.mockImplementation(async (bucket, path) => events.push(["upload", bucket, path]));
  storage.removeFiles.mockImplementation(async (bucket, paths) => events.push(["remove", bucket, paths]));
});

const put = (file, { name = "photo.jpg", type = "image/jpeg" } = {}) => {
  const req = request(app).put("/api/applicant/profile/photo").set("Authorization", "Bearer t");
  return file ? req.attach("photo", file, { filename: name, contentType: type }) : req;
};
const uploadedPath = () => events.find((e) => e[0] === "upload")?.[2];

describe("PUT /api/applicant/profile/photo (decision 48)", () => {
  it("JPEG: stored at photos/<applicantId>/<uuid>.jpg, the row updated in the transaction, the OLD file removed after COMMIT", async () => {
    const res = await put(jpeg(800, 600));

    expect(res.status).toBe(200);
    const path = uploadedPath();
    expect(path).toMatch(new RegExp(`^${APPLICANT_ID}/[0-9a-f-]{36}\\.jpg$`));
    expect(storage.uploadFile).toHaveBeenCalledWith("photos", path, expect.any(Buffer), "image/jpeg");
    expect(events.map((e) => (Array.isArray(e) ? e[0] : e))).toEqual([
      "upload", // the file is stored before the transaction
      "BEGIN;", // item 87: BEGIN + SET LOCAL idle_in_transaction_session_timeout, one query (was "BEGIN")
      "select", // set_config vera.actor_id
      "select", // lockOwnPhoto … for update
      "update",
      "COMMIT",
      "remove",
    ]);
    expect(events[0]).toEqual(["upload", "photos", path]); // the file is stored before the transaction
    expect(events.find((e) => e[0] === "update")[1]).toEqual([APPLICANT_ID, path]);
    expect(events.at(-1)).toEqual(["remove", "photos", [OLD_PATH]]);
    expect(res.body.data).toEqual({ url: `https://storage.test/photos/${path}?token=t`, updatedAt: UPDATED_AT });
  });

  it("PNG: stored as .png with image/png; a first photo removes nothing", async () => {
    own = { applicantId: APPLICANT_ID, photoPath: null };
    const res = await put(png(400, 400), { name: "me.png", type: "image/png" });

    expect(res.status).toBe(200);
    expect(uploadedPath()).toMatch(/\.png$/);
    expect(storage.uploadFile).toHaveBeenCalledWith("photos", uploadedPath(), expect.any(Buffer), "image/png");
    expect(storage.removeFiles).not.toHaveBeenCalled();
  });

  it("a failed transaction removes the NEW file and keeps the old one (500)", async () => {
    client.query.mockImplementation(async (sql) => {
      if (sql.startsWith("ROLLBACK") || sql.startsWith("BEGIN") || sql.includes("set_config")) return { rows: [] };
      if (sql.includes("for update")) return { rows: [own] };
      throw new Error("db down");
    });
    const res = await put(jpeg(800, 800));

    expect(res.status).toBe(500);
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("photos", [uploadedPath()]);
    expect(storage.removeFiles).not.toHaveBeenCalledWith("photos", [OLD_PATH]);
  });

  // Item 87: the COMMIT is sent but its answer never comes back (the network dropped): saved or not is unknown.
  const loseCommitAnswer = () => {
    const base = client.query.getMockImplementation();
    client.query.mockImplementation(async (sql, params) => {
      if (sql === "COMMIT") {
        events.push("COMMIT");
        throw Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" });
      }
      return base(sql, params);
    });
  };
  const savedPhotoRead = (answer) => {
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) => (sql.includes("and photo_path = $2") ? answer(params) : base(sql, params)));
  };

  it("item 87: COMMIT answer lost, the read finds the new photo → 200 as usual: the OLD file removed after, the new one kept", async () => {
    loseCommitAnswer();
    savedPhotoRead((params) => ({ rows: params[1] === uploadedPath() ? [{ photoUpdatedAt: UPDATED_AT }] : [] }));
    const res = await put(jpeg(800, 800));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: `https://storage.test/photos/${uploadedPath()}?token=t`, updatedAt: UPDATED_AT });
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("photos", [OLD_PATH]);
    expect(events).not.toContain("ROLLBACK");
  });

  it("item 87: COMMIT answer lost, not found (or the read fails too) → 503 'check if it was saved'; nothing removed", async () => {
    for (const answer of [() => ({ rows: [] }), () => Promise.reject(new Error("Connection terminated unexpectedly"))]) {
      vi.clearAllMocks();
      events.length = 0;
      storage.uploadFile.mockImplementation(async (bucket, path) => events.push(["upload", bucket, path]));
      loseCommitAnswer();
      savedPhotoRead(answer);
      const res = await put(jpeg(800, 800));

      expect(res.status).toBe(503);
      expect(res.body.error).toEqual({ code: "CONNECTION", message: "Connection problem. Please check if it was saved before trying again." });
      expect(storage.removeFiles).not.toHaveBeenCalled(); // the new file may be the saved photo; the old one may still be in use
    }
  });

  it("the old file failing to delete still answers 200 and logs the applicant id only", async () => {
    storage.removeFiles.mockRejectedValue(new Error("storage down"));
    const res = await put(jpeg(800, 800));

    expect(res.status).toBe(200);
    expect(logger.error).toHaveBeenCalledWith({ applicantId: APPLICANT_ID }, "old profile photo not removed from storage");
  });

  it.each([
    ["a GIF", Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(100)]), "a.gif", "image/gif", "Only JPG or PNG photos are accepted."],
    ["a PDF renamed .jpg", Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(100)]), "a.jpg", "image/jpeg", "Only JPG or PNG photos are accepted."],
    ["a PNG sent as image/jpeg", png(500, 500), "a.jpg", "image/jpeg", "Only JPG or PNG photos are accepted."],
    ["a WebP (item 82: logos only)", webp(500, 500), "a.webp", "image/webp", "Only JPG or PNG photos are accepted."],
    ["a WebP renamed .jpg, sent as image/jpeg", webp(500, 500), "a.jpg", "image/jpeg", "Only JPG or PNG photos are accepted."],
    ["399 × 500 px", jpeg(399, 500), "a.jpg", "image/jpeg", "The photo must be at least 400 × 400 pixels."],
    ["500 × 399 px", png(500, 399), "a.png", "image/png", "The photo must be at least 400 × 400 pixels."],
    ["over 2 MB", Buffer.concat([jpeg(800, 800), Buffer.alloc(2 * 1024 * 1024)]), "a.jpg", "image/jpeg", "The photo is larger than 2 MB. Choose a smaller photo."],
  ])("%s → 400 with the message, nothing stored or written", async (_label, file, name, type, message) => {
    const res = await put(file, { name, type });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: "VALIDATION_ERROR", message });
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("no file → 400 'Choose a photo to upload.'", async () => {
    const res = await put(null);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Choose a photo to upload.");
  });

  it("no confirmed profile yet → 404, nothing stored", async () => {
    own = null;
    const res = await put(jpeg(800, 800));
    expect(res.status).toBe(404);
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it("staff cannot use the applicant routes (403)", async () => {
    role = "hr";
    expect((await put(jpeg(800, 800))).status).toBe(403);
    expect((await request(app).delete("/api/applicant/profile/photo").set("Authorization", "Bearer t")).status).toBe(403);
    expect((await request(app).get("/api/applicant/profile/photo/url").set("Authorization", "Bearer t")).status).toBe(403);
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/applicant/profile/photo", () => {
  const remove = () => request(app).delete("/api/applicant/profile/photo").set("Authorization", "Bearer t");

  it("clears both columns in the transaction, then removes the file after COMMIT", async () => {
    const res = await remove();

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: null });
    expect(events.map((e) => (Array.isArray(e) ? e[0] : e))).toEqual(["BEGIN;", "select", "select", "update", "COMMIT", "remove"]); // item 87: was "BEGIN"
    expect(events.find((e) => e[0] === "update")[1]).toEqual([APPLICANT_ID, null]);
    expect(events.at(-1)).toEqual(["remove", "photos", [OLD_PATH]]);
  });

  it("no photo → 200, nothing updated or removed", async () => {
    own = { applicantId: APPLICANT_ID, photoPath: null };
    const res = await remove();

    expect(res.status).toBe(200);
    expect(events.some((e) => e[0] === "update")).toBe(false);
    expect(storage.removeFiles).not.toHaveBeenCalled();
  });
});

describe("GET photo URLs (own / staff)", () => {
  const get = (path) => request(app).get(path).set("Authorization", "Bearer t");

  it("applicant: a signed URL of their OWN photo, looked up by the token's user", async () => {
    const res = await get("/api/applicant/profile/photo/url");

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: `https://storage.test/photos/${OLD_PATH}?token=t` });
    const ownQuery = pool.query.mock.calls.find(([sql]) => sql.includes("where user_account_id = $1"));
    expect(ownQuery[1]).toEqual([USER_ID]);
  });

  it("applicant without a photo → url null (no signing)", async () => {
    own = { applicantId: APPLICANT_ID, photoPath: null };
    const res = await get("/api/applicant/profile/photo/url");
    expect(res.body.data).toEqual({ url: null });
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });

  it.each(["hr", "admin"])("%s gets any applicant's photo URL", async (staffRole) => {
    role = staffRole;
    const res = await get(`/api/admin/applicants/${APPLICANT_ID}/photo/url`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: `https://storage.test/photos/${OLD_PATH}?token=t` });
    expect(pool.query.mock.calls.find(([sql]) => sql.includes("where applicant_id = $1::uuid"))[1]).toEqual([APPLICANT_ID]);
  });

  it("an applicant cannot use the staff route (403, nothing signed)", async () => {
    const res = await get(`/api/admin/applicants/${APPLICANT_ID}/photo/url`);
    expect(res.status).toBe(403);
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });

  it("staff: unknown applicant → 404; no photo → null; bad id → 400", async () => {
    role = "hr";
    staffRow = null;
    expect((await get(`/api/admin/applicants/${APPLICANT_ID}/photo/url`)).status).toBe(404);
    staffRow = { photoPath: null };
    expect((await get(`/api/admin/applicants/${APPLICANT_ID}/photo/url`)).body.data).toEqual({ url: null });
    expect((await get("/api/admin/applicants/not-a-uuid/photo/url")).status).toBe(400);
  });
});
