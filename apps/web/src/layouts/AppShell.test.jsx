// Decision 60: the shell has no 1440px content cap; main and the footer use the full width beside the sidebar
// (UI_REDESIGN §6). Page padding stays 16px / 24px.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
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
const { AdminLayout } = await import("./AdminLayout");
const { ApplicantLayout } = await import("./ApplicantLayout");
const { ClientLayout } = await import("./ClientLayout");
const { ADMIN_NAV, APPLICANT_BOTTOM_NAV, APPLICANT_NAV, STAFF_BOTTOM_NAV } = await import("./navigation");

function renderShell(props = { items: [] }, path = "/") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/", element: <AppShell {...props} />, children: [{ index: true, element: <p>Page content</p> }] },
      { path: "/applicant", element: <AppShell {...props} />, children: [{ index: true, element: <p>Page content</p> }] },
      { path: "/admin/endorsements", element: <AppShell {...props} />, children: [{ index: true, element: <p>Page content</p> }] },
      // item 81: a vacancy's endorsement page (its Board view is ?view=board)
      { path: "/admin/endorsements/:vacancyId", element: <AppShell {...props} />, children: [{ index: true, element: <p>Page content</p> }] },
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
    expect(within(bar).getAllByRole("link").map((a) => a.textContent)).toEqual(["Profile", "Jobs", "Documents"]); // item 76
    const column = screen.getByRole("main").parentElement;
    expect(column).toHaveClass("pb-[calc(4rem+env(safe-area-inset-bottom))]", "md:pb-0");
    expect(within(column).getByRole("contentinfo")).toBeInTheDocument(); // the footer sits inside the padded column
  });

  it("decision 71: staff shell on the board view: no Application Board item; Endorsement Management and the Endorsements tab are current", () => {
    renderShell({ items: ADMIN_NAV, bottomItems: STAFF_BOTTOM_NAV }, "/admin/endorsements/v1?view=board"); // item 81: the vacancy's Board view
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

  it.each(["/applicant", "/applicant#my-applications"])(
    "item 76: on %s the applicant sidebar has no My Applications; only My Profile (and the Profile tab) is current",
    (path) => {
      renderShell({ items: APPLICANT_NAV, bottomItems: APPLICANT_BOTTOM_NAV }, path);
      const currentIn = (nav) =>
        within(nav).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent);
      const main = screen.getAllByRole("navigation", { name: "Main" })[0];
      expect(within(main).getAllByRole("link").map((a) => a.textContent)).toEqual(["My Profile", "Job Vacancies", "My Documents"]);
      expect(currentIn(main)).toEqual(["My Profile"]);
      expect(currentIn(screen.getByRole("navigation", { name: "Quick navigation" }))).toEqual(["Profile"]);
      expect(screen.queryByRole("link", { name: /Applications/ })).not.toBeInTheDocument();
      for (const link of screen.getAllByRole("link")) expect(link.getAttribute("href")).not.toContain("#");
    },
  );

  it("item 76: on /admin/endorsements (item 81: was ?view=outcomes) the sidebar's Endorsement Management is current", () => {
    renderShell({ items: ADMIN_NAV, bottomItems: STAFF_BOTTOM_NAV }, "/admin/endorsements");
    const main = screen.getAllByRole("navigation", { name: "Main" })[0];
    expect(within(main).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual([
      "Endorsement Management",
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

describe("item 75: System settings is a gear beside Log out (HR and admin)", () => {
  const ROLE_LAYOUTS = { hr: AdminLayout, admin: AdminLayout, applicant: ApplicantLayout, client: ClientLayout };

  // The real role layout (as routes.jsx mounts it) around a page, with /me answering for `role`.
  function renderLayout(role, path) {
    api.get.mockResolvedValue({ userId: "u1", email: "someone@vera.test", role, fullName: "Some One", company: null });
    const Layout = ROLE_LAYOUTS[role];
    const page = <p>Page content</p>;
    const router = createMemoryRouter(
      [
        {
          element: <Layout />,
          children: ["/admin", "/admin/settings", "/admin/reports", "/applicant", "/client"].map((p) => ({ path: p, element: page })),
        },
      ],
      { initialEntries: [path] },
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    return router;
  }

  const desktopNav = () => screen.getAllByRole("navigation", { name: "Main" })[0];
  const listOf = (nav) => nav.querySelector('[data-slot="sidebar-nav-list"]');
  const footerOf = (nav) => nav.querySelector('[data-slot="sidebar-footer"]');

  it.each([
    ["hr", "HR"],
    ["admin", "Admin"],
  ])("%s: the gear (label and tooltip 'System settings', /admin/settings) sits beside Log out; the list has 10 items and no Settings", async (role, roleLabel) => {
    renderLayout(role, "/admin");
    expect(await screen.findByText(roleLabel)).toBeInTheDocument(); // /me answered for this role
    const nav = desktopNav();
    const gear = within(nav).getByRole("link", { name: "System settings" });
    expect(gear).toHaveAttribute("href", "/admin/settings");
    expect(gear).toHaveAttribute("title", "System settings");
    expect(gear).not.toHaveAttribute("aria-current");
    expect(gear).not.toHaveClass("bg-primary");
    expect(footerOf(nav)).toContainElement(gear);
    expect(footerOf(nav)).toContainElement(within(nav).getByRole("button", { name: "Log out" }));
    expect(listOf(nav)).not.toContainElement(gear);
    const listLinks = within(listOf(nav)).getAllByRole("link");
    expect(listLinks).toHaveLength(10);
    expect(listLinks.some((a) => a.getAttribute("href").startsWith("/admin/settings") || a.textContent === "System Settings")).toBe(false);
    expect(within(nav).getAllByRole("link", { name: /settings/i })).toEqual([gear]); // one Settings entry in the sidebar
  });

  it.each([
    ["applicant", "/applicant", "Applicant"],
    ["client", "/client", "Client"],
  ])("%s: no gear and no link to System Settings anywhere", async (role, path, roleLabel) => {
    renderLayout(role, path);
    expect(await screen.findByText(roleLabel)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "System settings" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link").some((a) => a.getAttribute("href")?.startsWith("/admin/settings"))).toBe(false);
    expect(footerOf(desktopNav())).toContainElement(within(desktopNav()).getByRole("button", { name: "Log out" }));
  });

  it.each(["/admin/settings", "/admin/settings?tab=reapply", "/admin/settings?tab=email-log&applicationId=a1"])(
    "on %s the gear is the current place (active pill), no list item is, and the header says System Settings",
    async (path) => {
      renderLayout("hr", path);
      await screen.findByText("HR");
      const nav = desktopNav();
      const gear = within(nav).getByRole("link", { name: "System settings" });
      expect(gear).toHaveAttribute("aria-current", "page");
      expect(gear).toHaveClass("bg-primary", "text-white", "shadow-glow");
      expect(within(listOf(nav)).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page")).toEqual([]);
      expect(within(screen.getByRole("banner")).getByText("System Settings")).toBeInTheDocument();
    },
  );

  it("another page (Recruitment Reports) is current: the gear is not", async () => {
    renderLayout("admin", "/admin/reports");
    await screen.findByText("Admin");
    const nav = desktopNav();
    expect(within(nav).getByRole("link", { name: "System settings" })).not.toHaveAttribute("aria-current");
    expect(within(listOf(nav)).getByRole("link", { name: "Recruitment Reports" })).toHaveAttribute("aria-current", "page");
  });

  it("phone menu drawer: the same gear beside Log out; pressing it opens System Settings and closes the drawer", async () => {
    const user = userEvent.setup();
    const router = renderLayout("hr", "/admin");
    await screen.findByText("HR");
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const drawer = await screen.findByRole("dialog", { name: "Navigation" });
    const drawerNav = within(drawer).getByRole("navigation", { name: "Main" });
    const gear = within(drawerNav).getByRole("link", { name: "System settings" });
    expect(gear).toHaveAttribute("title", "System settings");
    expect(footerOf(drawerNav)).toContainElement(gear);
    expect(within(listOf(drawerNav)).getAllByRole("link")).toHaveLength(10);
    await user.click(gear);
    expect(router.state.location.pathname).toBe("/admin/settings");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Navigation" })).not.toBeInTheDocument());
    expect(within(desktopNav()).getByRole("link", { name: "System settings" })).toHaveAttribute("aria-current", "page");
  });
});
