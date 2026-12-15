// Decision 61 (mockup p15): the phone bottom tab bar, and the shared active-item rule (v2 answer A12: "My Applications"
// is a hash link to the existing card on My Profile, never active together with My Profile).
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { BottomNav } from "./BottomNav";
import {
  ADMIN_NAV,
  APPLICANT_BOTTOM_NAV,
  APPLICANT_NAV,
  CLIENT_NAV,
  isNavItemActive,
  navFor,
  pageContextFor,
  STAFF_BOTTOM_NAV,
  STAFF_SETTINGS,
} from "./navigation";

function renderAt(path, items, props = {}) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <BottomNav items={items} {...props} />
    </MemoryRouter>,
  );
  return screen.getByRole("navigation", { name: "Quick navigation" });
}

const linkInfo = (nav) => within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
const current = (nav) => within(nav).queryAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent);

describe("BottomNav (decision 61)", () => {
  it("applicant: Profile · Jobs · Applications · Documents, Applications opens the My applications card", () => {
    const nav = renderAt("/applicant/jobs", APPLICANT_BOTTOM_NAV);
    expect(linkInfo(nav)).toEqual([
      ["Profile", "/applicant"],
      ["Jobs", "/applicant/jobs"],
      ["Applications", "/applicant#my-applications"],
      ["Documents", "/applicant/documents"],
    ]);
    expect(current(nav)).toEqual(["Jobs"]);
  });

  it("staff: Home · Screening · Endorsements · Reports (decision 71 replaces 58's Board tab); a sub-page keeps its tab active", () => {
    const nav = renderAt("/admin/screening/v1/a1", STAFF_BOTTOM_NAV);
    expect(linkInfo(nav)).toEqual([
      ["Home", "/admin"],
      ["Screening", "/admin/screening"],
      ["Endorsements", "/admin/endorsements"],
      ["Reports", "/admin/reports"],
    ]);
    expect(current(nav)).toEqual(["Screening"]);
  });

  it.each(["/admin/endorsements?view=board&vacancyId=v1", "/admin/endorsements?view=outcomes", "/admin/endorsements/v1"])(
    "decision 71: on %s only Endorsements is active",
    (path) => {
      expect(current(renderAt(path, STAFF_BOTTOM_NAV))).toEqual(["Endorsements"]);
    },
  );

  it("decision 71: no sidebar item or tab points at the old board address; the header context is Endorsement Management", () => {
    for (const role of ["hr", "admin"]) expect(navFor(ADMIN_NAV, role).some((i) => i.to.startsWith("/admin/board"))).toBe(false);
    expect(STAFF_BOTTOM_NAV.some((i) => i.to.startsWith("/admin/board"))).toBe(false);
    expect(pageContextFor("/admin/endorsements", ADMIN_NAV)).toBe("Endorsement Management");
    expect(pageContextFor("/admin/endorsements/v1", ADMIN_NAV)).toBe("Endorsement Management");
  });

  it("decision 74: no Applicant Management item; the staff sidebar has 10 items in order (item 75: System Settings is the gear)", () => {
    for (const role of ["hr", "admin"]) {
      const nav = navFor(ADMIN_NAV, role);
      expect(nav.some((i) => i.label === "Applicant Management" || i.to.startsWith("/admin/applicants"))).toBe(false);
      expect(nav.map((i) => i.label)).toEqual([
        "Dashboard",
        "Company List",
        "Job Vacancies",
        "Resume Screening",
        "Interview Assessment",
        "Endorsement Management",
        "Applicant Pool",
        "User Management",
        "Skills Bank",
        "Recruitment Reports",
      ]);
    }
    expect(STAFF_BOTTOM_NAV.some((i) => i.to.startsWith("/admin/applicants"))).toBe(false);
  });

  it("item 75: System Settings is in no list (sidebar or bottom bar); it is the separate gear item, still /admin/settings", () => {
    for (const role of ["hr", "admin"]) {
      const nav = navFor(ADMIN_NAV, role);
      expect(nav).toHaveLength(10);
      expect(nav.some((i) => i.to.startsWith("/admin/settings") || i.label === "System Settings")).toBe(false);
    }
    expect(STAFF_BOTTOM_NAV.some((i) => i.to.startsWith("/admin/settings"))).toBe(false);
    expect(STAFF_SETTINGS).toMatchObject({ label: "System Settings", to: "/admin/settings" });
    expect(STAFF_SETTINGS.end).toBeUndefined(); // active on every tab and sub-path
    expect(pageContextFor("/admin/settings", ADMIN_NAV)).toBe("");
    expect(pageContextFor("/admin/settings", [...ADMIN_NAV, STAFF_SETTINGS])).toBe("System Settings");
  });

  it("Home is exact: /admin/reports marks only Reports", () => {
    const nav = renderAt("/admin/reports", STAFF_BOTTOM_NAV);
    expect(current(nav)).toEqual(["Reports"]);
  });

  it("on /applicant only Profile is active", () => {
    expect(current(renderAt("/applicant", APPLICANT_BOTTOM_NAV))).toEqual(["Profile"]);
  });

  it("on /applicant#my-applications only Applications is active", () => {
    expect(current(renderAt("/applicant#my-applications", APPLICANT_BOTTOM_NAV))).toEqual(["Applications"]);
  });

  it("is fixed to the bottom, hidden from md, with 44px+ tabs and the safe-area inset", () => {
    const nav = renderAt("/admin", STAFF_BOTTOM_NAV);
    expect(nav).toHaveClass("fixed", "bottom-0", "md:hidden", "pb-[env(safe-area-inset-bottom)]");
    for (const link of within(nav).getAllByRole("link")) expect(link).toHaveClass("min-h-14");
    const active = within(nav).getByRole("link", { name: "Home" });
    expect(active).toHaveClass("text-primary", "font-semibold");
  });

  it("during Setup the tabs are shown but disabled (no links)", () => {
    const nav = renderAt("/applicant/setup", APPLICANT_BOTTOM_NAV, { disabled: true });
    expect(within(nav).queryAllByRole("link")).toHaveLength(0);
    const tabs = within(nav).getAllByText(/^(Profile|Jobs|Applications|Documents)$/);
    expect(tabs).toHaveLength(4);
    for (const tab of tabs) expect(tab).toHaveAttribute("aria-disabled", "true");
  });

  it("renders nothing without items", () => {
    render(
      <MemoryRouter>
        <BottomNav items={[]} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});

describe("decision 59: client and User Management navigation", () => {
  it("a client has one item, Job Vacancies (/client), active on /client only; the header context is Job Vacancies", () => {
    expect(CLIENT_NAV.map(({ label, to }) => [label, to])).toEqual([["Job Vacancies", "/client"]]);
    expect(isNavItemActive(CLIENT_NAV[0], { pathname: "/client", hash: "" }, CLIENT_NAV)).toBe(true);
    expect(isNavItemActive(CLIENT_NAV[0], { pathname: "/client/notifications", hash: "" }, CLIENT_NAV)).toBe(false);
    expect(pageContextFor("/client", CLIENT_NAV)).toBe("Job Vacancies");
    expect(pageContextFor("/client/notifications", CLIENT_NAV)).toBe("Notifications");
  });

  it("User Management is in the staff sidebar for HR and admin; no client destination is", () => {
    for (const role of ["hr", "admin"]) {
      const nav = navFor(ADMIN_NAV, role);
      expect(nav.map((i) => i.to)).toContain("/admin/users");
      expect(nav.some((i) => i.to.startsWith("/client"))).toBe(false);
    }
    expect(STAFF_BOTTOM_NAV.some((i) => i.to.startsWith("/client"))).toBe(false);
  });
});

describe("isNavItemActive (decision 61, A12)", () => {
  const [profile, jobs, applications, documents] = APPLICANT_NAV;

  it("the sidebar has My Applications between Job Vacancies and My Documents (mockups p2–p5)", () => {
    expect(APPLICANT_NAV.map((i) => i.label)).toEqual(["My Profile", "Job Vacancies", "My Applications", "My Documents"]);
    expect(applications.to).toBe("/applicant#my-applications");
  });

  it("a hash item is active only on its path and hash; its page item steps back", () => {
    const at = (pathname, hash = "") => APPLICANT_NAV.filter((i) => isNavItemActive(i, { pathname, hash }, APPLICANT_NAV));
    expect(at("/applicant")).toEqual([profile]);
    expect(at("/applicant", "#my-applications")).toEqual([applications]);
    expect(at("/applicant", "#other")).toEqual([profile]);
    expect(at("/applicant/jobs/v1")).toEqual([jobs]);
    expect(at("/applicant/documents")).toEqual([documents]);
    expect(at("/applicant/notifications")).toEqual([]);
  });
});
