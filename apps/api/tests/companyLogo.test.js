// Item 82: company logo upload / replace / remove (HR and admin), the staff logo map and the client's own logo. The real
// withTransaction runs on a mocked client so BEGIN / COMMIT and the storage calls land in ONE ordered event list (the old
// file goes only after COMMIT; the new one goes if the transaction fails). Rule 4 (applicants) has its own static test:
// companyLogo-rule4.test.js; the route matrix (client-access.test.js) covers every role on every new route too.
import { COMPANY_LOGO, LOGO_ERRORS } from "@vera/shared";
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
  downloadFile: vi.fn(),
  signedUrl: vi.fn(async (bucket, path) => `https://storage.test/${bucket}/${path}?token=t`),
  signedUrls: vi.fn(),
}));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const storage = await import("../src/lib/storage.js");
const { logger } = await import("../src/lib/logger.js");
const { app } = await import("../src/app.js");
vi.spyOn(logger, "error"); // the real (silent) logger, so what is passed to it can be checked

const COMPANY_ID = "55555555-5555-4555-8555-555555555555";
const OTHER_ID = "66666666-6666-4666-8666-666666666666";
const OLD_PATH = `${COMPANY_ID}/aaaaaaaa-0000-4000-8000-000000000000.png`;
const OTHER_PATH = `${OTHER_ID}/bbbbbbbb-0000-4000-8000-000000000000.webp`;
const LOGO_URL = `/api/admin/companies/${COMPANY_ID}/logo`;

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

/** WebP: RIFF <size> WEBP and a first chunk of the given kind holding the size (see lib/imageInfo.js). */
function webp(kind, width, height) {
  const b = Buffer.alloc(120);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WEBP", 8, "ascii");
  b.write(kind, 12, "ascii");
  b.writeUInt32LE(10, 16);
  if (kind === "VP8X") {
    b.writeUIntLE(width - 1, 24, 3);
    b.writeUIntLE(height - 1, 27, 3);
  } else if (kind === "VP8L") {
    b[20] = 0x2f;
    b.writeUInt32LE(((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14), 21);
  } else {
    b.set([0x9d, 0x01, 0x2a], 23);
    b.writeUInt16LE(width, 26);
    b.writeUInt16LE(height, 28);
  }
  return b;
}

const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200"/></svg>');
const SVG_PROLOG = Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = Buffer.from("<!doctype html><html><body><script>alert(1)</script></body></html>");
const GIF = Buffer.concat([Buffer.from("GIF89a"), Buffer.from([200, 0, 200, 0]), Buffer.alloc(100)]);
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(100)]);
const WAVE = (() => {
  const b = webp("VP8X", 200, 200);
  b.write("WAVE", 8, "ascii"); // a RIFF file that is not a WebP
  return b;
})();

let role;
let company; // findCompanyLogo / lockCompanyLogo: { companyId, logoPath } or null
let logoRows; // listLogoPaths
let clientCompany; // requireClientCompany (company_user)
let poolSql;

beforeEach(() => {
  vi.clearAllMocks();
  events.length = 0;
  role = "hr";
  company = { companyId: COMPANY_ID, logoPath: OLD_PATH };
  logoRows = [];
  clientCompany = { companyId: COMPANY_ID, companyName: "Kabayan Mart" };
  poolSql = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.company_user cu")) return { rows: clientCompany ? [clientCompany] : [] };
    if (sql.includes("from public.user_account")) return { rows: [account({ role })] };
    poolSql.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    if (sql.includes("where logo_path is not null")) return { rows: logoRows };
    if (sql.includes("from public.company where company_id = $1::uuid")) return { rows: company ? [company] : [] };
    return { rows: [] };
  });
  pool.connect.mockResolvedValue(client);
  client.query.mockImplementation(async (sql, params) => {
    const text = sql.replace(/\s+/g, " ").trim();
    events.push(text.startsWith("update public.company") ? ["update", params] : text.split(" ")[0]);
    if (text.includes("for no key update")) return { rows: company ? [company] : [] };
    return { rows: [] };
  });
  storage.uploadFile.mockImplementation(async (bucket, path) => events.push(["upload", bucket, path]));
  storage.removeFiles.mockImplementation(async (bucket, paths) => events.push(["remove", bucket, paths]));
  storage.signedUrls.mockResolvedValue(new Map()); // tests that sign set their own; a rejection never carries over
});

