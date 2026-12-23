// Application board (decision 58, p13 / p15; A18, A24). The board draws one vacancy's applications by stage from
// GET /api/admin/board and moves cards only through moves.js; a refused move stays with its reason. Desktop drags with
// the keyboard sensor (dnd-kit); phones use stage chips and "Move to…". Decision 74: the card's email, last update and
// Inactive badge, and the account menu (Deactivate / Activate with the existing dialog, Early reapply).
// Item 81 (adviser revision): the board belongs to each vacancy's endorsement page (/admin/endorsements/:vacancyId), so
// it is rendered through that page. Only the endorsement stages (Endorsed / Final interview … Deployed, Closed) and
// only endorsed applications (a Closed card needs its endorsement item). No vacancy, client or city pickers, no "Not
// applied to a job", no "Other jobs" (item 80: User Management).
// Item 85 (owner): the board is the page's ONLY view (no List | Board switch; any old ?view= replaces itself). Cards
// move FORWARD only, and every allowed move asks first: the three stage steps open the Move confirm (focus on Cancel;
// Move disabled while the request runs; Cancel / Escape / an error put the card back and the focus on it), the other
// moves their existing dialog with the same sentence (their errors stay in the dialog). Item 81's 6 s Undo is gone.
// Item 92: the Printable pages menu lists each batch's score sheet PDFs (the batch page stays in a card's Details).
// The List's features live on the board: the Printable pages menu, each card's Details (rank, type, batch, final
// interview, instructions, remarks, Schedule final interview / Change time), the existing dialogs' texts and toasts.
// Item 89: the board fits the window (measured, again on resize and page changes) and each column scrolls its own
// cards; the dragged card is drawn in an overlay; only the column row auto-scrolls; after a move only the moved card's
// column scrolls to show it; phones keep the page flow.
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
// Item 89: dnd-kit as it is; the board's DndContext props are kept so a test can read its autoScroll rule.
const dnd = vi.hoisted(() => ({ props: null }));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal();
  const { createElement } = await import("react");
  return {
    ...actual,
    DndContext: (props) => {
      dnd.props = props;
      return createElement(actual.DndContext, props);
    },
  };
});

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
// extra cards for some tests (item 85: the List's per-stage dialogs, now reached through the board)
const FAY = card("a-fay", "Fay Go", "for_requirements", { itemId: "item-fay", finalScore: 76 });
const BEA = card("a-bea", "Bea Cruz", "endorsed", { itemId: "item-bea", finalScore: 75 }); // an old row: no final interview yet
const OLD = card("a-old", "Odi Lim", "for_hiring", { itemId: "item-old", finalScore: 74 }); // an old For hiring row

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

const row = (itemId, applicationId, applicantName, status, rank, extra = {}) => ({
  itemId,
  applicationId,
  applicantName,
  applicantType: "experienced",
  status,
  rank,
  finalScore: 80,
  outcome: "pending",
  clientInterviewAt: null,
  finalInterviewDetails: null,
  outcomeRemarks: null,
  outcomeRecordedAt: null,
  ...extra,
});

