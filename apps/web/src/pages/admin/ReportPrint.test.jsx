// Printable report (decision 64): /admin/reports/print with the report's query string, outside the admin layout and
// staff only. Every report type: title, filters, tiles, the table with its Total row; the Deployed report adds the
// deployed applicants (fake names). Print / Save as PDF opens the browser's print dialog.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn() },
}));

const { api, ApiError } = await import("@/lib/apiClient");
const { routes } = await import("@/app/routes");
const { AdminLayout } = await import("@/layouts/AdminLayout");
const { default: ReportPrint } = await import("./ReportPrint");

const COMPANY = "66666666-6666-4666-8666-666666666666";
const ROLE = "55555555-5555-4555-8555-555555555555";
const PROVINCE = "0301400000";
const CITY = "0301405000";

const REPORT = {
  tiles: { endorsed: 4, prospectPool: 7, hired: 2, hiredPercent: 50, avgFinal: 79.4 },
  chart: [],
  rows: [
    { companyId: COMPANY, client: "Kabayan Mart", endorsed: 3, prospectPool: 5, hired: 2, applications: 9, avgFinal: 79.38 },
    { companyId: null, client: null, endorsed: 1, prospectPool: 2, hired: 0, applications: 1, avgFinal: null },
  ],
  totals: { endorsed: 4, prospectPool: 7, hired: 2, applications: 10, avgFinal: 79.4 },
};
const PENA = { applicantName: "Juana Peña Dela Cruz", jobTitle: "Cashier", client: "Kabayan Mart", deployedOn: "2026-12-05" };
const OCTOBER = { applicantName: "Pedro Test Santos", jobTitle: "Bagger", client: "Kabayan Mart", deployedOn: "2026-10-14" };

let report;
let deployedList;

function renderPage(query) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/admin/reports/print", element: <ReportPrint /> }], {
    initialEntries: [`/admin/reports/print?${query}`],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const calls = (prefix) => api.get.mock.calls.map(([path]) => path).filter((p) => p.startsWith(prefix));
const fact = (label) => within(screen.getByRole("region", { name: "Filters" })).getByText(label, { selector: "dt" }).nextElementSibling.textContent;
const cellsOf = (table) => within(table).getAllByRole("row").map((r) => [...r.querySelectorAll("th, td")].map((c) => c.textContent));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T02:00:00Z")); // Dec 5, 2026, 10:00 in Manila
  report = REPORT;
  deployedList = { rows: [PENA, OCTOBER], total: 2 };
  api.get.mockImplementation(async (path) => {
    if (path.startsWith("/admin/reports?")) return report;
    if (path.startsWith("/admin/reports/deployed?")) return deployedList;
    if (path === "/admin/job-roles?status=all") return [{ jobRoleId: ROLE, name: "Cashier", isActive: true }];
    if (path === `/geo/provinces/${PROVINCE}/cities`) return [{ code: CITY, name: "City of Baliwag" }];
    return [];
  });
  api.list.mockResolvedValue({ data: [{ companyId: COMPANY, companyName: "Kabayan Mart" }], meta: { page: 1, pageSize: 100, total: 1 } });
});
afterEach(() => vi.useRealTimers());

const DEPLOYED_QUERY = `type=hires&from=2026-12-01&to=2026-12-05&companyId=${COMPANY}&jobRoleId=${ROLE}&provinceCode=${PROVINCE}&cityCode=${CITY}&groupBy=client&columns=client%2Chired%2Capplications`;

