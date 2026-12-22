// Item 87: storage errors. A network failure or a storage 5xx → 503 "Connection problem"; another refusal → 500 as
// before; a missing source of a copy → fileMissing. Logs carry the class and codes only (rule 9).
import { beforeEach, describe, expect, it, vi } from "vitest";

const bucket = { copy: vi.fn(), upload: vi.fn(), remove: vi.fn() };
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { storage: { from: vi.fn(() => bucket) } } }));

const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { copyFile, removeFiles, uploadFile } = await import("../src/lib/storage.js");
const { logger } = await import("../src/lib/logger.js");

const PATH = "drafts/11111111-1111-1111-1111-111111111111/abc.pdf";
const apiError = (status, statusCode, message) => Object.assign(new Error(message), { name: "StorageApiError", status, statusCode });
const unknownError = () => Object.assign(new Error("fetch failed"), { name: "StorageUnknownError", originalError: Object.assign(new Error("x"), { code: "ECONNRESET" }) });

let logError;
beforeEach(() => {
  vi.clearAllMocks();
  logError = vi.spyOn(logger, "error").mockImplementation(() => {});
  vi.spyOn(logger, "warn").mockImplementation(() => {});
});

describe("copyFile", () => {
  it("copies inside the bucket", async () => {
    bucket.copy.mockResolvedValue({ data: { path: "a1/new.pdf" }, error: null });
    await copyFile("resumes", PATH, "a1/new.pdf");
    expect(supabaseAdmin.storage.from).toHaveBeenCalledWith("resumes");
    expect(bucket.copy).toHaveBeenCalledWith(PATH, "a1/new.pdf");
  });

  it.each([
    ["HTTP 400 with statusCode 404 (older storage)", apiError(400, "404", "Object not found")],
    ["HTTP 404", apiError(404, "not_found", "Object not found")],
  ])("a missing source (%s) → fileMissing, nothing logged as an error", async (_label, error) => {
    bucket.copy.mockResolvedValue({ data: null, error });
    await expect(copyFile("resumes", PATH, "a1/new.pdf")).rejects.toMatchObject({ fileMissing: true, status: 404 });
    expect(logError).not.toHaveBeenCalled();
  });

  it("a network failure → 503 CONNECTION", async () => {
    bucket.copy.mockResolvedValue({ data: null, error: unknownError() });
    await expect(copyFile("resumes", PATH, "a1/new.pdf")).rejects.toMatchObject({
      status: 503,
      code: "CONNECTION",
      message: "Connection problem. Please try again.",
    });
  });
});

describe("the other calls", () => {
  it("a storage 5xx → 503 CONNECTION", async () => {
    bucket.upload.mockResolvedValue({ data: null, error: apiError(503, "503", "Service Unavailable") });
    await expect(uploadFile("resumes", PATH, Buffer.from("x"))).rejects.toMatchObject({ status: 503, code: "CONNECTION" });
  });

  it("any other refusal stays the 500 'The file could not be saved'", async () => {
    bucket.upload.mockResolvedValue({ data: null, error: apiError(403, "403", "new row violates row-level security policy") });
    await expect(uploadFile("resumes", PATH, Buffer.from("x"))).rejects.toMatchObject({
      status: 500,
      code: "INTERNAL",
      message: "The file could not be saved. Please try again.",
    });
  });

  it("a remove on a dead network → 503 (callers treat removes as best effort)", async () => {
    bucket.remove.mockResolvedValue({ data: null, error: unknownError() });
    await expect(removeFiles("resumes", [PATH])).rejects.toMatchObject({ status: 503 });
  });

  it("rule 9: the log has the action, class and codes only: no message, path or link", async () => {
    bucket.upload.mockResolvedValue({ data: null, error: apiError(403, "403", `denied ${PATH} https://x.supabase.co/storage/v1/object/sign/x`) });
    await uploadFile("resumes", PATH, Buffer.from("x")).catch(() => {});
    expect(logError).toHaveBeenCalledWith({ action: "upload", name: "StorageApiError", status: 403, statusCode: "403" }, "storage error");
    expect(JSON.stringify(logError.mock.calls)).not.toMatch(/drafts\/|denied|https:/);
  });
});
