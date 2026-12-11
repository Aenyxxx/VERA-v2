// Company Management (FR-COMP-01..03; TC-20, TC-21, TC-22).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PHONE_QUERY } from "@/lib/useMediaQuery";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: Companies } = await import("./Companies");

const KABAYAN_ROW = {
  companyId: "c1",
  companyName: "Kabayan Mart",
  industry: "Retail",
  contactPersonName: "Liza Santos",
  contactEmail: "liza@kabayanmart.com",
  vacancyCount: 2,
};
const SARI_ROW = { ...KABAYAN_ROW, companyId: "c2", companyName: "Sari Foods", industry: "Food" };
const KABAYAN = {
  ...KABAYAN_ROW,
  description: "Grocery chain in Bulacan",
  website: "https://kabayanmart.com",
  contactPersonPosition: "HR Manager",
  contactNumber: "0917-555-0101",
  counts: { vacancies: 3, openVacancies: 1, inAgencyInterview: 4, awaitingClient: 2, hired: 1, endorsed: 3 },
};

let rows;

function renderAt(path = "/admin/companies") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/companies", element: <Companies /> },
      { path: "/admin/companies/:id", element: <Companies /> },
      { path: "/admin/users", element: <p>User Management page</p> }, // decision 70: where Yes goes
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

// Paste instead of typing key by key: the form has many fields and typing is slow under parallel test load.
// Decision 49: Save company asks first; confirm inside that dialog.
async function confirmSave(user, title) {
  const confirm = await screen.findByRole("dialog", { name: title });
  await user.click(within(confirm).getByRole("button", { name: "Save company" }));
}

async function fillCompany(user, values) {
  for (const [label, value] of Object.entries(values)) {
    const input = screen.getByLabelText(label);
    await user.clear(input);
    if (value) {
      await user.click(input);
      await user.paste(value);
    }
  }
}