/** GET /api/admin/endorsements/:vacancyId: the page's header, the Printable pages menu and each card's Details. */
const ENDORSEMENT_VIEW = {
  vacancy: { vacancyId: VACANCY_ID, jobTitle: "Cashier", companyName: "Kabayan Mart", status: "endorsing", slotsNeeded: 3, endorsementCount: 4, hiredCount: 1, passedCount: 0 },
  endorsements: [
    {
      endorsementId: "e1",
      sentAt: "2030-10-10T06:00:00.000Z",
      items: [
        row("item-ana", "a-ana", "Ana Reyes", "final_interview_scheduled", 1, {
          finalScore: 83.1,
          clientInterviewAt: "2030-10-16T01:30:00.000Z",
          finalInterviewDetails: "Bring two valid IDs.",
        }),
        row("item-hana", "a-hana", "Hana Uy", "for_training", 2, { applicantType: "first_time" }),
        row("item-carla", "a-carla", "Carla Tan", "for_orientation", 3),
        row("item-jo", "a-jo", "Jo Lee", "hired", 4, { outcome: "hired", outcomeRemarks: "Started on Dec 1." }),
        row("item-fay", "a-fay", "Fay Go", "for_requirements", 5),
        row("item-bea", "a-bea", "Bea Cruz", "endorsed", 6),
        row("item-old", "a-old", "Odi Lim", "for_hiring", 7),
      ],
    },
    // a batch whose applicants all left: still in the Printable pages menu (item 92: "No applicants left in this batch")
    { endorsementId: "e0", sentAt: "2030-10-01T06:00:00.000Z", items: [] },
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

const PAGE = `/admin/endorsements/${VACANCY_ID}`;

function renderBoard(path = PAGE) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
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
/** The same while a modal dialog is open (the page behind it is hidden from the accessibility tree). */
const behind = (label) => screen.getByRole("region", { name: new RegExp(`^${label.replace(/[/]/g, "\\/")}, \\d+$`), hidden: true });
const ENDORSEMENT_LABELS = ["Endorsed / Final interview", "For training", "For requirements", "For orientation", "Deployed", "Closed"];
const SENTENCE = (name, from, to) => `Move ${name} from ${from} to ${to}? This can't be moved back on the board.`;
const confirmName = (name, from, to) => `Move ${name} from ${from} to ${to}?`;

/** Opens a card's "Move to…" and chooses a target (desktop button or phone card). */
async function moveVia(user, name, choice) {
  await user.click(screen.getByRole("button", { name: `Move ${name} to…` }));
  const dialog = screen.getByRole("dialog", { name: `Move ${name} to…` });
  await user.click(within(dialog).getByRole("button", { name: new RegExp(choice) }));
}

/** Waits until exactly one dialog is open (the Move to sheet has gone) and returns it. */
async function onlyDialog(name) {
  const dialog = await screen.findByRole("dialog", { name });
  await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
  return dialog;
}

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

  it("item 85: the vacancy's endorsement page IS the board: its header, no List | Board switch, the board of this vacancy only", async () => {
    renderBoard();
    expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Cashier", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Kabayan Mart · 1 of 3 slots filled")).toBeInTheDocument();
    expect(screen.getByText("The vacancy fills, and closes out, when the last slot is deployed.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Application Board" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument(); // neither decision 71's tabs nor item 81's switch
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^Endorsement sent / })).not.toBeInTheDocument(); // no List batches
    expect(screen.getByTestId("location")).toHaveTextContent(new RegExp(`^${PAGE}$`));
    expect(boardCalls().map(([p]) => p)).toEqual([BOARD_PATH]);
    expect(api.get.mock.calls.map(([p]) => p).filter((p) => p.startsWith("/admin/endorsements"))).toEqual([`/admin/endorsements/${VACANCY_ID}`]);
  });

  it.each(["?view=board", "?view=list", "?view=list&vacancyId=x&search=ana"])(
    "item 85: the old address %s replaces itself with the bare page (the board)",
    async (query) => {
      const { router } = renderBoard(`${PAGE}${query}`);
      expect(await screen.findByText("Ana Reyes")).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(PAGE);
      expect(router.state.location.search).toBe("");
      expect(router.state.historyAction).toBe("REPLACE");
      expect(screen.queryByRole("tab")).not.toBeInTheDocument();
      expect(boardCalls().map(([p]) => p)).toEqual([BOARD_PATH]);
    },
  );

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

  // Item 92 (owner, Dec 24): the menu lists each batch's score sheet PDFs instead of the batch's printable page (which
  // stays in a card's Details, below). Its entries are the items the endorsement page returns: everyone still with
  // the client or deployed (the API leaves out not hired, training failed and removed applicants).
  const BATCH_E1 = [
    ["Ana Reyes", "a-ana"],
    ["Hana Uy", "a-hana"],
    ["Carla Tan", "a-carla"],
    ["Jo Lee", "a-jo"], // deployed (hired)
    ["Fay Go", "a-fay"],
    ["Bea Cruz", "a-bea"],
    ["Odi Lim", "a-old"],
  ];

  it("item 92: Printable pages lists every batch (an empty one too) with its applicants' score sheet PDFs, no printable page", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await user.click(screen.getByRole("button", { name: "Printable pages" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("group")).toHaveLength(2);
    expect(within(menu).getByText("Endorsement sent Oct 10, 2030, 2:00 PM")).toBeInTheDocument();
    expect(within(menu).getByText("Endorsement sent Oct 1, 2030, 2:00 PM")).toBeInTheDocument();
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([...BATCH_E1.map(([name]) => `Score sheet PDF: ${name}`), "No applicants left in this batch"]);
    expect(items.at(-1)).toHaveAttribute("aria-disabled", "true");
    for (const item of items) expect(item).not.toHaveAttribute("href");
    expect(menu.querySelector('a[href*="/print/"]')).toBeNull();
    expect(api.download).not.toHaveBeenCalled(); // opening the menu downloads nothing
  });

  it("item 92: each Score sheet PDF entry downloads that applicant's PDF (sheet + resume), with no 409 or error", async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => "blob:sheet");
    URL.revokeObjectURL = vi.fn();
    api.download.mockImplementation(async () => ({ blob: new Blob(["%PDF-"]), filename: "x_ScoreSheet.pdf", headers: new Headers({ "X-Resume": "added" }) }));
    renderBoard();
    await screen.findByText("Ana Reyes");
    for (const [name, applicationId] of BATCH_E1) {
      await user.click(screen.getByRole("button", { name: "Printable pages" }));
      await user.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: `Score sheet PDF: ${name}` }));
      await vi.waitFor(() => expect(api.download).toHaveBeenLastCalledWith(`/admin/applications/${applicationId}/score-sheet.pdf`));
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Printable pages" })).not.toHaveAttribute("aria-busy"));
    }
    expect(api.download).toHaveBeenCalledTimes(BATCH_E1.length);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(BATCH_E1.length);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("decisions 33 and 39-2 (from the List): no Download packet and no rematch button anywhere on the page", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    expect(screen.queryByText("Download packet")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("button", { name: /endorsement packet|rematch/i })).toEqual([]);
    expect(screen.queryByText("Rematch:")).not.toBeInTheDocument();
    expect(api.download).not.toHaveBeenCalled();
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
    // item 85: an Endorsed card shows its final interview (Philippine time) instead of the applied date
    expect(within(column("Endorsed / Final interview")).getByText("Final interview Oct 16, 2030, 9:30 AM")).toBeInTheDocument();
    expect(within(column("For training")).getByText("Hana Uy")).toBeInTheDocument();
    expect(within(column("For orientation")).getByText("Carla Tan")).toBeInTheDocument();
    expect(within(column("Deployed")).getByText("Jo Lee")).toBeInTheDocument();
    for (const hidden of HIDDEN) expect(screen.queryByText(hidden.applicantName)).not.toBeInTheDocument();
    // locked cards (Deployed, Closed): no handle, no Move to; an endorsement-stage card has both
    expect(screen.queryByRole("button", { name: "Drag Jo Lee" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move Jo Lee to…" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drag Ana Reyes" })).toBeInTheDocument();
    // item 85: Details on every card with an endorsement item (locked ones too), never without one
    expect(screen.getByRole("button", { name: "Endorsement details for Ana Reyes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Endorsement details for Jo Lee" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Endorsement details for Lia Go" })).not.toBeInTheDocument();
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
    expect(screen.getByTestId("location")).toHaveTextContent(new RegExp(`^${PAGE}$`));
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

// ---------------------------------------------------------------- item 85: the Move confirm (replaces the 6 s Undo)

describe("item 85: a stage step asks first (the Move confirm)", () => {
  it("Move to → the confirm (the card drawn in its target meanwhile); Move posts once, the owner's toast, the board refetches", async () => {
    api.post.mockImplementation(async () => {
      board = boardOf(ALL.map((c) => (c === ANA ? { ...ANA, status: "for_training" } : c))); // the server moved it
      return { itemId: "item-ana", status: "for_training" };
    });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    const before = boardCalls().length;
    await moveVia(user, "Ana Reyes", "For training · Proceed");
    const dialog = await onlyDialog(confirmName("Ana Reyes", "Endorsed / Final interview", "For training"));
    expect(within(dialog).getByText("This can't be moved back on the board.")).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button").map((b) => b.textContent).filter((t) => t !== "Close" && t !== "")).toEqual(["Cancel", "Move"]);
    expect(within(behind("For training")).getByText("Ana Reyes")).toBeInTheDocument(); // drawn in its target column
    expect(api.post).not.toHaveBeenCalled(); // nothing is sent before Move

    await user.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ana Reyes moved to For training. They were notified in VERA."));
    expect(api.post.mock.calls).toEqual([["/admin/endorsement-items/item-ana/advance", { to: "for_training" }]]);
    await waitFor(() => expect(boardCalls().length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(column("For training")).getByText("Ana Reyes")).toBeInTheDocument(); // where the server has it
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("opens with the focus on Cancel: Enter alone cancels; the card returns and gets the focus back; nothing is sent", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await moveVia(user, "Ana Reyes", "For training · Proceed");
    const dialog = await onlyDialog(confirmName("Ana Reyes", "Endorsed / Final interview", "For training"));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument());
    expect(within(column("For training")).queryByText("Ana Reyes")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Drag Ana Reyes" })).toHaveFocus());
    expect(api.post).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Cancel returns the card; nothing is sent, ever", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Hana Uy");
    await moveVia(user, "Hana Uy", "For requirements · Training passed");
    const dialog = await onlyDialog(confirmName("Hana Uy", "For training", "For requirements"));
    expect(within(behind("For requirements")).getByText("Hana Uy")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(within(column("For training")).getByText("Hana Uy")).toBeInTheDocument());
    expect(within(column("For requirements")).queryByText("Hana Uy")).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("Move is disabled while the request runs: a double click sends exactly one request", async () => {
    let finish;
    api.post.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await moveVia(user, "Ana Reyes", "For training · Proceed");
    const dialog = await onlyDialog(confirmName("Ana Reyes", "Endorsed / Final interview", "For training"));
    const moveButton = within(dialog).getByRole("button", { name: "Move" });
    await user.dblClick(moveButton);
    await waitFor(() => expect(moveButton).toBeDisabled());
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(api.post).toHaveBeenCalledTimes(1);
    await act(async () => finish({ itemId: "item-ana", status: "for_training" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it.each([
    [[], "Ana Reyes", "For training · Proceed", "Endorsed / Final interview", "For training", "item-ana", "for_training"],
    [[], "Hana Uy", "For requirements · Training passed", "For training", "For requirements", "item-hana", "for_requirements"],
    [[FAY], "Fay Go", "For orientation · For orientation", "For requirements", "For orientation", "item-fay", "for_orientation"],
  ])("each stage step (%#: %s) posts its next stage through /advance", async (extra, name, choice, from, to, itemId, status) => {
    board = boardOf([...ALL, ...extra]);
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText(name);
    await moveVia(user, name, choice);
    const dialog = await onlyDialog(confirmName(name, from, to));
    await user.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(`${name} moved to ${to}. They were notified in VERA.`));
    expect(api.post.mock.calls).toEqual([[`/admin/endorsement-items/${itemId}/advance`, { to: status }]]);
  });

  it("an API error (409): the confirm closes, the server's message, the card back where the server has it, the board refetched", async () => {
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "This applicant is not at the step before that stage. Refresh the page."));
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    const before = boardCalls().length;
    await moveVia(user, "Ana Reyes", "For training · Proceed");
    const dialog = await onlyDialog(confirmName("Ana Reyes", "Endorsed / Final interview", "For training"));
    await user.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This applicant is not at the step before that stage. Refresh the page."));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument());
    expect(boardCalls().length).toBeGreaterThan(before);
    expect(toast.success).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("leaving the page while the confirm is open sends nothing", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await moveVia(user, "Ana Reyes", "For training · Proceed");
    await onlyDialog(confirmName("Ana Reyes", "Endorsed / Final interview", "For training"));
    fireEvent.click(screen.getByText("Leave the board")); // the page behind the modal is inert: a direct click
    expect(await screen.findByText("Another page")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- the existing dialogs (one dialog, with the sentence)

describe("item 85: moves with consequences open their existing dialog with the same sentence", () => {
  it("Mark as deployed: the sentence once, one dialog; Cancel sends nothing and the card returns; Confirm sends once", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Carla Tan");
    await moveVia(user, "Carla Tan", "Deployed · Mark as deployed");
    const dialog = await onlyDialog("Mark Carla Tan as deployed?");
    expect(screen.getAllByText(SENTENCE("Carla Tan", "For orientation", "Deployed"))).toHaveLength(1);
    expect(within(dialog).getByText(SENTENCE("Carla Tan", "For orientation", "Deployed"))).toBeInTheDocument();
    expect(within(behind("Deployed")).getByText("Carla Tan")).toBeInTheDocument(); // drawn in its target meanwhile
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(within(column("For orientation")).getByText("Carla Tan")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Drag Carla Tan" })).toHaveFocus()); // the focus is back on the card
    expect(api.patch).not.toHaveBeenCalled();

    await moveVia(user, "Carla Tan", "Deployed · Mark as deployed");
    await user.click(within(await onlyDialog("Mark Carla Tan as deployed?")).getByRole("button", { name: "Mark as deployed" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch).toHaveBeenCalledWith("/admin/endorsement-items/item-carla/outcome", { outcome: "hired", remarks: null });
  });

  it("Remove from endorsement and Not hired open their dialogs from the Closed choices, each with its sentence", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await moveVia(user, "Ana Reyes", "Closed: Remove from endorsement");
    const remove = await onlyDialog("Remove Ana Reyes from the endorsement?");
    expect(within(remove).getByText(SENTENCE("Ana Reyes", "Endorsed / Final interview", "Closed: Remove from endorsement"))).toBeInTheDocument();
    await user.click(within(remove).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await moveVia(user, "Ana Reyes", "Closed: Not hired");
    const notHired = await onlyDialog("Mark Ana Reyes as not hired?");
    expect(within(notHired).getByText(SENTENCE("Ana Reyes", "Endorsed / Final interview", "Closed: Not hired"))).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("item 81: Training failed opens its existing dialog from the Closed choices: its consequence and sentence; Cancel sends nothing, Confirm posts by item once", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Hana Uy");
    await moveVia(user, "Hana Uy", "Closed: Training failed");
    const first = await onlyDialog("Mark Hana Uy's training as failed?");
    expect(within(first).getByText(SENTENCE("Hana Uy", "For training", "Closed: Training failed"))).toBeInTheDocument();
    expect(
      within(first).getByText(
        "Hana Uy does not continue: they join the applicant pool (Returned by Client) and can no longer apply to Kabayan Mart's jobs; they can apply to other jobs.",
      ),
    ).toBeInTheDocument();
    await user.click(within(first).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();

    await moveVia(user, "Hana Uy", "Closed: Training failed");
    const dialog = await onlyDialog("Mark Hana Uy's training as failed?");
    await user.click(within(dialog).getByRole("button", { name: "Mark training failed" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/admin/endorsement-items/item-hana/training-failed");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Marked Hana Uy's training as failed."));
  });

  it("Move to lists only the allowed forward moves, each opening a confirmation; none → the reason", async () => {
    board = boardOf([...ALL, OLD]);
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Lia Go");
    await user.click(screen.getByRole("button", { name: "Move Lia Go to…" }));
    const dialog = await screen.findByRole("dialog", { name: "Move Lia Go to…" });
    expect(within(dialog).getByText("No move available here.")).toBeInTheDocument();
    expect(within(dialog).getByText(REASONS.noItem)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const choices = async (name) => {
      await user.click(screen.getByRole("button", { name: `Move ${name} to…` }));
      const sheet = await screen.findByRole("dialog", { name: `Move ${name} to…` });
      const list = within(sheet).getAllByRole("button").map((b) => b.textContent).filter((t) => t !== "Cancel" && t !== "Close");
      await user.click(within(sheet).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      return list;
    };
    expect(await choices("Ana Reyes")).toEqual([
      "For training · ProceedOpens a confirmation first.",
      "Closed: Not hiredOpens a confirmation first.",
      "Closed: Remove from endorsementOpens a confirmation first.",
    ]);
    // an old For hiring row can still be deployed (no stage step for it)
    expect(await choices("Odi Lim")).toEqual(["Deployed · Mark as deployedOpens a confirmation first.", "Closed: Not hiredOpens a confirmation first."]);
  });
});

// ---------------------------------------------------------------- the List's dialogs, through the board

const CLOSE_OUT = {
  [`/admin/screening/${VACANCY_ID}`]: { groups: { experienced: { shortlisted: [], waitingPool: [{ applicationId: "w1" }] }, first_time: { shortlisted: [], waitingPool: [] } } },
  [`/admin/interviews?vacancyId=${VACANCY_ID}`]: [],
  // with the client: Carla (for_orientation, being deployed) and one in training → 1 more standby, plus the notified one
  [`/admin/vacancies/${VACANCY_ID}/ranking`]: { vacancy: {}, ranking: [{ status: "for_training" }, { status: "for_orientation" }, { status: "for_endorsement" }, { status: "hired" }] },
};

describe("item 85: the client-step dialogs (moved from the List), reached through the board", () => {
  it("not hired before the final interview (an old endorsed row): the confirm says the client declined, then sends only outcome and remarks", async () => {
    board = boardOf([...ALL, BEA]);
    api.patch.mockResolvedValue({ itemId: "item-bea", status: "not_hired", vacancyStatus: "endorsing", closeOut: null });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Bea Cruz");
    await moveVia(user, "Bea Cruz", "Closed: Not hired");
    const dialog = await onlyDialog("Mark Bea Cruz as not hired?");
    expect(
      within(dialog).getByText(
        "Kabayan Mart declined before the final interview: Bea Cruz joins the applicant pool and can no longer apply to Kabayan Mart's jobs for 1 year; they can apply to other jobs, and VERA looks for another job for them.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Date")).not.toBeInTheDocument(); // the time is the final interview now
    await user.type(within(dialog).getByLabelText("Remarks (HR only, optional)"), "Chose another candidate");
    await user.click(within(dialog).getByRole("button", { name: "Mark as not hired" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/endorsement-items/item-bea/outcome", { outcome: "not_hired", remarks: "Chose another candidate" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Marked Bea Cruz as not hired."));
  });

  it.each([
    ["Ana Reyes", "did not continue after the final interview"],
    ["Hana Uy", "decided not to hire during training"],
    ["Fay Go", "decided not to hire at the requirements step"],
    ["Carla Tan", "decided not to hire at orientation"],
    ["Odi Lim", "decided not to hire"],
  ])("Not hired for %s opens the not-hired confirm with its stage's wording", async (name, meaning) => {
    board = boardOf([...ALL, FAY, OLD]);
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText(name);
    await moveVia(user, name, "Closed: Not hired");
    const dialog = await onlyDialog(`Mark ${name} as not hired?`);
    expect(within(dialog).getByText(new RegExp(`^Kabayan Mart ${meaning}: ${name} joins the applicant pool`))).toBeInTheDocument();
  });

  it("a deployment that fills (from For orientation): the confirm shows the close-out counts and the toast reports the fill", async () => {
    board = boardOf(ALL, { ...VACANCY, hiredCount: 2 }); // slots 3: the next deployment fills
    api.get.mockImplementation(serveGet(CLOSE_OUT));
    api.patch.mockResolvedValue({ itemId: "item-carla", status: "hired", vacancyStatus: "filled", closeOut: { notSelected: 1, standby: 2 } });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Carla Tan");
    await moveVia(user, "Carla Tan", "Deployed · Mark as deployed");
    const dialog = await onlyDialog("Mark Carla Tan as deployed?");
    expect(await within(dialog).findByText("This fills Cashier (3 of 3 deployed): the vacancy closes.")).toBeInTheDocument();
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "1 applicant in the waiting pool, screening, or interview → Not selected",
      "2 applicants (passed, notified, or still with the client) → Standby",
    ]);
    await user.click(within(dialog).getByRole("button", { name: "Mark as deployed" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/endorsement-items/item-carla/outcome", { outcome: "hired", remarks: null });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Marked as deployed. Cashier is now filled: 1 not selected, 2 moved to standby."));
  });

  it("a deployment that does not fill says how many slots are filled after it", async () => {
    api.patch.mockResolvedValue({ itemId: "item-carla", status: "hired", vacancyStatus: "endorsing", closeOut: null });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Carla Tan");
    await moveVia(user, "Carla Tan", "Deployed · Mark as deployed");
    const dialog = await onlyDialog("Mark Carla Tan as deployed?");
    expect(within(dialog).getByText("After this, 2 of 3 slots are filled; the vacancy stays open for the others.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Mark as deployed" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Marked Carla Tan as deployed."));
  });

  it("a 409 (decided by someone else) stays in the dialog (the typed remarks are kept); Cancel then returns the card", async () => {
    api.patch.mockRejectedValue(new ApiError(409, "CONFLICT", "The client's decision for this applicant was already recorded, or the application moved. Refresh the page."));
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await moveVia(user, "Ana Reyes", "Closed: Not hired");
    const dialog = await onlyDialog("Mark Ana Reyes as not hired?");
    await user.type(within(dialog).getByLabelText("Remarks (HR only, optional)"), "Client called");
    await user.click(within(dialog).getByRole("button", { name: "Mark as not hired" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("already recorded");
    expect(within(dialog).getByLabelText("Remarks (HR only, optional)")).toHaveValue("Client called");
    expect(toast.error).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument());
  });

  it("S17: Mark as not hired shows the rematch result from the response (offered / no match / failed)", async () => {
    const cases = [
      [{ status: "offered", offerId: "o1", jobTitle: "Store Crew", companyName: "ClayGo" }, "success", "Marked Ana Reyes as not hired. VERA offered them Store Crew at ClayGo."],
      [{ status: "no_match" }, "success", "Marked Ana Reyes as not hired. No matching open job right now; they stay in the applicant pool."],
      // decision 39-2: no manual rematch to point to; the applicant stays in the pool for the next published job
      [{ status: "failed" }, "error", "Marked Ana Reyes as not hired. The rematch did not run; they stay in the applicant pool and are matched when a new job is published."],
    ];
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    for (const [rematch, kind, text] of cases) {
      api.patch.mockResolvedValueOnce({ itemId: "item-ana", status: "not_hired", vacancyStatus: "endorsing", closeOut: null, rematch });
      await waitFor(() => expect(screen.getByRole("button", { name: "Move Ana Reyes to…" })).toBeInTheDocument()); // back after the refetch
      await moveVia(user, "Ana Reyes", "Closed: Not hired");
      await user.click(within(await onlyDialog("Mark Ana Reyes as not hired?")).getByRole("button", { name: "Mark as not hired" }));
      await waitFor(() => expect(toast[kind]).toHaveBeenLastCalledWith(text));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
  });

  it("decision 39-3: Remove (reason required, trimmed, posts by item); a 409 shows in the dialog, then the success", async () => {
    api.post
      .mockRejectedValueOnce(new ApiError(409, "CONFLICT", "Only an applicant at the final interview can be removed. Refresh the page."))
      .mockResolvedValueOnce({ itemId: "item-ana", applicationId: "a-ana", status: "archived" });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await moveVia(user, "Ana Reyes", "Closed: Remove from endorsement");
    const dialog = await onlyDialog("Remove Ana Reyes from the endorsement?");
    expect(
      within(dialog).getByText(
        "Ana Reyes will not continue with Kabayan Mart for Cashier. The application is closed (neutral: no applicant pool entry, no company block) and the place can be given to another passed applicant. The applicant is told only that the application is closed.",
      ),
    ).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("Reason"), "no");
    await user.click(within(dialog).getByRole("button", { name: "Remove from endorsement" }));
    expect(within(dialog).getByText("Write at least 5 characters.")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await user.clear(within(dialog).getByLabelText("Reason"));
    await user.type(within(dialog).getByLabelText("Reason"), "  Accepted another job offer.  ");
    await user.click(within(dialog).getByRole("button", { name: "Remove from endorsement" }));
    expect(api.post).toHaveBeenCalledWith("/admin/endorsement-items/item-ana/remove", { reason: "Accepted another job offer." });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Only an applicant at the final interview can be removed.");
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Remove from endorsement" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ana Reyes was removed from the endorsement."));
    expect(api.post).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------- item 85: the card's Details (the List's information)

describe("item 85: the card's Details (rank, batch, final interview, Change time)", () => {
  it("shows the rank, type, the client's decision, the final interview and instructions, the batch with its Printable page", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await user.click(screen.getByRole("button", { name: "Endorsement details for Ana Reyes" }));
    const dialog = await screen.findByRole("dialog", { name: "Endorsement details: Ana Reyes" });
    expect(within(dialog).getByText("Rank #1 · Experienced")).toBeInTheDocument();
    expect(within(dialog).getByText("Waiting for the client")).toBeInTheDocument();
    expect(within(dialog).getByText("Final interview Oct 16, 2030, 9:30 AM (Philippine time)")).toBeInTheDocument();
    expect(within(dialog).getByText("Instructions: Bring two valid IDs.")).toBeInTheDocument();
    expect(within(dialog).getByText("Endorsement sent Oct 10, 2030, 2:00 PM")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Printable page" })).toHaveAttribute("href", `/admin/endorsements/${VACANCY_ID}/print/e1`);
    expect(within(dialog).getByRole("button", { name: "Change Ana Reyes's final interview time" })).toHaveTextContent("Change time");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a Deployed card: Deployed and HR's remarks, no final interview action; a first-time applicant's type", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Jo Lee");
    await user.click(screen.getByRole("button", { name: "Endorsement details for Jo Lee" }));
    const jo = await screen.findByRole("dialog", { name: "Endorsement details: Jo Lee" });
    expect(within(jo).getByText("Deployed")).toBeInTheDocument();
    expect(within(jo).getByText("Remarks: Started on Dec 1.")).toBeInTheDocument();
    expect(within(jo).queryByRole("button", { name: /final interview/ })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Endorsement details for Hana Uy" }));
    expect(within(await screen.findByRole("dialog", { name: "Endorsement details: Hana Uy" })).getByText("Rank #2 · First-time")).toBeInTheDocument();
  });

  it("Schedule final interview (an old endorsed row): date and time required, sent in Philippine time with the details; the toast says notified", async () => {
    board = boardOf([...ALL, BEA]);
    api.post.mockResolvedValue({ itemId: "item-bea", status: "final_interview_scheduled" });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Bea Cruz");
    await user.click(screen.getByRole("button", { name: "Endorsement details for Bea Cruz" }));
    await user.click(await screen.findByRole("button", { name: "Schedule Bea Cruz's final interview" }));
    const dialog = await screen.findByRole("dialog", { name: "Schedule Bea Cruz's final interview" });
    await user.type(within(dialog).getByLabelText("Date"), "2030-10-20");
    await user.click(within(dialog).getByRole("button", { name: "Schedule and notify" }));
    expect(within(dialog).getByText("Enter the date and the time.")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(0);
    await user.type(within(dialog).getByLabelText("Time"), "09:30");
    await user.type(within(dialog).getByLabelText("Instructions for the applicant (optional, no company name)"), "Bring two valid IDs.");
    await user.click(within(dialog).getByRole("button", { name: "Schedule and notify" }));
    expect(api.post).toHaveBeenCalledWith("/admin/endorsement-items/item-bea/final-interview", {
      scheduledAt: "2030-10-20T09:30:00+08:00",
      details: "Bring two valid IDs.",
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Final interview scheduled. Bea Cruz was notified."));
  });

  it("Change time is prefilled from the stored final interview (Philippine time) and the API's 422 shows in the dialog", async () => {
    api.post.mockRejectedValue(new ApiError(422, "BUSINESS_RULE", "Remove the company name: applicants never see the client company."));
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    await user.click(screen.getByRole("button", { name: "Endorsement details for Ana Reyes" }));
    await user.click(await screen.findByRole("button", { name: "Change Ana Reyes's final interview time" }));
    const dialog = await screen.findByRole("dialog", { name: "Change Ana Reyes's final interview" });
    expect(within(dialog).getByLabelText("Date")).toHaveValue("2030-10-16");
    expect(within(dialog).getByLabelText("Time")).toHaveValue("09:30");
    expect(within(dialog).getByLabelText("Instructions for the applicant (optional, no company name)")).toHaveValue("Bring two valid IDs.");
    await user.click(within(dialog).getByRole("button", { name: "Save and notify" }));
    expect(api.post).toHaveBeenCalledWith("/admin/endorsement-items/item-ana/final-interview", {
      scheduledAt: "2030-10-16T09:30:00+08:00",
      details: "Bring two valid IDs.",
    });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Remove the company name");
  });
});

// ---------------------------------------------------------------- keyboard dragging (dnd-kit)

const ORDER = BOARD_COLUMNS.map((c) => c.id);
/**
 * jsdom has no layout: columns side by side (300px apart), cards stacked in them, Closed zones stacked. Item 89: the
 * drag overlay starts where the dragged card is (its rect).
 */
function stubLayout() {
  Element.prototype.scrollIntoView = vi.fn();
  const rect = (left, top, width, height) => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON() {} });
  return vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stub() {
    const overlay = this.dataset?.boardOverlay ?? this.firstElementChild?.dataset?.boardOverlay; // dnd-kit measures its own wrapper
    if (overlay) return document.querySelector(`[data-board-card="${overlay}"]`).getBoundingClientRect();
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
  it("Space → ArrowRight → Space opens the Move confirm; the targets Ana may not reach look disabled; Escape returns her and the focus", async () => {
    const layout = stubLayout();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    const live = recordLiveRegion();
    screen.getByRole("button", { name: "Drag Ana Reyes" }).focus();
    await user.keyboard("[Space]");
    await waitFor(() => expect(live.said).toContain("Ana Reyes is over Endorsed / Final interview: the same stage.")); // picked up
    // item 85: while she is dragged, only For training and her Closed zones are allowed; the rest look disabled
    for (const label of ["For requirements", "For orientation", "Deployed"]) expect(column(label)).toHaveAttribute("aria-disabled", "true");
    for (const label of ["Endorsed / Final interview", "For training", "Closed"]) expect(column(label)).not.toHaveAttribute("aria-disabled");
    const zones = within(column("Closed")).getByRole("list", { name: "Close the application" });
    expect(within(zones).getAllByRole("listitem").map((z) => [z.textContent, z.getAttribute("aria-disabled")])).toEqual([
      ["Not hired", null],
      ["Remove from endorsement", null],
    ]);
    await user.keyboard("[ArrowRight]");
    await waitFor(() => expect(live.said).toContain("Ana Reyes is over For training: Proceed, opens a confirmation."));
    await user.keyboard("[Space]");
    const dialog = await screen.findByRole("dialog", { name: confirmName("Ana Reyes", "Endorsed / Final interview", "For training") });
    expect(live.said).toContain("Dropped on For training. Proceed, opens a confirmation.");
    expect(within(behind("For training")).getByText("Ana Reyes")).toBeInTheDocument();
    for (const label of ENDORSEMENT_LABELS) expect(behind(label)).not.toHaveAttribute("aria-disabled"); // not dragging any more
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Drag Ana Reyes" })).toHaveFocus());
    expect(api.post).not.toHaveBeenCalled();
    live.stop();
    layout.mockRestore();
  });

  it("…then Move sends the one /advance request", async () => {
    const layout = stubLayout();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    screen.getByRole("button", { name: "Drag Ana Reyes" }).focus();
    await user.keyboard("[Space]");
    await user.keyboard("[ArrowRight]");
    await user.keyboard("[Space]");
    const dialog = await screen.findByRole("dialog", { name: confirmName("Ana Reyes", "Endorsed / Final interview", "For training") });
    await user.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ana Reyes moved to For training. They were notified in VERA."));
    expect(api.post.mock.calls).toEqual([["/admin/endorsement-items/item-ana/advance", { to: "for_training" }]]);
    layout.mockRestore();
  });

  it("a refused drop (backward) stays where it was, shows the reason and sends nothing (the server refuses it too: endorsements.test.js)", async () => {
    const layout = stubLayout();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Hana Uy");
    const live = recordLiveRegion();
    screen.getByRole("button", { name: "Drag Hana Uy" }).focus();
    await user.keyboard("[Space]");
    await waitFor(() => expect(live.said).toContain("Hana Uy is over For training: the same stage.")); // picked up
    expect(column("Endorsed / Final interview")).toHaveAttribute("aria-disabled", "true"); // an earlier stage looks disabled
    await user.keyboard("[ArrowLeft]");
    await waitFor(() => expect(live.said).toContain(`Hana Uy is over Endorsed / Final interview: ${REASONS.backward}.`));
    await user.keyboard("[Space]");
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(REASONS.backward));
    expect(within(column("For training")).getByText("Hana Uy")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    live.stop();
    layout.mockRestore();
  });

  it("item 85: a later stage that is not allowed (skipping one) is refused with the next step, no confirm, nothing sent", async () => {
    const layout = stubLayout();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    const live = recordLiveRegion();
    screen.getByRole("button", { name: "Drag Ana Reyes" }).focus();
    await user.keyboard("[Space]");
    await waitFor(() => expect(live.said).toContain("Ana Reyes is over Endorsed / Final interview: the same stage."));
    await user.keyboard("[ArrowRight]");
    await user.keyboard("[ArrowRight]");
    await waitFor(() => expect(live.said).toContain("Ana Reyes is over For requirements: One stage at a time. Next: Proceed.."));
    await user.keyboard("[Space]");
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("One stage at a time. Next: Proceed."));
    expect(within(column("Endorsed / Final interview")).getByText("Ana Reyes")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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

  it("item 81: the six stage chips with counts (Endorsed / Final interview first shown), no drag handles; a tap lists only the forward targets", async () => {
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
    expect(screen.getByText("Tap a card to move it to a later stage. You confirm first; the applicant is notified.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Ana Reyes/ })); // the card (decision 74: its menu is a separate button)
    const sheet = await screen.findByRole("dialog", { name: "Move Ana Reyes to…" });
    const choices = within(sheet).getAllByRole("button").map((b) => b.textContent).filter((t) => t !== "Cancel" && t !== "Close");
    expect(choices).toEqual([
      "For training · ProceedOpens a confirmation first.",
      "Closed: Not hiredOpens a confirmation first.",
      "Closed: Remove from endorsementOpens a confirmation first.",
    ]);
  });

  it("a move from the sheet asks first: Cancel returns the card and its focus; Move posts once; a locked card is not a button; no item → why", async () => {
    const user = userEvent.setup();
    renderBoard();
    const stages = await screen.findByRole("group", { name: "Stages" });
    await user.click(within(stages).getByRole("button", { name: "Deployed 1" }));
    expect(screen.getByText("Jo Lee")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Jo Lee/ })).not.toBeInTheDocument(); // decision 74: only its menu is a button
    expect(screen.getByRole("button", { name: "Account actions for Jo Lee" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Endorsement details for Jo Lee" })).toHaveClass("size-11"); // item 85: 44 px
    await user.click(within(stages).getByRole("button", { name: "Endorsed / Final interview 2" }));
    await user.click(screen.getByRole("button", { name: /^Lia Go/ }));
    const none = await screen.findByRole("dialog", { name: "Move Lia Go to…" });
    expect(within(none).getByText(REASONS.noItem)).toBeInTheDocument();
    await user.click(within(none).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /^Ana Reyes/ }));
    await user.click(within(await screen.findByRole("dialog", { name: "Move Ana Reyes to…" })).getByRole("button", { name: /For training · Proceed/ }));
    let confirm = await onlyDialog(confirmName("Ana Reyes", "Endorsed / Final interview", "For training"));
    expect(within(stages).getByRole("button", { name: "For training 2", hidden: true })).toBeInTheDocument(); // drawn in its target meanwhile
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: /^Ana Reyes/ })).toHaveFocus());
    expect(api.post).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^Ana Reyes/ }));
    await user.click(within(await screen.findByRole("dialog", { name: "Move Ana Reyes to…" })).getByRole("button", { name: /For training · Proceed/ }));
    confirm = await onlyDialog(confirmName("Ana Reyes", "Endorsed / Final interview", "For training"));
    await user.click(within(confirm).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ana Reyes moved to For training. They were notified in VERA."));
    expect(api.post.mock.calls).toEqual([["/admin/endorsement-items/item-ana/advance", { to: "for_training" }]]);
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

// ---------------------------------------------------------------- item 89: the board scrolls in its own window

describe("item 89: the board fits the window; each column scrolls its own cards", () => {
  const boxOf = (label) => within(column(label)).getByRole("group", { name: `${label} cards` });
  const allBoxes = () => [...document.querySelectorAll('[data-slot="board-scroll"]')];
  const row = () => document.querySelector("[data-board-row]");
  const rectAt = (top, height) => ({ x: 0, y: top, left: 0, top, width: 260, height, right: 260, bottom: top + height, toJSON() {} });
  let observers;
  class FakeResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.targets = [];
      this.disconnect = vi.fn();
      observers.push(this);
    }
    observe(target) {
      this.targets.push(target);
    }
    unobserve() {}
  }
  beforeEach(() => {
    observers = [];
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete Element.prototype.scrollIntoView;
  });

  it("the board is as tall as the window below its top, less the row's scrollbar (at least 384px); again on a resize and when an ancestor changes size; cleaned up on unmount", async () => {
    vi.stubGlobal("innerHeight", 1000);
    let top = 300;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stub() {
      return rectAt(this.dataset?.boardRow !== undefined ? top : 0, 0);
    });
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderBoard();
    await screen.findByText("Ana Reyes");
    expect(row().style.getPropertyValue("--board-h")).toBe("664px"); // 1000 − 300 − 36, no scrollbar (jsdom: 0)

    // a classic (Windows) horizontal scrollbar under the columns: offsetHeight − clientHeight = 15px, taken off too
    Object.defineProperty(row(), "offsetHeight", { configurable: true, value: 715 });
    Object.defineProperty(row(), "clientHeight", { configurable: true, value: 700 });
    fireEvent(window, new Event("resize"));
    expect(row().style.getPropertyValue("--board-h")).toBe("649px"); // 1000 − 300 − 36 − 15

    vi.stubGlobal("innerHeight", 600);
    fireEvent(window, new Event("resize"));
    expect(row().style.getPropertyValue("--board-h")).toBe("384px"); // 600 − 300 − 36 − 15 = 249 → the minimum

    // the row's parent and every element above it up to <body> are observed (not <html>), with one observer
    const chain = [];
    for (let element = row().parentElement; element; element = element.parentElement) {
      chain.push(element);
      if (element === document.body) break;
    }
    const page = observers.find((observer) => observer.targets.includes(row().parentElement));
    expect(page).toBeDefined();
    expect(page.targets).toEqual(chain);
    expect(page.targets).not.toContain(document.documentElement);
    // a notice above goes: only the row's parent resizes (the body held at window height does not) → measured again
    vi.stubGlobal("innerHeight", 1000);
    top = 420;
    act(() => page.callback([{ target: row().parentElement }]));
    expect(row().style.getPropertyValue("--board-h")).toBe("529px"); // 1000 − 420 − 36 − 15

    const resizeHandlers = added.mock.calls.filter(([type]) => type === "resize").map(([, handler]) => handler);
    expect(resizeHandlers.length).toBeGreaterThan(0);
    unmount();
    expect(page.disconnect).toHaveBeenCalled();
    for (const handler of resizeHandlers) expect(removed).toHaveBeenCalledWith("resize", handler);
  });

  it("each column: header and count above its own scroll box (the cards inside), at most the board's height; item 86's pattern; every card prints", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    const training = column("For training");
    expect(training).toHaveClass("flex", "flex-col", "max-h-(--board-h)", "print:max-h-none");
    expect(row()).toHaveClass("overflow-x-auto", "print:flex-wrap", "print:overflow-visible"); // sideways scrolling stays
    const box = boxOf("For training");
    expect(box).toHaveAttribute("data-slot", "board-scroll");
    expect(box).toContainElement(within(training).getByText("Hana Uy"));
    expect(box).not.toContainElement(training.querySelector("header")); // the stage name and its count stay visible
    expect(training.querySelector("header")).toHaveTextContent("For training1");
    expect(box).toHaveClass("overflow-y-auto", "overflow-x-hidden", "min-h-0", "print:max-h-none", "print:overflow-visible", "print:mask-none");
    expect(box).toHaveClass("relative"); // the cards' sr-only text is clipped by the box
    expect(box.className.split(" ").filter((c) => /^h-|^max-h-\[|overscroll/.test(c))).toEqual([]); // natural height, no scroll trap
    expect(box.style.height).toBe("");
    expect(box).not.toHaveAttribute("tabindex"); // short: not in the Tab order
    for (const [key, value] of Object.entries({ scrollHeight: 900, clientHeight: 400, scrollTop: 0 })) {
      Object.defineProperty(box, key, { configurable: true, value });
    }
    fireEvent.scroll(box);
    expect(box).toHaveAttribute("tabindex", "0"); // overflowing: Tab can reach it
    expect(within(boxOf("For requirements")).getByText("No applicants")).toBeInTheDocument(); // an empty column has its box too
    expect(within(column("Closed")).queryByRole("group")).not.toBeInTheDocument(); // collapsed: nothing to scroll
  });

  it("phones keep one stage at a time in the page flow: no board row, no scroll box (no nested scrolling)", async () => {
    window.matchMedia = vi.fn((query) => ({ matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderBoard();
    await screen.findByRole("group", { name: "Stages" });
    expect(row()).toBeNull();
    expect(allBoxes()).toEqual([]);
    expect(screen.getByRole("list", { name: "Endorsed / Final interview" }).closest("[data-slot]")).toBeNull();
  });

  it("dragging: the card is drawn in an overlay outside every column; drops on a scrolled long column and on an empty column open their confirm", async () => {
    const extra = Array.from({ length: 12 }, (_, i) => card(`a-x${i}`, `Xen Lee ${i + 1}`, "for_training", { itemId: `item-x${i}`, finalScore: 70 }));
    board = boardOf([...ALL, ...extra]);
    const layout = stubLayout();
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    const box = boxOf("For training");
    Object.defineProperty(box, "scrollTop", { configurable: true, writable: true, value: 600 }); // scrolled down the long column
    fireEvent.scroll(box);

    screen.getByRole("button", { name: "Drag Ana Reyes" }).focus();
    await user.keyboard("[Space]");
    const overlay = await waitFor(() => {
      const element = document.querySelector('[data-board-overlay="a-ana"]');
      expect(element).not.toBeNull();
      return element;
    });
    expect(overlay).toHaveAttribute("aria-hidden", "true");
    expect(overlay.closest("[data-board-target]")).toBeNull(); // no column can clip it
    expect(overlay.closest('[data-slot="board-scroll"]')).toBeNull();
    expect(document.querySelector('[data-board-card="a-ana"]')).toHaveClass("opacity-50"); // stays in its column, dimmed
    await user.keyboard("[ArrowRight]");
    await user.keyboard("[Space]");
    await screen.findByRole("dialog", { name: confirmName("Ana Reyes", "Endorsed / Final interview", "For training") });
    expect(document.querySelector("[data-board-overlay]")).toBeNull(); // gone with the drop
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // an empty column (For requirements) takes a drop too
    await waitFor(() => expect(screen.getByRole("button", { name: "Drag Ana Reyes" })).toHaveFocus());
    screen.getByRole("button", { name: "Drag Hana Uy" }).focus();
    await user.keyboard("[Space]");
    await user.keyboard("[ArrowRight]");
    await user.keyboard("[Space]");
    expect(await screen.findByRole("dialog", { name: confirmName("Hana Uy", "For training", "For requirements") })).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    layout.mockRestore();
  });

  it("a card's menu, its Details and Move to are drawn outside the scrolling columns", async () => {
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Hana Uy");
    await user.click(screen.getByRole("button", { name: "Account actions for Hana Uy" }));
    const menu = await screen.findByRole("menu");
    for (const box of allBoxes()) expect(box).not.toContainElement(menu);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Endorsement details for Hana Uy" }));
    const details = await screen.findByRole("dialog", { name: "Endorsement details: Hana Uy" });
    for (const box of allBoxes()) expect(box).not.toContainElement(details);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Move Hana Uy to…" }));
    const sheet = await screen.findByRole("dialog", { name: "Move Hana Uy to…" });
    for (const box of allBoxes()) expect(box).not.toContainElement(sheet);
  });

  it("after a confirmed move only the moved card's column scrolls, to show it; the page and the other columns stay; a plain refetch scrolls nothing", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stub() {
      if (this.dataset?.slot === "board-scroll") return rectAt(100, 300); // every box shows 100–400
      if (this.dataset?.boardCard === "a-ana") return rectAt(600, 100); // the moved card sits below its box's view
      return rectAt(150, 50);
    });
    api.post.mockImplementation(async () => {
      board = boardOf(ALL.map((c) => (c === ANA ? { ...ANA, status: "for_training" } : c))); // the server moved it
      return { itemId: "item-ana", status: "for_training" };
    });
    const user = userEvent.setup();
    renderBoard();
    await screen.findByText("Ana Reyes");
    const labels = ["Endorsed / Final interview", "For training", "For requirements", "For orientation", "Deployed"];
    const boxes = Object.fromEntries(labels.map((label) => [label, boxOf(label)]));
    labels.forEach((label, i) => Object.defineProperty(boxes[label], "scrollTop", { configurable: true, writable: true, value: 10 * (i + 1) }));

    await moveVia(user, "Ana Reyes", "For training · Proceed");
    const dialog = await onlyDialog(confirmName("Ana Reyes", "Endorsed / Final interview", "For training"));
    await user.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Drag Ana Reyes" })).toHaveFocus());
    expect(within(column("For training")).getByText("Ana Reyes")).toBeInTheDocument();
    for (const label of labels) expect(boxOf(label)).toBe(boxes[label]); // no box was remounted
    expect(boxes["For training"].scrollTop).toBe(20 + 300); // 700 (card bottom) − 400 (box bottom)
    expect(labels.filter((l) => l !== "For training").map((l) => boxes[l].scrollTop)).toEqual([10, 30, 40, 50]);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(scrollTo).not.toHaveBeenCalled();

    // a plain refetch (closing Details refetches the board) scrolls nothing
    const before = boardCalls().length;
    await user.click(screen.getByRole("button", { name: "Endorsement details for Hana Uy" }));
    await screen.findByRole("dialog", { name: "Endorsement details: Hana Uy" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(boardCalls().length).toBeGreaterThan(before));
    expect(labels.map((l) => boxes[l].scrollTop)).toEqual([10, 320, 30, 40, 50]);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it("only the column row may auto-scroll during a drag: the page and every column box are refused", async () => {
    renderBoard();
    await screen.findByText("Ana Reyes");
    const { canScroll } = dnd.props.autoScroll;
    expect(canScroll(row())).toBe(true);
    for (const element of [document.scrollingElement, document.documentElement, document.body]) expect(canScroll(element)).toBe(false);
    expect(allBoxes()).toHaveLength(5); // the five open columns (Closed is collapsed)
    for (const box of allBoxes()) expect(canScroll(box)).toBe(false);
    expect(canScroll(column("For training"))).toBe(false);
  });
});
