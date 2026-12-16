// Item 82, rule 4 on the web: the company logo never reaches an applicant. A static proof over apps/web/src (like the
// API's companyLogo-rule4.test.js): every file the applicant area can load (its pages, its layout, the shared shell and
// header, the sign-in pages, followed import by import) is scanned for company-logo code. The bare word "logo" is not
// used: it already appears in "Logout" (Header, Sidebar, LogoutDialog) and in the VERA brand image (Sidebar, Login,
// SignUp), which are not company data.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const SRC = path.join(import.meta.dirname, "..");
const rel = (file) => path.relative(SRC, file).split(path.sep).join("/");
const read = (file) => readFileSync(file, "utf8");
const sourcesIn = (dir) =>
  readdirSync(path.join(SRC, dir))
    .filter((name) => /\.jsx?$/.test(name) && !name.includes(".test."))
    .map((name) => `${dir}/${name}`);

// What an applicant (or someone not signed in yet) can open: every element of the route map's signed-out branch and
// applicant branch (app/routes.jsx) — the providers around every page, the guards, the layouts and the pages — plus
// the catch-all NotFound. app/App.jsx, main.jsx and app/routes.jsx are not entries: they import the whole route map
// (staff pages too) and render only the element the guards allow, so each rendered element is listed here instead.
const ENTRIES = [
  "app/providers.jsx", // QueryClientProvider, AuthProvider, Toaster: around every page
  "routes/RedirectIfSignedIn.jsx", // /login, /signup
  "routes/RequireAuth.jsx",
  "routes/RootRedirect.jsx", // "/"
  "routes/RequireRole.jsx",
  "routes/RequireProfile.jsx", // RequireNoProfile (/applicant/setup) and RequireProfile
  "layouts/ApplicantLayout.jsx",
  "layouts/AuthLayout.jsx",
  "pages/Notifications.jsx", // /applicant/notifications
  "pages/NotFound.jsx", // "*"
  ...sourcesIn("pages/applicant"), // Setup, Dashboard, Jobs, JobDetailPage, Documents
  ...sourcesIn("pages/auth"), // Login, SignUp, AuthCallback
];

// Company-logo code: the hooks and card, the avatar, the shared rules, the API paths, the companies feature folder.
const COMPANY_LOGO_CODE =
  /CompanyLogo|companyLogos|useClientCompanyLogo|CompanyAvatar|companies\/logos?\b|company\/logo|LOGO_ERRORS|COMPANY_LOGO|features\/companies/;

/** The source file an import specifier points to ("@/x" = src/x, or relative), or null for a package. */
function resolveImport(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.join(path.dirname(from), spec);
  else return null;
  const candidates = [base, `${base}.js`, `${base}.jsx`, path.join(base, "index.js"), path.join(base, "index.jsx")];
  return candidates.find((file) => existsSync(file) && statSync(file).isFile() && /\.jsx?$/.test(file)) ?? null;
}

/** Every source file reachable from the entries through static imports, re-exports and dynamic import(). */
function reachable(entries) {
  const seen = new Set();
  const stack = entries.map((file) => path.join(SRC, file));
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = read(file);
    for (const match of text.matchAll(/(?:import|export)[^"'`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
      const next = resolveImport(file, match[1] ?? match[2]);
      if (next) stack.push(next);
    }
  }
  return [...seen].map(rel).sort();
}

const applicantArea = reachable(ENTRIES);

/** Every non-test source file under src. */
function allSources(dir = SRC) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return allSources(full);
    return /\.jsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [full] : [];
  });
}

describe("rule 4 (item 82): the applicant area never loads company-logo code", () => {
  it("the scan follows imports through the whole applicant area (pages, shell, header, features)", () => {
    for (const entry of ENTRIES) expect(existsSync(path.join(SRC, entry))).toBe(true);
    expect(ENTRIES).toContain("pages/applicant/Jobs.jsx");
    expect(ENTRIES).toContain("pages/applicant/JobDetailPage.jsx");
    expect(applicantArea.length).toBeGreaterThan(80);
    for (const shared of ["layouts/AppShell.jsx", "layouts/Header.jsx", "layouts/Sidebar.jsx", "lib/apiClient.js"]) {
      expect(applicantArea).toContain(shared);
    }
  });

  it("no file of the companies feature is reachable (no avatar, no logo hooks, no logo card)", () => {
    expect(applicantArea.filter((file) => file.startsWith("features/companies/"))).toEqual([]);
  });

  it("no reachable file contains company-logo code", () => {
    const hits = applicantArea.filter((file) => COMPANY_LOGO_CODE.test(read(path.join(SRC, file))));
    expect(hits).toEqual([]);
  });

  it("the applicant layout gives the shared header no picture (only the client layout passes avatarUrl)", () => {
    const passing = allSources()
      .filter((file) => /avatarUrl=\{/.test(read(file)))
      .map(rel)
      .sort();
    expect(passing).toEqual(["layouts/AppShell.jsx", "layouts/ClientLayout.jsx"]); // AppShell only hands it to Header
    expect(read(path.join(SRC, "layouts/ApplicantLayout.jsx"))).not.toMatch(/avatarUrl/);
  });

  it("only staff and client code imports the logo hooks", () => {
    const importers = allSources()
      .filter((file) => /from\s+["'](?:@\/features\/companies\/logo|\.\/logo)["']/.test(read(file)))
      .map(rel)
      .sort();
    expect(importers).toEqual([
      "features/companies/CompanyAvatar.jsx",
      "features/companies/CompanyLogoCard.jsx",
      "layouts/ClientLayout.jsx",
    ]);
  });

  it("every CompanyAvatar is on a staff screen and passes companyId", () => {
    const uses = allSources()
      .flatMap((file) =>
        [...read(file).matchAll(/<CompanyAvatar\b[^>]*>/g)].map(([tag]) => ({ file: rel(file), companyId: /\bcompanyId=\{/.test(tag) })),
      )
      .sort((a, b) => (a.file < b.file ? -1 : 1));
    expect(uses).toEqual(
      [
        "features/companies/CompanyDetailSheet.jsx",
        "features/companies/CompanyLogoCard.jsx",
        "features/vacancies/VacancyCard.jsx",
        "pages/admin/Companies.jsx",
        "pages/admin/EndorsementVacancy.jsx",
        "pages/admin/Endorsements.jsx",
        "pages/admin/Screening.jsx",
        "pages/admin/VacancyDetail.jsx",
      ].map((file) => ({ file, companyId: true })),
    );
    for (const { file } of uses) expect(applicantArea).not.toContain(file);
  });
});
