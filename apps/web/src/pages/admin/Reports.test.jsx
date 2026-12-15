// Recruitment Reports (decision 57, p12; HR and admin): real data from GET /api/admin/reports, replacing the decision
// 34 / 40-4 sample preview. The builder writes the report into the URL and the page reads it back; the tiles, the
// "Endorsed and prospect pool by job role" chart and the table with its Total row come from the API; Export CSV
// downloads the same report. Cut line A24: no saved reports, no PDF download (and no Excel: the CSV replaces it).
// Decision 64: the Deployed report lists the deployed applicants (fake names here) with Export names (CSV); Print / Save
// as PDF opens /admin/reports/print with the same report; the All time preset.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn(), patch: vi.fn(), download: vi.fn() },
  saveFile: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const { api, ApiError, saveFile } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { ADMIN_NAV, navFor, STAFF_SETTINGS } = await import("@/layouts/navigation");
const { routes } = await import("@/app/routes");
const { default: Reports } = await import("./Reports");

const COMPANY = "66666666-6666-4666-8666-666666666666";
const ROLE = "55555555-5555-4555-8555-555555555555";
const PROVINCE = "0301400000";
const CITY = "0301405000";
const DEFAULT_QUERY = "type=endorsed&from=2026-12-01&to=2026-12-05&groupBy=jobRole&columns=endorsed%2CprospectPool%2Chired%2CavgFinal";

const REPORT = {
  tiles: { endorsed: 51, prospectPool: 105, hired: 23, hiredPercent: 45, avgFinal: 79.4 },
  chart: [
    { jobRoleId: ROLE, jobRole: "Cashier", endorsed: 18, prospectPool: 32 },
    { jobRoleId: null, jobRole: null, endorsed: 3, prospectPool: 1 },
  ],
  rows: [
    { jobRoleId: ROLE, jobRole: "Cashier", endorsed: 48, prospectPool: 104, hired: 22, applications: 300, avgFinal: 79.38 },
    { jobRoleId: null, jobRole: null, endorsed: 3, prospectPool: 1, hired: 1, applications: 9, avgFinal: null },
  ],
  totals: { endorsed: 51, prospectPool: 105, hired: 23, applications: 309, avgFinal: 79.4 },
};
const EMPTY = {
  tiles: { endorsed: 0, prospectPool: 0, hired: 0, hiredPercent: null, avgFinal: null },
  chart: [],
  rows: [],
  totals: { endorsed: 0, prospectPool: 0, hired: 0, applications: 0, avgFinal: null },
};

// Decision 64: fake deployed applicants
const PENA = { applicantName: "Juana Peña Dela Cruz", jobTitle: "Cashier", client: "Kabayan Mart", deployedOn: "2026-12-05" };
const OCTOBER = { applicantName: "Pedro Test Santos", jobTitle: "Bagger", client: "Kabayan Mart", deployedOn: "2026-10-14" };

let report;
let deployedList;

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function renderPage(path = "/admin/reports") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/reports" element={<><Reports /><LocationProbe /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const reportCalls = () => api.get.mock.calls.map(([path]) => path).filter((p) => p.startsWith("/admin/reports?"));
const deployedCalls = () => api.get.mock.calls.map(([path]) => path).filter((p) => p.startsWith("/admin/reports/deployed"));
const tile = (label) => {
  const number = within(screen.getByRole("region", { name: "Totals" })).getByText(label).nextElementSibling;
  return { value: number.textContent, caption: number.nextElementSibling?.textContent };
};
const searchOf = () => new URLSearchParams(screen.getByTestId("location").textContent.split("?")[1] ?? "");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T02:00:00Z")); // Saturday Dec 5, 2026, 10:00 in Manila
  report = REPORT;
  deployedList = { rows: [PENA], total: 1 };
  api.get.mockImplementation(async (path) => {
    if (path.startsWith("/admin/reports?")) return report;
    if (path.startsWith("/admin/reports/deployed?")) return deployedList;
    if (path === "/admin/job-roles?status=all") return [{ jobRoleId: ROLE, name: "Cashier", isActive: true }];
    if (path === "/geo/provinces") return [{ code: PROVINCE, name: "Bulacan" }];
    if (path === `/geo/provinces/${PROVINCE}/cities`) return [{ code: CITY, name: "City of Baliwag" }];
    return [];
  });
  api.list.mockResolvedValue({ data: [{ companyId: COMPANY, companyName: "Kabayan Mart" }], meta: { page: 1, pageSize: 100, total: 1 } });
  api.download.mockResolvedValue({ blob: new Blob(["x"]), filename: "vera-report-endorsed-2026-12-01-to-2026-12-05.csv" });
});
afterEach(() => vi.useRealTimers());