const put = (file, { name = "logo.png", type = "image/png", url = LOGO_URL } = {}) => {
  const req = request(app).put(url).set("Authorization", "Bearer t");
  return file ? req.attach("logo", file, { filename: name, contentType: type }) : req;
};
const del = (url = LOGO_URL) => request(app).delete(url).set("Authorization", "Bearer t");
const get = (url) => request(app).get(url).set("Authorization", "Bearer t");
const uploadedPath = () => events.find((e) => e[0] === "upload")?.[2];
const kinds = () => events.map((e) => (Array.isArray(e) ? e[0] : e));

describe("shared rules (@vera/shared logos.js)", () => {
  it("1 MB, at least 64 × 64 px, PNG / JPG / WebP; frozen", () => {
    expect(COMPANY_LOGO).toEqual({
      MAX_BYTES: 1048576,
      MIN_PIXELS: 64,
      TYPES: { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" },
    });
    expect(Object.isFrozen(COMPANY_LOGO)).toBe(true);
    expect(Object.isFrozen(COMPANY_LOGO.TYPES)).toBe(true);
    expect(Object.isFrozen(LOGO_ERRORS)).toBe(true);
  });

  it("the messages, built from the numbers", () => {
    expect(LOGO_ERRORS).toEqual({
      TYPE: "Only PNG, JPG or WebP logos are accepted.",
      SIZE: "The logo is larger than 1 MB. Choose a smaller file.",
      SMALL: "The logo must be at least 64 × 64 pixels.",
      UNREADABLE: "This logo could not be read. Choose another PNG, JPG or WebP file.",
      MISSING: "Choose a logo to upload.",
    });
  });
});

describe("PUT /api/admin/companies/:id/logo (item 82)", () => {
  it.each(["hr", "admin"])("%s, PNG: stored at logos/<companyId>/<uuid>.png, the row set in the transaction, the OLD file removed after COMMIT", async (staffRole) => {
    role = staffRole;
    const res = await put(png(200, 120));

    expect(res.status).toBe(200);
    const path = uploadedPath();
    expect(path).toMatch(new RegExp(`^${COMPANY_ID}/[0-9a-f-]{36}\\.png$`));
    expect(storage.uploadFile).toHaveBeenCalledTimes(1);
    expect(storage.uploadFile).toHaveBeenCalledWith("logos", path, expect.any(Buffer), "image/png");
    expect(kinds()).toEqual([
      "upload", // the file is stored before the transaction
      "BEGIN;", // item 87: BEGIN + SET LOCAL idle_in_transaction_session_timeout, one query (was "BEGIN")
      "select", // set_config vera.actor_id
      "select", // lockCompanyLogo … for no key update
      "update",
      "COMMIT",
      "remove",
    ]);
    expect(events[0]).toEqual(["upload", "logos", path]);
    expect(events.find((e) => e[0] === "update")[1]).toEqual([COMPANY_ID, path]);
    expect(events.at(-1)).toEqual(["remove", "logos", [OLD_PATH]]);
    expect(res.body.data).toEqual({ url: `https://storage.test/logos/${path}?token=t` });
    expect(storage.signedUrl).toHaveBeenCalledWith("logos", path);
  });

  it("the lock is FOR NO KEY UPDATE on that company, and the update writes only logo_path", async () => {
    const seen = [];
    client.query.mockImplementation(async (sql, params) => {
      seen.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      if (sql.includes("for no key update")) return { rows: [company] };
      return { rows: [] };
    });
    expect((await put(png(64, 64))).status).toBe(200);
    expect(seen).toContainEqual({
      sql: 'select company_id as "companyId", logo_path as "logoPath" from public.company where company_id = $1::uuid for no key update',
      params: [COMPANY_ID],
    });
    expect(seen).toContainEqual({
      sql: "update public.company set logo_path = $2::text where company_id = $1::uuid",
      params: [COMPANY_ID, uploadedPath()],
    });
  });

  it.each([
    ["JPG", jpeg(300, 300), "logo.jpg", "image/jpeg", "jpg", "image/jpeg"],
    ["WebP (VP8X, extended)", webp("VP8X", 512, 256), "logo.webp", "image/webp", "webp", "image/webp"],
    ["WebP (VP8L, lossless)", webp("VP8L", 64, 64), "logo.webp", "image/webp", "webp", "image/webp"],
    ["WebP (VP8, lossy)", webp("VP8 ", 100, 80), "logo.webp", "image/webp", "webp", "image/webp"],
  ])("%s is accepted and stored with its own extension and type", async (_label, file, name, type, ext, mime) => {
    const res = await put(file, { name, type });
    expect(res.status).toBe(200);
    expect(uploadedPath()).toMatch(new RegExp(`^${COMPANY_ID}/[0-9a-f-]{36}\\.${ext}$`));
    expect(storage.uploadFile).toHaveBeenCalledWith("logos", uploadedPath(), expect.any(Buffer), mime);
  });

  it("the bytes decide, not the name or the browser's type: a real PNG named .svg, sent as image/svg+xml, is stored as PNG", async () => {
    const res = await put(png(200, 200), { name: "logo.svg", type: "image/svg+xml" });
    expect(res.status).toBe(200);
    expect(uploadedPath()).toMatch(/\.png$/);
    expect(storage.uploadFile).toHaveBeenCalledWith("logos", uploadedPath(), expect.any(Buffer), "image/png");
  });

  it("limits are inclusive: exactly 1 MB and exactly 64 × 64 px are accepted", async () => {
    const small = png(64, 64);
    const exact = Buffer.concat([small, Buffer.alloc(COMPANY_LOGO.MAX_BYTES - small.length)]);
    expect(exact.length).toBe(1048576);
    expect((await put(exact)).status).toBe(200);
  });

  it("a first logo removes nothing", async () => {
    company = { companyId: COMPANY_ID, logoPath: null };
    expect((await put(png(200, 200))).status).toBe(200);
    expect(storage.removeFiles).not.toHaveBeenCalled();
  });

  it("the path uses the id as stored, not the URL's spelling (an upper-case id in the address)", async () => {
    const res = await put(png(200, 200), { url: `/api/admin/companies/${COMPANY_ID.toUpperCase()}/logo` });
    expect(res.status).toBe(200);
    expect(uploadedPath().startsWith(`${COMPANY_ID}/`)).toBe(true);
    expect(events.find((e) => e[0] === "update")[1]).toEqual([COMPANY_ID, uploadedPath()]);
  });

  it.each([
    ["an SVG", SVG, "logo.svg", "image/svg+xml", LOGO_ERRORS.TYPE],
    ["an SVG renamed .png, sent as image/png", SVG, "logo.png", "image/png", LOGO_ERRORS.TYPE],
    ["an SVG with an XML prolog renamed .webp", SVG_PROLOG, "logo.webp", "image/webp", LOGO_ERRORS.TYPE],
    ["an HTML page renamed .jpg, sent as image/jpeg", HTML, "logo.jpg", "image/jpeg", LOGO_ERRORS.TYPE],
    ["a GIF", GIF, "logo.gif", "image/gif", LOGO_ERRORS.TYPE],
    ["a GIF renamed .png", GIF, "logo.png", "image/png", LOGO_ERRORS.TYPE],
    ["a PDF renamed .png", PDF, "logo.png", "image/png", LOGO_ERRORS.TYPE],
    ["a RIFF file that is not a WebP (WAVE) renamed .webp", WAVE, "logo.webp", "image/webp", LOGO_ERRORS.TYPE],
    ["63 × 64 px (PNG)", png(63, 64), "logo.png", "image/png", LOGO_ERRORS.SMALL],
    ["64 × 63 px (JPG)", jpeg(64, 63), "logo.jpg", "image/jpeg", LOGO_ERRORS.SMALL],
    ["63 × 500 px (WebP)", webp("VP8X", 63, 500), "logo.webp", "image/webp", LOGO_ERRORS.SMALL],
    ["1 MB + 1 byte", Buffer.concat([png(200, 200), Buffer.alloc(COMPANY_LOGO.MAX_BYTES)]), "logo.png", "image/png", LOGO_ERRORS.SIZE],
  ])("%s → 400 with the message, nothing stored or written", async (_label, file, name, type, message) => {
    const res = await put(file, { name, type });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: "VALIDATION_ERROR", message });
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("no file, or the file in another field → 400 'Choose a logo to upload.'", async () => {
    const none = await put(null);
    expect(none.status).toBe(400);
    expect(none.body.error.message).toBe("Choose a logo to upload.");
    const wrongField = await request(app)
      .put(LOGO_URL)
      .set("Authorization", "Bearer t")
      .attach("photo", png(200, 200), { filename: "logo.png", contentType: "image/png" });
    expect(wrongField.status).toBe(400);
    expect(wrongField.body.error.message).toBe("Choose a logo to upload.");
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it("an unknown company → 404 before anything is stored", async () => {
    company = null;
    const res = await put(png(200, 200));
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Company not found.");
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it("a malformed id → 400, nothing read or stored", async () => {
    const res = await put(null, { url: "/api/admin/companies/not-a-uuid/logo" });
    expect(res.status).toBe(400);
    expect(poolSql).toEqual([]);
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it("a failed transaction removes the NEW file and keeps the old one (500)", async () => {
    client.query.mockImplementation(async (sql) => {
      if (sql.startsWith("ROLLBACK") || sql.startsWith("BEGIN") || sql.includes("set_config")) return { rows: [] };
      if (sql.includes("for no key update")) return { rows: [company] };
      throw new Error("db down");
    });
    const res = await put(png(200, 200));

    expect(res.status).toBe(500);
    expect(storage.uploadFile).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("logos", [uploadedPath()]);
    expect(storage.removeFiles).not.toHaveBeenCalledWith("logos", [OLD_PATH]);
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });

  // Item 87: the COMMIT is sent but its answer never comes back: saved or not is unknown; a read decides.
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
  // findCompanyLogo: the first read (before the upload) sees the old logo, the read after the failure sees `after()`
  const logoReads = (after) => {
    const base = pool.query.getMockImplementation();
    let reads = 0;
    pool.query.mockImplementation(async (sql, params) => {
      if (!sql.includes("from public.company where company_id = $1::uuid")) return base(sql, params);
      reads += 1;
      return reads === 1 ? { rows: [company] } : after();
    });
  };

  it("item 87: COMMIT answer lost, the company points at the new logo → 200 as usual: the OLD file removed, the new one kept", async () => {
    loseCommitAnswer();
    logoReads(() => ({ rows: [{ companyId: COMPANY_ID, logoPath: uploadedPath() }] }));
    storage.signedUrl.mockResolvedValueOnce("https://storage.test/logos/new?token=t");
    const res = await put(png(200, 200));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: "https://storage.test/logos/new?token=t" });
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("logos", [OLD_PATH]);
    expect(events).not.toContain("ROLLBACK");
  });

  it("item 87: COMMIT answer lost, the company still shows the old logo → 503 'check if it was saved'; nothing removed", async () => {
    loseCommitAnswer();
    logoReads(() => ({ rows: [company] }));
    const res = await put(png(200, 200));

    expect(res.status).toBe(503);
    expect(res.body.error).toEqual({ code: "CONNECTION", message: "Connection problem. Please check if it was saved before trying again." });
    expect(storage.removeFiles).not.toHaveBeenCalled();
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });

  it("the company gone by the time of the lock → 404 and the NEW file removed", async () => {
    client.query.mockImplementation(async (sql) => {
      events.push(sql.replace(/\s+/g, " ").trim().split(" ")[0]);
      return { rows: [] }; // the lock finds no row
    });
    const res = await put(png(200, 200));

    expect(res.status).toBe(404);
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("logos", [uploadedPath()]);
  });

  it("the old file failing to delete still answers 200 and logs the company id only", async () => {
    storage.removeFiles.mockRejectedValue(new Error("storage down"));
    const res = await put(png(200, 200));

    expect(res.status).toBe(200);
    expect(logger.error).toHaveBeenCalledWith({ companyId: COMPANY_ID }, "old company logo not removed from storage");
  });

  it("the link failing after COMMIT still answers 200 { url: null }: the logo is saved, the old file removed, the company id logged only", async () => {
    storage.signedUrl.mockRejectedValueOnce(new Error("storage down"));
    const res = await put(png(200, 200));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { url: null } });
    expect(kinds()).toEqual(["upload", "BEGIN;", "select", "select", "update", "COMMIT", "remove"]); // item 87: was "BEGIN"
    expect(events.find((e) => e[0] === "update")[1]).toEqual([COMPANY_ID, uploadedPath()]);
    expect(events.at(-1)).toEqual(["remove", "logos", [OLD_PATH]]);
    expect(storage.signedUrl).toHaveBeenCalledWith("logos", uploadedPath());
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith({ companyId: COMPANY_ID }, "company logo link not created");
  });

  it("a failed transaction whose NEW file cannot be removed: the transaction's own error is returned (500), the company id logged", async () => {
    client.query.mockImplementation(async (sql) => {
      if (sql.startsWith("ROLLBACK") || sql.startsWith("BEGIN") || sql.includes("set_config")) return { rows: [] };
      if (sql.includes("for no key update")) return { rows: [company] };
      throw new Error("db down");
    });
    storage.removeFiles.mockRejectedValue(new Error("storage down"));
    const res = await put(png(200, 200));

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } });
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("logos", [uploadedPath()]);
    expect(logger.error).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenNthCalledWith(1, { companyId: COMPANY_ID }, "new company logo not removed after a failed save");
    // the error handler's existing line: it is the transaction's error, never the storage error
    expect(logger.error).toHaveBeenNthCalledWith(
      2,
      { name: "Error", code: undefined, stack: expect.stringContaining("db down") },
      "unhandled error",
    );
    expect(logger.error.mock.calls[1][0].stack).not.toContain("storage down");
  });

  it("the company gone at the lock and its NEW file not removable: the original 404 is returned, the company id logged only", async () => {
    client.query.mockImplementation(async () => ({ rows: [] })); // the lock finds no row
    storage.removeFiles.mockRejectedValue(new Error("storage down"));
    const res = await put(png(200, 200));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "Company not found." } });
    expect(storage.removeFiles).toHaveBeenCalledTimes(1);
    expect(storage.removeFiles).toHaveBeenCalledWith("logos", [uploadedPath()]);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith({ companyId: COMPANY_ID }, "new company logo not removed after a failed save");
  });

  it("rule 9: no log line carries a file path, a link or file bytes (every logo log line, and the error handler's)", async () => {
    storage.removeFiles.mockRejectedValue(new Error("storage down"));
    await put(png(200, 200)); // the old file not removed
    storage.signedUrl.mockRejectedValueOnce(new Error("storage down"));
    await put(png(200, 200)); // the old file not removed again, then the link not created after COMMIT
    role = "client";
    storage.signedUrl.mockRejectedValueOnce(new Error("storage down"));
    await get("/api/client/company/logo"); // the client's link not created
    role = "hr";
    client.query.mockImplementation(async (sql) => {
      if (sql.startsWith("ROLLBACK") || sql.startsWith("BEGIN") || sql.includes("set_config")) return { rows: [] };
      if (sql.includes("for no key update")) return { rows: [company] };
      throw new Error("db down");
    });
    await put(png(200, 200)); // the new file not removed after the failed save, then the error handler's line
    storage.signedUrls.mockRejectedValue(new Error("storage down"));
    logoRows = [{ companyId: COMPANY_ID, logoPath: OLD_PATH }];
    await get("/api/admin/companies/logos"); // the logo links not created

    expect(logger.error.mock.calls.map((args) => args.at(-1))).toEqual([
      "old company logo not removed from storage",
      "old company logo not removed from storage",
      "company logo link not created",
      "company logo link not created",
      "new company logo not removed after a failed save",
      "unhandled error",
      "company logo links not created",
    ]);
    for (const args of logger.error.mock.calls) {
      for (const arg of args) expect(Buffer.isBuffer(arg)).toBe(false);
      const text = JSON.stringify(args);
      expect(text).not.toMatch(/\.png|\.jpg|\.webp|token=|storage\.test|aaaaaaaa-0000/);
    }
  });
});

