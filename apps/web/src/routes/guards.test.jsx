// Route guards: sign-in, role, and profile redirects (FR-AUTH-01, FR-AUTH-08; logic behind TC-04).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { session: null, loading: false, signOut: vi.fn() };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn() },
}));

const { api, ApiError } = await import("@/lib/apiClient");
const { routes } = await import("@/app/routes");

function renderAt(path, earlier = []) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [...earlier, path], initialIndex: earlier.length });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const signedInAs = (me) => {
  auth.session = { user: { id: "u1" }, access_token: "t" };
  const account = { userId: "u1", email: "user@vera.test", fullName: null, accountStatus: "active", ...me };
  // /me drives the guards; pages behind them (dashboard status panel, …) get empty lists.
  api.get.mockImplementation(async (path) => (path === "/me" ? account : []));
  api.list.mockResolvedValue({ data: [], meta: { unreadCount: 0 } });
};

describe("route guards", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.session = null;
  });

  it("sends a signed-out visitor to /login", async () => {
    const router = renderAt("/admin/companies");
    const heading = await screen.findByRole("heading", { name: "Welcome to VERA" });
    expect(heading).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    // decision 36: the new name under the heading; the old one is gone
    expect(heading.nextElementSibling).toHaveTextContent(/^Virtual Employment and Recruitment Assistant$/);
    expect(screen.queryByText(/Verified Evaluation/i)).not.toBeInTheDocument();
  });

  it("sends HR from / to the admin dashboard", async () => {
    signedInAs({ role: "hr", hasProfile: false });
    const router = renderAt("/");
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin"));
  });

  it("sends an applicant away from admin pages", async () => {
    signedInAs({ role: "applicant", hasProfile: true });
    const router = renderAt("/admin");
    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
  });

  it("sends HR away from applicant pages", async () => {
    signedInAs({ role: "hr", hasProfile: false });
    const router = renderAt("/applicant/jobs");
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin"));
  });

  it("sends an applicant without a profile to setup", async () => {
    signedInAs({ role: "applicant", hasProfile: false });
    const router = renderAt("/applicant/jobs");
    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant/setup"));
  });

  it("sends an applicant with a profile away from setup", async () => {
    signedInAs({ role: "applicant", hasProfile: true });
    const router = renderAt("/applicant/setup");
    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
  });

  it("sends a signed-in user away from /login", async () => {
    signedInAs({ role: "admin", hasProfile: false });
    const router = renderAt("/login");
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin"));
  });

  it("signs out a deactivated account (403)", async () => {
    auth.session = { user: { id: "u1" }, access_token: "t" };
    api.get.mockRejectedValue(new ApiError(403, "FORBIDDEN", "Your account is deactivated. Contact the agency."));
    renderAt("/admin");
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled());
  });

  // Decision 59: a client account (TC-195 onward).
  it("sends a client from / to /client, and the page renders (no redirect loop)", async () => {
    signedInAs({ role: "client", hasProfile: false, company: { companyId: "co-1", companyName: "Kabayan Mart" } });
    const router = renderAt("/");
    expect(await screen.findByRole("heading", { name: "Approve job vacancies", level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/client");
  });

  for (const path of ["/admin", "/admin/users", "/admin/vacancies/v1", "/admin/board?vacancyId=v1", "/applicant", "/applicant/jobs", "/applicant/setup"]) {
    it(`sends a client away from ${path} to /client`, async () => {
      signedInAs({ role: "client", hasProfile: false, company: { companyId: "co-1", companyName: "Kabayan Mart" } });
      const router = renderAt(path);
      await waitFor(() => expect(router.state.location.pathname).toBe("/client"));
      expect(await screen.findByRole("heading", { name: "Approve job vacancies" })).toBeInTheDocument();
      // no staff or applicant data was asked for
      const paths = [...api.get.mock.calls, ...api.list.mock.calls].map(([p]) => p);
      expect(paths.filter((p) => p.startsWith("/admin") || p.startsWith("/applicant"))).toEqual([]);
    });
  }

  for (const [role, hasProfile, home] of [["hr", false, "/admin"], ["admin", false, "/admin"], ["applicant", true, "/applicant"]]) {
    for (const path of ["/client", "/client/notifications"]) {
      it(`sends ${role} away from ${path} to ${home}`, async () => {
        signedInAs({ role, hasProfile });
        const router = renderAt(path);
        await waitFor(() => expect(router.state.location.pathname).toBe(home));
        expect(api.list.mock.calls.map(([p]) => p).filter((p) => p.startsWith("/client"))).toEqual([]);
      });
    }
  }

  describe("decision 71 / item 81: /admin/board redirects to the vacancy's endorsement page (item 85: the board) or the list", () => {
    const VACANCY = { vacancyId: "v1", jobTitle: "Cashier", companyId: "c1", companyName: "Kabayan Mart", status: "endorsing", slotsNeeded: 2, hiredCount: 0 };
    const BOARD = { vacancy: VACANCY, vacancies: [], clients: [], cities: [], applicantCount: 0, columns: [] };
    const ENDORSEMENT_VIEW = { vacancy: { ...VACANCY, endorsementCount: 4, passedCount: 0 }, endorsements: [] };
    const staff = (role) => {
      signedInAs({ role, hasProfile: false });
      const account = { userId: "u1", email: "user@vera.test", fullName: null, accountStatus: "active", role, hasProfile: false };
      api.get.mockImplementation(async (path) => {
        if (path === "/me") return account;
        if (path.startsWith("/admin/board")) return BOARD;
        if (path === "/admin/endorsements/v1") return ENDORSEMENT_VIEW;
        return [];
      });
    };
    const boardGets = () => api.get.mock.calls.map(([p]) => p).filter((p) => p.startsWith("/admin/board"));

    it("HR: ?vacancyId=v1 → /admin/endorsements/v1, the board (item 85: no ?view; the other params dropped); the board asks for that vacancy only", async () => {
      staff("hr");
      const router = renderAt("/admin/board?vacancyId=v1&companyId=c1&cityCode=0301402000");
      await waitFor(() => expect(router.state.location.pathname).toBe("/admin/endorsements/v1"));
      expect(router.state.location.search).toBe("");
      expect(router.state.historyAction).toBe("REPLACE");
      expect(await screen.findByRole("heading", { name: "Cashier", level: 1 })).toBeInTheDocument();
      expect(await screen.findByRole("region", { name: "Endorsed / Final interview, 0" })).toBeInTheDocument();
      expect(boardGets()).toEqual(["/admin/board?vacancyId=v1"]);
    });

    it("admin: the bare address → the Endorsement Management list (no board request); an old view param is dropped", async () => {
      staff("admin");
      const router = renderAt("/admin/board");
      await waitFor(() => expect(router.state.location.pathname).toBe("/admin/endorsements"));
      expect(router.state.location.search).toBe("");
      expect(router.state.historyAction).toBe("REPLACE");
      expect(await screen.findByRole("heading", { name: "Endorsement Management", level: 1 })).toBeInTheDocument();
      expect(boardGets()).toEqual([]);
      staff("admin");
      const again = renderAt("/admin/board?view=outcomes&vacancyId=v1");
      await waitFor(() => expect(again.state.location.pathname).toBe("/admin/endorsements/v1"));
      expect(again.state.location.search).toBe("");
    });

    it("Back after the redirect goes to the page before the old address (replace)", async () => {
      staff("hr");
      const router = renderAt("/admin/board?vacancyId=v1", ["/admin"]);
      await waitFor(() => expect(router.state.location.pathname).toBe("/admin/endorsements/v1")); // item 81: the vacancy's page
      await router.navigate(-1);
      await waitFor(() => expect(router.state.location.pathname).toBe("/admin"));
      expect(router.state.location.search).toBe("");
    });

    it("an applicant is sent home by the role guard and nothing is asked of /admin", async () => {
      signedInAs({ role: "applicant", hasProfile: true });
      const router = renderAt("/admin/board?vacancyId=v1");
      await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
      expect([...api.get.mock.calls, ...api.list.mock.calls].map(([p]) => p).filter((p) => p.startsWith("/admin"))).toEqual([]);
    });
  });

  it("shows the staff navigation inside the admin shell", async () => {
    signedInAs({ role: "hr", hasProfile: false, fullName: "Hannah Reyes" });
    renderAt("/admin/companies");
    expect(await screen.findByRole("heading", { name: "Company Management" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Resume Screening/ }).length).toBeGreaterThan(0);
    expect(screen.getByText("Hannah Reyes")).toBeInTheDocument();
  });
});
