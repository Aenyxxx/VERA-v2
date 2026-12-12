// Decision 60: the shell has no 1440px content cap; main and the footer use the full width beside the sidebar
// (UI_REDESIGN §6). Page padding stays 16px / 24px.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn() },
}));
const auth = { session: { user: { id: "u1" } }, loading: false, signOut: vi.fn() };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));

const { api } = await import("@/lib/apiClient");
const { AppShell } = await import("./AppShell");
const { ADMIN_NAV, APPLICANT_BOTTOM_NAV, APPLICANT_NAV, STAFF_BOTTOM_NAV } = await import("./navigation");

function renderShell(props = { items: [] }, path = "/") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/", element: <AppShell {...props} />, children: [{ index: true, element: <p>Page content</p> }] },
      { path: "/applicant", element: <AppShell {...props} />, children: [{ index: true, element: <p>Page content</p> }] },
      { path: "/admin/endorsements", element: <AppShell {...props} />, children: [{ index: true, element: <p>Page content</p> }] },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ userId: "u1", email: "ana@vera.test", role: "hr", fullName: "Ana Cruz" });
  api.list.mockResolvedValue({ data: [], meta: { unreadCount: 0 } });
});

describe("decision 60: full-width shell", () => {
  it("main holds the page at full width with the usual padding and no 1440px cap", async () => {
    renderShell();
    const main = screen.getByRole("main");
    expect(within(main).getByText("Page content")).toBeInTheDocument();
    expect(main).toHaveClass("w-full", "flex-1", "p-4", "md:p-6");
    expect(main).not.toHaveClass("max-w-content");
    expect(main).not.toHaveClass("mx-auto");
    expect(main.className).not.toMatch(/max-w-/);
  });

  it("the footer spans the same full width and keeps both texts", async () => {
    renderShell();
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByText("Virtual Employment and Recruitment Assistant")).toBeInTheDocument();
    expect(within(footer).getByText("© 2026 Confiable Manpower Solutions Inc.")).toBeInTheDocument();
    expect(footer).toHaveClass("w-full", "px-4", "md:px-6");
    expect(footer).not.toHaveClass("max-w-content");
    expect(footer).not.toHaveClass("mx-auto");
    expect(footer.className).not.toMatch(/max-w-/);
  });
});

describe("decision 61: phone bottom bar in the shell", () => {
  it("renders the role's bottom bar and pads the content column so nothing hides behind it (below md only)", () => {
    renderShell({ items: APPLICANT_NAV, bottomItems: APPLICANT_BOTTOM_NAV }, "/applicant");
    const bar = screen.getByRole("navigation", { name: "Quick navigation" });
    expect(within(bar).getAllByRole("link").map((a) => a.textContent)).toEqual(["Profile", "Jobs", "Applications", "Documents"]);
    const column = screen.getByRole("main").parentElement;
    expect(column).toHaveClass("pb-[calc(4rem+env(safe-area-inset-bottom))]", "md:pb-0");
    expect(within(column).getByRole("contentinfo")).toBeInTheDocument(); // the footer sits inside the padded column
  });

  it("decision 71: staff shell on the board view: no Application Board item; Endorsement Management and the Endorsements tab are current", () => {
    renderShell({ items: ADMIN_NAV, bottomItems: STAFF_BOTTOM_NAV }, "/admin/endorsements?view=board");
    const bar = screen.getByRole("navigation", { name: "Quick navigation" });
    expect(within(bar).getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "Screening", "Endorsements", "Reports"]);
    expect(within(bar).getByRole("link", { name: "Endorsements" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("link", { name: /Application Board/ })).not.toBeInTheDocument();
    const sidebarItem = screen.getAllByRole("link", { name: /Endorsement Management/ });
    expect(sidebarItem.length).toBeGreaterThan(0);
    for (const link of sidebarItem) expect(link).toHaveAttribute("aria-current", "page");
  });

  it("without bottom items: no bar and no extra bottom padding", () => {
    renderShell();
    expect(screen.queryByRole("navigation", { name: "Quick navigation" })).not.toBeInTheDocument();
    expect(screen.getByRole("main").parentElement.className).not.toMatch(/pb-\[calc/);
  });

  it("A12: the applicant sidebar lists My Applications; only one item is current", () => {
    renderShell({ items: APPLICANT_NAV, bottomItems: APPLICANT_BOTTOM_NAV }, "/applicant");
    const main = screen.getAllByRole("navigation", { name: "Main" })[0];
    expect(within(main).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "My Profile",
      "Job Vacancies",
      "My Applications",
      "My Documents",
    ]);
    expect(within(main).getByRole("link", { name: "My Applications" })).toHaveAttribute("href", "/applicant#my-applications");
    expect(within(main).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual([
      "My Profile",
    ]);
  });
});

describe("decision 62: the sidebar nav list scrolls without a native scrollbar", () => {
  function expectHiddenScrollbar(nav) {
    const list = nav.querySelector('[data-slot="sidebar-nav-list"]');
    expect(list.tagName).toBe("UL");
    expect(list).toHaveClass("overflow-y-auto", "scrollbar-none", "flex-1");
    expect(within(list).getAllByRole("link").map((a) => a.textContent)).toEqual(APPLICANT_NAV.map((i) => i.label));
    // Log out sits outside the scrolling list, so it is always in view
    const logOut = within(nav).getByRole("button", { name: "Log out" });
    expect(list).not.toContainElement(logOut);
    expect(nav).not.toHaveClass("scrollbar-none");
  }

  it("desktop sidebar: the list scrolls, the scrollbar is hidden, Log out stays outside it", () => {
    renderShell({ items: APPLICANT_NAV }, "/applicant");
    expectHiddenScrollbar(screen.getAllByRole("navigation", { name: "Main" })[0]);
  });

  it("phone menu drawer: the same list and Log out", async () => {
    const user = userEvent.setup();
    renderShell({ items: APPLICANT_NAV }, "/applicant");
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const drawer = await screen.findByRole("dialog", { name: "Navigation" });
    expectHiddenScrollbar(within(drawer).getByRole("navigation", { name: "Main" }));
  });

  it("only the nav list uses the scrollbar-none utility (the page and main keep their scrollbars)", () => {
    renderShell({ items: APPLICANT_NAV }, "/applicant");
    expect([...document.querySelectorAll(".scrollbar-none")].map((el) => el.dataset.slot)).toEqual(["sidebar-nav-list"]);
  });
});