describe("Company Management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rows = [KABAYAN_ROW, SARI_ROW];
    api.list.mockImplementation(async (path) => {
      const search = new URL(path, "http://x").searchParams.get("search");
      const data = rows.filter((r) => r.companyName.toLowerCase().includes(search.toLowerCase()));
      return { data, meta: { page: 1, pageSize: 100, total: data.length } };
    });
    api.get.mockResolvedValue(KABAYAN);
  });

  it("lists companies with contact person and vacancy count", async () => {
    renderAt();
    const row = (await screen.findByText("Kabayan Mart")).closest("tr");
    expect(screen.getByRole("heading", { name: "Company Management", level: 1 })).toBeInTheDocument();
    expect(screen.queryByText("Client companies that request manpower from the agency.")).not.toBeInTheDocument(); // decision 35
    expect(within(row).getByText("Retail")).toBeInTheDocument();
    expect(within(row).getByText("Liza Santos")).toBeInTheDocument();
    expect(within(row).getByText("2")).toBeInTheDocument();
    expect(screen.getByText("Sari Foods")).toBeInTheDocument();
  });

  it("searches by name (TC-22)", async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByText("Sari Foods");

    await user.type(screen.getByLabelText("Search company name"), "kaba");

    await waitFor(() => expect(screen.queryByText("Sari Foods")).not.toBeInTheDocument());
    expect(screen.getByText("Kabayan Mart")).toBeInTheDocument();
    expect(api.list).toHaveBeenLastCalledWith("/admin/companies?search=kaba&pageSize=100");
  });

  it("shows a no-match state for a search with no results", async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByText("Kabayan Mart");
    await user.type(screen.getByLabelText("Search company name"), "zzz");
    expect(await screen.findByText("No matches")).toBeInTheDocument();
  });

  it("shows an empty state with Add company", async () => {
    rows = [];
    renderAt();
    expect(await screen.findByText("No companies yet")).toBeInTheDocument();
  });

  it("adds a company with every field (TC-20)", async () => {
    api.post.mockResolvedValue({ ...KABAYAN, companyId: "c3" });
    const user = userEvent.setup();
    renderAt();

    await user.click((await screen.findAllByRole("button", { name: "Add company" }))[0]);
    // decision 35: no dialog description; "(optional)" only on Website (the fields stay optional, see TC-21 below)
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Add company" })).toBeInTheDocument();
    expect(within(dialog).queryByText(/requests manpower|never see these details/)).not.toBeInTheDocument();
    expect(within(dialog).getAllByText(/\(optional\)/).map((el) => el.textContent)).toEqual(["Website (optional)"]);
    await fillCompany(user, {
      "Company name": "Kabayan Mart",
      Industry: "Retail",
      Description: "Grocery chain in Bulacan",
      "Website (optional)": "kabayanmart.com",
      Name: "Liza Santos",
      Position: "HR Manager",
      Email: "liza@kabayanmart.com",
      "Contact number": "0917-555-0101",
    });
    await user.click(screen.getByRole("button", { name: "Save company" }));
    await confirmSave(user, "Add Kabayan Mart?");

    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    expect(api.post).toHaveBeenCalledWith("/admin/companies", {
      companyName: "Kabayan Mart",
      industry: "Retail",
      description: "Grocery chain in Bulacan",
      website: "https://kabayanmart.com",
      contactPersonName: "Liza Santos",
      contactPersonPosition: "HR Manager",
      contactEmail: "liza@kabayanmart.com",
      contactNumber: "0917-555-0101",
    });
    expect(toast.success).toHaveBeenCalledWith("Company added");
  });

  it("shows required-field errors and keeps the dialog open", async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click((await screen.findAllByRole("button", { name: "Add company" }))[0]);
    await user.click(screen.getByRole("button", { name: "Save company" }));

    expect(await screen.findByText("Enter the company name")).toBeInTheDocument();
    expect(screen.getByText("Enter the contact email")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /^Add .*\?$/ })).not.toBeInTheDocument(); // decision 49: no confirm when invalid
    expect(api.post).not.toHaveBeenCalled();
  });

  it("decision 49: Save company asks first; Cancel sends nothing and keeps the form; confirming sends once", async () => {
    api.post.mockResolvedValue({ ...KABAYAN, companyId: "c3" });
    const user = userEvent.setup();
    renderAt();
    await user.click((await screen.findAllByRole("button", { name: "Add company" }))[0]);
    await fillCompany(user, { "Company name": "Kabayan Mart", Industry: "Retail", Name: "Liza Santos", Email: "liza@kabayanmart.com" });
    await user.click(screen.getByRole("button", { name: "Save company" }));

    const confirm = await screen.findByRole("dialog", { name: "Add Kabayan Mart?" });
    expect(confirm).toHaveTextContent("The company is added to the company list. Applicants never see the company.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add Kabayan Mart?" })).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Company name")).toHaveValue("Kabayan Mart");

    await user.click(screen.getByRole("button", { name: "Save company" }));
    await confirmSave(user, "Add Kabayan Mart?");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Company added"));
    expect(api.post).toHaveBeenCalledOnce();
  });

  it("shows a duplicate name under the Company name field (TC-21)", async () => {
    api.post.mockRejectedValue(
      new ApiError(409, "CONFLICT", "A company with this name already exists.", [
        { path: "companyName", message: "A company with this name already exists" },
      ]),
    );
    const user = userEvent.setup();
    renderAt();

    await user.click((await screen.findAllByRole("button", { name: "Add company" }))[0]);
    await fillCompany(user, {
      "Company name": "kabayan mart",
      Industry: "Retail",
      Name: "Liza Santos",
      Email: "liza@kabayanmart.com",
    });
    await user.click(screen.getByRole("button", { name: "Save company" }));
    await confirmSave(user, "Add kabayan mart?");

    const nameInput = screen.getByLabelText("Company name");
    await waitFor(() => expect(nameInput).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByText("A company with this name already exists")).toHaveAttribute("id", "companyName-error");
    expect(nameInput).toHaveValue("kabayan mart");
    expect(screen.queryByRole("dialog", { name: /Create a client account/ })).not.toBeInTheDocument(); // decision 70
  });

  it("opens the detail drawer with the contact person and the four counts (no Awaiting client, decision 40-1)", async () => {
    const user = userEvent.setup();
    const router = renderAt();

    await user.click(await screen.findByRole("button", { name: "View Kabayan Mart" }));

    expect(router.state.location.pathname).toBe("/admin/companies/c1");
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("HR Manager")).toBeInTheDocument();
    expect(within(drawer).getByText("Liza Santos")).toBeInTheDocument();
    for (const label of ["In agency interview", "Deployed", "Total endorsed"]) {
      expect(within(drawer).getByText(label)).toBeInTheDocument();
    }
    expect(within(drawer).queryByText("Hired")).not.toBeInTheDocument(); // decision 37C: hired = Deployed
    // decision 40-1: the API still sends awaitingClient (2), but the drawer shows no Awaiting client tile
    expect(within(drawer).queryByText("Awaiting client")).not.toBeInTheDocument();
    expect(within(drawer).getByText("Vacancies (1 open)")).toBeInTheDocument();
    expect(within(drawer).getByRole("link", { name: "kabayanmart.com" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(api.get).toHaveBeenCalledWith("/admin/companies/c1");
    // decision 36: the drawer title has no description line, and the drawer is not described by anything
    expect(within(drawer).getByRole("heading", { name: "Kabayan Mart" }).nextElementSibling).toBeNull();
    expect(within(drawer).queryByText("Company details and recruitment summary")).not.toBeInTheDocument();
    expect(drawer).not.toHaveAttribute("aria-describedby");
    // decision 62: a large centered dialog named by the company, not a right drawer; the header stays out of the scroll
    expect(drawer).toHaveAccessibleName("Kabayan Mart");
    expect(drawer).toHaveAttribute("data-layout", "centered");
    expect(drawer).not.toHaveAttribute("data-side");
    expect(drawer).toHaveClass("max-w-4xl", "max-h-[90dvh]");
    expect(drawer.querySelector('[data-slot="detail-dialog-body"]')).not.toContainElement(
      within(drawer).getByRole("heading", { name: "Kabayan Mart" }),
    );
  });

  it("edits a company from the table with the full record pre-filled", async () => {
    api.patch.mockResolvedValue({ ...KABAYAN, industry: "Supermarket" });
    const user = userEvent.setup();
    renderAt();

    await user.click(await screen.findByRole("button", { name: "Edit Kabayan Mart" }));
    expect(await screen.findByLabelText("Description")).toHaveValue("Grocery chain in Bulacan");
    await fillCompany(user, { Industry: "Supermarket" });
    await user.click(screen.getByRole("button", { name: "Save company" }));
    await confirmSave(user, "Save the changes to Kabayan Mart?");

    await waitFor(() => expect(api.patch).toHaveBeenCalledOnce());
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe("/admin/companies/c1");
    expect(body).toMatchObject({ industry: "Supermarket", website: "https://kabayanmart.com", contactNumber: "0917-555-0101" });
    expect(toast.success).toHaveBeenCalledWith("Company updated");
  });
});

