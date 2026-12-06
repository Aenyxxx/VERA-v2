// Decision 59: useAllCompanies reads every company page by page (pageSize 100, the API's maximum), with no API change.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn() },
}));

const { api } = await import("@/lib/apiClient");
const { companiesKey, useAllCompanies } = await import("./api");

const pad = (i) => String(i).padStart(4, "0");
const company = (i) => ({ companyId: `co-${pad(i)}`, companyName: `Company ${pad(i)}` });
const pageOf = (path) => Number(new URLSearchParams(path.split("?")[1]).get("page"));

function renderAll() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, ...renderHook(() => useAllCompanies(), { wrapper }) };
}

/** The API's answer for `all` (already in name order), 100 per page. */
function serve(all) {
  api.list.mockImplementation(async (path) => {
    const page = pageOf(path);
    return { data: all.slice((page - 1) * 100, page * 100), meta: { page, pageSize: 100, total: all.length } };
  });
}

beforeEach(() => vi.clearAllMocks());

describe("useAllCompanies", () => {
  it("105 companies: 2 requests at pageSize 100; all 105 listed once, in name order", async () => {
    serve(Array.from({ length: 105 }, (_, i) => company(i + 1)));
    const { result } = renderAll();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.list.mock.calls.map(([p]) => p)).toEqual([
      "/admin/companies?search=&page=1&pageSize=100",
      "/admin/companies?search=&page=2&pageSize=100",
    ]);
    const names = result.current.data.map((c) => c.companyName);
    expect(names).toHaveLength(105);
    expect(new Set(result.current.data.map((c) => c.companyId)).size).toBe(105);
    expect(names).toEqual([...names].sort());
    expect(names[0]).toBe("Company 0001");
    expect(names.at(-1)).toBe("Company 0105");
  });

  it("a company that shifts onto the next page (same name order) is kept once", async () => {
    const all = Array.from({ length: 101 }, (_, i) => company(i + 1));
    api.list.mockImplementation(async (path) => {
      const page = pageOf(path);
      // page 2 repeats page 1's last row (a row moved between the two reads)
      const data = page === 1 ? all.slice(0, 100) : [all[99], all[100]];
      return { data, meta: { page, pageSize: 100, total: 101 } };
    });
    const { result } = renderAll();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data.map((c) => c.companyId)).toEqual(all.map((c) => c.companyId));
  });

  it("0 companies: 1 request, an empty list", async () => {
    serve([]);
    const { result } = renderAll();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.list).toHaveBeenCalledOnce();
    expect(result.current.data).toEqual([]);
  });

  it("stops after 100 pages even if the total says there are more", async () => {
    api.list.mockImplementation(async (path) => {
      const page = pageOf(path);
      const data = Array.from({ length: 100 }, (_, i) => company((page - 1) * 100 + i + 1));
      return { data, meta: { page, pageSize: 100, total: 1_000_000 } };
    });
    const { result } = renderAll();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.list).toHaveBeenCalledTimes(100);
    expect(pageOf(api.list.mock.calls.at(-1)[0])).toBe(100);
    expect(result.current.data).toHaveLength(10_000);
  });

  it("refreshes when the companies key is invalidated (e.g. a company added or its flag changed)", async () => {
    let all = [company(1)];
    api.list.mockImplementation(async () => ({ data: all, meta: { page: 1, pageSize: 100, total: all.length } }));
    const { result, queryClient } = renderAll();
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(api.list).toHaveBeenCalledOnce();

    all = [company(1), company(2)];
    await queryClient.invalidateQueries({ queryKey: companiesKey });
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    expect(api.list).toHaveBeenCalledTimes(2);
  });
});