describe("DELETE /api/admin/companies/:id/logo", () => {
  it.each(["hr", "admin"])("%s: clears the path in the transaction, then removes the file after COMMIT", async (staffRole) => {
    role = staffRole;
    const res = await del();

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: null });
    expect(kinds()).toEqual(["BEGIN;", "select", "select", "update", "COMMIT", "remove"]); // item 87: was "BEGIN"
    expect(events.find((e) => e[0] === "update")[1]).toEqual([COMPANY_ID, null]);
    expect(events.at(-1)).toEqual(["remove", "logos", [OLD_PATH]]);
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });

  it("no logo → 200, nothing updated or removed", async () => {
    company = { companyId: COMPANY_ID, logoPath: null };
    const res = await del();

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: null });
    expect(events.some((e) => e[0] === "update")).toBe(false);
    expect(storage.removeFiles).not.toHaveBeenCalled();
  });

  it("an unknown company → 404, nothing removed; a malformed id → 400", async () => {
    company = null;
    const res = await del();
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe("Company not found.");
    expect(storage.removeFiles).not.toHaveBeenCalled();
    expect((await del("/api/admin/companies/not-a-uuid/logo")).status).toBe(400);
  });

  it("the file failing to delete still answers 200 (the row no longer points at it) and logs the company id only", async () => {
    storage.removeFiles.mockRejectedValue(new Error("storage down"));
    const res = await del();
    expect(res.status).toBe(200);
    expect(logger.error).toHaveBeenCalledWith({ companyId: COMPANY_ID }, "old company logo not removed from storage");
  });
});

