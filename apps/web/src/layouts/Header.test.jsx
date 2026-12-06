// The top bar per role (decision 59): the bell opens the role's own notifications page; a client account shows its
// company name and "Client".
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn() },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ signOut: vi.fn() }) }));
vi.mock("@/hooks/useMe", () => ({ useMe: vi.fn() }));

const { api } = await import("@/lib/apiClient");
const { useMe } = await import("@/hooks/useMe");
const { Header } = await import("./Header");

function renderHeader(me) {
  useMe.mockReturnValue({ data: me });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Header items={[]} onMenuClick={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue({ data: [], meta: { unreadCount: 0 } });
});

describe("Header", () => {
  it.each([
    ["admin", "/admin/notifications"],
    ["hr", "/admin/notifications"],
    ["applicant", "/applicant/notifications"],
    ["client", "/client/notifications"],
  ])("%s: the bell opens %s", (role, path) => {
    renderHeader({ userId: "u1", role, email: "someone@vera.test", fullName: "Some One", company: null });
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute("href", path);
  });

  it("a client shows its company name, its initials and the role Client (mockup)", () => {
    renderHeader({
      userId: "c1",
      role: "client",
      email: "ana@kabayan.test",
      fullName: "Ana Santos",
      company: { companyId: "co-1", companyName: "Kabayan Mart" },
    });
    expect(screen.getByText("Kabayan Mart")).toBeInTheDocument();
    expect(screen.getByText("KM")).toBeInTheDocument();
    expect(screen.getByText("Client")).toBeInTheDocument();
    expect(screen.queryByText("Ana Santos")).not.toBeInTheDocument();
  });

  it("a client without its company row falls back to the account's own name", () => {
    renderHeader({ userId: "c1", role: "client", email: "ana@kabayan.test", fullName: "Ana Santos", company: null });
    expect(screen.getByText("Ana Santos")).toBeInTheDocument();
    expect(screen.getByText("Client")).toBeInTheDocument();
  });

  it("staff keep their own name (unchanged)", () => {
    renderHeader({ userId: "u1", role: "hr", email: "hr@vera.test", fullName: "Rosa Dela Cruz", company: null });
    expect(screen.getByText("Rosa Dela Cruz")).toBeInTheDocument();
    expect(screen.getByText("HR")).toBeInTheDocument();
  });
});
