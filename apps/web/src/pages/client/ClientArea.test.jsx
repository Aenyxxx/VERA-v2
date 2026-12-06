// Decision 59 (TC-195 onward): a client account through the real route map — the client shell (one sidebar item, no
// bottom bar, company name in the header), the shared Notifications page at /client/notifications (only
// /api/notifications, never /admin/* or /applicant/*), and a client_vacancy_sent notice opening its vacancy on the
// right tab.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { session: { user: { id: "c1" }, access_token: "t" }, loading: false, signOut: vi.fn() };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn() },
}));

const { api } = await import("@/lib/apiClient");
const { routes } = await import("@/app/routes");

const ME = {
  userId: "c1",
  email: "ana@kabayan.test",
  role: "client",
  fullName: "Ana Santos",
  accountStatus: "active",
  hasProfile: false,
  company: { companyId: "co-1", companyName: "Kabayan Mart" },
};
const notice = (notificationId, type, title, linkPath) => ({
  notificationId,
  type,
  title,
  message: "The agency sent you a job vacancy to check.",
  linkPath,
  requiresAction: false,
  isRead: false,
  createdAt: "2026-12-06T02:00:00.000Z",
});
const detail = (vacancyId, jobTitle, approvalStatus) => ({
  vacancyId,
  jobTitle,
  employmentType: "Full-time",
  deploymentLocation: "Baliuag, Bulacan",
  slotsNeeded: 3,
  jobDescription: "Handles payments.",
  keyResponsibilities: [],
  requiredSkills: [],
  experienceRequirement: null,
  minAge: null,
  maxAge: null,
  genderRequirement: "any",
  minEducationLevel: null,
  minHeightCm: null,
  approvalStatus,
  sentAt: "2026-12-06T02:00:00.000Z",
  decidedAt: approvalStatus === "pending" ? null : "2026-12-06T03:00:00.000Z",
  latestComment: null,
});
const DETAILS = { v1: detail("v1", "Cashier", "pending"), v3: detail("v3", "Bagger", "approved") };

function renderAt(path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const requested = () => [...api.get.mock.calls, ...api.list.mock.calls, ...api.post.mock.calls].map(([p]) => p);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (path) => (path === "/me" ? ME : DETAILS[path.split("/").at(-1)]));
  api.list.mockImplementation(async (path) => {
    if (path.startsWith("/notifications")) {
      return {
        data: [
          notice("n1", "client_vacancy_sent", "Vacancy to approve: Cashier", "/client?vacancyId=v1"),
          notice("n2", "client_vacancy_sent", "Vacancy to approve: Bagger", "/client?vacancyId=v3"),
        ],
        meta: { unreadCount: 2 },
      };
    }
    const tab = new URLSearchParams(path.split("?")[1]).get("tab");
    const rows = Object.values(DETAILS).filter((d) => d.approvalStatus === tab);
    return { data: rows, meta: { counts: { pending: 1, approved: 1, changesRequested: 0 } } };
  });
});

describe("client shell", () => {
  it("one sidebar item (Job Vacancies), no bottom bar, the company name and Client in the header", async () => {
    renderAt("/client");
    expect(await screen.findByRole("heading", { name: "Approve job vacancies", level: 1 })).toBeInTheDocument();
    const sidebars = screen.getAllByRole("navigation", { name: "Main" });
    for (const nav of sidebars) {
      expect(within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Job Vacancies", "/client"]]);
    }
    expect(screen.queryByRole("navigation", { name: "Quick navigation" })).not.toBeInTheDocument();
    expect(screen.getByText("Kabayan Mart", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("Client")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Notifications, 2 unread" })).toHaveAttribute("href", "/client/notifications");
    expect(requested().filter((p) => p.startsWith("/admin") || p.startsWith("/applicant"))).toEqual([]);
  });
});

describe("Notifications as a client (shared page)", () => {
  it("renders at /client/notifications and calls only /me and /notifications", async () => {
    renderAt("/client/notifications");
    expect(await screen.findByRole("heading", { name: "Notifications", level: 1 })).toBeInTheDocument();
    expect(await screen.findByText("Vacancy to approve: Cashier")).toBeInTheDocument();
    expect(screen.getByText("Updates about your job vacancies.")).toBeInTheDocument();
    expect(new Set(requested())).toEqual(new Set(["/me", "/notifications?limit=50", "/notifications?limit=5"]));
  });

  it("a client_vacancy_sent notice opens /client?vacancyId=… on the Needs approval tab", async () => {
    const user = userEvent.setup();
    const router = renderAt("/client/notifications");
    await user.click(await screen.findByRole("link", { name: "Vacancy to approve: Cashier" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/client"));
    expect(router.state.location.search).toBe("?vacancyId=v1");
    await waitFor(() => expect(screen.getByRole("tab", { name: /Needs approval/ })).toHaveAttribute("aria-selected", "true"));
    expect(await within(screen.getByRole("article")).findByRole("heading", { name: "Cashier" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve vacancy" })).toBeInTheDocument();
  });

  it("a notice for a vacancy the client already approved opens the Approved tab", async () => {
    const user = userEvent.setup();
    const router = renderAt("/client/notifications");
    await user.click(await screen.findByRole("link", { name: "Vacancy to approve: Bagger" }));
    await waitFor(() => expect(router.state.location.search).toBe("?vacancyId=v3"));
    await waitFor(() => expect(screen.getByRole("tab", { name: /Approved/ })).toHaveAttribute("aria-selected", "true"));
    expect(await within(screen.getByRole("article")).findByRole("heading", { name: "Bagger" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve vacancy" })).not.toBeInTheDocument();
    expect(requested().filter((p) => p.startsWith("/admin") || p.startsWith("/applicant"))).toEqual([]);
  });
});
