// Endorsement Management (S16; FR-END-05..09, BR-17, BR-19, BR-22): the vacancy cards and the vacancy page (decision
// 39-3: no Candidates tab and no Create endorsement; Notify on the Ranking tab creates each batch).
// Item 81: the list has no view tabs (decision 71's old ?view= addresses redirect, replace).
// Item 85 (owner): the vacancy page IS the board (no List | Board switch; any query replaces itself). The client-step
// dialogs, the stage moves and each applicant's information are tested through the board (Board.test.jsx). An archived
// vacancy shows its endorsements read-only here (decision 37C's stage tracker, the batches with their Printable page).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), download: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { default: Endorsements } = await import("./Endorsements");
const { default: EndorsementVacancy } = await import("./EndorsementVacancy");

const V = "v1";
const item = (overrides) => ({
  itemId: "i1", applicationId: "a1", applicantName: "Ana Cruz", applicantType: "experienced", status: "endorsed", rank: 1,
  finalScore: 78.41, outcome: "pending", clientInterviewAt: null, outcomeRemarks: null, outcomeRecordedAt: null, ...overrides,
});

let view;

function renderAt(path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/endorsements", element: <Endorsements /> },
      { path: "/admin/endorsements/:vacancyId", element: <EndorsementVacancy /> },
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

/** GET /api/admin/board?vacancyId=v1 (no endorsed card). */
const BOARD = {
  vacancy: { vacancyId: V, jobTitle: "Cashier", companyId: "c1", companyName: "Kabayan Mart", status: "closed", slotsNeeded: 2, hiredCount: 0 },
  vacancies: [],
  clients: [],
  cities: [],
  applicantCount: 0,
  columns: [],
};
const boardGets = () => api.get.mock.calls.map(([p]) => p).filter((p) => p.startsWith("/admin/board"));

beforeEach(() => {
  vi.clearAllMocks();
  view = {
    vacancy: { vacancyId: V, jobTitle: "Cashier", companyName: "Kabayan Mart", status: "closed", slotsNeeded: 2, endorsementCount: 4, hiredCount: 0, passedCount: 1 },
    endorsements: [],
  };
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/endorsements") {
      return [{ vacancyId: V, jobTitle: "Cashier", companyName: "Kabayan Mart", status: "endorsing", slotsNeeded: 2, endorsementCount: 4, endorsed: 3, hired: 1 }];
    }
    if (path === `/admin/endorsements/${V}`) return view;
    if (path === `/admin/board?vacancyId=${V}`) return BOARD;
    throw new Error(`unexpected ${path}`);
  });
});

