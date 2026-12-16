// Item 82, rule 4: the company logo never reaches an applicant. A static proof over apps/api/src (no SQL in the API
// selects `*` or `c.*` from company, so the column can only leak through code that names it):
// - company.logo_path is named by ONE file (the company-logos repository), the logos bucket by ONE file (its service);
// - only routes.js imports the company-logos module, and mounts it only in the admin and client areas;
// - no applicant-facing module, the notifier, the email worker, the mailer or the calendar invite mentions a logo.
// The response side is pinned too: publicVacancies / applications / auth tests (no "logo" in applicant bodies) and
// client-access.test.js (no logo route under /api/applicant/; every role on every logo route).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const SRC = path.join(import.meta.dirname, "../src");

/** Every .js file under apps/api/src: { file: "modules/x/y.js", text }. */
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith(".js") ? [{ file: path.relative(SRC, full).split(path.sep).join("/"), text: readFileSync(full, "utf8") }] : [];
  });
}

const all = sources(SRC);
const naming = (pattern) => all.filter(({ text }) => pattern.test(text)).map(({ file }) => file).sort();
const MODULE = "modules/company-logos/";

describe("rule 4: who may name the company logo (item 82)", () => {
  it("the scan sees the whole API (modules, domain, jobs, lib, middleware)", () => {
    expect(all.length).toBeGreaterThan(150);
    for (const dir of ["modules/", "domain/", "jobs/", "lib/", "middleware/"]) {
      expect(all.some(({ file }) => file.startsWith(dir))).toBe(true);
    }
  });

  it("company.logo_path is read and written only by the company-logos repository", () => {
    expect(naming(/logo_path/i)).toEqual([`${MODULE}company-logos.repository.js`]);
  });

  it("the logos bucket is named only by the company-logos service", () => {
    expect(naming(/["'`]logos["'`]/)).toEqual([`${MODULE}company-logos.service.js`]);
  });

  it("only routes.js imports the company-logos module from outside it", () => {
    const importers = all
      .filter(({ file, text }) => !file.startsWith(MODULE) && /from\s+["'][^"']*company-logos[^"']*["']/.test(text))
      .map(({ file }) => file);
    expect(importers).toEqual(["routes.js"]);
  });

  it("routes.js mounts the logo routers only in the admin and client areas, never in the applicant area", () => {
    const routes = all.find(({ file }) => file === "routes.js").text;
    const mounts = routes.split("\n").filter((line) => /LogoRouter\)/.test(line)).map((line) => line.trim());
    expect(mounts).toEqual([
      'clientArea.use("/company/logo", clientLogoRouter); // item 82: GET the signed link of the client\'s OWN company logo',
      'admin.use("/companies", staffLogoRouter); // item 82: GET /logos, PUT / DELETE /:id/logo (before /:id below)',
    ]);
    const applicantArea = routes.slice(routes.indexOf("const applicant = Router();"), routes.indexOf('routes.use("/applicant", applicant);'));
    expect(applicantArea.length).toBeGreaterThan(100);
    expect(applicantArea).not.toMatch(/logo/i);
  });

  it("uploadLogo is used only by the company-logos routes", () => {
    expect(naming(/uploadLogo/)).toEqual(["middleware/upload.js", `${MODULE}company-logos.routes.js`]);
  });

  it.each([
    "modules/public-vacancies/",
    "modules/applications/",
    "modules/applicant-profile/",
    "modules/photos/",
    "modules/employment/",
    "modules/extracted/",
    "modules/documents/",
    "modules/resumes/",
    "modules/interviews/",
    "modules/rematch/",
    "modules/invitations/",
    "modules/consents/",
    "modules/notifications/",
    "modules/me/",
    "domain/notify.js",
    "jobs/emailWorker.js",
    "lib/mailer.js",
    "lib/ics.js",
  ])("applicant-facing %s never mentions a logo", (prefix) => {
    const files = all.filter(({ file }) => file.startsWith(prefix));
    expect(files.length).toBeGreaterThan(0);
    for (const { file, text } of files) expect({ file, logo: /logo/i.test(text) }).toEqual({ file, logo: false });
  });
});
