// Item 80 (adviser revision, item 6 of 9): User Management → Applicant accounts (HR and admin). The list
// (GET /api/admin/applicants, 20 per page), the search and both filters in the address, the server pager, the actions
// menu reusing decision 39-4's AccountDialog and decision 52's EarlyReapplyDialog (the row refreshes after a change),
// the loading / empty / no-match / error states, phone cards (decision 61) and the role guard. Tested through the page.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { APPLICATION_STATUS_LABELS } from "@vera/shared";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BELOW_MD_QUERY } from "@/lib/useMediaQuery";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/hooks/useMe", () => ({ useMe: vi.fn() }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { useMe } = await import("@/hooks/useMe");
const { RequireRole } = await import("@/routes/RequireRole");
const { default: Users } = await import("@/pages/admin/Users");

const ADMIN = { userId: "u-admin", role: "admin", email: "admin@vera.test", fullName: "VERA Admin", hasProfile: false };
const HR = { ...ADMIN, userId: "u-hr", role: "hr" };
const VACANCY = "77777777-7777-4777-8777-777777777701";
const REAPPLY = { companies: [{ companyId: "c1", companyName: "Kabayan Mart", allowEarly: true, opensOn: "2031-01-10T00:00:00.000Z", pending: null }] };
const hr = (status) => APPLICATION_STATUS_LABELS[status].hr;

/** A row of GET /api/admin/applicants. */
function person(applicantId, applicantName, extra = {}) {
  return {
    applicantId,
    applicantName,
    email: `${applicantName.split(" ")[0].toLowerCase()}@vera.test`,
    photoUrl: null,
    applicationId: null,
    status: null,
    jobTitle: null,
    vacancyId: null,
    vacancyStatus: null,
    companyName: "Kabayan Mart",
    lastUpdate: "2026-12-01T06:30:00.000Z",
    accountStatus: "active",
    deactivationReason: null,
    ...extra,
  };
}
const ZED = () => person("p-zed", "Zed Ko", { applicationId: "x1", status: "shortlisted", jobTitle: "Store Crew", vacancyId: VACANCY, vacancyStatus: "open" });
const NEL = () => person("p-nel", "Nel Ramos"); // never applied
const OLI = () =>
  person("p-oli", "Oli Sy", {
    applicationId: "x2",
    status: "archived",
    jobTitle: "Bagger",
    vacancyId: "77777777-7777-4777-8777-777777777799",
    vacancyStatus: "archived",
    accountStatus: "inactive",
    deactivationReason: "Asked to be removed.",
  });
let people;

/** The fake GET /api/admin/applicants: search, account, hasApplication, paging (the real API's meaning). */
function applicantsServer(path) {
  const q = new URL(path, "http://x").searchParams;
  const needle = q.get("search").toLowerCase();
  const page = Number(q.get("page"));
  const pageSize = Number(q.get("pageSize"));
  const found = people.filter(
    (r) =>
      (r.applicantName.toLowerCase().includes(needle) || r.email.includes(needle)) &&
      (!q.has("account") || r.accountStatus === q.get("account")) &&
      (!q.has("hasApplication") || Boolean(r.applicationId) === (q.get("hasApplication") === "true")),
  );
  return { data: found.slice((page - 1) * pageSize, page * pageSize), meta: { page, pageSize, total: found.length } };
}
const listCalls = () => api.list.mock.calls.map(([p]) => p);
const DEFAULT_CALL = "/admin/applicants?search=&page=1&pageSize=20";

function renderAt(path = "/admin/users?tab=applicants") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/client", element: <p>Client home</p> },
      { path: "/applicant", element: <p>Applicant home</p> },
      { element: <RequireRole roles={["admin", "hr"]} />, children: [{ path: "/admin/users", element: <Users /> }] },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
const search = (router) => router.state.location.search;