describe("Endorsement Management list", () => {
  it("shows each vacancy with its endorsed and deployed counts (decision 39-3: no to-endorse count)", async () => {
    // item 81: the page is the list only (no Board · Outcomes tabs, no board request)
    renderAt("/admin/endorsements");
    const card = await screen.findByRole("link", { name: "Endorsements for Cashier at Kabayan Mart" });
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(boardGets()).toEqual([]);
    expect(card).toHaveAttribute("href", `/admin/endorsements/${V}`);
    expect(within(card).queryByText("To endorse")).not.toBeInTheDocument();
    expect(within(card).getAllByRole("term").map((t) => t.textContent)).toEqual(["Endorsed", "Deployed"]);
    expect(within(card).getByText("Endorsed").nextElementSibling).toHaveTextContent("3");
    expect(within(card).getByText("Deployed").nextElementSibling).toHaveTextContent("1 of 2"); // decision 37C: hired = Deployed
    expect(within(card).queryByText("Hired")).not.toBeInTheDocument();
    expect(within(card).getByText("Endorsing")).toBeInTheDocument();
    // decision 36: the page header has no description
    const heading = screen.getByRole("heading", { name: "Endorsement Management", level: 1 });
    expect(heading.nextElementSibling).toBeNull();
    expect(screen.queryByText(/Create the endorsement from the applicants who confirmed/)).not.toBeInTheDocument();
  });

  it("item 85: decision 71's ?view=board&vacancyId=X → X's endorsement page, the board (replace, no ?view)", async () => {
    const router = renderAt(`/admin/endorsements?view=board&vacancyId=${V}&companyId=c1`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/endorsements/${V}`));
    expect(router.state.location.search).toBe("");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(await screen.findByRole("region", { name: "Endorsed / Final interview, 0" })).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(boardGets()).toEqual([`/admin/board?vacancyId=${V}`]);
    expect(api.get.mock.calls.map(([p]) => p)).not.toContain("/admin/endorsements"); // the list is never loaded
  });

  it.each([
    "/admin/endorsements?view=outcomes",
    "/admin/endorsements?view=board",
    `/admin/endorsements?vacancyId=${V}`,
    "/admin/endorsements?view=nonsense",
    "/admin/endorsements?companyId=c1&cityCode=0301402000&search=ana",
    "/admin/endorsements?view=board&list=notApplied",
  ])("item 81: %s → the plain list (replace), no board request", async (path) => {
    const router = renderAt(path);
    expect(await screen.findByRole("link", { name: "Endorsements for Cashier at Kabayan Mart" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/admin/endorsements");
    expect(router.state.location.search).toBe("");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(boardGets()).toEqual([]);
  });
});

describe("Endorsement vacancy page (item 85: the board only)", () => {
  it("shows the header card and the board directly: no tabs, no Candidates, no Create endorsement, no List batches", async () => {
    view.endorsements = [{ endorsementId: "e1", sentAt: "2030-10-10T06:00:00.000Z", items: [item({ status: "final_interview_scheduled" })] }];
    renderAt(`/admin/endorsements/${V}`);
    expect(await screen.findByRole("heading", { name: "Cashier", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Kabayan Mart · 0 of 2 slots filled")).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Endorsed / Final interview, 0" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^Endorsement sent / })).not.toBeInTheDocument();
    expect(screen.queryByText(/Candidates|for endorsement$|Nobody to endorse yet/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Create endorsement/ })).not.toBeInTheDocument();
    expect(boardGets()).toEqual([`/admin/board?vacancyId=${V}`]);
    expect(api.post).not.toHaveBeenCalled();
  });

  it.each(["?view=board", "?view=list", "?view=list&tab=outcomes"])("item 85: %s replaces itself with the bare page (the board)", async (query) => {
    const router = renderAt(`/admin/endorsements/${V}${query}`);
    expect(await screen.findByRole("region", { name: "Endorsed / Final interview, 0" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/admin/endorsements/${V}`);
    expect(router.state.location.search).toBe("");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("decision 71: Back opens the list (not the board)", async () => {
    const user = userEvent.setup();
    renderAt(`/admin/endorsements/${V}`);
    await screen.findByRole("heading", { name: "Cashier", level: 1 });
    expect(screen.getByRole("link", { name: "Endorsement Management" })).toHaveAttribute("href", "/admin/endorsements");
    expect(screen.queryByRole("link", { name: "View on the board" })).not.toBeInTheDocument(); // decision 71's link
    await user.click(screen.getByRole("link", { name: "Endorsement Management" }));
    expect(await screen.findByRole("link", { name: "Endorsements for Cashier at Kabayan Mart" })).toBeInTheDocument();
  });
});

describe("item 85: an archived vacancy, read-only (the board lists published vacancies only)", () => {
  beforeEach(() => {
    view.vacancy.status = "archived";
    view.endorsements = [
      {
        endorsementId: "e1",
        sentAt: "2030-10-10T06:00:00.000Z",
        items: [
          item(), // endorsed
          item({ itemId: "i2", applicationId: "a2", applicantName: "Ben Reyes", rank: 2, status: "for_orientation", clientInterviewAt: "2030-10-15T02:00:00.000Z" }),
          item({ itemId: "i3", applicationId: "a3", applicantName: "Cora Lim", rank: 3, status: "hired", outcome: "hired", outcomeRemarks: "Started on Dec 1." }),
          item({
            itemId: "i4", applicationId: "a4", applicantName: "Dan Uy", rank: 4, status: "final_interview_scheduled",
            clientInterviewAt: "2030-10-20T01:30:00.000Z", finalInterviewDetails: "Bring two valid IDs.",
          }),
          item({ itemId: "i5", applicationId: "a5", applicantName: "Eve Tan", rank: 5, status: "for_training", applicantType: "first_time" }),
          item({ itemId: "i6", applicationId: "a6", applicantName: "Fay Go", rank: 6, status: "for_requirements" }),
        ],
      },
    ];
  });

  // the applicant rows (each row also holds the stage tracker's own list)
  const rowsOf = (batch) => within(batch).getAllByRole("listitem").filter((li) => !li.closest("ol"));
  const stages = (row) => {
    const tracker = within(row).getByRole("list", { name: "Client stages" });
    return within(tracker)
      .getAllByRole("listitem")
      .map((li) => `${li.textContent}${li.getAttribute("aria-current") === "step" ? " [current]" : ""}`);
  };

  it("?view=board replaces itself; the batches with their information and Printable page; no buttons, no board request", async () => {
    const router = renderAt(`/admin/endorsements/${V}?view=board`);
    const batch = await screen.findByRole("region", { name: /^Endorsement sent / });
    expect(router.state.location.search).toBe("");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(boardGets()).toEqual([]);
    expect(screen.queryAllByRole("button")).toEqual([]); // read-only: nothing to move
    const [ana, ben, cora, dan, eve] = rowsOf(batch);
    expect(ana).toHaveTextContent("#1 Ana Cruz");
    expect(eve).toHaveTextContent("First-time");
    expect(ben).toHaveTextContent(/Final interview .+ \(Philippine time\)/);
    expect(dan).toHaveTextContent(/Final interview .+ \(Philippine time\)/);
    expect(within(dan).getByText("Instructions: Bring two valid IDs.")).toBeInTheDocument();
    expect(within(cora).getByText("Remarks: Started on Dec 1.")).toBeInTheDocument();
    expect(within(batch).getAllByText("Waiting for the client")).toHaveLength(5);
    expect(within(cora).getAllByText("Deployed").length).toBeGreaterThan(0);
    expect(within(batch).getByRole("link", { name: "Printable page" })).toHaveAttribute("href", `/admin/endorsements/${V}/print/e1`);
    expect(screen.queryByText("Download packet")).not.toBeInTheDocument(); // decision 33
  });

  it("item 89: the archived view is unchanged: the batches in the page flow, no board row, no column scroll boxes", async () => {
    renderAt(`/admin/endorsements/${V}`);
    const batch = await screen.findByRole("region", { name: /^Endorsement sent / });
    expect(rowsOf(batch)).toHaveLength(6);
    expect(document.querySelector("[data-board-row]")).toBeNull();
    expect(document.querySelectorAll('[data-slot="board-scroll"]')).toHaveLength(0);
    expect(batch.closest("[data-slot]")).toBeNull();
    expect(boardGets()).toEqual([]);
  });

  it("decision 37C: the stage tracker shows the fixed order with the current stage highlighted", async () => {
    renderAt(`/admin/endorsements/${V}`);
    const batch = await screen.findByRole("region", { name: /^Endorsement sent / });
    const [ana, ben, cora, dan, eve, fay] = rowsOf(batch);
    const order = ["Final interview", "For training", "For requirements", "For orientation", "Deployed"];
    expect(stages(ana)).toEqual(order); // endorsed: no stage reached yet
    expect(stages(dan)).toEqual(["Final interview [current]", ...order.slice(1)]);
    expect(stages(eve)).toEqual(["Final interview (done)", "For training [current]", ...order.slice(2)]);
    expect(stages(fay)).toEqual(["Final interview (done)", "For training (done)", "For requirements [current]", ...order.slice(3)]);
    expect(stages(ben)).toEqual(["Final interview (done)", "For training (done)", "For requirements (done)", "For orientation [current]", "Deployed"]);
    expect(stages(cora)).toEqual(order.map((s) => `${s} (done)`));
  });

  it("a batch whose applicants all left keeps its header and Printable page; no endorsement at all → the empty state's title only", async () => {
    view.endorsements = [{ endorsementId: "e9", sentAt: "2030-10-09T06:00:00.000Z", items: [] }];
    renderAt(`/admin/endorsements/${V}`);
    const batch = await screen.findByRole("region", { name: /^Endorsement sent / });
    expect(within(batch).getByText("No applicant from this endorsement is still with the client.")).toBeInTheDocument();
    expect(within(batch).getByRole("link", { name: "Printable page" })).toHaveAttribute("href", `/admin/endorsements/${V}/print/e9`);
    expect(within(batch).queryAllByRole("button")).toEqual([]);
  });

  it("decision 36: no endorsement yet → the empty state is its title only (no board request)", async () => {
    view.endorsements = [];
    renderAt(`/admin/endorsements/${V}`);
    const empty = await screen.findByText("No endorsement yet");
    expect(empty.nextElementSibling).toBeNull();
    expect(screen.queryByText(/Create the endorsement from the Candidates tab/)).not.toBeInTheDocument();
    expect(boardGets()).toEqual([]);
  });
});
