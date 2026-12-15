// Decision 66: Review extracted details is removed; its old route sends the applicant to My Profile.
// Decision 71: the Application Board's old address redirects to the Board view of Endorsement Management (item 81: of
// the vacancy's endorsement page; guards.test.jsx follows the redirect).
// Decision 74: Applicant Management's addresses redirected to that board too; item 80: they now open User Management →
// Applicant accounts.
import { STAFF_ROLES } from "@vera/shared";
import { Navigate } from "react-router-dom";
import { describe, expect, it } from "vitest";

const { routes } = await import("@/app/routes");
const { BoardRedirect } = await import("@/routes/BoardRedirect");
const { RequireProfile } = await import("@/routes/RequireProfile");
const { RequireRole } = await import("@/routes/RequireRole");

/** Every route with this path, with the elements above it. */
function find(path) {
  const found = [];
  const walk = (list, ancestors) =>
    list.forEach((r) => {
      const chain = [...ancestors, r.element];
      if (r.path === path) found.push({ route: r, chain });
      if (r.children) walk(r.children, chain);
    });
  walk(routes, []);
  return found;
}

describe("decision 66: /applicant/review", () => {
  it("redirects to /applicant (replace), inside the applicant's profile guard; no page is rendered for it", () => {
    const found = find("/applicant/review");
    expect(found).toHaveLength(1);
    const { element } = found[0].route;
    expect(element.type).toBe(Navigate);
    expect(element.props).toEqual({ to: "/applicant", replace: true });
    expect(found[0].chain.some((el) => el?.type === RequireProfile)).toBe(true);
  });
});

describe("decision 74 / item 80: /admin/applicants", () => {
  it.each(["/admin/applicants", "/admin/applicants/:id"])(
    "%s redirects to User Management → Applicant accounts (replace), inside the staff role guard",
    (path) => {
      const found = find(path);
      expect(found).toHaveLength(1);
      const { element } = found[0].route;
      expect(element.type).toBe(Navigate);
      expect(element.props).toEqual({ to: "/admin/users?tab=applicants", replace: true });
      expect(found[0].chain.find((el) => el?.type === RequireRole).props.roles).toEqual(STAFF_ROLES);
    },
  );

  it("User Management (where the redirect lands) sits under the same staff guard (clients and applicants are sent away)", () => {
    const found = find("/admin/users");
    expect(found).toHaveLength(1);
    expect(found[0].chain.find((el) => el?.type === RequireRole).props.roles).toEqual(STAFF_ROLES);
  });
});

describe("decision 71: /admin/board", () => {
  it("is only the redirect (no board page of its own), inside the staff role guard", () => {
    const found = find("/admin/board");
    expect(found).toHaveLength(1);
    expect(found[0].route.element.type).toBe(BoardRedirect);
    const guard = found[0].chain.find((el) => el?.type === RequireRole);
    expect(guard.props.roles).toEqual(STAFF_ROLES);
  });

  it("Endorsement Management and the vacancy's endorsement page (item 81: the board's page now) sit under the same guard", () => {
    for (const path of ["/admin/endorsements", "/admin/endorsements/:vacancyId"]) {
      const found = find(path);
      expect(found).toHaveLength(1);
      expect(found[0].chain.find((el) => el?.type === RequireRole).props.roles).toEqual(STAFF_ROLES);
    }
  });
});
