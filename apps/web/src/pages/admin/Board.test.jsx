// Application board (decision 58, p13 / p15; A4, A18, A24). The page draws one vacancy's applications by stage from
// GET /api/admin/board and moves cards only through moves.js: a simple step waits 6 s behind Undo before the existing
// /advance request (Undo = nothing sent; a second move, a filter change or leaving the page sends it at once); a move
// with consequences opens its existing dialog (Cancel sends nothing) or page; a refused move stays with its reason; a
// 409 after the commit shows the server's message and refetches. Desktop drags with the keyboard sensor (dnd-kit);
// phones use stage chips and "Move to…". Decision 71: the board is the Board view of Endorsement Management (the default
// view of /admin/endorsements), so it is rendered through that page; leaving the view (the Outcomes tab) sends a
// waiting move like leaving the page.
import { BOARD_COLUMNS, boardColumnOf, notifyMessageDefault } from "@vera/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn(), patch: vi.fn(), download: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(() => "toast-id"), dismiss: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { ADMIN_NAV, navFor } = await import("@/layouts/navigation");
const { REASONS } = await import("@/features/board/moves");
const { noShowDescription } = await import("@/features/interviews/rules");
const { default: Endorsements } = await import("./Endorsements");

const VACANCY_ID = "77777777-7777-4777-8777-777777777701";
const KABAYAN = "66666666-6666-4666-8666-666666666601";
const CLAYGO = "66666666-6666-4666-8666-666666666602";
const VACANCY = { vacancyId: VACANCY_ID, jobTitle: "Cashier", companyId: KABAYAN, companyName: "Kabayan Mart", status: "open", slotsNeeded: 3, hiredCount: 0 };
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
  return {
    applicationId,
    applicantName,
    photoUrl: null,
    applicantType: "experienced",
    appliedAt: "2026-11-28T02:00:00.000Z",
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

const ANA = card("a-ana", "Ana Reyes", "final_interview_scheduled", { itemId: "item-ana", finalScore: 83.1, badges: { awaitingClient: true } });
const HANA = card("a-hana", "Hana Uy", "for_training", { itemId: "item-hana", finalScore: 80 });
const CARLA = card("a-carla", "Carla Tan", "for_orientation", { itemId: "item-carla", finalScore: 81 });
const BEN = card("a-ben", "Ben Cruz", "shortlisted", { nextStep: "schedule_interview", badges: { docsVerified: true } });
const DAN = card("a-dan", "Dan Lim", "waiting_pool", { matchingScore: 64 });
const EVA = card("a-eva", "Eva Sy", "below_threshold", { matchingScore: 34, badges: { belowThreshold: true } });
const FE = card("a-fe", "Fe Go", "dropped");
const GIL = card("a-gil", "Gil Ong", "interview_confirmed", {
  interview: { interviewId: "int-gil", status: "confirmed", scheduledAt: "2030-12-04T02:00:00.000Z", confirmDueAt: "2030-12-04T02:00:00.000Z" },
  badges: { inviteSent: true },
});
const ALL = [ANA, HANA, CARLA, BEN, DAN, EVA, FE, GIL];

function boardOf(cards = ALL, vacancy = VACANCY) {
  return {
    vacancy,
    vacancies: vacancy ? [{ vacancyId: VACANCY_ID, jobTitle: "Cashier", companyId: KABAYAN, companyName: "Kabayan Mart", status: "open" }] : [],
    clients: [
      { companyId: CLAYGO, companyName: "ClayGo" },
      { companyId: KABAYAN, companyName: "Kabayan Mart" },
    ],
    cities: [{ code: "0301402000", name: "City of Baliwag" }],
    applicantCount: cards.length,
    columns: vacancy
      ? BOARD_COLUMNS.map(({ id }) => {
          const inColumn = cards.filter((c) => boardColumnOf(c.status) === id);
          return { id, count: inColumn.length, cards: inColumn };
        })
      : [],
  };
}

let board;

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

function renderBoard(path = "/admin/endorsements?view=board") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/admin/endorsements"
            element={
              <>
                <Endorsements />
                <Link to="/admin/elsewhere">Leave the board</Link>
              </>
            }
          />
          <Route path="/admin/elsewhere" element={<p>Another page</p>} />
          <Route path="/admin/screening/:vacancyId/:applicationId/schedule" element={<p>Schedule interview page</p>} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const boardCalls = () => api.get.mock.calls.filter(([p]) => p.startsWith("/admin/board"));
const column = (label) => screen.getByRole("region", { name: new RegExp(`^${label.replace(/[/]/g, "\\/")}, \\d+$`) });
const pendingToast = () => toast.info.mock.calls.find(([text]) => text.includes("Sending in"));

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
  api.get.mockImplementation(async (path) => (path.startsWith("/admin/board") ? board : null));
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

  it("decision 71: the page heading is Endorsement Management with the views Board (selected) and Outcomes", async () => {
    renderBoard();
    expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Endorsement Management", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Application Board" })).not.toBeInTheDocument();
    const tabs = within(screen.getByRole("tablist", { name: "Endorsement Management" })).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Board", "Outcomes"]);
    expect(screen.getByRole("tab", { name: "Board" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Outcomes" })).toHaveAttribute("aria-selected", "false");
    // the board view never asks for the Outcomes list
    expect(api.get.mock.calls.map(([p]) => p).filter((p) => p.startsWith("/admin/endorsements"))).toEqual([]);
  });

  it.each(["/admin/endorsements", "/admin/endorsements?view=nonsense"])("decision 71: %s opens the board (the default view)", async (path) => {
    renderBoard(path);
    expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Board" })).toHaveAttribute("aria-selected", "true");
    expect(boardCalls()[0][0]).toBe("/admin/board");
  });

  it("decision 71: the Outcomes tab shows the list (view=outcomes in the address) without loading the board", async () => {
    api.get.mockImplementation(async (path) => {
      if (path.startsWith("/admin/board")) return board;
      if (path === "/admin/endorsements") return [{ vacancyId: VACANCY_ID, jobTitle: "Cashier", companyName: "Kabayan Mart", status: "endorsing", slotsNeeded: 3, endorsementCount: 4, endorsed: 1, hired: 0 }];
      return null;
    });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await user.click(screen.getByRole("tab", { name: "Outcomes" }));
    expect(await screen.findByRole("link", { name: "Endorsements for Cashier at Kabayan Mart" })).toHaveAttribute("href", `/admin/endorsements/${VACANCY_ID}`);
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/admin\/endorsements\?view=outcomes$/);
    expect(screen.queryByText("Ana Reyes")).not.toBeInTheDocument();
    expect(boardCalls()).toHaveLength(1); // only the first load, before the switch
  });

  it("shows the stages, cards, badges and 'N applicants · M slots'; Closed is collapsed", async () => {
    const user = userEvent.setup();
    renderBoard();
    expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
    expect(boardCalls()[0][0]).toBe("/admin/board");
    expect(screen.getByText("8 applicants · 3 slots")).toBeInTheDocument();
    expect(BOARD_COLUMNS.map((c) => column(c.label))).toHaveLength(10);
    expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument();
    expect(within(column("Endorsed / Final interview")).getByText("Awaiting client")).toBeInTheDocument();
    expect(within(column("Shortlisted")).getByText("Docs verified")).toBeInTheDocument();
    expect(within(column("Applied")).getByText("Below threshold")).toBeInTheDocument();
    expect(within(column("Initial interview")).getByText("Invite sent")).toBeInTheDocument();
    expect(within(column("Endorsed / Final interview")).getByText("83.10%")).toBeInTheDocument(); // the stored final score, 2 dp
    // locked cards (not shortlisted, Closed): no handle, no Move to; a waiting card can try (its refusal is explained)
    expect(screen.queryByRole("button", { name: "Drag Eva Sy" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move Eva Sy to…" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drag Dan Lim" })).toBeInTheDocument();
    // Closed: count only, then Show lists the card read-only
    const closed = column("Closed");
    expect(within(closed).queryByText("Fe Go")).not.toBeInTheDocument();
    await user.click(within(closed).getByRole("button", { name: "Show" }));
    expect(within(closed).getByText("Fe Go")).toBeInTheDocument();
    expect(within(closed).getByRole("button", { name: "Hide" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("button", { name: "Drag Fe Go" })).not.toBeInTheDocument();
  });

  it("the applicant search filters the cards locally (no request)", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await user.type(screen.getByRole("textbox", { name: "Search applicant" }), "ben");
    expect(screen.getByText("Ben Cruz")).toBeInTheDocument();
    expect(screen.queryByText("Ana Reyes")).not.toBeInTheDocument();
    expect(boardCalls()).toHaveLength(1);
  });

  it("filters live in the URL: client (vacancy cleared) and city", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await user.selectOptions(screen.getByLabelText("Client"), CLAYGO);
    // decision 71: the board's own address keeps view=board
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(`/admin/endorsements?view=board&companyId=${CLAYGO}`));
    await user.selectOptions(screen.getByLabelText("City / Municipality"), "0301402000");
    await waitFor(() => expect(boardCalls().at(-1)[0]).toBe(`/admin/board?companyId=${CLAYGO}&cityCode=0301402000`));
  });

  it("loading, then the error state with Try again", async () => {
    let fail = true;
    api.get.mockImplementation(async () => {
      if (fail) throw new ApiError(500, "INTERNAL", "Something went wrong. Please try again.");
      return board;
    });
    const user = userEvent.setup();
    renderBoard();
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(await screen.findByText("The board could not be loaded")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
  });

  it("no published vacancy: the empty state", async () => {
    board = boardOf([], null);
    renderBoard();
    expect(await screen.findByText("No published vacancy yet")).toBeInTheDocument();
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

  it("decision 71: switching to the Outcomes tab sends it at once, never twice", async () => {
    api.get.mockImplementation(async (path) => (path.startsWith("/admin/board") ? board : []));
    renderBoard();
    await screen.findByText("Ana Reyes");
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Outcomes" }));
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/admin\/endorsements\?view=outcomes$/);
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

  it("a filter change sends it at once", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    fakeTimers();
    moveNow("Ana Reyes", "For training · Proceed");
    fireEvent.change(screen.getByLabelText("City / Municipality"), { target: { value: "0301402000" } });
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

// ---------------------------------------------------------------- dialogs, pages, refusals

describe("moves that open a dialog or a page (no Undo window)", () => {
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

  it("Schedule interview opens the existing Schedule interview page", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ben Cruz");
    await moveVia(user, "Ben Cruz", "Initial interview · Schedule interview");
    expect(await screen.findByText("Schedule interview page")).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent(`/admin/screening/${VACANCY_ID}/a-ben/schedule`);
    expect(api.post).not.toHaveBeenCalled();
  });

  it("Move to lists only the allowed moves; none → the reason", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Gil Ong");
    await user.click(screen.getByRole("button", { name: "Move Gil Ong to…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("No move available here.")).toBeInTheDocument();
    expect(within(dialog).getByText("Available after the interview time")).toBeInTheDocument();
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

// ---------------------------------------------------------------- the reused dialogs, fed with the board's own data

describe("reused dialogs with the board's card and vacancy (same requests as their own pages)", () => {
  it("Notify: a passed card → Endorsed opens NotifyDialog with the board's vacancy; Confirm sends the Ranking tab's request", async () => {
    const ivy = card("a-ivy", "Ivy Lao", "passed", { finalScore: 82 });
    board = boardOf([...ALL, ivy]);
    api.post.mockResolvedValue({ endorsementId: "e1", notified: ["a-ivy"], status: "final_interview_scheduled", vacancyStatus: "endorsing", remaining: 2 });
    const errors = vi.spyOn(console, "error");
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ivy Lao");
    await moveVia(user, "Ivy Lao", "Endorsed / Final interview · Notify and endorse");
    const dialog = await screen.findByRole("dialog", { name: "Notify and endorse 1 applicant?" });
    expect(
      within(dialog).getByText(
        "Ivy Lao will be endorsed to Kabayan Mart for Cashier as one batch, with the final interview below, and move to Final interview. Each gets one notice with the final interview; they do not need to answer and never see the company name. The batch appears in Endorsement Management with its printable page.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Message")).toHaveValue(notifyMessageDefault("Cashier"));
    await user.type(within(dialog).getByLabelText("Date"), "2030-10-16");
    await user.type(within(dialog).getByLabelText("Time"), "09:30");
    await user.type(within(dialog).getByLabelText("Location and details"), "Bring two valid IDs.");
    await user.click(within(dialog).getByRole("button", { name: "Notify" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    // exactly the Ranking tab's Notify for one applicant (RankingTab.test.jsx): route + body
    expect(api.post).toHaveBeenCalledWith(`/admin/vacancies/${VACANCY_ID}/notify`, {
      applicationIds: ["a-ivy"],
      message: notifyMessageDefault("Cashier"),
      finalInterviewAt: "2030-10-16T09:30:00+08:00",
      finalInterviewDetails: "Bring two valid IDs.",
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Notified and endorsed 1 applicant."));
    expect(pendingToast()).toBeUndefined(); // a dialog move has no Undo window
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("Drop: Shortlisted → Closed: Drop opens the review sheet's dialog; Cancel sends nothing; Confirm sends the review sheet's body", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ben Cruz");
    await moveVia(user, "Ben Cruz", "Closed: Drop application");
    const first = await screen.findByRole("dialog", { name: "Drop Ben Cruz's application?" });
    expect(
      within(first).getByText(
        "This closes the application and the applicant can no longer apply to Kabayan Mart's jobs. The next applicant in line moves up automatically.",
      ),
    ).toBeInTheDocument();
    await user.click(within(first).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();

    await moveVia(user, "Ben Cruz", "Closed: Drop application");
    const dialog = await screen.findByRole("dialog", { name: "Drop Ben Cruz's application?" });
    await user.click(within(dialog).getByRole("button", { name: "Drop application" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    // the review sheet's request (ScreeningVacancy.test.jsx): the default reason, no empty remarks
    expect(api.post).toHaveBeenCalledWith("/admin/applications/a-ben/drop", { reason: "failed_verification" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Application dropped"));
    expect(pendingToast()).toBeUndefined();
  });

  it("No-show: an interview whose time has passed → Closed: No-show opens the confirm with noShowDescription's text; Confirm sends once", async () => {
    const past = { ...GIL, interview: { ...GIL.interview, scheduledAt: "2026-12-01T02:00:00.000Z", confirmDueAt: "2026-12-01T02:00:00.000Z" } };
    board = boardOf(ALL.map((c) => (c === GIL ? past : c)));
    api.post.mockResolvedValue({ promoted: [] });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Gil Ong");
    await moveVia(user, "Gil Ong", "Closed: Mark no-show");
    const dialog = await screen.findByRole("dialog", { name: "Mark Gil Ong as no-show?" });
    const text = noShowDescription({ status: "confirmed", jobTitle: "Cashier", companyName: "Kabayan Mart" });
    expect(text).toBe(
      "The applicant did not attend the interview. Their application for Cashier is closed, they can no longer apply to Kabayan Mart's jobs, and the next applicant in line moves up automatically.",
    );
    expect(within(dialog).getByText(text)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Mark no-show" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/admin/interviews/int-gil/no-show");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Marked as no-show. The application is closed."));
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
      const id = this.closest("[data-board-target]")?.dataset.boardTarget ?? "applied";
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
    await screen.findByText("Ana Reyes");
    const live = recordLiveRegion();
    screen.getByRole("button", { name: "Drag Ana Reyes" }).focus();
    await user.keyboard("[Space]");
    await waitFor(() => expect(live.said).toContain("Ana Reyes is over Endorsed / Final interview: the same stage.")); // picked up
    await user.keyboard("[ArrowLeft]");
    await waitFor(() => expect(live.said).toContain(`Ana Reyes is over Evaluated: ${REASONS.backward}.`));
    await user.keyboard("[Space]");
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(REASONS.backward));
    expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument();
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

  it("chips with counts (Shortlisted first shown), no drag handles; a tap lists only the valid targets", async () => {
    const user = userEvent.setup();
    renderBoard();
    const stages = await screen.findByRole("group", { name: "Stages" });
    expect(within(stages).getByRole("button", { name: "Shortlisted 1" })).toHaveAttribute("aria-pressed", "true");
    expect(within(stages).getByRole("button", { name: "Applied 2" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: /^Drag / })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Ben Cruz/ }));
    const sheet = await screen.findByRole("dialog", { name: "Move Ben Cruz to…" });
    const choices = within(sheet).getAllByRole("button").map((b) => b.textContent).filter((t) => t !== "Cancel" && t !== "Close");
    expect(choices).toEqual(["Initial interview · Schedule interviewOpens its page.", "Closed: Drop applicationOpens a confirmation first."]);
  });

  it("a simple move from the sheet waits behind Undo; a locked card is not a button; a waiting card is told why", async () => {
    const user = userEvent.setup();
    renderBoard();
    const stages = await screen.findByRole("group", { name: "Stages" });
    await user.click(within(stages).getByRole("button", { name: "Applied 2" }));
    expect(screen.getByText("Eva Sy")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Eva Sy/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Dan Lim/ }));
    const none = await screen.findByRole("dialog", { name: "Move Dan Lim to…" });
    expect(within(none).getByText(REASONS.shortlistAutomatic)).toBeInTheDocument();
    await user.click(within(none).getByRole("button", { name: "Cancel" }));
    await user.click(within(stages).getByRole("button", { name: "Endorsed / Final interview 1" }));
    await user.click(screen.getByRole("button", { name: /Ana Reyes/ }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /For training · Proceed/ }));
    expect(pendingToast()[0]).toBe("Ana Reyes → For training. Sending in 6 s.");
    expect(api.post).not.toHaveBeenCalled();
  });
});
