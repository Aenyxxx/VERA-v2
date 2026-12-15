// Decision 59 (client-approve-vacancies.pdf; TC-195 onward): the client's "Approve job vacancies" page — tabs with
// counts, the list, the detail (only what the client approves), Request changes / Approve vacancy (each asks first),
// read-only Approved / Sent back, notice links, refresh after a decision, phones.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: ApproveVacancies } = await import("./ApproveVacancies");

const row = (vacancyId, jobTitle, approvalStatus, over = {}) => ({
  vacancyId,
  jobTitle,
  deploymentLocation: "Baliuag, Bulacan",
  slotsNeeded: 3,
  approvalStatus,
  sentAt: "2026-10-28T02:00:00.000Z",
  decidedAt: approvalStatus === "pending" ? null : "2026-10-29T02:00:00.000Z",
  ...over,
});
const detailOf = (r, over = {}) => ({
  vacancyId: r.vacancyId,
  jobTitle: r.jobTitle,
  employmentType: "Full-time",
  deploymentLocation: r.deploymentLocation,
  slotsNeeded: r.slotsNeeded,
  jobDescription: "Handles customer payments at the store counter.",
  keyResponsibilities: ["Process cash and card payments", "Greet and assist customers at the counter"],
  requiredSkills: ["Cashiering", "POS operation", "Cash handling"],
  experienceRequirement: "Previous work as a cashier.",
  minAge: 18,
  maxAge: 35,
  genderRequirement: "any",
  minEducationLevel: null,
  minHeightCm: null,
  approvalStatus: r.approvalStatus,
  sentAt: r.sentAt,
  decidedAt: r.decidedAt,
  latestComment: null,
  ...over,
});

let lists; // tab → rows
let details; // vacancyId → detail (missing = 404)

function serve() {
  api.list.mockImplementation(async (path) => {
    const tab = new URLSearchParams(path.split("?")[1]).get("tab");
    return {
      data: lists[tab],
      meta: { counts: { pending: lists.pending.length, approved: lists.approved.length, changesRequested: lists.changes_requested.length } },
    };
  });
  api.get.mockImplementation(async (path) => {
    const id = path.split("/").at(-1);
    if (!details[id]) throw new ApiError(404, "NOT_FOUND", "Vacancy not found.");
    return details[id];
  });
}

function renderAt(path = "/client") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/client", element: <ApproveVacancies /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const CASHIER = row("v1", "Cashier", "pending");
const STOCK = row("v2", "Stock Clerk", "pending", { slotsNeeded: 1, sentAt: "2026-10-27T02:00:00.000Z" });
const BAGGER = row("v3", "Bagger", "approved");
const CREW = row("v4", "Store Crew", "changes_requested");

beforeEach(() => {
  vi.clearAllMocks();
  lists = { pending: [CASHIER, STOCK], approved: [BAGGER], changes_requested: [CREW] };
  details = {
    v1: detailOf(CASHIER),
    v2: detailOf(STOCK, { minAge: null, maxAge: null, genderRequirement: "female", minEducationLevel: "college_graduate", minHeightCm: 157.5 }),
    v3: detailOf(BAGGER, { latestComment: "Looks good." }),
    v4: detailOf(CREW, { latestComment: "Please add the night shift." }),
  };
  serve();
});

const panel = () => screen.getByRole("article");
const tabs = () => screen.getAllByRole("tab").map((t) => t.textContent);