/** Opens a row's account menu and chooses an item. */
async function rowMenu(user, name, item) {
  await user.click(screen.getByRole("button", { name: `Account actions for ${name}` }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

beforeEach(() => {
  vi.clearAllMocks();
  useMe.mockReturnValue({ data: HR });
  people = [ZED(), NEL(), OLI()];
  api.list.mockImplementation(async (path) => applicantsServer(path));
  api.get.mockImplementation(async () => []);
});

describe("who sees the tab", () => {
  for (const [label, me, tabs] of [
    ["HR", HR, ["Client accounts", "Applicant accounts"]],
    ["admin", ADMIN, ["Staff accounts", "Client accounts", "Applicant accounts"]],
  ]) {
    it(`${label}: the Applicant accounts tab is offered; choosing it writes ?tab=applicants and loads the list`, async () => {
      useMe.mockReturnValue({ data: me });
      const user = userEvent.setup();
      const router = renderAt("/admin/users");
      const tablist = await screen.findByRole("tablist", { name: "Account type" });
      expect(within(tablist).getAllByRole("tab").map((t) => t.textContent)).toEqual(tabs);
      expect(api.list).not.toHaveBeenCalledWith(expect.stringMatching(/^\/admin\/applicants/));

      await user.click(screen.getByRole("tab", { name: "Applicant accounts" }));
      expect(await screen.findByText("Zed Ko")).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "Applicant accounts" })).toHaveAttribute("aria-selected", "true");
      expect(search(router)).toBe("?tab=applicants");
      expect(listCalls()).toEqual([DEFAULT_CALL]);
      expect(screen.getAllByRole("heading", { name: "User Management" })).toHaveLength(1);
    });
  }

  for (const [role, home, me] of [
    ["client", "Client home", { ...HR, role: "client" }],
    ["applicant", "Applicant home", { ...HR, role: "applicant", hasProfile: true }],
  ]) {
    it(`a ${role} at ?tab=applicants is sent to their own home; the list is never requested`, async () => {
      useMe.mockReturnValue({ data: me });
      renderAt();
      expect(await screen.findByText(home)).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Applicant accounts" })).not.toBeInTheDocument();
      expect(api.list).not.toHaveBeenCalled();
    });
  }
});

