// Item 82: the company logo hooks (role gating, link lifetimes, refresh after upload / remove, nothing persisted) and the
// browser-side file checks in their order: type → size → readable → minimum pixels (the shared LOGO_ERRORS messages).
import { COMPANY_LOGO, LOGO_ERRORS } from "@vera/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const { api, ApiError } = await import("@/lib/apiClient");
const { AuthContext } = await import("@/hooks/authContext");
const { meQueryOptions } = await import("@/hooks/useMe"); // the REAL module (not mocked in this file): the drift guard
const {
  clientCompanyLogoKey,
  companyLogosKey,
  LOGO_ACCEPT,
  LOGO_REFETCH_MS,
  LOGO_RULES,
  LOGO_STALE_MS,
  logoProblem,
  useClientCompanyLogo,
  useCompanyLogos,
  useRemoveCompanyLogo,
  useSignedInRole,
  useUploadCompanyLogo,
} = await import("./logo");

const LOGOS = { "co-1": "https://storage.test/logos/co-1/a.png?token=t" };
const CLIENT_URL = "https://storage.test/logos/co-1/b.webp?token=t";
const TEN_MINUTES = 10 * 60_000;

/**
 * role: a string → signed in with that cached /api/me role; undefined → signed in, /api/me not loaded; "none" → no
 * <AuthProvider> at all (a page rendered alone).
 */
function setup(role) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (role && role !== "none") queryClient.setQueryData(["me", "u1"], { userId: "u1", role });
  const session = { session: { user: { id: "u1" } }, loading: false, signOut: vi.fn() };
  const wrapper = ({ children }) => (
    <QueryClientProvider client={queryClient}>
      {role === "none" ? children : <AuthContext.Provider value={session}>{children}</AuthContext.Provider>}
    </QueryClientProvider>
  );
  return { queryClient, wrapper };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// jsdom cannot decode images: a stand-in Image "decodes" to `decoded` ({ width, height }) or fails (null).
let decoded;
let imagesMade;
class FakeImage {
  constructor() {
    imagesMade += 1;
  }
  set src(_url) {
    queueMicrotask(() => {
      if (!decoded) return this.onerror?.();
      this.naturalWidth = decoded.width;
      this.naturalHeight = decoded.height;
      return this.onload?.();
    });
  }
}
const file = (type, bytes = 200, name = "logo.png") => new File([new Uint8Array(bytes)], name, { type });

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (path) => (path === "/admin/companies/logos" ? LOGOS : { url: CLIENT_URL }));
  api.put.mockResolvedValue({ url: "https://storage.test/logos/co-1/new.png?token=t" });
  api.delete.mockResolvedValue({ url: null });
  decoded = { width: 200, height: 120 };
  imagesMade = 0;
  globalThis.Image = FakeImage;
  URL.createObjectURL = vi.fn(() => "blob:logo");
  URL.revokeObjectURL = vi.fn();
});

describe("drift guard: useSignedInRole reads useMe's own cache entry (logo.js writes the key and fetch out)", () => {
  it("meQueryOptions('u1') has the key ['me', 'u1'], fetches GET /me once returning its value, and has no select; logo.js's entry is the same", async () => {
    const ME = { userId: "u1", role: "hr" };
    api.get.mockResolvedValue(ME);

    // the real useMe options
    const options = meQueryOptions("u1");
    expect(options.queryKey).toEqual(["me", "u1"]);
    expect(options).not.toHaveProperty("select");
    await expect(options.queryFn()).resolves.toBe(ME);
    expect(api.get.mock.calls).toEqual([["/me"]]);

    // the entry useSignedInRole registers (signed in, /me not loaded yet, so nothing is fetched on its own)
    api.get.mockClear();
    const { queryClient, wrapper } = setup(undefined);
    renderHook(() => useSignedInRole(), { wrapper });
    const entry = queryClient.getQueryCache().find({ queryKey: options.queryKey, exact: true });
    expect(entry).toBeDefined();
    expect(entry.queryKey).toEqual(options.queryKey);
    expect(entry.observers.map((observer) => observer.options.select)).toEqual([undefined]); // logo.js: no select either
    expect(api.get).not.toHaveBeenCalled();
    await expect(entry.options.queryFn()).resolves.toBe(ME);
    expect(api.get.mock.calls).toEqual([["/me"]]);
  });
});