describe("GET /api/admin/companies/logos (staff avatars)", () => {
  it.each(["hr", "admin"])("%s: { companyId: signed URL } for every company with a logo, signed in ONE storage call", async (staffRole) => {
    role = staffRole;
    logoRows = [
      { companyId: COMPANY_ID, logoPath: OLD_PATH },
      { companyId: OTHER_ID, logoPath: OTHER_PATH },
    ];
    storage.signedUrls.mockResolvedValue(
      new Map([
        [OLD_PATH, "https://storage.test/logos/one?token=t"],
        [OTHER_PATH, "https://storage.test/logos/two?token=t"],
      ]),
    );
    const res = await get("/api/admin/companies/logos");

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      [COMPANY_ID]: "https://storage.test/logos/one?token=t",
      [OTHER_ID]: "https://storage.test/logos/two?token=t",
    });
    expect(storage.signedUrls).toHaveBeenCalledTimes(1);
    expect(storage.signedUrls).toHaveBeenCalledWith("logos", [OLD_PATH, OTHER_PATH]);
    expect(JSON.stringify(res.body)).not.toMatch(/logoPath|aaaaaaaa-0000|bbbbbbbb-0000/);
    expect(poolSql).toEqual([
      {
        sql: 'select company_id as "companyId", logo_path as "logoPath" from public.company where logo_path is not null',
        params: undefined,
      },
    ]); // "logos" is never read as a company id (no company detail query)
  });

  it("a logo the storage did not sign is left out (its avatar shows the initials)", async () => {
    logoRows = [
      { companyId: COMPANY_ID, logoPath: OLD_PATH },
      { companyId: OTHER_ID, logoPath: OTHER_PATH },
    ];
    storage.signedUrls.mockResolvedValue(new Map([[OLD_PATH, "https://storage.test/logos/one?token=t"]]));
    const res = await get("/api/admin/companies/logos");
    expect(res.body.data).toEqual({ [COMPANY_ID]: "https://storage.test/logos/one?token=t" });
  });

  it("no logos → {} without a storage call", async () => {
    const res = await get("/api/admin/companies/logos");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({});
    expect(storage.signedUrls).not.toHaveBeenCalled();
  });

  it("a storage failure → 200 {} (initials everywhere), logged with the count only", async () => {
    logoRows = [{ companyId: COMPANY_ID, logoPath: OLD_PATH }];
    storage.signedUrls.mockRejectedValue(new Error("storage down"));
    const res = await get("/api/admin/companies/logos");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({});
    expect(logger.error).toHaveBeenCalledWith({ logos: 1 }, "company logo links not created");
  });
});