describe("the list", () => {
  it("columns: applicant, email, current application (job link + status, or Not applied), account (+ reason), actions", async () => {
    renderAt();
    await screen.findByText("Zed Ko");
    const [header, zed, nel, oli] = screen.getAllByRole("row");
    expect(within(header).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "Applicant", "Email", "Current application", "Account", "Actions",
    ]);
    expect(within(header).queryAllByRole("button")).toHaveLength(0); // one server page: no client-side sort buttons
    expect(within(zed).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      "ZKZed Ko", "zed@vera.test", `Store Crew${hr("shortlisted")}`, "Active", "",
    ]);
    expect(within(zed).getByRole("link", { name: "Store Crew" })).toHaveAttribute("href", `/admin/vacancies/${VACANCY}`);
    expect(within(nel).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      "NRNel Ramos", "nel@vera.test", "Not applied to a job", "Active", "",
    ]);
    expect(within(nel).queryByRole("link")).not.toBeInTheDocument();
    expect(within(oli).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      "OSOli Sy", "oli@vera.test", `Bagger${hr("archived")}`, "InactiveReason: Asked to be removed.", "",
    ]);
    for (const name of ["Zed Ko", "Nel Ramos", "Oli Sy"]) {
      expect(screen.getByRole("button", { name: `Account actions for ${name}` })).toBeInTheDocument();
    }
    expect(screen.queryByText("Kabayan Mart")).not.toBeInTheDocument(); // no company column
    expect(screen.queryByText(/Showing/)).toHaveTextContent("Showing 1–3 of 3");
  });

  it("search: written to q (replace), sent debounced as search, back to page 1; the tab stays", async () => {
    const user = userEvent.setup();
    const router = renderAt("/admin/users?tab=applicants&page=2");
    await waitFor(() => expect(listCalls()).toContain("/admin/applicants?search=&page=2&pageSize=20"));
    const before = router.state.historyAction;
    await user.type(screen.getByLabelText("Search"), "zed@");
    await waitFor(() => expect(listCalls().at(-1)).toBe("/admin/applicants?search=zed%40&page=1&pageSize=20"));
    expect(search(router)).toBe("?tab=applicants&q=zed%40");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(before).toBe("POP");
    // the rows of the previous request stay while the new one loads (placeholder data): wait for the search result
    await waitFor(() => {
      expect(screen.getByText("Zed Ko")).toBeInTheDocument();
      expect(screen.queryByText("Nel Ramos")).not.toBeInTheDocument();
    });
    // debounced: no request for the partial words
    expect(listCalls()).not.toContain("/admin/applicants?search=z&page=1&pageSize=20");
  });

  it("Account filter: All / Active / Inactive → account=… in the address and the API, page reset; All removes it", async () => {
    const user = userEvent.setup();
    const router = renderAt("/admin/users?tab=applicants&page=3");
    const select = await screen.findByLabelText("Account");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["All", "Active", "Inactive"]);
    await user.selectOptions(select, "inactive");
    expect(search(router)).toBe("?tab=applicants&account=inactive");
    await waitFor(() => expect(listCalls().at(-1)).toBe("/admin/applicants?search=&account=inactive&page=1&pageSize=20"));
    await waitFor(() => expect(screen.getByText("Oli Sy")).toBeInTheDocument()); // page 3 was empty: only the result shows Oli
    expect(screen.queryByText("Zed Ko")).not.toBeInTheDocument();

    await user.selectOptions(select, "active");
    await waitFor(() => expect(listCalls().at(-1)).toBe("/admin/applicants?search=&account=active&page=1&pageSize=20"));
    await user.selectOptions(select, "");
    expect(search(router)).toBe("?tab=applicants");
    await waitFor(() => expect(listCalls().at(-1)).toBe(DEFAULT_CALL));
  });

  it("Application filter: With an application → hasApplication=true; Not applied to a job → false; page reset", async () => {
    const user = userEvent.setup();
    const router = renderAt("/admin/users?tab=applicants&account=active&page=2");
    const select = await screen.findByLabelText("Application");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["All", "With an application", "Not applied to a job"]);

    await user.selectOptions(select, "none");
    expect(search(router)).toBe("?tab=applicants&account=active&application=none");
    await waitFor(() => expect(listCalls().at(-1)).toBe("/admin/applicants?search=&account=active&hasApplication=false&page=1&pageSize=20"));
    await waitFor(() => expect(screen.getByText("Nel Ramos")).toBeInTheDocument()); // page 2 was empty: only the result shows Nel
    expect(screen.queryByText("Zed Ko")).not.toBeInTheDocument();

    await user.selectOptions(select, "with");
    expect(search(router)).toBe("?tab=applicants&account=active&application=with");
    await waitFor(() => expect(listCalls().at(-1)).toBe("/admin/applicants?search=&account=active&hasApplication=true&page=1&pageSize=20"));
    await waitFor(() => {
      expect(screen.getByText("Zed Ko")).toBeInTheDocument();
      expect(screen.queryByText("Nel Ramos")).not.toBeInTheDocument();
    });
  });

  it("a deep link restores the search, both filters and the page; unknown filter values are ignored", async () => {
    people = Array.from({ length: 25 }, (_, i) => person(`p-${i}`, `Ana ${String(i).padStart(2, "0")}`, { accountStatus: "inactive" }));
    renderAt("/admin/users?tab=applicants&q=ana&account=inactive&application=none&page=2");
    expect(await screen.findByText("Ana 20")).toBeInTheDocument();
    expect(screen.getByLabelText("Search")).toHaveValue("ana");
    expect(screen.getByLabelText("Account")).toHaveValue("inactive");
    expect(screen.getByLabelText("Application")).toHaveValue("none");
    expect(listCalls()).toEqual(["/admin/applicants?search=ana&account=inactive&hasApplication=false&page=2&pageSize=20"]);
    expect(screen.getByText("Showing 21–25 of 25")).toBeInTheDocument();

    vi.clearAllMocks();
    api.list.mockImplementation(async (path) => applicantsServer(path));
    renderAt("/admin/users?tab=applicants&account=nobody&application=toString&page=x");
    await waitFor(() => expect(listCalls()).toEqual([DEFAULT_CALL]));
  });

  it("paging: Next / Previous write page in the address with the search and filters kept; the pager shows the range", async () => {
    people = Array.from({ length: 45 }, (_, i) => person(`p-${i}`, `Bea ${String(i).padStart(2, "0")}`));
    const user = userEvent.setup();
    const router = renderAt("/admin/users?tab=applicants&q=bea&account=active");
    expect(await screen.findByText("Showing 1–20 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(search(router)).toBe("?tab=applicants&q=bea&account=active&page=2");
    expect(await screen.findByText("Showing 21–40 of 45")).toBeInTheDocument();
    expect(listCalls().at(-1)).toBe("/admin/applicants?search=bea&account=active&page=2&pageSize=20");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Showing 41–45 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(search(router)).toBe("?tab=applicants&q=bea&account=active&page=2");
    expect(await screen.findByText("Showing 21–40 of 45")).toBeInTheDocument();
  });

  it("empty: no applicants yet (no filter on), no pager", async () => {
    people = [];
    renderAt();
    expect(await screen.findByText("No applicant accounts yet")).toBeInTheDocument();
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
  });

  it("no match: a filter that finds nobody says No matches", async () => {
    renderAt("/admin/users?tab=applicants&q=nobody");
    expect(await screen.findByText("No matches")).toBeInTheDocument();
  });

  it("an error shows Try again, which asks again", async () => {
    api.list.mockRejectedValueOnce(new ApiError(500, "INTERNAL", "boom"));
    const user = userEvent.setup();
    renderAt();
    await user.click(await screen.findByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Zed Ko")).toBeInTheDocument();
    expect(listCalls()).toEqual([DEFAULT_CALL, DEFAULT_CALL]);
  });
});

describe("the actions reuse the existing dialogs and refresh the row", () => {
  it("the menu: the inactive reason first, then Activate account / Early reapply; an active row offers Deactivate", async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByText("Oli Sy");
    await user.click(screen.getByRole("button", { name: "Account actions for Oli Sy" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Inactive: Asked to be removed.")).toBeInTheDocument();
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Activate account", "Early reapply"]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Account actions for Zed Ko" }));
    expect(within(await screen.findByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Deactivate account",
      "Early reapply",
    ]);
  });

  it("Deactivate: decision 39-4's dialog (ongoing warning, required reason), PATCH, toast, and the row refreshes to Inactive", async () => {
    api.patch.mockImplementation(async (path, body) => {
      const row = people.find((r) => path === `/admin/applicants/${r.applicantId}/account`);
      Object.assign(row, { accountStatus: body.accountStatus, deactivationReason: body.reason, status: "archived" });
      return { applicantId: row.applicantId, accountStatus: "inactive", closedApplication: { applicationId: "x1", from: "shortlisted" }, expiredOffers: 0, signInBlocked: true };
    });
    const user = userEvent.setup();
    renderAt();
    await screen.findByText("Zed Ko");
    await rowMenu(user, "Zed Ko", "Deactivate account");
    const dialog = await screen.findByRole("dialog", { name: "Deactivate Zed Ko's account?" });
    expect(within(dialog).getByRole("note")).toHaveTextContent("Their application for Store Crew will be closed");
    await user.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
    expect(within(dialog).getByText("Write the reason (at least 5 characters).")).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText("Reason"), "  Duplicate account.  ");
    await user.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/applicants/p-zed/account", { accountStatus: "inactive", reason: "Duplicate account." });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Zed Ko's account is inactive and their application was closed."));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // the list is asked again and the row shows the new state
    await waitFor(() => expect(listCalls().length).toBeGreaterThanOrEqual(2));
    const zed = (await screen.findByText("Reason: Duplicate account.")).closest("tr");
    expect(within(zed).getAllByRole("cell")[3]).toHaveTextContent("InactiveReason: Duplicate account.");
    expect(within(zed).getAllByRole("cell")[2]).toHaveTextContent(`Store Crew${hr("archived")}`);
  });

  it("Activate: no reason, accountStatus active, the row refreshes to Active", async () => {
    api.patch.mockImplementation(async () => {
      Object.assign(people.find((r) => r.applicantId === "p-oli"), { accountStatus: "active", deactivationReason: null });
      return { applicantId: "p-oli", accountStatus: "active", signInBlocked: false };
    });
    const user = userEvent.setup();
    renderAt();
    await screen.findByText("Oli Sy");
    await rowMenu(user, "Oli Sy", "Activate account");
    const dialog = await screen.findByRole("dialog", { name: "Activate Oli Sy's account?" });
    expect(within(dialog).queryByLabelText("Reason")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Activate account" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/applicants/p-oli/account", { accountStatus: "active" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Oli Sy's account is active again."));
    await waitFor(() => expect(screen.queryByText("Reason: Asked to be removed.")).not.toBeInTheDocument());
    expect(within(screen.getByText("Oli Sy").closest("tr")).getAllByRole("cell")[3]).toHaveTextContent(/^Active$/);
  });

  it("Early reapply: decision 52's dialog for that applicant; confirming posts for the chosen client", async () => {
    api.get.mockImplementation(async (path) => (path === "/admin/applicants/p-nel/reapply" ? REAPPLY : []));
    api.post.mockResolvedValue({ exceptionId: "e1" });
    const user = userEvent.setup();
    renderAt();
    await screen.findByText("Nel Ramos");
    await rowMenu(user, "Nel Ramos", "Early reapply");
    const dialog = await screen.findByRole("dialog", { name: "Allow early reapply for Nel Ramos?" });
    expect(api.get).toHaveBeenCalledWith("/admin/applicants/p-nel/reapply");
    await user.click(await within(dialog).findByRole("radio", { name: /Kabayan Mart/ }));
    await user.type(within(dialog).getByLabelText("Reason"), "The client asked to see her again");
    await user.click(within(dialog).getByRole("button", { name: "Allow early reapply" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/applicants/p-nel/reapply-exceptions", { companyId: "c1", reason: "The client asked to see her again" }),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Early reapply allowed for Nel Ramos at Kabayan Mart"));
  });
});

describe("phones (decision 61)", () => {
  beforeEach(() => {
    window.matchMedia = vi.fn((query) => ({ matches: query === BELOW_MD_QUERY, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });
  afterEach(() => {
    delete window.matchMedia;
  });

  it("one card per applicant with the same data, a 44 px menu, no table; the pager stays", async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByText("Zed Ko");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const cards = screen.getAllByRole("listitem");
    expect(cards).toHaveLength(3);
    const zed = cards[0];
    expect(within(zed).getByText("zed@vera.test")).toBeInTheDocument();
    expect(within(zed).getByRole("link", { name: "Store Crew" })).toHaveAttribute("href", `/admin/vacancies/${VACANCY}`);
    expect(within(zed).getByText(hr("shortlisted"))).toBeInTheDocument();
    expect(within(zed).getByText("Active")).toBeInTheDocument();
    expect(within(cards[1]).getByText("Not applied to a job")).toBeInTheDocument();
    expect(within(cards[2]).getByText("Reason: Asked to be removed.")).toBeInTheDocument();
    const trigger = within(zed).getByRole("button", { name: "Account actions for Zed Ko" });
    expect(trigger).toHaveClass("size-11");
    expect(screen.getByText("Showing 1–3 of 3")).toBeInTheDocument();

    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "Deactivate account" }));
    expect(await screen.findByRole("dialog", { name: "Deactivate Zed Ko's account?" })).toBeInTheDocument();
  });
});
