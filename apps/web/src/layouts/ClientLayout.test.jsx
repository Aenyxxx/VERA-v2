// Item 82: the client shell's header avatar shows the client's OWN company logo (read-only), with the initials when
// there is none or the link fails. The applicant shell (same AppShell and Header) never asks for it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn() },
}));

const { api } = await import("@/lib/apiClient");
const { AuthContext } = await import("@/hooks/authContext");
const { ClientLayout } = await import("./ClientLayout");
const { ApplicantLayout } = await import("./ApplicantLayout");

const CLIENT = {
  userId: "c1",
  email: "ana@kabayan.test",
  role: "client",
  fullName: "Ana Santos",
  accountStatus: "active",
  hasProfile: false,
  company: { companyId: "co-1", companyName: "Kabayan Mart" },
};
const APPLICANT = { ...CLIENT, userId: "a1", email: "juan@vera.test", role: "applicant", fullName: "Juan Dela Cruz", company: null };
const LOGO = "https://storage.test/logos/co-1/a.png?token=t";
const LOGO_PATH = "/client/company/logo";

let logoUrl;
function renderShell(Layout, me, path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["me", me.userId], me); // loaded by the route guards in the app
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ session: { user: { id: me.userId } }, loading: false, signOut: vi.fn() }}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path={path} element={<p>Page</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

const disc = () => screen.getByRole("banner").querySelector('[data-slot="photo-disc"]');
const logoLookups = () => api.get.mock.calls.filter(([path]) => path === LOGO_PATH).length;

beforeEach(() => {
  vi.clearAllMocks();
  logoUrl = LOGO;
  api.list.mockResolvedValue({ data: [], meta: { unreadCount: 0 } });
  api.get.mockImplementation(async (path) => (path === LOGO_PATH ? { url: logoUrl } : null));
});

describe("ClientLayout: the client's own company logo in the header (item 82)", () => {
  it("shows the logo in the avatar, next to the company name", async () => {
    renderShell(ClientLayout, CLIENT, "/client");
    await waitFor(() => expect(disc().querySelector("img")).toHaveAttribute("src", LOGO));
    expect(disc()).not.toHaveTextContent("KM");
    expect(screen.getByText("Kabayan Mart")).toBeInTheDocument();
    expect(logoLookups()).toBe(1);
  });

  it("no logo: the company's initials", async () => {
    logoUrl = null;
    renderShell(ClientLayout, CLIENT, "/client");
    await waitFor(() => expect(logoLookups()).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(disc().querySelector("img")).toBeNull();
    expect(disc()).toHaveTextContent("KM");
  });

  it("a link that fails to load: the initials", async () => {
    renderShell(ClientLayout, CLIENT, "/client");
    const img = await waitFor(() => {
      const found = disc().querySelector("img");
      expect(found).not.toBeNull();
      return found;
    });
    fireEvent.error(img);
    expect(disc().querySelector("img")).toBeNull();
    expect(disc()).toHaveTextContent("KM");
  });

  it("rule 4: the applicant shell (same AppShell and Header) never asks for a company logo", async () => {
    renderShell(ApplicantLayout, APPLICANT, "/applicant");
    expect(await screen.findByText("Page")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(logoLookups()).toBe(0);
    expect(api.get.mock.calls.flat().join(" ")).not.toMatch(/logo/i);
    expect(disc().querySelector("img")).toBeNull();
  });
});