describe("useCompanyLogos (staff avatars)", () => {
  it.each(["hr", "admin"])("%s: GET /api/admin/companies/logos → { companyId: url }", async (role) => {
    const { wrapper } = setup(role);
    const { result } = renderHook(() => useCompanyLogos(), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(LOGOS));
    expect(api.get.mock.calls).toEqual([["/admin/companies/logos"]]);
  });

  it.each([["client"], ["applicant"], [undefined], ["none"]])("%s: never requested", async (role) => {
    const { wrapper } = setup(role);
    const { result } = renderHook(() => useCompanyLogos(), { wrapper });
    await settle();
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe("useClientCompanyLogo (the client's own header)", () => {
  it("client: GET /api/client/company/logo → the url", async () => {
    const { wrapper } = setup("client");
    const { result } = renderHook(() => useClientCompanyLogo(), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(CLIENT_URL));
    expect(api.get.mock.calls).toEqual([["/client/company/logo"]]);
  });

  it("client without a logo: null", async () => {
    api.get.mockResolvedValue({ url: null });
    const { wrapper } = setup("client");
    const { result } = renderHook(() => useClientCompanyLogo(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it.each([["applicant"], ["hr"], ["admin"], [undefined], ["none"]])("%s: never requested", async (role) => {
    const { wrapper } = setup(role);
    const { result } = renderHook(() => useClientCompanyLogo(), { wrapper });
    await settle();
    expect(result.current.fetchStatus).toBe("idle");
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe("signed links live 10 minutes: refreshed before that, kept only in memory", () => {
  it("both queries go stale at 5 minutes and refetch every 8 (both under 10)", async () => {
    const staff = setup("hr");
    renderHook(() => useCompanyLogos(), { wrapper: staff.wrapper });
    const client = setup("client");
    renderHook(() => useClientCompanyLogo(), { wrapper: client.wrapper });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));

    expect(LOGO_STALE_MS).toBe(5 * 60_000);
    expect(LOGO_REFETCH_MS).toBe(8 * 60_000);
    for (const [queryClient, key] of [
      [staff.queryClient, companyLogosKey],
      [client.queryClient, clientCompanyLogoKey],
    ]) {
      const { options } = queryClient.getQueryCache().find({ queryKey: key });
      expect(options.staleTime).toBe(LOGO_STALE_MS);
      expect(options.refetchInterval).toBe(LOGO_REFETCH_MS);
      expect(options.staleTime).toBeLessThan(TEN_MINUTES);
      expect(options.refetchInterval).toBeLessThan(TEN_MINUTES);
      expect(options.staleTime).toBeLessThan(options.refetchInterval);
    }
  });

  it("no link reaches localStorage or sessionStorage", async () => {
    const staff = setup("hr");
    const logos = renderHook(() => useCompanyLogos(), { wrapper: staff.wrapper });
    const client = setup("client");
    const own = renderHook(() => useClientCompanyLogo(), { wrapper: client.wrapper });
    await waitFor(() => expect(logos.result.current.isSuccess && own.result.current.isSuccess).toBe(true));

    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(stored).not.toContain("storage.test");
    expect(stored).not.toMatch(/logo/i);
  });
});

describe("upload and remove refresh both logo queries", () => {
  it("upload: PUT /api/admin/companies/:id/logo with the file in field `logo`, then both queries are invalidated", async () => {
    const { queryClient, wrapper } = setup("hr");
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useUploadCompanyLogo("co-1"), { wrapper });
    const chosen = file("image/png", 300, "kabayan.png");

    await act(() => result.current.mutateAsync(chosen));

    expect(api.put).toHaveBeenCalledTimes(1);
    const [path, form] = api.put.mock.calls[0];
    expect(path).toBe("/admin/companies/co-1/logo");
    expect(form).toBeInstanceOf(FormData);
    expect([...form.keys()]).toEqual(["logo"]);
    expect(form.get("logo")).toBeInstanceOf(File);
    expect(form.get("logo").name).toBe("kabayan.png");
    expect(invalidate.mock.calls).toEqual([[{ queryKey: companyLogosKey }], [{ queryKey: clientCompanyLogoKey }]]);
  });

  it("remove: DELETE /api/admin/companies/:id/logo, then both queries are invalidated", async () => {
    const { queryClient, wrapper } = setup("admin");
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useRemoveCompanyLogo("co-1"), { wrapper });

    await act(() => result.current.mutateAsync());

    expect(api.delete.mock.calls).toEqual([["/admin/companies/co-1/logo"]]);
    expect(invalidate.mock.calls).toEqual([[{ queryKey: companyLogosKey }], [{ queryKey: clientCompanyLogoKey }]]);
  });

  it("a failed upload invalidates nothing", async () => {
    api.put.mockRejectedValue(new ApiError(400, "VALIDATION_ERROR", LOGO_ERRORS.TYPE));
    const { queryClient, wrapper } = setup("hr");
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useUploadCompanyLogo("co-1"), { wrapper });

    await act(() => result.current.mutateAsync(file("image/png")).catch(() => {}));

    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe("file rules (built from @vera/shared COMPANY_LOGO)", () => {
  it("the accept list and the rules line", () => {
    expect(LOGO_ACCEPT).toBe("image/png,image/jpeg,image/webp");
    expect(LOGO_ACCEPT.split(",")).toEqual(Object.keys(COMPANY_LOGO.TYPES));
    expect(LOGO_RULES).toBe("PNG, JPG or WebP · up to 1 MB · at least 64 × 64 px");
  });

  it.each([
    ["an SVG → TYPE (before anything else, even when it is also too big)", file("image/svg+xml", COMPANY_LOGO.MAX_BYTES + 1, "a.svg"), LOGO_ERRORS.TYPE],
    ["a GIF → TYPE", file("image/gif"), LOGO_ERRORS.TYPE],
    ["no type at all → TYPE", file(""), LOGO_ERRORS.TYPE],
    ["a PNG of 1 MB + 1 byte → SIZE (before decoding)", file("image/png", COMPANY_LOGO.MAX_BYTES + 1), LOGO_ERRORS.SIZE],
  ])("%s, without decoding the image", async (_label, chosen, message) => {
    expect(await logoProblem(chosen)).toBe(message);
    expect(imagesMade).toBe(0);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("a file the browser cannot decode → UNREADABLE (the object URL is freed)", async () => {
    decoded = null;
    expect(await logoProblem(file("image/png"))).toBe(LOGO_ERRORS.UNREADABLE);
    expect(imagesMade).toBe(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:logo");
  });

  it.each([
    [63, 200],
    [200, 63],
  ])("%i × %i px → SMALL", async (width, height) => {
    decoded = { width, height };
    expect(await logoProblem(file("image/png"))).toBe(LOGO_ERRORS.SMALL);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:logo");
  });

  it.each([
    ["a PNG of exactly 1 MB and 64 × 64 px", file("image/png", COMPANY_LOGO.MAX_BYTES), { width: 64, height: 64 }],
    ["a JPG", file("image/jpeg", 500, "a.jpg"), { width: 300, height: 100 }],
    ["a WebP", file("image/webp", 500, "a.webp"), { width: 120, height: 120 }],
  ])("%s → no problem", async (_label, chosen, size) => {
    decoded = size;
    expect(await logoProblem(chosen)).toBe("");
  });
});
