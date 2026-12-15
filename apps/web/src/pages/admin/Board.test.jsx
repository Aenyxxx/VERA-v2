// Application board (decision 58, p13 / p15; A4, A18, A24). The board draws one vacancy's applications by stage from
// GET /api/admin/board and moves cards only through moves.js: a simple step waits 6 s behind Undo before the existing
// /advance request (Undo = nothing sent; a second move, the List switch or leaving the page sends it at once); a move
// with consequences opens its existing dialog (Cancel sends nothing); a refused move stays with its reason; a 409 after
// the commit shows the server's message and refetches. Desktop drags with the keyboard sensor (dnd-kit); phones use
// stage chips and "Move to…". Decision 74: the card's email, last update and Inactive badge, and the account menu
// (Deactivate / Activate with the existing dialog, Early reapply).
// Item 81 (adviser revision): the board is the Board view of each vacancy's endorsement page
// (/admin/endorsements/:vacancyId?view=board), so it is rendered through that page. Only the endorsement stages
// (Endorsed / Final interview … Deployed, Closed) and only endorsed applications (a Closed card needs its endorsement
// item). No vacancy, client or city pickers, no "Not applied to a job", no "Other jobs" (item 80: User Management).
import { BOARD_COLUMNS, boardColumnOf } from "@vera/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Link, Outlet, RouterProvider, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn(), patch: vi.fn(), download: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(() => "toast-id"), dismiss: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { ADMIN_NAV, navFor } = await import("@/layouts/navigation");
const { REASONS } = await import("@/features/board/moves");
const { default: EndorsementVacancy } = await import("./EndorsementVacancy");

const VACANCY_ID = "77777777-7777-4777-8777-777777777701";
const KABAYAN = "66666666-6666-4666-8666-666666666601";
const CLAYGO = "66666666-6666-4666-8666-666666666602";
const VACANCY = { vacancyId: VACANCY_ID, jobTitle: "Cashier", companyId: KABAYAN, companyName: "Kabayan Mart", status: "endorsing", slotsNeeded: 3, hiredCount: 1 };
const NO_BADGES = {
  belowThreshold: false,
  prescreenFailed: false,
  newResumeToVerify: false,
  changedAfterInterview: false,
  docsVerified: false,
  docsRequested: false,
  inviteSent: false,
  awaitingClient: false,
};

function card(applicationId, applicantName, status, extra = {}) {
  const { badges, ...rest } = extra;
  const first = applicantName.split(" ")[0].toLowerCase();
  return {
    applicationId,
    applicantId: `p-${first}`,
    applicantName,
    email: `${first}@vera.test`, // decision 74: the card's account fields
    photoUrl: null,
    applicantType: "experienced",
    appliedAt: "2026-11-28T02:00:00.000Z",
    lastUpdate: "2026-11-30T06:30:00.000Z",
    accountStatus: "active",
    deactivationReason: null,
    currentApplication: null,
    status,
    matchingScore: 71.5,
    finalScore: null,
    nextStep: null,
    interview: null,
    itemId: null,
    badges: { ...NO_BADGES, ...badges },
    ...rest,
  };
}

// on the board: the endorsed applications
const ANA = card("a-ana", "Ana Reyes", "final_interview_scheduled", { itemId: "item-ana", finalScore: 83.1, badges: { awaitingClient: true } });
const HANA = card("a-hana", "Hana Uy", "for_training", { itemId: "item-hana", finalScore: 80 });
const CARLA = card("a-carla", "Carla Tan", "for_orientation", { itemId: "item-carla", finalScore: 81 });
const JO = card("a-jo", "Jo Lee", "hired", { itemId: "item-jo", finalScore: 82, currentApplication: { status: "hired", jobTitle: "Cashier" } });
const KIM = card("a-kim", "Kim Sy", "not_hired", { itemId: "item-kim", finalScore: 79 }); // Closed after its endorsement
const LIA = card("a-lia", "Lia Go", "final_interview_scheduled", { finalScore: 78 }); // no endorsement item on file
// NOT on the board (item 81): the earlier stages and a closure before any endorsement (no item)
const BEN = card("a-ben", "Ben Cruz", "shortlisted", { nextStep: "schedule_interview", badges: { docsVerified: true } });
const DAN = card("a-dan", "Dan Lim", "waiting_pool", { matchingScore: 64 });
const EVA = card("a-eva", "Eva Sy", "below_threshold", { matchingScore: 34, badges: { belowThreshold: true } });
const FE = card("a-fe", "Fe Go", "dropped");
const GIL = card("a-gil", "Gil Ong", "interview_confirmed", {
  interview: { interviewId: "int-gil", status: "confirmed", scheduledAt: "2030-12-04T02:00:00.000Z", confirmDueAt: "2030-12-04T02:00:00.000Z" },
  badges: { inviteSent: true },
});
const HIDDEN = [BEN, DAN, EVA, FE, GIL];
const ALL = [ANA, HANA, CARLA, JO, KIM, LIA, ...HIDDEN];