describe("GET /api/client/company/logo (the client's own company)", () => {
  it("a client: the signed link of its OWN company's logo, looked up by company_user", async () => {
    role = "client";
    const res = await get("/api/client/company/logo");

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ url: `https://storage.test/logos/${OLD_PATH}?token=t` });
    expect(poolSql).toEqual([
      {
        sql: 'select company_id as "companyId", logo_path as "logoPath" from public.company where company_id = $1::uuid',
        params: [COMPANY_ID],
      },
    ]);
  });

  it("scoped to the account's company: a client of another company never reads this one (a query string is ignored)", async () => {
    role = "client";
    clientCompany = { companyId: OTHER_ID, companyName: "ClayGo" };
    company = { companyId: OTHER_ID, logoPath: OTHER_PATH };
    const res = await get(`/api/client/company/logo?companyId=${COMPANY_ID}`);

    expect(res.status).toBe(200);
    expect(poolSql.map((q) => q.params)).toEqual([[OTHER_ID]]);
    expect(storage.signedUrl).toHaveBeenCalledWith("logos", OTHER_PATH);
  });

  it("the link failing → 200 { url: null } (the header shows the initials), the company id logged only", async () => {
    role = "client";
    storage.signedUrl.mockRejectedValueOnce(new Error("storage down"));
    const res = await get("/api/client/company/logo");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { url: null } });
    expect(storage.signedUrl).toHaveBeenCalledWith("logos", OLD_PATH);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith({ companyId: COMPANY_ID }, "company logo link not created");
  });

  it("no logo → url null, nothing signed", async () => {
    role = "client";
    company = { companyId: COMPANY_ID, logoPath: null };
    const res = await get("/api/client/company/logo");
    expect(res.body.data).toEqual({ url: null });
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });

  it("a client account without its company row → 403 (requireClientCompany), nothing signed", async () => {
    role = "client";
    clientCompany = null;
    expect((await get("/api/client/company/logo")).status).toBe(403);
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });
});

