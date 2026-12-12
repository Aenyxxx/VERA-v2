// Decision 66: Review extracted details is removed; its old route sends the applicant to My Profile.
import { Navigate } from "react-router-dom";
import { describe, expect, it } from "vitest";

const { routes } = await import("@/app/routes");
const { RequireProfile } = await import("@/routes/RequireProfile");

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