describe("Recruitment Reports (decision 57)", () => {
  it("is the last sidebar item for HR and for admin (item 75: System Settings is the gear, not an item), at /admin/reports, inside the staff area", () => {
    for (const role of ["hr", "admin"]) {
      const nav = navFor(ADMIN_NAV, role);
      // decision 51 (owner) put System Settings last; item 75 moved it out of the list to the gear beside Log out
      expect(nav.at(-1)).toMatchObject({ label: "Recruitment Reports", to: "/admin/reports" });
      expect(nav.filter((i) => i.to === "/admin/reports")).toHaveLength(1);
      expect(nav.filter((i) => i.to === "/admin/settings")).toHaveLength(0);
    }
    expect(STAFF_SETTINGS).toMatchObject({ label: "System Settings", to: "/admin/settings" });
    // decision 50 Part A (A13): Skills Bank sits just before Reports for both; then User Management (decision 59: HR and
    // admin), then Applicant Pool
    for (const role of ["hr", "admin"]) {
      expect(navFor(ADMIN_NAV, role).at(-2)).toMatchObject({ label: "Skills Bank", to: "/admin/skills" });
      expect(navFor(ADMIN_NAV, role).at(-3)).toMatchObject({ label: "User Management", to: "/admin/users" });
      expect(navFor(ADMIN_NAV, role).at(-4).label).toBe("Applicant Pool");
    }

    // the route sits under the staff guard (RequireRole STAFF_ROLES → AdminLayout), not the applicant area
    const paths = [];
    const walk = (list, staff) =>
      list.forEach((r) => {
        const isStaff = staff || (r.element?.props?.roles ?? []).includes("hr");
        if (r.path) paths.push([r.path, isStaff]);
        if (r.children) walk(r.children, isStaff);
      });
    walk(routes, false);
    expect(paths.filter(([p]) => p === "/admin/reports")).toEqual([["/admin/reports", true]]);
    expect(paths.filter(([p]) => p === "/admin/settings")).toEqual([["/admin/settings", true]]); // decision 51: HR and admin
  });

  it("first visit: the default report (Endorsed, this month in Manila, by job role) runs at once; tiles with their captions", async () => {
    renderPage();
    expect(await screen.findByText("Cashier", { selector: "td *" })).toBeInTheDocument();
    expect(reportCalls()).toEqual([`/admin/reports?${DEFAULT_QUERY}`]);
    expect(screen.getByRole("heading", { name: "Recruitment Reports", level: 1 })).toBeInTheDocument();

    expect(tile("Endorsed applicants")).toEqual({ value: "51", caption: "Dec 1 to Dec 5, 2026" });
    expect(tile("Prospect pool")).toEqual({ value: "105", caption: "Active in talent pool" });
    expect(tile("Deployed")).toEqual({ value: "23", caption: "45% of endorsed" });
    expect(tile("Avg final score")).toEqual({ value: "79.40", caption: "Endorsed only" }); // 2 dp (A22), not the mockup's 79.4

    const builder = screen.getByRole("form", { name: "Report builder" });
    expect(within(builder).getByLabelText("Report type")).toHaveValue("endorsed");
    expect(within(builder).getByLabelText("From")).toHaveValue("2026-12-01");
    expect(within(builder).getByLabelText("To")).toHaveValue("2026-12-05");
    expect(within(builder).getByLabelText("Group by")).toHaveValue("jobRole");
    expect(within(builder).getByRole("button", { name: "This month" })).toHaveAttribute("aria-pressed", "true");
  });

  it("the table: the chosen columns, 'No job role', 2-dp averages or —, and a Total row under the rows", async () => {
    renderPage();
    await screen.findByText("Cashier", { selector: "td *" });
    const table = screen.getByRole("table");
    const [header, ...body] = within(table).getAllByRole("row");
    expect(within(header).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "Job role",
      "Endorsed",
      "Prospect pool",
      "Deployed",
      "Avg final score",
    ]);
    expect(body.map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
      ["Cashier", "48", "104", "22", "79.38"],
      ["No job role", "3", "1", "1", "—"],
      ["Total", "51", "105", "23", "79.40"],
    ]);
    expect(body.at(-1).closest("tfoot")).not.toBeNull();
  });

  it("the chart: two bars per job role with their values, a legend, 'No job role', the filter caption; every bar focusable with a tooltip", async () => {
    renderPage();
    const chart = await screen.findByRole("figure", { name: "Endorsed and prospect pool by job role" });
    expect(within(chart).getByText("All clients · all cities")).toBeInTheDocument();
    expect(within(within(chart).getByRole("list", { name: "Legend" })).getAllByRole("listitem").map((i) => i.textContent)).toEqual([
      "Endorsed",
      "Prospect pool",
    ]);
    const bars = within(chart).getAllByRole("img");
    expect(bars.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Cashier: 18 endorsed",
      "Cashier: 32 prospect pool",
      "No job role: 3 endorsed",
      "No job role: 1 prospect pool",
    ]);
    for (const bar of bars) expect(bar).toHaveAttribute("tabindex", "0");
    expect(within(chart).getAllByRole("tooltip", { hidden: true }).map((t) => t.textContent)).toEqual([
      "18 endorsed · Cashier",
      "32 prospect pool · Cashier",
      "3 endorsed · No job role",
      "1 prospect pool · No job role",
    ]);
  });

  it("URL params fill the builder and drive the call (the province stays in the page; only the city goes to the API)", async () => {
    renderPage(
      `/admin/reports?type=hires&from=2026-11-01&to=2026-11-30&companyId=${COMPANY}&jobRoleId=none&provinceCode=${PROVINCE}&cityCode=${CITY}&groupBy=client&columns=client,hired`,
    );
    await waitFor(() => expect(reportCalls()).toHaveLength(1));
    expect(reportCalls()[0]).toBe(
      `/admin/reports?type=hires&from=2026-11-01&to=2026-11-30&companyId=${COMPANY}&jobRoleId=none&cityCode=${CITY}&groupBy=client&columns=client%2Chired`,
    );
    const builder = screen.getByRole("form", { name: "Report builder" });
    await waitFor(() => expect(within(builder).getByLabelText("City / Municipality")).toHaveValue(CITY));
    expect(within(builder).getByLabelText("Report type")).toHaveValue("hires");
    expect(within(builder).getByRole("combobox", { name: "Client" })).toHaveValue(COMPANY);
    expect(within(builder).getByRole("combobox", { name: "Job role" })).toHaveValue("none");
    expect(within(builder).getByLabelText("Province")).toHaveValue(PROVINCE);
    // the report type's own column is ticked and locked
    expect(within(builder).getByRole("checkbox", { name: "Deployed" })).toHaveAttribute("aria-disabled", "true");
    expect(within(builder).getByRole("checkbox", { name: "Deployed" })).toBeChecked();
    expect(await screen.findByText("Kabayan Mart · City of Baliwag")).toBeInTheDocument();
  });

  it("decision 57 / Q4: the Client options are the companies' names (companyName), and the No job role / No city on profile options exist", async () => {
    renderPage();
    const builder = screen.getByRole("form", { name: "Report builder" });
    const client = within(builder).getByRole("combobox", { name: "Client" });
    await waitFor(() => expect(within(client).getAllByRole("option").map((o) => o.textContent)).toEqual(["All clients", "Kabayan Mart"]));
    expect(within(client).getByRole("option", { name: "Kabayan Mart" })).toHaveValue(COMPANY);
    await waitFor(() =>
      expect(within(within(builder).getByRole("combobox", { name: "Job role" })).getAllByRole("option").map((o) => o.textContent)).toEqual([
        "All job roles",
        "Cashier",
        "No job role",
      ]),
    );
    await waitFor(() =>
      expect(within(within(builder).getByLabelText("Province")).getAllByRole("option").map((o) => o.textContent)).toEqual([
        "All cities",
        "Bulacan",
        "No city on profile",
      ]),
    );
  });

  it("Run report writes the builder into the URL and runs that report; presets fill From / To (Week / Month / Year of 40-4)", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Cashier", { selector: "td *" });
    const builder = screen.getByRole("form", { name: "Report builder" });

    await user.click(within(builder).getByRole("button", { name: "This week" }));
    expect(within(builder).getByLabelText("From")).toHaveValue("2026-11-30"); // Monday
    expect(within(builder).getByLabelText("To")).toHaveValue("2026-12-05");
    expect(within(builder).getByRole("button", { name: "This week" })).toHaveAttribute("aria-pressed", "true");
    expect(within(builder).getByRole("button", { name: "This month" })).toHaveAttribute("aria-pressed", "false");
    await user.click(within(builder).getByRole("button", { name: "This year" }));
    expect(within(builder).getByLabelText("From")).toHaveValue("2026-01-01");

    api.get.mockImplementation(async (path) => {
      if (path.includes("groupBy=month")) return { ...EMPTY, rows: [{ month: "2026-11", endorsed: 0, prospectPool: 4, hired: 0, applications: 2, avgFinal: null }] };
      if (path.startsWith("/admin/reports?")) return report;
      return [];
    });
    await user.selectOptions(within(builder).getByLabelText("Report type"), "prospect_pool");
    await user.selectOptions(within(builder).getByLabelText("Group by"), "month");
    await user.selectOptions(within(builder).getByLabelText("Province"), "none"); // No city on profile
    await user.click(within(builder).getByRole("checkbox", { name: "Applications" }));
    expect(reportCalls()).toHaveLength(1); // a draft until Run report

    await user.click(within(builder).getByRole("button", { name: "Run report" }));
    await waitFor(() =>
      expect(Object.fromEntries(searchOf())).toEqual({
        type: "prospect_pool",
        from: "2026-01-01",
        to: "2026-12-05",
        cityCode: "none",
        groupBy: "month",
        columns: "endorsed,prospectPool,hired,avgFinal,applications",
      }),
    ); // the submit (zod resolver) is asynchronous
    await waitFor(() => expect(reportCalls()).toHaveLength(2));
    expect(reportCalls()[1]).toBe(`/admin/reports?${searchOf().toString()}`);
    expect(await screen.findByText("Nov 2026")).toBeInTheDocument(); // the new report's rows, with its own columns
    expect(within(within(screen.getByRole("table")).getAllByRole("row")[0]).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "Month",
      "Endorsed",
      "Prospect pool",
      "Deployed",
      "Avg final score",
      "Applications",
    ]);
  });

  it("From after To is refused in the builder (nothing runs)", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Cashier", { selector: "td *" });
    const builder = screen.getByRole("form", { name: "Report builder" });
    await user.clear(within(builder).getByLabelText("From"));
    await user.type(within(builder).getByLabelText("From"), "2026-12-31");
    await user.click(within(builder).getByRole("button", { name: "Run report" }));
    expect(await within(builder).findByText("The end date is before the start date.")).toBeInTheDocument();
    expect(reportCalls()).toHaveLength(1);
  });

  it("split rows, City and Month labels: 'No city on profile', 'Dec 2026', the Client column after the group", async () => {
    report = {
      ...REPORT,
      rows: [
        { cityCode: null, city: null, companyId: COMPANY, client: "Kabayan Mart", endorsed: 2, prospectPool: 0, hired: 0, applications: 0, avgFinal: 80 },
        { cityCode: CITY, city: "City of Baliwag, Bulacan", companyId: null, client: null, endorsed: 1, prospectPool: 0, hired: 0, applications: 0, avgFinal: 70 },
      ],
      totals: { endorsed: 3, prospectPool: 0, hired: 0, applications: 0, avgFinal: 76.67 },
    };
    renderPage("/admin/reports?groupBy=city&columns=client,endorsed");
    await screen.findByText("City of Baliwag, Bulacan");
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(within(rows[0]).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["City / Municipality", "Client", "Endorsed"]);
    expect(rows.slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
      ["No city on profile", "Kabayan Mart", "2"],
      ["City of Baliwag, Bulacan", "No client", "1"],
      ["Total", "", "3"],
    ]);
  });

  it("group by Month shows 'Dec 2026'", async () => {
    report = { ...REPORT, rows: [{ month: "2026-12", endorsed: 4, prospectPool: 0, hired: 0, applications: 0, avgFinal: 75 }] };
    renderPage("/admin/reports?groupBy=month&columns=endorsed");
    expect(await screen.findByText("Dec 2026")).toBeInTheDocument();
  });

  it("'% of endorsed' above 100 is shown as is: '150% of endorsed'", async () => {
    report = { ...REPORT, tiles: { endorsed: 2, prospectPool: 0, hired: 3, hiredPercent: 150, avgFinal: 80 } };
    renderPage();
    await waitFor(() => expect(tile("Deployed")).toEqual({ value: "3", caption: "150% of endorsed" }));
  });

  it("Export CSV downloads the same report and saves the file; no Export PDF / Export Excel download (A24); decision 64: Print / Save as PDF is a link to the print view", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Cashier", { selector: "td *" });
    expect(screen.queryByRole("button", { name: /Export PDF/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Export Excel/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Export PDF|Export Excel/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save report/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Print / Save as PDF" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(api.download).toHaveBeenCalledWith(`/admin/reports/export.csv?${DEFAULT_QUERY}`);
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith({ blob: expect.any(Blob), filename: "vera-report-endorsed-2026-12-01-to-2026-12-05.csv" }));
  });

  it("an export error shows its message", async () => {
    const user = userEvent.setup();
    api.download.mockRejectedValue(new ApiError(500, "INTERNAL", "Something went wrong. Please try again."));
    renderPage();
    await screen.findByText("Cashier", { selector: "td *" });
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Something went wrong. Please try again."));
    expect(saveFile).not.toHaveBeenCalled();
  });

  it("empty result: the title-only empty state, tiles at 0 with —, the chart says nothing to chart, Export CSV disabled", async () => {
    report = EMPTY;
    renderPage();
    expect(await screen.findByText("No results for these filters")).toBeInTheDocument();
    expect(tile("Endorsed applicants").value).toBe("0");
    expect(tile("Deployed")).toEqual({ value: "0", caption: "— of endorsed" });
    expect(tile("Avg final score")).toEqual({ value: "—", caption: "Endorsed only" });
    expect(screen.getByText("Nothing to chart for these filters.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
  });

  it("an API error shows the error state with Try again", async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(async (path) => {
      if (path.startsWith("/admin/reports?")) throw new ApiError(500, "INTERNAL", "Something went wrong.");
      return [];
    });
    renderPage();
    expect(await screen.findByText("This list could not be loaded")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reportCalls()).toHaveLength(2));
  });

  it("unknown URL values fall back to the defaults (no 400 from the page)", async () => {
    renderPage("/admin/reports?type=everything&from=2026-02-30&to=x&groupBy=applicant&companyId=nope&cityCode=Baliuag&columns=endorsed,email");
    await waitFor(() => expect(reportCalls()).toEqual(["/admin/reports?type=endorsed&from=2026-12-01&to=2026-12-05&groupBy=jobRole&columns=endorsed"]));
  });

  it("phone and xl layout: the builder first (one column), a right side panel from xl; Export CSV full width on phones", async () => {
    renderPage();
    await screen.findByText("Cashier", { selector: "td *" });
    const builder = screen.getByRole("form", { name: "Report builder" });
    const aside = builder.closest("aside");
    const grid = aside.parentElement;
    expect(grid).toHaveClass("grid", "grid-cols-1", "xl:grid-cols-[minmax(0,1fr)_22rem]");
    expect(grid.firstElementChild).toBe(aside); // phones: the builder comes first
    expect(aside).toHaveClass("xl:order-2");
    expect(screen.getByRole("region", { name: "Totals" })).toHaveClass("grid-cols-1", "sm:grid-cols-2");
    expect(screen.getByRole("button", { name: "Export CSV" })).toHaveClass("w-full", "sm:w-auto");
    expect(within(builder).getByRole("button", { name: "Run report" })).toHaveClass("w-full");
    expect(screen.getByRole("table").parentElement).toHaveClass("overflow-x-auto"); // the table scrolls in its card
    expect(screen.getByRole("link", { name: "Print / Save as PDF" })).toHaveClass("w-full", "sm:w-auto");
  });
});