function boardOf(cards = ALL, vacancy = VACANCY) {
  return {
    vacancy,
    vacancies: [{ vacancyId: VACANCY_ID, jobTitle: "Cashier", companyId: KABAYAN, companyName: "Kabayan Mart", status: "endorsing" }],
    clients: [
      { companyId: CLAYGO, companyName: "ClayGo" },
      { companyId: KABAYAN, companyName: "Kabayan Mart" },
    ],
    cities: [{ code: "0301402000", name: "City of Baliwag" }],
    applicantCount: cards.length,
    columns: BOARD_COLUMNS.map(({ id }) => {
      const inColumn = cards.filter((c) => boardColumnOf(c.status) === id);
      return { id, count: inColumn.length, cards: inColumn };
    }),
  };
}

/** GET /api/admin/endorsements/:vacancyId: the page's header and its List view (one batch). */
const ENDORSEMENT_VIEW = {
  vacancy: { vacancyId: VACANCY_ID, jobTitle: "Cashier", companyName: "Kabayan Mart", status: "endorsing", slotsNeeded: 3, endorsementCount: 4, hiredCount: 1, passedCount: 0 },
  endorsements: [
    {
      endorsementId: "e1",
      sentAt: "2030-10-10T06:00:00.000Z",
      items: [
        {
          itemId: "item-ana",
          applicationId: "a-ana",
          applicantName: "Ana Reyes",
          applicantType: "experienced",
          status: "final_interview_scheduled",
          rank: 1,
          finalScore: 83.1,
          outcome: "pending",
          clientInterviewAt: "2030-10-16T01:30:00.000Z",
          finalInterviewDetails: "Bring two valid IDs.",
          outcomeRemarks: null,
          outcomeRecordedAt: null,
        },
      ],
    },
  ],
};

let board;

/** The fake GET: the board, the endorsement page, and any extra path → its answer. */
function serveGet(extra = {}) {
  return async (path) => {
    if (path.startsWith("/admin/board")) return board;
    if (path === `/admin/endorsements/${VACANCY_ID}`) return ENDORSEMENT_VIEW;
    return extra[path] ?? null;
  };
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function renderBoard(path = `/admin/endorsements/${VACANCY_ID}?view=board`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <Outlet />
            <LocationProbe />
          </>
        ),
        children: [
          {
            path: "/admin/endorsements/:vacancyId",
            element: (
              <>
                <EndorsementVacancy />
                <Link to="/admin/elsewhere">Leave the board</Link>
              </>
            ),
          },
          { path: "/admin/elsewhere", element: <p>Another page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const result = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, router };
}

const BOARD_PATH = `/admin/board?vacancyId=${VACANCY_ID}`;
const boardCalls = () => api.get.mock.calls.filter(([p]) => p.startsWith("/admin/board"));
const column = (label) => screen.getByRole("region", { name: new RegExp(`^${label.replace(/[/]/g, "\\/")}, \\d+$`) });
const pendingToast = () => toast.info.mock.calls.find(([text]) => text.includes("Sending in"));
const ENDORSEMENT_LABELS = ["Endorsed / Final interview", "For training", "For requirements", "For orientation", "Deployed", "Closed"];

/** Opens a card's "Move to…" and chooses a target (desktop button or phone card). */
async function moveVia(user, name, choice) {
  await user.click(screen.getByRole("button", { name: `Move ${name} to…` }));
  const dialog = screen.getByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: new RegExp(choice) }));
}

/**
 * The same with fireEvent, for the fake-timer tests: userEvent goes through Testing Library's async wrapper, which
 * waits on a setTimeout(0) that Vitest's fake timers never run (it only advances Jest's), so the test would hang.
 */
function moveNow(name, choice) {
  fireEvent.click(screen.getByRole("button", { name: `Move ${name} to…` }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: new RegExp(choice) }));
}
const fakeTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

beforeEach(() => {
  vi.clearAllMocks();
  board = boardOf();
  api.get.mockImplementation(serveGet());
  api.post.mockResolvedValue({ status: "ok" });
  api.patch.mockResolvedValue({ status: "hired" });
});
afterEach(() => {
  vi.useRealTimers();
  delete window.matchMedia;
});

// ---------------------------------------------------------------- page, navigation, states