// Decision 59: the Client approval column and the drawer's "Requires client approval" (TC-195 onward).
describe("Client approval (decision 59)", () => {
  let detail;
  beforeEach(() => {
    vi.clearAllMocks();
    rows = [{ ...KABAYAN_ROW, requiresClientApproval: false }, { ...SARI_ROW, requiresClientApproval: true }];
    detail = { ...KABAYAN, requiresClientApproval: false, activeClientAccounts: 1 };
    api.list.mockImplementation(async () => ({ data: rows, meta: { page: 1, pageSize: 100, total: rows.length } }));
    api.get.mockImplementation(async () => detail);
  });

  // The PATCH answers like the API and the mocked database follows it, so a refetch shows the new state.
  function flagAnswers(withdrawn) {
    api.patch.mockImplementation(async (_path, { requiresClientApproval }) => {
      detail = { ...detail, requiresClientApproval };
      rows = rows.map((r) => (r.companyId === "c1" ? { ...r, requiresClientApproval } : r));
      return { companyId: "c1", requiresClientApproval, withdrawn };
    });
  }

  async function openDrawer(user) {
    renderAt();
    await user.click(await screen.findByRole("button", { name: "View Kabayan Mart" }));
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText("Requires client approval");
    return drawer;
  }

  it("the table has a Client approval column: Required, or a dash read as Not required", async () => {
    renderAt();
    const kabayan = (await screen.findByText("Kabayan Mart")).closest("tr");
    const sari = screen.getByText("Sari Foods").closest("tr");
    expect(screen.getByRole("columnheader", { name: "Client approval" })).toBeInTheDocument();
    expect(within(sari).getByText("Required")).toHaveClass("bg-info-soft", "text-info");
    expect(within(kabayan).queryByText("Required")).not.toBeInTheDocument();
    expect(within(kabayan).getByText("Not required")).toHaveClass("sr-only");
  });

  it("the drawer shows Off, the active client-account count and a link to Client accounts", async () => {
    const user = userEvent.setup();
    const drawer = await openDrawer(user);
    expect(within(drawer).getByText("Off")).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: "Turn on" })).toBeInTheDocument();
    expect(within(drawer).getByText("1 active client account")).toBeInTheDocument();
    // decision 70: the link opens Add client account with this company chosen
    expect(within(drawer).getByRole("link", { name: "Manage client accounts" })).toHaveAttribute(
      "href",
      "/admin/users?tab=clients&addFor=c1",
    );
  });

  it("decision 62: Turn on's confirm opens on top of the company dialog; Escape closes only the confirm and returns focus to Turn on", async () => {
    const user = userEvent.setup();
    const drawer = await openDrawer(user);
    const turnOn = within(drawer).getByRole("button", { name: "Turn on" });
    await user.click(turnOn);
    const confirm = await screen.findByRole("dialog", { name: "Turn on client approval for Kabayan Mart?" });
    expect(drawer.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(confirm).toContainElement(document.activeElement);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Turn on client approval/ })).not.toBeInTheDocument());
    expect(screen.getByRole("dialog", { name: "Kabayan Mart" })).toBe(drawer);
    await waitFor(() => expect(turnOn).toHaveFocus());
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("Turn on asks first with the owner text; Cancel sends nothing; confirming updates the badge and the table without a reload", async () => {
    const user = userEvent.setup();
    flagAnswers(0);
    const drawer = await openDrawer(user);
    await user.click(within(drawer).getByRole("button", { name: "Turn on" }));
    let confirm = await screen.findByRole("dialog", { name: "Turn on client approval for Kabayan Mart?" });
    expect(confirm).toHaveTextContent(
      "Vacancies of Kabayan Mart must be approved by the client before they are published. Published vacancies are not affected.",
    );
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Turn on client approval/ })).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();

    await user.click(within(drawer).getByRole("button", { name: "Turn on" }));
    confirm = await screen.findByRole("dialog", { name: "Turn on client approval for Kabayan Mart?" });
    await user.click(within(confirm).getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/companies/c1/client-approval", { requiresClientApproval: true }));
    expect(api.patch).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith("Client approval turned on.");
    // the drawer and the table refresh from the server (no reload)
    expect(await within(drawer).findByText("On")).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: "Turn off" })).toBeInTheDocument();
    const kabayan = screen.getByText("Kabayan Mart", { selector: "p" }).closest("tr");
    await waitFor(() => expect(within(kabayan).getByText("Required")).toBeInTheDocument());
  });

  for (const [withdrawn, text] of [
    [0, "Client approval turned off."],
    [1, "Client approval turned off. 1 vacancy taken back."],
    [3, "Client approval turned off. 3 vacancies taken back."],
  ]) {
    it(`Turn off asks first with the owner text; ${withdrawn} taken back → "${text}"`, async () => {
      const user = userEvent.setup();
      detail = { ...detail, requiresClientApproval: true };
      rows = rows.map((r) => (r.companyId === "c1" ? { ...r, requiresClientApproval: true } : r));
      flagAnswers(withdrawn);
      const drawer = await openDrawer(user);
      expect(within(drawer).getByText("On")).toBeInTheDocument();
      await user.click(within(drawer).getByRole("button", { name: "Turn off" }));
      const confirm = await screen.findByRole("dialog", { name: "Turn off client approval for Kabayan Mart?" });
      expect(within(confirm).getByText("Vacancies waiting for or approved by the client are taken back; the client is told in VERA.")).toBeInTheDocument();
      await user.click(within(confirm).getByRole("button", { name: "Turn off" }));
      await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/companies/c1/client-approval", { requiresClientApproval: false }));
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith(text));
      expect(toast.success).toHaveBeenCalledOnce();
      expect(await within(drawer).findByText("Off")).toBeInTheDocument();
    });
  }

  it("an API error stays in the confirm dialog", async () => {
    const user = userEvent.setup();
    api.patch.mockRejectedValue(new ApiError(404, "NOT_FOUND", "Company not found."));
    const drawer = await openDrawer(user);
    await user.click(within(drawer).getByRole("button", { name: "Turn on" }));
    const confirm = await screen.findByRole("dialog", { name: "Turn on client approval for Kabayan Mart?" });
    await user.click(within(confirm).getByRole("button", { name: "Turn on" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("Company not found.");
    expect(toast.success).not.toHaveBeenCalled();
  });
});

// Decision 70: after Add company succeeds, "Create a client account for {company}?" (Yes / Not now); never after an edit.
describe("Client account offer after Add company (decision 70)", () => {
  const OFFER = "Create a client account for Kabayan Mart?";

  beforeEach(() => {
    vi.clearAllMocks();
    rows = [KABAYAN_ROW, SARI_ROW];
    api.list.mockImplementation(async () => ({ data: rows, meta: { page: 1, pageSize: 100, total: rows.length } }));
    api.get.mockResolvedValue(KABAYAN);
    api.post.mockResolvedValue({ ...KABAYAN, companyId: "c3" });
  });

  afterEach(() => {
    delete window.matchMedia;
  });

  async function addCompany(user) {
    const router = renderAt();
    await user.click((await screen.findAllByRole("button", { name: "Add company" }))[0]);
    await fillCompany(user, { "Company name": "Kabayan Mart", Industry: "Retail", Name: "Liza Santos", Email: "liza@kabayanmart.com" });
    await user.click(screen.getByRole("button", { name: "Save company" }));
    await confirmSave(user, "Add Kabayan Mart?");
    const offer = await screen.findByRole("dialog", { name: OFFER });
    return { router, offer };
  }

  it("asks after a successful create; Yes opens User Management → Add client account for the new company", async () => {
    const user = userEvent.setup();
    const { router, offer } = await addCompany(user);
    expect(toast.success).toHaveBeenCalledWith("Company added");
    expect(screen.queryByRole("dialog", { name: "Add company" })).not.toBeInTheDocument(); // the form closed
    expect(screen.queryByLabelText("Company name")).not.toBeInTheDocument();
    expect(offer).toHaveTextContent(
      "Yes opens Add client account in User Management with Kabayan Mart chosen. Nothing is created until you save it there; you can also add one later.",
    );
    // the two answers, then the dialog's own × (Close)
    expect(within(offer).getAllByRole("button").map((b) => b.textContent)).toEqual(["Not now", "Yes", "Close"]);

    await user.click(within(offer).getByRole("button", { name: "Yes" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/users"));
    expect(router.state.location.search).toBe("?tab=clients&addFor=c3");
    expect(screen.getByText("User Management page")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledOnce();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("Not now (or Escape) closes it and stays on the Company List; nothing else is sent", async () => {
    const user = userEvent.setup();
    const { router, offer } = await addCompany(user);
    await user.click(within(offer).getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: OFFER })).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe("/admin/companies");
    expect(router.state.location.search).toBe("");
    expect(screen.getByText("Sari Foods")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledOnce();
    expect(api.patch).not.toHaveBeenCalled();

    // Escape is the same as Not now
    await user.click((await screen.findAllByRole("button", { name: "Add company" }))[0]);
    await fillCompany(user, { "Company name": "Kabayan Mart", Industry: "Retail", Name: "Liza Santos", Email: "liza@kabayanmart.com" });
    await user.click(screen.getByRole("button", { name: "Save company" }));
    await confirmSave(user, "Add Kabayan Mart?");
    await screen.findByRole("dialog", { name: OFFER });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: OFFER })).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe("/admin/companies");
  });

  it("editing a company never offers a client account", async () => {
    api.patch.mockResolvedValue({ ...KABAYAN, industry: "Supermarket" });
    const user = userEvent.setup();
    const router = renderAt();
    await user.click(await screen.findByRole("button", { name: "Edit Kabayan Mart" }));
    expect(await screen.findByLabelText("Description")).toHaveValue("Grocery chain in Bulacan");
    await fillCompany(user, { Industry: "Supermarket" });
    await user.click(screen.getByRole("button", { name: "Save company" }));
    await confirmSave(user, "Save the changes to Kabayan Mart?");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Company updated"));
    await waitFor(() => expect(screen.queryByLabelText("Company name")).not.toBeInTheDocument());
    expect(screen.queryByRole("dialog", { name: /Create a client account/ })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/companies");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("decision 61: on a phone the offer opens as a bottom sheet", async () => {
    window.matchMedia = vi.fn((query) => ({
      matches: query === PHONE_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const user = userEvent.setup();
    const { offer } = await addCompany(user);
    expect(offer).toHaveAttribute("data-side", "bottom");
    expect(within(offer).getByRole("button", { name: "Yes" })).toBeInTheDocument();
    expect(within(offer).getByRole("button", { name: "Not now" })).toBeInTheDocument();
  });
});
