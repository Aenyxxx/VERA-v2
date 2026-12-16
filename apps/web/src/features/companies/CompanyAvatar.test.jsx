// Item 82: the company tile shows the company's logo on staff screens; the initials without a link, for another role,
// without a companyId, or when the link fails to load.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { get: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { AuthContext } = await import("@/hooks/authContext");
const { CompanyAvatar } = await import("./CompanyAvatar");

const URL_CO1 = "https://storage.test/logos/co-1/a.png?token=t";

function renderAvatar(props, role = "hr") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["me", "u1"], { userId: "u1", role });
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ session: { user: { id: "u1" } }, loading: false, signOut: vi.fn() }}>
        <CompanyAvatar name="Kabayan Mart" className="size-12" {...props} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return container.querySelector('[data-slot="company-avatar"]');
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ "co-1": URL_CO1 });
});

describe("CompanyAvatar (item 82)", () => {
  it("staff: the company's logo from the logos map (decorative, hidden from screen readers)", async () => {
    const tile = renderAvatar({ companyId: "co-1" });
    await waitFor(() => expect(tile.querySelector("img")).toHaveAttribute("src", URL_CO1));
    expect(tile.querySelector("img")).toHaveAttribute("alt", "");
    expect(tile).toHaveAttribute("aria-hidden", "true");
    expect(tile).toHaveClass("size-12");
    expect(tile).not.toHaveTextContent("KM");
    expect(api.get.mock.calls).toEqual([["/admin/companies/logos"]]);
  });

  it("a company without a link in the map: the initials", async () => {
    const tile = renderAvatar({ companyId: "co-2" });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    await settle();
    expect(tile.querySelector("img")).toBeNull();
    expect(tile).toHaveTextContent("KM");
  });

  it("a link that fails to load (expired, file gone): the initials", async () => {
    const tile = renderAvatar({ companyId: "co-1" });
    const img = await waitFor(() => {
      const found = tile.querySelector("img");
      expect(found).not.toBeNull();
      return found;
    });
    fireEvent.error(img);
    expect(tile.querySelector("img")).toBeNull();
    expect(tile).toHaveTextContent("KM");
  });

  it("no companyId: the initials, even when the map has logos", async () => {
    const tile = renderAvatar({});
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
    await settle();
    expect(tile.querySelector("img")).toBeNull();
    expect(tile).toHaveTextContent("KM");
  });

  it.each(["applicant", "client"])("%s: the initials, and the logos are never requested", async (role) => {
    const tile = renderAvatar({ companyId: "co-1" }, role);
    await settle();
    expect(api.get).not.toHaveBeenCalled();
    expect(tile.querySelector("img")).toBeNull();
    expect(tile).toHaveTextContent("KM");
  });
});