describe("Approve job vacancies", () => {
  it("the heading, the tabs with counts, the list rows and the note", async () => {
    renderAt();
    expect(screen.getByRole("heading", { name: "Approve job vacancies", level: 1 })).toBeInTheDocument();
    expect(
      screen.getByText("Confiable Manpower Solutions prepared these vacancies for you. Check each one before it is published."),
    ).toBeInTheDocument();
    await waitFor(() => expect(tabs()).toEqual(["Needs approval · 2", "Approved · 1", "Sent back · 1"]));
    expect(screen.getByRole("tab", { name: "Needs approval · 2" })).toHaveAttribute("aria-selected", "true");
    const list = screen.getByRole("list", { name: "Needs approval vacancies" });
    const [cashier, stock] = within(list).getAllByRole("listitem");
    expect(cashier).toHaveTextContent("Cashier");
    expect(cashier).toHaveTextContent("Waiting for you");
    expect(cashier).toHaveTextContent("Baliuag, Bulacan · 3 slots");
    expect(cashier).toHaveTextContent("Sent Oct 28, 2026");
    expect(stock).toHaveTextContent("1 slot");
    expect(screen.getByText("You can only see and approve job vacancies here. Applicants and interviews are handled by the agency.")).toBeInTheDocument();
    expect(api.list).toHaveBeenCalledWith("/client/vacancies?tab=pending");
  });

  it("decision 67: a vacancy without cities (no location line) shows only the slots, with no stray separator", async () => {
    const ANYWHERE = row("v5", "Utility Crew", "pending", { deploymentLocation: null, slotsNeeded: 1 });
    lists.pending = [ANYWHERE];
    details.v5 = detailOf(ANYWHERE);
    renderAt();
    const [item] = within(await screen.findByRole("list", { name: "Needs approval vacancies" })).getAllByRole("listitem");
    expect(within(item).getByText("1 slot")).toBeInTheDocument(); // exactly "1 slot", not " · 1 slot"
    expect(await screen.findByRole("article")).toHaveTextContent("Full-time · 1 slot");
  });

  it("the first vacancy opens on the right: only the client's fields (bullets, chips, qualifications)", async () => {
    renderAt();
    const article = await screen.findByRole("article");
    expect(within(article).getByRole("heading", { name: "Cashier" })).toBeInTheDocument();
    expect(article).toHaveTextContent("Full-time · Baliuag, Bulacan · 3 slots");
    expect(within(article).getByText("Waiting for your approval")).toBeInTheDocument();
    expect(within(article).getByText("Process cash and card payments").tagName).toBe("LI");
    expect(within(within(article).getByRole("list", { name: "Required skills" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Cashiering", "POS operation", "Cash handling",
    ]);
    // item 77: tidy columns, 2 at most (the block is half the panel from md)
    expect(within(article).getByRole("list", { name: "Required skills" })).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2");
    expect(within(article).getByRole("list", { name: "Required skills" })).not.toHaveClass("lg:grid-cols-3");
    const qualifications = (label) => within(article).getByText(label).nextElementSibling.textContent;
    expect(qualifications("Age")).toBe("18 to 35");
    expect(qualifications("Gender")).toBe("Any");
    expect(qualifications("Education")).toBe("Any");
    expect(qualifications("Height")).toBe("Not required");
    // never an applicant, score or pipeline field
    expect(article).not.toHaveTextContent(/applicant cap|threshold|passing score|weight|shortlist|pool/i);
    expect(api.get).toHaveBeenCalledWith("/client/vacancies/v1");
    expect(api.get.mock.calls.concat(api.list.mock.calls).every(([p]) => p.startsWith("/client/"))).toBe(true);
  });

  it("other qualification texts: Any age, Female only, the education label, the height in cm", async () => {
    const user = userEvent.setup();
    const router = renderAt();
    await user.click(await screen.findByRole("button", { name: /Stock Clerk/ }));
    expect(router.state.location.search).toBe("?tab=pending&vacancyId=v2");
    await waitFor(() => expect(within(panel()).getByRole("heading", { name: "Stock Clerk" })).toBeInTheDocument());
    const q = (label) => within(panel()).getByText(label).nextElementSibling.textContent;
    expect(q("Age")).toBe("Any");
    expect(q("Gender")).toBe("Female only");
    expect(q("Education")).toBe("College graduate");
    expect(q("Height")).toBe("157.5 cm");
    expect(screen.getByRole("button", { name: /Stock Clerk/ })).toHaveAttribute("aria-current", "true");
  });

  it("Request changes: under 5 characters or over 1000 → a message and nothing sent", async () => {
    const user = userEvent.setup();
    renderAt();
    await screen.findByRole("article");
    const box = screen.getByLabelText("Comments for the agency (needed only if you ask for changes)");
    await user.click(screen.getByRole("button", { name: "Request changes" }));
    expect(await screen.findByText("Write at least 5 characters.")).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");
    await user.type(box, "  abcd  "); // 4 characters after trimming
    await user.click(screen.getByRole("button", { name: "Request changes" }));
    expect(await screen.findByText("Write at least 5 characters.")).toBeInTheDocument();
    await user.clear(box);
    await user.click(box);
    await user.paste("x".repeat(1001));
    await user.click(screen.getByRole("button", { name: "Request changes" }));
    expect(await screen.findByText("Keep the comment under 1000 characters.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("Request changes asks first; Cancel sends nothing; confirming sends the trimmed comment once and refreshes list, counts and detail", async () => {
    const user = userEvent.setup();
    api.post.mockImplementation(async () => {
      lists = { pending: [STOCK], approved: [BAGGER], changes_requested: [CREW, { ...CASHIER, approvalStatus: "changes_requested" }] };
      details.v1 = { ...details.v1, approvalStatus: "changes_requested", latestComment: "Please add the night shift." };
      return details.v1;
    });
    const router = renderAt();
    await screen.findByRole("article");
    await user.type(screen.getByLabelText(/Comments for the agency/), "  Please add the night shift.  ");
    await user.click(screen.getByRole("button", { name: "Request changes" }));
    let confirm = await screen.findByRole("dialog", { name: "Send Cashier back to the agency?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Request changes" }));
    confirm = await screen.findByRole("dialog", { name: "Send Cashier back to the agency?" });
    const listCalls = api.list.mock.calls.length;
    await user.click(within(confirm).getByRole("button", { name: "Request changes" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/client/vacancies/v1/request-changes", { comment: "Please add the night shift." }),
    );
    expect(api.post).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith("Cashier was sent back to the agency.");
    // the counts and the list refresh without a reload; the next pending vacancy is selected
    await waitFor(() => expect(tabs()).toEqual(["Needs approval · 1", "Approved · 1", "Sent back · 2"]));
    expect(api.list.mock.calls.length).toBeGreaterThan(listCalls);
    expect(router.state.location.search).toBe("?tab=pending");
    await waitFor(() => expect(within(panel()).getByRole("heading", { name: "Stock Clerk" })).toBeInTheDocument());
  });

  it("Approve asks first; the comment is optional (blank = none); sent once", async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValue({ ...details.v1, approvalStatus: "approved" });
    renderAt();
    await screen.findByRole("article");
    await user.click(screen.getByRole("button", { name: "Approve vacancy" }));
    const confirm = await screen.findByRole("dialog", { name: "Approve Cashier?" });
    await user.click(within(confirm).getByRole("button", { name: "Approve vacancy" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/client/vacancies/v1/approve", { comment: undefined }));
    expect(api.post).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith("You approved Cashier.");
  });

  it("Approve with a comment sends it trimmed; over 1000 characters is refused before asking", async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValue({ ...details.v1, approvalStatus: "approved" });
    renderAt();
    await screen.findByRole("article");
    const box = screen.getByLabelText(/Comments for the agency/);
    await user.click(box);
    await user.paste("y".repeat(1001));
    await user.click(screen.getByRole("button", { name: "Approve vacancy" }));
    expect(await screen.findByText("Keep the comment under 1000 characters.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.clear(box);
    await user.type(box, " Thank you ");
    await user.click(screen.getByRole("button", { name: "Approve vacancy" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Approve Cashier?" })).getByRole("button", { name: "Approve vacancy" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/client/vacancies/v1/approve", { comment: "Thank you" }));
  });

  it("a 409 (taken back meanwhile) stays in the dialog and the list refreshes", async () => {
    const user = userEvent.setup();
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "This vacancy is no longer waiting for your approval."));
    renderAt();
    await screen.findByRole("article");
    await user.click(screen.getByRole("button", { name: "Approve vacancy" }));
    const confirm = await screen.findByRole("dialog", { name: "Approve Cashier?" });
    const listCalls = api.list.mock.calls.length;
    await user.click(within(confirm).getByRole("button", { name: "Approve vacancy" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("This vacancy is no longer waiting for your approval.");
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(listCalls));
    expect(toast.success).not.toHaveBeenCalled();
  });

  for (const [tabName, title, badge, comment, decided] of [
    ["Approved · 1", "Bagger", "Approved Oct 29, 2026", "Looks good.", "Approved on Oct 29, 2026"],
    ["Sent back · 1", "Store Crew", "Sent back Oct 29, 2026", "Please add the night shift.", "Sent back on Oct 29, 2026"],
  ]) {
    it(`${tabName.split(" ·")[0]}: read-only with the decision date and the client's comment`, async () => {
      const user = userEvent.setup();
      renderAt();
      await user.click(await screen.findByRole("tab", { name: tabName }));
      await waitFor(() => expect(within(panel()).getByRole("heading", { name: title })).toBeInTheDocument());
      expect(within(panel()).getByText(badge)).toBeInTheDocument();
      expect(within(panel()).getByText(comment)).toBeInTheDocument();
      expect(within(panel()).getByText(decided)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Approve vacancy" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Request changes" })).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/Comments for the agency/)).not.toBeInTheDocument();
    });
  }

  it("a notice link without a tab opens the tab of the vacancy's state", async () => {
    renderAt("/client?vacancyId=v3");
    await waitFor(() => expect(screen.getByRole("tab", { name: "Approved · 1" })).toHaveAttribute("aria-selected", "true"));
    expect(within(panel()).getByRole("heading", { name: "Bagger" })).toBeInTheDocument();
    expect(api.list).toHaveBeenCalledWith("/client/vacancies?tab=approved");
  });

  it("a vacancy taken back meanwhile (404): 'no longer waiting for you'", async () => {
    renderAt("/client?vacancyId=gone");
    expect(await screen.findByText("This vacancy is no longer waiting for you.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Needs approval/ })).toHaveAttribute("aria-selected", "true");
  });

  it("empty tab", async () => {
    lists.pending = [];
    renderAt();
    expect(await screen.findByText("Nothing waiting for you")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("loading, then an error with Try again", async () => {
    let fail = true;
    api.list.mockImplementation(async () => {
      if (fail) throw new ApiError(500, "INTERNAL", "boom");
      return { data: [], meta: { counts: { pending: 0, approved: 0, changesRequested: 0 } } };
    });
    const user = userEvent.setup();
    renderAt();
    expect(document.querySelector("[aria-busy=true]")).toBeInTheDocument();
    const retry = await screen.findByRole("button", { name: /try again/i });
    expect(screen.getByText("The vacancies could not be loaded")).toBeInTheDocument();
    fail = false;
    await user.click(retry);
    expect(await screen.findByText("Nothing waiting for you")).toBeInTheDocument();
  });
});

describe("phones (below lg)", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query) => ({
      matches: query === "(max-width: 1023.98px)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("the list first (no detail); picking a vacancy shows its detail with Back to list", async () => {
    const user = userEvent.setup();
    const router = renderAt();
    await user.click(await screen.findByRole("button", { name: /Cashier/ }));
    expect(await screen.findByRole("article")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Needs approval vacancies" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to list" }));
    expect(await screen.findByRole("list", { name: "Needs approval vacancies" })).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(router.state.location.search).toBe("?tab=pending");
  });
});