describe("Application board: page and states", () => {
  it("decision 71: no nav item of its own; HR and admin reach it through Endorsement Management", () => {
    for (const role of ["hr", "admin"]) {
      const nav = navFor(ADMIN_NAV, role);
      expect(nav.map((i) => i.label)).not.toContain("Application Board");
      expect(nav.some((i) => i.to.startsWith("/admin/board"))).toBe(false);
      expect(nav.find((i) => i.label === "Endorsement Management").to).toBe("/admin/endorsements");
      const labels = nav.map((i) => i.label);
      expect(labels[labels.indexOf("Resume Screening") + 1]).toBe("Interview Assessment");
    }
  });

  it("item 81: the vacancy's endorsement page shows its header and the List | Board switch (Board selected); the board asks for this vacancy only", async () => {
    renderBoard();
    expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cashier", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Application Board" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "Endorsement Management" })).not.toBeInTheDocument(); // decision 71's tabs
    const tabs = within(screen.getByRole("tablist", { name: "View" })).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["List", "Board"]);
    expect(screen.getByRole("tab", { name: "Board" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "List" })).toHaveAttribute("aria-selected", "false");
    // the Board view shows no batch; the page asks for its own endorsements and the board of this vacancy only
    expect(screen.queryByRole("region", { name: /^Endorsement sent / })).not.toBeInTheDocument();
    expect(boardCalls().map(([p]) => p)).toEqual([BOARD_PATH]);
    expect(api.get.mock.calls.map(([p]) => p).filter((p) => p.startsWith("/admin/endorsements"))).toEqual([`/admin/endorsements/${VACANCY_ID}`]);
  });

  it("item 81: no Vacancy, Client or City picker, no 'N applicants · M slots', no Not applied to a job, no Other jobs", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    expect(screen.queryByLabelText("Vacancy")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Client")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("City / Municipality")).not.toBeInTheDocument();
    expect(screen.queryByText(/applicants? · \d+ slots?/)).not.toBeInTheDocument();
    expect(screen.queryByText("Not applied to a job")).not.toBeInTheDocument();
    await user.type(screen.getByRole("searchbox", { name: "Search name or email" }), "zed@vera");
    expect(screen.queryByRole("region", { name: "Other jobs" })).not.toBeInTheDocument();
    expect(api.list).not.toHaveBeenCalled(); // no applicant list is searched any more
  });

  it("item 81: List shows the batches (view leaves the address, replace) without reloading the board; Board brings it back", async () => {
    const user = userEvent.setup();
    const { router } = renderBoard();
    await screen.findByText("Ana Reyes");
    await user.click(screen.getByRole("tab", { name: "List" }));
    expect(await screen.findByRole("region", { name: /^Endorsement sent / })).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent(new RegExp(`^/admin/endorsements/${VACANCY_ID}$`));
    expect(router.state.historyAction).toBe("REPLACE");
    expect(screen.queryByRole("region", { name: /^For training, \d+$/ })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "List" })).toHaveAttribute("aria-selected", "true");
    expect(boardCalls()).toHaveLength(1); // only the first load, before the switch

    await user.click(screen.getByRole("tab", { name: "Board" }));
    expect(screen.getByTestId("location")).toHaveTextContent(new RegExp(`^/admin/endorsements/${VACANCY_ID}\\?view=board$`));
    expect(router.state.historyAction).toBe("REPLACE");
    expect(await within(column("Endorsed / Final interview")).findByText("Ana Reyes")).toBeInTheDocument();
  });

  it("item 81: only the endorsement stages and the endorsed applications; badges and the final score; Closed is collapsed", async () => {
    const user = userEvent.setup();
    renderBoard();
    expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
    expect(boardCalls()[0][0]).toBe(BOARD_PATH);
    // exactly the six endorsement columns, in order; the earlier stages are not on any board
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(ENDORSEMENT_LABELS);
    expect(ENDORSEMENT_LABELS.map((label) => column(label))).toHaveLength(6);
    for (const label of ["Applied", "Shortlisted", "Initial interview", "Evaluated"]) {
      expect(screen.queryByRole("region", { name: new RegExp(`^${label}, \\d+$`) })).not.toBeInTheDocument();
    }
    expect(column("Endorsed / Final interview")).toHaveAccessibleName("Endorsed / Final interview, 2"); // Ana and Lia
    expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument();
    expect(within(column("Endorsed / Final interview")).getByText("Awaiting client")).toBeInTheDocument();
    expect(within(column("Endorsed / Final interview")).getByText("83.10%")).toBeInTheDocument(); // the stored final score, 2 dp
    expect(within(column("For training")).getByText("Hana Uy")).toBeInTheDocument();
    expect(within(column("For orientation")).getByText("Carla Tan")).toBeInTheDocument();
    expect(within(column("Deployed")).getByText("Jo Lee")).toBeInTheDocument();
    for (const hidden of HIDDEN) expect(screen.queryByText(hidden.applicantName)).not.toBeInTheDocument();
    // locked cards (Deployed, Closed): no handle, no Move to; an endorsement-stage card has both
    expect(screen.queryByRole("button", { name: "Drag Jo Lee" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move Jo Lee to…" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drag Ana Reyes" })).toBeInTheDocument();
    // Closed: count only (the endorsed closure; the dropped application without an item is not counted), then Show
    const closed = column("Closed");
    expect(closed).toHaveAccessibleName("Closed, 1");
    expect(within(closed).queryByText("Kim Sy")).not.toBeInTheDocument();
    await user.click(within(closed).getByRole("button", { name: "Show" }));
    expect(within(closed).getByText("Kim Sy")).toBeInTheDocument();
    expect(within(closed).queryByText("Fe Go")).not.toBeInTheDocument();
    expect(within(closed).getByRole("button", { name: "Hide" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("button", { name: "Drag Kim Sy" })).not.toBeInTheDocument();
  });

  it("the applicant search filters the cards locally (no board request, the address unchanged); decision 74: by name or email", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await user.type(screen.getByRole("searchbox", { name: "Search name or email" }), "hana");
    expect(screen.getByText("Hana Uy")).toBeInTheDocument();
    expect(screen.queryByText("Ana Reyes")).not.toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox", { name: "Search name or email" }));
    await user.type(screen.getByRole("searchbox", { name: "Search name or email" }), "carla@vera");
    expect(screen.getByText("Carla Tan")).toBeInTheDocument();
    expect(screen.queryByText("Hana Uy")).not.toBeInTheDocument();
    expect(boardCalls()).toHaveLength(1);
    expect(screen.getByTestId("location")).toHaveTextContent(new RegExp(`^/admin/endorsements/${VACANCY_ID}\\?view=board$`));
  });

  it("loading, then the error state with Try again", async () => {
    let fail = true;
    const serve = serveGet();
    api.get.mockImplementation(async (path) => {
      if (fail && path.startsWith("/admin/board")) throw new ApiError(500, "INTERNAL", "Something went wrong. Please try again.");
      return serve(path);
    });
    const user = userEvent.setup();
    renderBoard();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(await screen.findByText("The board could not be loaded")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
  });

  it("item 81: a vacancy with no endorsed application: the six columns, each with No applicants", async () => {
    board = boardOf(HIDDEN);
    const user = userEvent.setup();
    renderBoard();
    expect(await screen.findByRole("region", { name: "Endorsed / Final interview, 0" })).toBeInTheDocument();
    expect(screen.getAllByText("No applicants")).toHaveLength(5); // Closed is collapsed
    await user.click(within(column("Closed")).getByRole("button", { name: "Show" }));
    expect(screen.getAllByText("No applicants")).toHaveLength(6);
    for (const hidden of HIDDEN) expect(screen.queryByText(hidden.applicantName)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- delayed commit (A4)

describe("simple moves: 6 s Undo, then the existing /advance", () => {
  it("nothing is sent during the window; then exactly one request; the owner's success text", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    expect(pendingToast()[0]).toBe("Ana Reyes → For training. Sending in 6 s.");
    expect(pendingToast()[1]).toMatchObject({ description: "Leaving this page sends it now; closing the tab cancels it.", action: { label: "Undo" } });
    expect(within(column("For training")).getByText("Ana Reyes")).toBeInTheDocument(); // drawn in its target column
    await act(() => vi.advanceTimersByTimeAsync(5999));
    expect(api.post).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith("/admin/endorsement-items/item-ana/advance", { to: "for_training" });
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(toast.success).toHaveBeenCalledWith("Ana Reyes moved to For training. They were notified in VERA.");
    expect(toast.dismiss).toHaveBeenCalledWith("toast-id");
  });

  it("Undo: the card returns and nothing is ever sent", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    act(() => pendingToast()[1].action.onClick());
    expect(toast.info).toHaveBeenCalledWith("Move undone. Nothing was sent.");
    expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(api.post).not.toHaveBeenCalled();
  });

  it("leaving the page sends the waiting move at once", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Leave the board" }));
    expect(screen.getByText("Another page")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith("/admin/endorsement-items/item-ana/advance", { to: "for_training" });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(api.post).toHaveBeenCalledTimes(1); // never twice
  });

  it("item 81: switching to List sends it at once, never twice", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "List" }));
    expect(screen.getByTestId("location")).toHaveTextContent(new RegExp(`^/admin/endorsements/${VACANCY_ID}$`));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith("/admin/endorsement-items/item-ana/advance", { to: "for_training" });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("unmounting the page sends it too", async () => {
    const { unmount } = renderBoard();
    await screen.findByText("Ana Reyes");
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    unmount();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("one pending move at a time: a second move sends the first, then waits its own 6 s", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    moveNow("Hana Uy", "For requirements · Training passed");
    expect(api.post.mock.calls).toEqual([["/admin/endorsement-items/item-ana/advance", { to: "for_training" }]]);
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(api.post.mock.calls).toEqual([
      ["/admin/endorsement-items/item-ana/advance", { to: "for_training" }],
      ["/admin/endorsement-items/item-hana/advance", { to: "for_requirements" }],
    ]);
  });

  it("a 409 after the commit: the server's message, the card back where the server has it, the board refetched", async () => {
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "This applicant is not at the step before that stage. Refresh the page."));
    renderBoard();
    await screen.findByText("Ana Reyes");
    const before = boardCalls().length;
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    expect(within(column("For training")).getByText("Ana Reyes")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(6000));
    await act(() => vi.advanceTimersByTimeAsync(100)); // the refetch
    expect(toast.error).toHaveBeenCalledWith("This applicant is not at the step before that stage. Refresh the page.");
    expect(boardCalls().length).toBeGreaterThan(before);
    expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- dialogs, refusals

describe("moves that open a dialog (no Undo window)", () => {
  it("Mark as deployed opens the existing dialog: Cancel sends nothing, Confirm sends once", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Carla Tan");
    await moveVia(user, "Carla Tan", "Deployed · Mark as deployed");
    const dialog = await screen.findByRole("dialog", { name: "Mark Carla Tan as deployed?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();
    expect(pendingToast()).toBeUndefined();

    await moveVia(user, "Carla Tan", "Deployed · Mark as deployed");
    await user.click(within(await screen.findByRole("dialog", { name: "Mark Carla Tan as deployed?" })).getByRole("button", { name: "Mark as deployed" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith("/admin/endorsement-items/item-carla/outcome", { outcome: "hired", remarks: null });
  });

  it("Remove from endorsement and Not hired open their dialogs from the Closed choices", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await moveVia(user, "Ana Reyes", "Closed: Remove from endorsement");
    expect(await screen.findByRole("dialog", { name: "Remove Ana Reyes from the endorsement?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await moveVia(user, "Ana Reyes", "Closed: Not hired");
    expect(await screen.findByRole("dialog", { name: "Mark Ana Reyes as not hired?" })).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("item 81: Training failed opens its existing dialog from the Closed choices: Cancel sends nothing, Confirm posts by item once", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Hana Uy");
    await moveVia(user, "Hana Uy", "Closed: Training failed");
    const first = await screen.findByRole("dialog", { name: "Mark Hana Uy's training as failed?" });
    await user.click(within(first).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();

    await moveVia(user, "Hana Uy", "Closed: Training failed");
    const dialog = await screen.findByRole("dialog", { name: "Mark Hana Uy's training as failed?" });
    await user.click(within(dialog).getByRole("button", { name: "Mark training failed" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/admin/endorsement-items/item-hana/training-failed");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Marked Hana Uy's training as failed."));
    expect(pendingToast()).toBeUndefined();
  });

  it("Move to lists only the allowed moves; none → the reason", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Lia Go");
    await user.click(screen.getByRole("button", { name: "Move Lia Go to…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("No move available here.")).toBeInTheDocument();
    expect(within(dialog).getByText(REASONS.noItem)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Move Ana Reyes to…" }));
    const choices = within(await screen.findByRole("dialog")).getAllByRole("button").map((b) => b.textContent);
    expect(choices.filter((t) => t !== "Cancel" && t !== "Close")).toEqual([
      "For training · ProceedYou can undo for 6 s before it is sent.",
      "Closed: Not hiredOpens a confirmation first.",
      "Closed: Remove from endorsementOpens a confirmation first.",
    ]);
  });
});

// ---------------------------------------------------------------- keyboard dragging (dnd-kit)

const ORDER = BOARD_COLUMNS.map((c) => c.id);
/** jsdom has no layout: columns side by side (300px apart), cards stacked in them, Closed zones stacked. */
function stubLayout() {
  Element.prototype.scrollIntoView = vi.fn();
  const rect = (left, top, width, height) => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON() {} });
  return vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stub() {
    const target = this.dataset?.boardTarget;
    if (target) {
      const [id, zone] = target.split(":");
      if (zone) {
        const zones = [...this.parentElement.children];
        return rect(ORDER.indexOf(id) * 300 + 10, 100 + zones.indexOf(this) * 60, 260, 50);
      }
      return rect(ORDER.indexOf(id) * 300, 0, 280, 800);
    }
    if (this.dataset?.boardCard) {
      const id = this.closest("[data-board-target]")?.dataset.boardTarget ?? "endorsed";
      const cards = [...this.parentElement.children];
      return rect(ORDER.indexOf(id) * 300 + 10, 60 + cards.indexOf(this) * 120, 260, 100);
    }
    return rect(0, 0, 0, 0);
  });
}

/**
 * Every message of dnd-kit's live region, in order. dnd-kit draws only the latest one: the pick-up and the first "over"
 * come in the same render, so "Picked up …" never reaches the page (its text is checked in announcements.test.js).
 */
function recordLiveRegion() {
  const said = [];
  const observer = new MutationObserver(() => {
    for (const region of document.querySelectorAll("[aria-live]")) {
      const text = region.textContent.trim();
      if (text && said.at(-1) !== text) said.push(text);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  return { said, stop: () => observer.disconnect() };
}

describe("keyboard dragging (dnd-kit KeyboardSensor, announcements)", () => {
  it("Space → ArrowRight → Space moves Ana to For training behind the Undo window; the live region speaks", async () => {
    const layout = stubLayout();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    const live = recordLiveRegion();
    screen.getByRole("button", { name: "Drag Ana Reyes" }).focus();
    await user.keyboard("[Space]");
    await waitFor(() => expect(live.said).toContain("Ana Reyes is over Endorsed / Final interview: the same stage.")); // picked up
    await user.keyboard("[ArrowRight]");
    await waitFor(() => expect(live.said).toContain("Ana Reyes is over For training: Proceed, you can undo for 6 seconds."));
    await user.keyboard("[Space]");
    await waitFor(() => expect(pendingToast()?.[0]).toBe("Ana Reyes → For training. Sending in 6 s."));
    expect(live.said).toContain("Dropped on For training. Proceed, you can undo for 6 seconds.");
    expect(within(column("For training")).getByText("Ana Reyes")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    live.stop();
    layout.mockRestore();
  });

  it("a refused drop (backward) stays where it was, shows the reason and sends nothing", async () => {
    const layout = stubLayout();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Hana Uy");
    const live = recordLiveRegion();
    screen.getByRole("button", { name: "Drag Hana Uy" }).focus();
    await user.keyboard("[Space]");
    await waitFor(() => expect(live.said).toContain("Hana Uy is over For training: the same stage.")); // picked up
    await user.keyboard("[ArrowLeft]");
    await waitFor(() => expect(live.said).toContain(`Hana Uy is over Endorsed / Final interview: ${REASONS.backward}.`));
    await user.keyboard("[Space]");
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(REASONS.backward));
    expect(within(column("For training")).getByText("Hana Uy")).toBeInTheDocument();
    expect(pendingToast()).toBeUndefined();
    expect(api.post).not.toHaveBeenCalled();
    live.stop();
    layout.mockRestore();
  });

  it("Escape cancels: nothing happens", async () => {
    const layout = stubLayout();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    const live = recordLiveRegion();
    screen.getByRole("button", { name: "Drag Ana Reyes" }).focus();
    await user.keyboard("[Space]");
    await waitFor(() => expect(live.said).toContain("Ana Reyes is over Endorsed / Final interview: the same stage.")); // picked up
    await user.keyboard("[ArrowRight]");
    await user.keyboard("[Escape]");
    await waitFor(() => expect(live.said).toContain("Move cancelled. Ana Reyes stays in Endorsed / Final interview."));
    expect(toast.info).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    live.stop();
    layout.mockRestore();
  });
});

// ---------------------------------------------------------------- phones (p15)

describe("phones: stage chips, list, tap a card → Move to…", () => {
  beforeEach(() => {
    window.matchMedia = vi.fn((query) => ({ matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });

  it("item 81: the six stage chips with counts (Endorsed / Final interview first shown), no drag handles; a tap lists only the valid targets", async () => {
    const user = userEvent.setup();
    renderBoard();
    const stages = await screen.findByRole("group", { name: "Stages" });
    expect(within(stages).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Endorsed / Final interview 2",
      "For training 1",
      "For requirements 0",
      "For orientation 1",
      "Deployed 1",
      "Closed 1",
    ]);
    expect(within(stages).getByRole("button", { name: "Endorsed / Final interview 2" })).toHaveAttribute("aria-pressed", "true");
    expect(within(stages).getByRole("button", { name: "For training 1" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: /^Drag / })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Ana Reyes/ })); // the card (decision 74: its menu is a separate button)
    const sheet = await screen.findByRole("dialog", { name: "Move Ana Reyes to…" });
    const choices = within(sheet).getAllByRole("button").map((b) => b.textContent).filter((t) => t !== "Cancel" && t !== "Close");
    expect(choices).toEqual([
      "For training · ProceedYou can undo for 6 s before it is sent.",
      "Closed: Not hiredOpens a confirmation first.",
      "Closed: Remove from endorsementOpens a confirmation first.",
    ]);
  });

  it("a simple move from the sheet waits behind Undo; a locked card is not a button; a card without an item is told why", async () => {
    const user = userEvent.setup();
    renderBoard();
    const stages = await screen.findByRole("group", { name: "Stages" });
    await user.click(within(stages).getByRole("button", { name: "Deployed 1" }));
    expect(screen.getByText("Jo Lee")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Jo Lee/ })).not.toBeInTheDocument(); // decision 74: only its menu is a button
    expect(screen.getByRole("button", { name: "Account actions for Jo Lee" })).toBeInTheDocument();
    await user.click(within(stages).getByRole("button", { name: "Endorsed / Final interview 2" }));
    await user.click(screen.getByRole("button", { name: /^Lia Go/ }));
    const none = await screen.findByRole("dialog", { name: "Move Lia Go to…" });
    expect(within(none).getByText(REASONS.noItem)).toBeInTheDocument();
    await user.click(within(none).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: /^Ana Reyes/ }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /For training · Proceed/ }));
    expect(pendingToast()[0]).toBe("Ana Reyes → For training. Sending in 6 s.");
    expect(api.post).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- decision 74: the card's account menu

const IVY = card("a-ivy", "Ivy Tan", "for_training", { itemId: "item-ivy", finalScore: 77, accountStatus: "inactive", deactivationReason: "Duplicate account." });
// a Closed (endorsed) card whose applicant is ongoing on ANOTHER vacancy: the Deactivate warning names that one
const KIM_ELSEWHERE = { ...KIM, currentApplication: { status: "shortlisted", jobTitle: "Store Crew" } };
const REAPPLY = { companies: [{ companyId: "c1", companyName: "Kabayan Mart", allowEarly: true, opensOn: "2031-01-10T00:00:00.000Z", pending: null }] };

/** Opens a card's account menu and chooses an item. */
async function cardMenu(user, name, item) {
  await user.click(screen.getByRole("button", { name: `Account actions for ${name}` }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

describe("decision 74: the card's account fields and menu (moved from Applicant Management)", () => {
  it("a card shows the email, the last update and Inactive; the reason is at the top of its menu; every card has the menu", async () => {
    board = boardOf([...ALL, IVY]);
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ivy Tan");
    const training = column("For training");
    expect(within(training).getByText("Hana Uy")).toBeInTheDocument();
    expect(within(training).getByText("hana@vera.test")).toBeInTheDocument();
    expect(within(training).getAllByText("Updated Nov 30, 2026, 2:30 PM")).toHaveLength(2);
    const ivy = within(training).getByText("Ivy Tan").closest("li");
    expect(within(ivy).getByText("Inactive")).toBeInTheDocument();
    expect(within(ivy).queryByText(/Duplicate account/)).not.toBeInTheDocument(); // only in the menu
    const hana = within(training).getByText("Hana Uy").closest("li");
    expect(within(hana).queryByText("Inactive")).not.toBeInTheDocument();
    // locked cards (Deployed) have the menu too, without a handle or Move to
    expect(screen.getByRole("button", { name: "Account actions for Jo Lee" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Drag Jo Lee" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Account actions for Ivy Tan" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Inactive: Duplicate account.")).toBeInTheDocument();
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Activate account", "Early reapply"]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Account actions for Hana Uy" }));
    const hanaMenu = await screen.findByRole("menu");
    expect(within(hanaMenu).queryByText(/^Inactive/)).not.toBeInTheDocument();
    expect(within(hanaMenu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Deactivate account", "Early reapply"]);
  });

  it("Deactivate from a Closed card: the warning names the current application on another vacancy, a required reason, a 409 in the dialog, then the toast and a board refetch", async () => {
    board = boardOf([...ALL.filter((c) => c !== KIM), KIM_ELSEWHERE]);
    api.patch
      .mockRejectedValueOnce(new ApiError(409, "CONFLICT", "This applicant's application changed meanwhile. Refresh the page."))
      .mockResolvedValueOnce({ applicantId: "p-kim", accountStatus: "inactive", closedApplication: { applicationId: "x9", from: "shortlisted" }, expiredOffers: 0, signInBlocked: true });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await user.click(within(column("Closed")).getByRole("button", { name: "Show" }));
    await cardMenu(user, "Kim Sy", "Deactivate account");
    const dialog = await screen.findByRole("dialog", { name: "Deactivate Kim Sy's account?" });
    expect(within(dialog).getByRole("note")).toHaveTextContent(
      "Their application for Store Crew will be closed (Application closed: no applicant pool entry, no company block). Its interviews and document requests are cancelled; if they are with the client, the endorsement is marked.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
    expect(within(dialog).getByText("Write the reason (at least 5 characters).")).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText("Reason"), "  Duplicate account.  ");
    await user.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/applicants/p-kim/account", { accountStatus: "inactive", reason: "Duplicate account." });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This applicant's application changed meanwhile.");
    expect(toast.success).not.toHaveBeenCalled();

    const before = boardCalls().length;
    await user.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Kim Sy's account is inactive and their application was closed."));
    await waitFor(() => expect(boardCalls().length).toBeGreaterThan(before)); // the board refreshes
  });

  it("Deactivate with no current application: no warning; a Deployed one: it stays; a failed ban warns", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    api.patch.mockResolvedValueOnce({ applicantId: "p-hana", accountStatus: "inactive", closedApplication: null, expiredOffers: 0, signInBlocked: true });
    await cardMenu(user, "Hana Uy", "Deactivate account");
    let dialog = await screen.findByRole("dialog", { name: "Deactivate Hana Uy's account?" });
    expect(within(dialog).queryByRole("note")).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Reason"), "Asked to be removed.");
    await user.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Hana Uy's account is inactive."));

    api.patch.mockResolvedValueOnce({ applicantId: "p-jo", accountStatus: "inactive", closedApplication: null, expiredOffers: 0, signInBlocked: false });
    await cardMenu(user, "Jo Lee", "Deactivate account");
    dialog = await screen.findByRole("dialog", { name: "Deactivate Jo Lee's account?" });
    expect(within(dialog).queryByRole("note")).not.toBeInTheDocument(); // hired (Deployed) is not ongoing
    expect(within(dialog).getByText("Their Deployed application for Cashier stays as it is.")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Reason"), "Asked to be removed.");
    await user.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
    expect(api.patch).toHaveBeenLastCalledWith("/admin/applicants/p-jo/account", { accountStatus: "inactive", reason: "Asked to be removed." });
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith("Jo Lee's account is inactive, but sign-in could not be blocked yet. Deactivate again to retry."),
    );
  });

  it("Activate needs no reason and sends accountStatus active", async () => {
    board = boardOf([...ALL, IVY]);
    api.patch.mockResolvedValueOnce({ applicantId: "p-ivy", accountStatus: "active", signInBlocked: false });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ivy Tan");
    await cardMenu(user, "Ivy Tan", "Activate account");
    const dialog = await screen.findByRole("dialog", { name: "Activate Ivy Tan's account?" });
    expect(within(dialog).queryByLabelText("Reason")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/A closed application, and offers or invitations that ended, are not restored\./)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Activate account" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/applicants/p-ivy/account", { accountStatus: "active" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ivy Tan's account is active again."));
  });

  it("Early reapply from the card menu opens its dialog; confirming posts for the chosen client", async () => {
    api.get.mockImplementation(serveGet({ "/admin/applicants/p-hana/reapply": REAPPLY }));
    api.post.mockResolvedValue({ exceptionId: "e1" });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Hana Uy");
    await cardMenu(user, "Hana Uy", "Early reapply");
    const dialog = await screen.findByRole("dialog", { name: "Allow early reapply for Hana Uy?" });
    expect(api.get).toHaveBeenCalledWith("/admin/applicants/p-hana/reapply");
    await user.click(await within(dialog).findByRole("radio", { name: /Kabayan Mart/ }));
    await user.type(within(dialog).getByLabelText("Reason"), "The client asked to see her again");
    await user.click(within(dialog).getByRole("button", { name: "Allow early reapply" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/applicants/p-hana/reapply-exceptions", { companyId: "c1", reason: "The client asked to see her again" }),
    );
  });

  describe("phones", () => {
    beforeEach(() => {
      window.matchMedia = vi.fn((query) => ({ matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    });

    it("the menu is a 44 px button beside the card (never inside the card's button), on locked cards too; Deactivate sends the same request", async () => {
      api.patch.mockResolvedValueOnce({ applicantId: "p-ana", accountStatus: "inactive", closedApplication: null, expiredOffers: 0, signInBlocked: true });
      const user = userEvent.setup();
      renderBoard();
      await screen.findByRole("group", { name: "Stages" });
      const cardButton = screen.getByRole("button", { name: /^Ana Reyes/ });
      const menu = screen.getByRole("button", { name: "Account actions for Ana Reyes" });
      expect(menu).toHaveClass("size-11");
      expect(cardButton.contains(menu)).toBe(false);
      expect(menu.closest("li")).toBe(cardButton.closest("li"));
      await user.click(within(screen.getByRole("group", { name: "Stages" })).getByRole("button", { name: "Deployed 1" }));
      expect(screen.getByRole("button", { name: "Account actions for Jo Lee" })).toHaveClass("size-11"); // locked card
      await user.click(within(screen.getByRole("group", { name: "Stages" })).getByRole("button", { name: "Endorsed / Final interview 2" }));

      await cardMenu(user, "Ana Reyes", "Deactivate account");
      const dialog = await screen.findByRole("dialog", { name: "Deactivate Ana Reyes's account?" });
      await user.type(within(dialog).getByLabelText("Reason"), "Asked to be removed.");
      await user.click(within(dialog).getByRole("button", { name: "Deactivate account" }));
      expect(api.patch).toHaveBeenCalledWith("/admin/applicants/p-ana/account", { accountStatus: "inactive", reason: "Asked to be removed." });
      expect(screen.queryByRole("dialog", { name: "Move Ana Reyes to…" })).not.toBeInTheDocument(); // the card's own sheet stayed shut
    });
  });
});