describe("decision 64: the Deployed list, Export names (CSV), Print / Save as PDF, All time", () => {
  const HIRES_QUERY = "type=hires&from=2026-12-01&to=2026-12-05&groupBy=jobRole&columns=hired";
  const deployedSection = () => screen.getByRole("region", { name: /^Deployed applicants/ });

  it("the Deployed report lists every deployed applicant (name, job title, client, 'Dec 5, 2026'); the count = the Deployed tile", async () => {
    report = { ...REPORT, tiles: { ...REPORT.tiles, hired: 2 }, totals: { ...REPORT.totals, hired: 2 } };
    deployedList = { rows: [PENA, OCTOBER], total: 2 };
    renderPage(`/admin/reports?${HIRES_QUERY}`);
    expect(await screen.findByRole("heading", { name: "Deployed applicants (2)" })).toBeInTheDocument();
    expect(deployedCalls()).toEqual([`/admin/reports/deployed?${HIRES_QUERY}`]); // the report's own query string
    expect(reportCalls()).toEqual([`/admin/reports?${HIRES_QUERY}`]);
    const table = within(deployedSection()).getByRole("table");
    const [header, ...body] = within(table).getAllByRole("row");
    expect(within(header).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Applicant", "Job title", "Client", "Deployed on"]);
    expect(body.map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
      ["Juana Peña Dela Cruz", "Cashier", "Kabayan Mart", "Dec 5, 2026"],
      ["Pedro Test Santos", "Bagger", "Kabayan Mart", "Oct 14, 2026"],
    ]);
    await waitFor(() => expect(tile("Deployed").value).toBe("2"));
    expect(body).toHaveLength(Number(tile("Deployed").value));
  });

  it.each(["endorsed", "prospect_pool", "applications"])("%s: no list, no Export names (CSV), names never asked for", async (type) => {
    renderPage(`/admin/reports?type=${type}&from=2026-12-01&to=2026-12-05`);
    await screen.findByText("Cashier", { selector: "td *" });
    expect(screen.queryByRole("region", { name: /^Deployed applicants/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export names (CSV)" })).not.toBeInTheDocument();
    expect(screen.queryByText(PENA.applicantName)).not.toBeInTheDocument();
    expect(deployedCalls()).toEqual([]);
  });

  it("Export names (CSV) downloads the Deployed list of the same report and saves it; an error shows its message", async () => {
    const user = userEvent.setup();
    api.download.mockResolvedValue({ blob: new Blob(["x"]), filename: "vera-deployed-applicants-2026-12-01-to-2026-12-05.csv" });
    renderPage(`/admin/reports?${HIRES_QUERY}`);
    await within(await screen.findByRole("region", { name: /^Deployed applicants/ })).findByText(PENA.applicantName);
    await user.click(screen.getByRole("button", { name: "Export names (CSV)" }));
    expect(api.download).toHaveBeenCalledWith(`/admin/reports/deployed.csv?${HIRES_QUERY}`);
    await waitFor(() =>
      expect(saveFile).toHaveBeenCalledWith({ blob: expect.any(Blob), filename: "vera-deployed-applicants-2026-12-01-to-2026-12-05.csv" }),
    );

    api.download.mockRejectedValue(new ApiError(500, "INTERNAL", "Something went wrong. Please try again."));
    await user.click(screen.getByRole("button", { name: "Export names (CSV)" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Something went wrong. Please try again."));
  });

  it("an empty Deployed list: its empty state and Export names (CSV) disabled", async () => {
    deployedList = { rows: [], total: 0 };
    renderPage(`/admin/reports?${HIRES_QUERY}`);
    expect(await screen.findByRole("heading", { name: "Deployed applicants (0)" })).toBeInTheDocument();
    expect(within(deployedSection()).getByText("Nobody was deployed with these filters")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export names (CSV)" })).toBeDisabled();
  });

  it("a Deployed list error shows the error state with Try again (the report table stays)", async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(async (path) => {
      if (path.startsWith("/admin/reports?")) return report;
      if (path.startsWith("/admin/reports/deployed?")) throw new ApiError(500, "INTERNAL", "Something went wrong.");
      return [];
    });
    renderPage(`/admin/reports?${HIRES_QUERY}`);
    expect(await within(await screen.findByRole("region", { name: /^Deployed applicants/ })).findByText("This list could not be loaded")).toBeInTheDocument();
    expect(screen.getByText("Cashier", { selector: "td *" })).toBeInTheDocument();
    await user.click(within(deployedSection()).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(deployedCalls()).toHaveLength(2));
  });

  it("Print / Save as PDF opens the print view with the same report (province kept for the city name)", async () => {
    const query = `type=hires&from=2026-11-01&to=2026-11-30&companyId=${COMPANY}&provinceCode=${PROVINCE}&cityCode=${CITY}&groupBy=client&columns=client%2Chired`;
    renderPage(`/admin/reports?${query}`);
    await waitFor(() => expect(reportCalls()).toHaveLength(1));
    expect(screen.getByRole("link", { name: "Print / Save as PDF" })).toHaveAttribute("href", `/admin/reports/print?${query}`);
  });

  it("All time: From 2025-01-01 and To today (Manila); Run report sends them; the Deployed list includes an earlier month's deployment", async () => {
    const user = userEvent.setup();
    deployedList = { rows: [PENA, OCTOBER], total: 2 };
    renderPage();
    await screen.findByText("Cashier", { selector: "td *" });
    const builder = screen.getByRole("form", { name: "Report builder" });
    expect(within(builder).getByRole("button", { name: "This month" })).toHaveAttribute("aria-pressed", "true"); // still the default

    await user.click(within(builder).getByRole("button", { name: "All time" }));
    expect(within(builder).getByLabelText("From")).toHaveValue("2025-01-01");
    expect(within(builder).getByLabelText("To")).toHaveValue("2026-12-05");
    expect(within(builder).getByRole("button", { name: "All time" })).toHaveAttribute("aria-pressed", "true");
    expect(within(builder).getByRole("button", { name: "This year" })).toHaveAttribute("aria-pressed", "false");

    await user.selectOptions(within(builder).getByLabelText("Report type"), "hires");
    await user.click(within(builder).getByRole("button", { name: "Run report" }));
    await waitFor(() => expect(searchOf().get("from")).toBe("2025-01-01"));
    expect(searchOf().get("to")).toBe("2026-12-05");
    await waitFor(() => expect(reportCalls()).toHaveLength(2));
    expect(reportCalls()[1]).toContain("type=hires&from=2025-01-01&to=2026-12-05");
    await waitFor(() => expect(deployedCalls()).toHaveLength(1));
    expect(deployedCalls()[0]).toContain("from=2025-01-01&to=2026-12-05");
    const list = await screen.findByRole("region", { name: /^Deployed applicants/ });
    expect(await within(list).findByText("Pedro Test Santos")).toBeInTheDocument();
    expect(within(list).getByText("Oct 14, 2026")).toBeInTheDocument();
    expect(tile("Endorsed applicants").caption).toBe("Jan 1, 2025 to Dec 5, 2026"); // the real range
  });
});