describe("roles: only HR and the admin change a logo; only a client reads its own", () => {
  it.each(["client", "applicant"])("%s → 403 on PUT, DELETE and GET /logos; nothing read, stored, removed or signed", async (r) => {
    role = r;
    for (const res of [await put(png(200, 200)), await del(), await get("/api/admin/companies/logos")]) {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    }
    expect(poolSql).toEqual([]);
    expect(pool.connect).not.toHaveBeenCalled();
    expect(storage.uploadFile).not.toHaveBeenCalled();
    expect(storage.removeFiles).not.toHaveBeenCalled();
    expect(storage.signedUrls).not.toHaveBeenCalled();
  });

  it.each(["applicant", "hr", "admin"])("%s → 403 on GET /api/client/company/logo, nothing signed", async (r) => {
    role = r;
    const res = await get("/api/client/company/logo");
    expect(res.status).toBe(403);
    expect(poolSql).toEqual([]);
    expect(storage.signedUrl).not.toHaveBeenCalled();
  });

  it("no token → 401 on every logo route", async () => {
    const calls = [
      request(app).put(LOGO_URL),
      request(app).delete(LOGO_URL),
      request(app).get("/api/admin/companies/logos"),
      request(app).get("/api/client/company/logo"),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(401);
    expect(storage.uploadFile).not.toHaveBeenCalled();
  });
});
