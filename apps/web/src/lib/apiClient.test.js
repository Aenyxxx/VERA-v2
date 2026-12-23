import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({
  supabase: { auth: { getSession: vi.fn(), signOut: vi.fn() } },
}));

const { AuthApiError, AuthRetryableFetchError } = await import("@supabase/supabase-js");
const { supabase } = await import("./supabase");
const { api, ApiError, LONG_REQUEST_TIMEOUT_MS, REQUEST_TIMEOUT_MS, requestTimeoutFor } = await import("./apiClient");
const { DRAFT_FORMS, draftKey, readDraft, writeDraft } = await import("./formDrafts");

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

const respond = (status, body) => vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body });

describe("apiClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    supabase.auth.getSession.mockResolvedValue({ data: { session: { access_token: "tok-123" } } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends the Supabase access token and unwraps { data }", async () => {
    vi.stubGlobal("fetch", respond(200, { data: { role: "hr" } }));

    await expect(api.get("/me")).resolves.toEqual({ role: "hr" });
    expect(fetch).toHaveBeenCalledWith(
      "http://api.test/api/me",
      expect.objectContaining({ method: "GET", headers: { Authorization: "Bearer tok-123" } }),
    );
  });

  it("sends JSON bodies", async () => {
    vi.stubGlobal("fetch", respond(201, { data: { id: 1 } }));
    await api.post("/things", { name: "Cashier" });
    const [, options] = fetch.mock.calls[0];
    expect(options.headers["Content-Type"]).toBe("application/json");
    expect(options.body).toBe(JSON.stringify({ name: "Cashier" }));
  });

  it("throws ApiError with the API's code, message, and details", async () => {
    vi.stubGlobal(
      "fetch",
      respond(400, { error: { code: "VALIDATION_ERROR", message: "Some fields are invalid", details: [{ path: "name" }] } }),
    );

    const error = await api.post("/things", {}).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: "VALIDATION_ERROR", message: "Some fields are invalid" });
    expect(error.details).toEqual([{ path: "name" }]);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("signs out on 401 so the guards return the user to /login", async () => {
    vi.stubGlobal("fetch", respond(401, { error: { code: "UNAUTHENTICATED", message: "Your session has expired." } }));
    await expect(api.get("/me")).rejects.toMatchObject({ status: 401 });
    expect(supabase.auth.signOut).toHaveBeenCalledOnce();
  });

  it("item 72: a 401 removes every form draft before signing out", async () => {
    const keys = Object.values(DRAFT_FORMS).flatMap((form) => [draftKey("u1", form, "new"), draftKey("u2", form, "r1")]);
    keys.forEach((key) => writeDraft(key, { typed: true }));
    sessionStorage.setItem("sb-session", "token");
    let draftsAtSignOut = null;
    supabase.auth.signOut.mockImplementation(async () => {
      draftsAtSignOut = keys.filter((key) => sessionStorage.getItem(key) !== null);
    });
    vi.stubGlobal("fetch", respond(401, { error: { code: "UNAUTHENTICATED", message: "Your session has expired." } }));

    await expect(api.get("/applicant/profile")).rejects.toMatchObject({ status: 401 });
    expect(supabase.auth.signOut).toHaveBeenCalledOnce();
    expect(draftsAtSignOut).toEqual([]);
    keys.forEach((key) => expect(sessionStorage.getItem(key)).toBeNull());
    expect(sessionStorage.getItem("sb-session")).toBe("token"); // only the drafts
  });

  it.each([403, 409, 422, 500])("item 72: a %i keeps the form drafts and the session", async (status) => {
    const key = draftKey("u1", DRAFT_FORMS.company, "new");
    writeDraft(key, { companyName: "Kabayan Mart" });
    vi.stubGlobal("fetch", respond(status, { error: { code: "X", message: "No." } }));

    await expect(api.post("/admin/companies", {})).rejects.toMatchObject({ status });
    expect(readDraft(key)).toEqual({ companyName: "Kabayan Mart" });
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("turns a network failure into a readable ApiError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api.get("/me")).rejects.toMatchObject({ status: 0, code: "NETWORK" });
  });

  // Item 87: a bad connection never signs anyone out, and no request waits forever.
  it("item 87: a 503 shows the API's message and keeps the session and the form drafts", async () => {
    const key = draftKey("u1", DRAFT_FORMS.company, "new");
    writeDraft(key, { companyName: "Kabayan Mart" });
    vi.stubGlobal("fetch", respond(503, { error: { code: "CONNECTION", message: "Connection problem. Please try again." } }));
    await expect(api.post("/applicant/profile/confirm", {})).rejects.toMatchObject({
      status: 503,
      code: "CONNECTION",
      message: "Connection problem. Please try again.",
    });
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(readDraft(key)).toEqual({ companyName: "Kabayan Mart" });
  });

  it("item 87: no answer within the limit → the NETWORK error, never a sign-out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError")));
    await expect(api.get("/me")).rejects.toMatchObject({ status: 0, code: "NETWORK", message: "Can't reach VERA right now. Check your connection and try again." });
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("item 87: every request carries a time limit: 180 s for uploads and the long requests, 60 s otherwise", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", respond(200, { data: {} }));
    await api.get("/me");
    await api.post("/applicant/resume/parse", new FormData());
    await api.post("/applicant/profile/confirm", {});
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([60_000, 180_000, 180_000]);
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    timeout.mockRestore();
  });

  it.each([
    ["POST", "/applicant/profile/confirm"],
    ["POST", "/applicant/resume/replace"],
    ["POST", "/applicant/applications"],
    ["PATCH", "/applicant/profile"], // may reach svc /match through prepareEdit (moved from the 60 s list)
    ["PUT", "/applicant/employment"], // the same
    ["PATCH", "/admin/endorsement-items/i1/outcome"],
    ["POST", "/admin/interviews"],
    ["PATCH", "/admin/interviews/i1"],
    ["POST", "/admin/interviews/i1/reschedule/approve"],
    ["GET", "/admin/reports?from=2026-12-01&to=2026-12-06"],
    ["GET", "/admin/reports/deployed?from=2026-12-01"],
    ["GET", "/admin/reports/export.csv?from=2026-12-01"],
    ["GET", "/admin/reports/deployed.csv"],
    ["GET", "/admin/applications/a1/score-sheet/resume"], // item 92: the Word resume (replaces the packet's row)
    ["GET", "/admin/applications/a1/score-sheet.pdf"],
    // an Auth admin write (30 s) + the token check, the transaction and the clean-up
    ["POST", "/admin/users"],
    ["PATCH", "/admin/users/u1"],
    ["PATCH", "/admin/users/u1/status"],
    ["POST", "/admin/client-accounts"],
    ["PATCH", "/admin/client-accounts/u1"],
    ["PATCH", "/admin/client-accounts/u1/status"],
    ["PATCH", "/admin/applicants/a1/account"],
    ["POST", "/auth/password-reset/save"], // items 93 + 94: the new password (an Auth admin write)
  ])("item 87: %s %s gets the long limit (svc, Google, a long query, a download or an Auth admin write)", (method, path) => {
    expect(requestTimeoutFor(method, path, undefined)).toBe(LONG_REQUEST_TIMEOUT_MS);
  });

  it.each([
    ["GET", "/me"],
    ["GET", "/applicant/profile"],
    ["GET", "/applicant/employment"],
    ["GET", "/admin/applications/a1/score-sheet"],
    ["GET", "/admin/applications/a1/packet"], // item 92: the removed packet route is no longer a long download
    ["POST", "/admin/interviews/email-preview"],
    ["GET", "/admin/email-log/export.csv"],
    ["GET", "/admin/users"],
    ["GET", "/admin/client-accounts"],
    ["POST", "/auth/password-reset/request"], // items 93 + 94: an Auth call (10 s) and two reads
    ["POST", "/auth/password-reset/verify"],
  ])("item 87: %s %s keeps the 60 s limit", (method, path) => {
    expect(requestTimeoutFor(method, path, undefined)).toBe(REQUEST_TIMEOUT_MS);
  });

  // fix 2: the body of an answer is read under the same limit and can be cut off
  const okButCut = (status, extra = {}) =>
    vi.fn().mockResolvedValue({
      ok: status < 400,
      status,
      json: async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
      ...extra,
    });

  it("item 87: an OK answer whose JSON body cannot be read → the NETWORK error, never a success with empty data", async () => {
    vi.stubGlobal("fetch", okButCut(200));
    await expect(api.post("/applicant/profile/confirm", {})).rejects.toMatchObject({ status: 0, code: "NETWORK" });
    vi.stubGlobal("fetch", okButCut(201));
    await expect(api.get("/me")).rejects.toMatchObject({ status: 0, code: "NETWORK" });
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("item 87: a 204 (no body) is still a success", async () => {
    vi.stubGlobal("fetch", okButCut(204));
    await expect(api.delete("/admin/skills/s1")).resolves.toBeUndefined();
  });

  it("item 87: an error answer whose body cannot be read keeps its status with the default message (as before)", async () => {
    vi.stubGlobal("fetch", okButCut(500));
    await expect(api.get("/me")).rejects.toMatchObject({ status: 500, code: "INTERNAL", message: "Something went wrong. Please try again." });
  });

  it("item 87: a download cut off while its file is read → the NETWORK error, never a broken file", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "Content-Disposition": 'attachment; filename="x.pdf"' }),
        blob: async () => {
          throw new TypeError("network error");
        },
      }),
    );
    await expect(api.download("/admin/applications/a1/score-sheet.pdf")).rejects.toMatchObject({ status: 0, code: "NETWORK" });
  });

  it("item 87: an expired token whose refresh failed on the network → NETWORK; the API is not called and nobody is signed out", async () => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError("Failed to fetch", 0) });
    vi.stubGlobal("fetch", respond(401, { error: { code: "UNAUTHENTICATED", message: "Missing access token" } }));
    await expect(api.get("/applicant/profile")).rejects.toMatchObject({ status: 0, code: "NETWORK" });
    expect(fetch).not.toHaveBeenCalled();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("item 87: a refresh Supabase really refused (not a network error) still goes to the API, whose 401 signs out", async () => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: new AuthApiError("Invalid Refresh Token", 400, "refresh_token_not_found") });
    vi.stubGlobal("fetch", respond(401, { error: { code: "UNAUTHENTICATED", message: "Missing access token" } }));
    await expect(api.get("/applicant/profile")).rejects.toMatchObject({ status: 401 });
    expect(supabase.auth.signOut).toHaveBeenCalledOnce();
  });

  it("download returns the file, its name from Content-Disposition and the headers (X-Resume), with the token (score sheet PDF)", async () => {
    const blob = new Blob(["%PDF-"], { type: "application/pdf" });
    const headers = new Headers({ "Content-Disposition": 'attachment; filename="Cruz_Ana_Cashier_ScoreSheet.pdf"', "X-Resume": "added" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, headers, blob: async () => blob }));
    const file = await api.download("/admin/applications/a1/score-sheet.pdf");
    expect(file).toEqual({ blob, filename: "Cruz_Ana_Cashier_ScoreSheet.pdf", headers });
    expect(file.headers.get("X-Resume")).toBe("added");
    expect(fetch).toHaveBeenCalledWith(
      "http://api.test/api/admin/applications/a1/score-sheet.pdf",
      expect.objectContaining({ method: "GET", headers: { Authorization: "Bearer tok-123" } }),
    );
  });

  it("download errors are ApiErrors like every other call", async () => {
    vi.stubGlobal("fetch", respond(409, { error: { code: "CONFLICT", message: "This application has no evaluation yet." } }));
    await expect(api.download("/admin/applications/a1/score-sheet.pdf")).rejects.toMatchObject({
      status: 409,
      message: "This application has no evaluation yet.",
    });
  });
});