describe("Printable report (decision 64)", () => {
  it("is a staff route outside the admin layout (like the printable endorsement and the score sheet)", () => {
    const found = [];
    const walk = (list, ancestors) =>
      list.forEach((r) => {
        const chain = [...ancestors, r.element];
        if (r.path === "/admin/reports/print") found.push(chain);
        if (r.children) walk(r.children, chain);
      });
    walk(routes, []);
    expect(found).toHaveLength(1);
    const chain = found[0].filter(Boolean);
    expect(chain.some((el) => (el.props?.roles ?? []).includes("hr") && el.props.roles.includes("admin"))).toBe(true);
    expect(chain.some((el) => (el.props?.roles ?? []).includes("applicant") || (el.props?.roles ?? []).includes("client"))).toBe(false);
    expect(chain.some((el) => el.type === AdminLayout)).toBe(false);
  });

  it("Deployed: title, the report's filters, tiles, the table with Total, and every deployed applicant", async () => {
    renderPage(DEPLOYED_QUERY);
    expect(await screen.findByRole("heading", { name: "Recruitment report: Deployed", level: 1 })).toBeInTheDocument();
    const apiQuery = `type=hires&from=2026-12-01&to=2026-12-05&companyId=${COMPANY}&jobRoleId=${ROLE}&cityCode=${CITY}&groupBy=client&columns=client%2Chired%2Capplications`;
    expect(calls("/admin/reports?")).toEqual([`/admin/reports?${apiQuery}`]);
    expect(calls("/admin/reports/deployed")).toEqual([`/admin/reports/deployed?${apiQuery}`]); // the same query string
    expect(screen.getByText("Generated Dec 5, 2026, 10:00 AM (Philippine time)")).toBeInTheDocument();

    expect(fact("Period")).toBe("Dec 1 to Dec 5, 2026");
    await waitFor(() => expect(fact("Client")).toBe("Kabayan Mart"));
    await waitFor(() => expect(fact("Job role")).toBe("Cashier"));
    await waitFor(() => expect(fact("City / Municipality")).toBe("City of Baliwag"));
    expect(fact("Group by")).toBe("Client");

    const totals = screen.getByRole("region", { name: "Totals" });
    expect(within(totals).getByText("Deployed").nextElementSibling.textContent).toBe("2");
    expect(within(totals).getByText("50% of endorsed")).toBeInTheDocument();
    expect(within(totals).getByText("Avg final score").nextElementSibling.textContent).toBe("79.40");

    const table = within(screen.getByRole("region", { name: "Report table" })).getByRole("table");
    expect(cellsOf(table)).toEqual([
      ["Client", "Deployed", "Applications"],
      ["Kabayan Mart", "2", "9"],
      ["No client", "0", "1"],
      ["Total", "2", "10"],
    ]);

    const list = screen.getByRole("region", { name: "Deployed applicants (2)" });
    expect(cellsOf(within(list).getByRole("table"))).toEqual([
      ["Applicant", "Job title", "Client", "Deployed on"],
      ["Juana Peña Dela Cruz", "Cashier", "Kabayan Mart", "Dec 5, 2026"],
      ["Pedro Test Santos", "Bagger", "Kabayan Mart", "Oct 14, 2026"],
    ]);
    expect(within(list).getAllByRole("row")).toHaveLength(1 + REPORT.tiles.hired); // the list = the Deployed tile
  });

  it("All time shows the real From and To and includes an earlier month's deployment", async () => {
    renderPage("type=hires&from=2025-01-01&to=2026-12-05");
    expect(await screen.findByRole("region", { name: "Deployed applicants (2)" })).toBeInTheDocument();
    expect(fact("Period")).toBe("Jan 1, 2025 to Dec 5, 2026");
    expect(calls("/admin/reports/deployed")[0]).toContain("from=2025-01-01&to=2026-12-05");
    expect(screen.getByText("Oct 14, 2026")).toBeInTheDocument();
  });

  it.each([
    ["endorsed", "Endorsed applicants"],
    ["prospect_pool", "Prospect pool"],
    ["applications", "Applications"],
  ])("%s: the report without names (the Deployed list is never asked for)", async (type, label) => {
    renderPage(`type=${type}&from=2026-12-01&to=2026-12-05&groupBy=client&columns=client`);
    expect(await screen.findByRole("heading", { name: `Recruitment report: ${label}`, level: 1 })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Report table" })).getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Deployed applicants/ })).not.toBeInTheDocument();
    expect(screen.queryByText(PENA.applicantName)).not.toBeInTheDocument();
    expect(calls("/admin/reports/deployed")).toEqual([]);
    expect(fact("Client")).toBe("All clients");
    expect(fact("Job role")).toBe("All job roles");
    expect(fact("City / Municipality")).toBe("All cities");
    if (type === "prospect_pool") expect(fact("Period")).toBe("Dec 1 to Dec 5, 2026 (the prospect pool is counted now)");
  });

  it("No job role / No city on profile filters are named; Month rows as 'Dec 2026'", async () => {
    report = { ...REPORT, rows: [{ month: "2026-12", endorsed: 4, prospectPool: 0, hired: 0, applications: 0, avgFinal: 79.4 }] };
    renderPage("type=endorsed&from=2026-12-01&to=2026-12-05&jobRoleId=none&cityCode=none&groupBy=month&columns=endorsed");
    await screen.findByRole("heading", { name: "Recruitment report: Endorsed applicants", level: 1 });
    expect(fact("Job role")).toBe("No job role");
    expect(fact("City / Municipality")).toBe("No city on profile");
    expect(cellsOf(within(screen.getByRole("region", { name: "Report table" })).getByRole("table"))).toEqual([
      ["Month", "Endorsed"],
      ["Dec 2026", "4"],
      ["Total", "4"],
    ]);
  });

  it("empty: no table rows and no deployed applicants, each says so", async () => {
    report = { ...REPORT, rows: [], tiles: { ...REPORT.tiles, hired: 0 } };
    deployedList = { rows: [], total: 0 };
    renderPage("type=hires&from=2026-12-01&to=2026-12-05");
    expect(await screen.findByText("No results for these filters")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Deployed applicants (0)" })).toBeInTheDocument();
    expect(screen.getByText("Nobody was deployed with these filters")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("Print / Save as PDF opens the browser's print dialog; the back link keeps the report", async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderPage(DEPLOYED_QUERY);
    await user.click(await screen.findByRole("button", { name: "Print / Save as PDF" }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Back to Recruitment Reports" })).toHaveAttribute("href", `/admin/reports?${DEPLOYED_QUERY}`);
    print.mockRestore();
  });

  it("an API error (report or Deployed list) shows the error state with the way back", async () => {
    api.get.mockImplementation(async (path) => {
      if (path.startsWith("/admin/reports?")) return report;
      if (path.startsWith("/admin/reports/deployed?")) throw new ApiError(500, "INTERNAL", "Something went wrong.");
      return [];
    });
    renderPage("type=hires&from=2026-12-01&to=2026-12-05");
    expect(await screen.findByText("The report could not be loaded")).toBeInTheDocument();
    expect(screen.getByText("Something went wrong.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Recruitment Reports" })).toBeInTheDocument();
    expect(screen.queryByText(PENA.applicantName)).not.toBeInTheDocument();
  });

  it("unknown URL values fall back to the default report (no error page)", async () => {
    renderPage("type=everything&from=2026-02-30&to=x");
    expect(await screen.findByRole("heading", { name: "Recruitment report: Endorsed applicants", level: 1 })).toBeInTheDocument();
    expect(fact("Period")).toBe("Dec 1 to Dec 5, 2026");
  });
});
