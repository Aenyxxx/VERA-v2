// Decision 59 (TC-195 onward): HR's side of client approval — the Client approval card on the vacancy page, Send for
// approval (asks first, 409 in the dialog), the history, Publish disabled with "Waiting for client approval.", the
// draft badges on the vacancy list, and the refresh after Send (no reload).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: Vacancies } = await import("@/pages/admin/Vacancies");
const { default: VacancyDetail } = await import("@/pages/admin/VacancyDetail");

const WEIGHTS = [
  { sectionCode: "A", sectionName: "Communication", weight: 30, items: ["Oral Communication"] },
  { sectionCode: "B", sectionName: "Personal Effectiveness", weight: 30, items: ["Problem Solving"] },
  { sectionCode: "C", sectionName: "Job Specific", weight: 40, items: ["Experience"] },
];
const approval = (over = {}) => ({
  required: true,
  status: "not_sent",
  requestedAt: null,
  decidedAt: null,
  publishBlockedReason: "Waiting for client approval.",
  sent: false,
  history: [],
  ...over,
});
const vacancy = (clientApproval, over = {}) => ({
  vacancyId: "v1",
  companyId: "c1",
  jobTitle: "Cashier",
  companyName: "Kabayan Mart",
  status: "draft",
  jobDescription: "Handles payments.",
  keyResponsibilities: "Process payments",
  requiredSkills: "Cash handling",
  experienceRequirement: null,
  minAge: 18,
  maxAge: 35,
  genderRequirement: "any",
  minEducationLevel: null,
  minHeightCm: null,
  deploymentLocation: "Baliuag",
  employmentType: "Full-time",
  slotsNeeded: 2,
  shortlistPerGroup: 4,
  applicationCap: 16,
  applicationCount: 0,
  endorsementCount: 2,
  matchingThreshold: 40,
  passingScore: 75,
  postedAt: null,
  sectionWeights: WEIGHTS,
  weightTotal: 100,
  editable: { full: true, postingText: false, capIncrease: false },
  clientApproval,
  ...over,
});
const SENT = { action: "sent", withdrawReason: null, comment: null, createdAt: "2026-12-06T01:00:00.000Z", actorName: "Rosa Dela Cruz", actorRole: "hr" };

let current;
let queryClient;

function renderAt(path) {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/vacancies", element: <Vacancies /> },
      { path: "/admin/vacancies/:id", element: <VacancyDetail /> },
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

const card = () => screen.getByRole("region", { name: /Client approval/ });

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async () => current);
  api.list.mockResolvedValue({ data: [], meta: { total: 0 } });
});

describe("Client approval card and Publish (vacancy page)", () => {
  it("a company that does not require approval, never sent: no card, Publish enabled", async () => {
    current = vacancy(approval({ required: false, publishBlockedReason: null }));
    renderAt("/admin/vacancies/v1");
    const publish = await screen.findByRole("button", { name: "Publish" });
    expect(publish).toBeEnabled();
    expect(screen.queryByRole("region", { name: /Client approval/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Waiting for client approval.")).not.toBeInTheDocument();
  });

  it("required and not sent: the badge, Send for approval, and Publish disabled with the reason", async () => {
    current = vacancy(approval());
    renderAt("/admin/vacancies/v1");
    const publish = await screen.findByRole("button", { name: "Publish" });
    expect(publish).toBeDisabled();
    expect(publish).toHaveAttribute("aria-describedby", "publish-blocked");
    expect(document.getElementById("publish-blocked")).toHaveTextContent("Waiting for client approval.");
    expect(within(card()).getByText("Not sent to the client")).toBeInTheDocument();
    expect(within(card()).getByRole("button", { name: "Send for approval" })).toBeInTheDocument();
    expect(within(card()).getByText("Not sent to the client yet. Send it for approval before publishing.")).toBeInTheDocument();
  });

  it("Send asks first; Cancel sends nothing; confirming posts once and the badge updates without a reload", async () => {
    const user = userEvent.setup();
    current = vacancy(approval());
    const pending = vacancy(approval({ status: "pending", requestedAt: SENT.createdAt, sent: true, history: [SENT] }));
    api.post.mockImplementation(async () => {
      current = pending;
      return pending;
    });
    renderAt("/admin/vacancies/v1");
    await user.click(await screen.findByRole("button", { name: "Send for approval" }));
    let confirm = await screen.findByRole("dialog", { name: "Send Cashier to Kabayan Mart for approval?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /for approval\?/ })).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();

    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await user.click(screen.getByRole("button", { name: "Send for approval" }));
    confirm = await screen.findByRole("dialog", { name: "Send Cashier to Kabayan Mart for approval?" });
    await user.click(within(confirm).getByRole("button", { name: "Send for approval" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/vacancies/v1/send-for-approval"));
    expect(api.post).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith("Cashier was sent to Kabayan Mart for approval.");
    expect(await within(card()).findByText("Waiting for the client")).toBeInTheDocument();
    expect(within(card()).queryByRole("button", { name: "Send for approval" })).not.toBeInTheDocument();
    expect(within(card()).getByRole("list", { name: "Approval history" })).toHaveTextContent("Sent to the client");
    expect(within(card()).getByRole("list", { name: "Approval history" })).toHaveTextContent("Rosa Dela Cruz");
    // the vacancy list / detail and the companies are refreshed
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["vacancies"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["companies"] });
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  });

  it("a 409 is shown in the confirm dialog", async () => {
    const user = userEvent.setup();
    current = vacancy(approval());
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "Kabayan Mart has no active client account yet. Add one in User Management."));
    renderAt("/admin/vacancies/v1");
    await user.click(await screen.findByRole("button", { name: "Send for approval" }));
    const confirm = await screen.findByRole("dialog", { name: "Send Cashier to Kabayan Mart for approval?" });
    await user.click(within(confirm).getByRole("button", { name: "Send for approval" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("has no active client account yet");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("history labels, the latest client comment, and Send again after changes were requested", async () => {
    current = vacancy(
      approval({
        status: "changes_requested",
        requestedAt: SENT.createdAt,
        decidedAt: "2026-12-06T03:00:00.000Z",
        sent: true,
        history: [
          { action: "changes_requested", withdrawReason: null, comment: "Please add the night shift.", createdAt: "2026-12-06T03:00:00.000Z", actorName: "Ana Santos", actorRole: "client" },
          SENT,
          { action: "withdrawn", withdrawReason: "flag_off", comment: null, createdAt: "2026-12-05T03:00:00.000Z", actorName: "Rosa Dela Cruz", actorRole: "hr" },
          { action: "withdrawn", withdrawReason: "edited", comment: null, createdAt: "2026-12-04T03:00:00.000Z", actorName: "Rosa Dela Cruz", actorRole: "hr" },
          { action: "approved", withdrawReason: null, comment: null, createdAt: "2026-12-03T03:00:00.000Z", actorName: "Ana Santos", actorRole: "client" },
        ],
      }),
    );
    renderAt("/admin/vacancies/v1");
    const history = await screen.findByRole("list", { name: "Approval history" });
    expect(within(history).getAllByRole("listitem").map((li) => li.firstChild.textContent)).toEqual([
      "Changes requested: Please add the night shift.",
      "Sent to the client",
      "Taken back (client approval turned off)",
      "Taken back (edited)",
      "Approved by the client",
    ]);
    expect(within(card()).getByText("Latest client comment").nextElementSibling).toHaveTextContent("Please add the night shift.");
    expect(within(card()).getByText("Changes requested", { selector: "[data-slot=badge]" })).toBeInTheDocument();
    expect(within(card()).getByRole("button", { name: "Send for approval" })).toBeInTheDocument();
  });

  it("approved: Publish enabled, no Send", async () => {
    current = vacancy(
      approval({ status: "approved", requestedAt: SENT.createdAt, decidedAt: SENT.createdAt, publishBlockedReason: null, sent: true, history: [SENT] }),
    );
    renderAt("/admin/vacancies/v1");
    expect(await screen.findByRole("button", { name: "Publish" })).toBeEnabled();
    expect(within(card()).getByText("Approved by the client")).toBeInTheDocument();
    expect(within(card()).queryByRole("button", { name: "Send for approval" })).not.toBeInTheDocument();
    expect(screen.queryByText("Waiting for client approval.")).not.toBeInTheDocument();
  });

  it("the company stopped requiring approval: the history stays as a record, no Send", async () => {
    current = vacancy(approval({ required: false, status: "changes_requested", publishBlockedReason: null, sent: true, history: [SENT] }));
    renderAt("/admin/vacancies/v1");
    expect(await within(await screen.findByRole("region", { name: /Client approval/ })).findByText(/no longer approves vacancies in VERA/)).toBeInTheDocument();
    expect(within(card()).queryByRole("button", { name: "Send for approval" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeEnabled();
  });
});

describe("Draft badges on the vacancy list", () => {
  const row = (vacancyId, jobTitle, status, requiresClientApproval, clientApprovalStatus) => ({
    vacancyId,
    jobTitle,
    companyName: "Kabayan Mart",
    status,
    slotsNeeded: 2,
    remainingSlots: 2,
    counts: { total: 0, screening: 0, interview: 0, passed: 0, hired: 0 },
    requiresClientApproval,
    clientApprovalStatus,
  });

  it("'Not sent to the client' only when the company requires approval; other states always; never on a published vacancy", async () => {
    api.list.mockResolvedValue({
      data: [
        row("v1", "Required not sent", "draft", true, "not_sent"),
        row("v2", "Free not sent", "draft", false, "not_sent"),
        row("v3", "Free sent back", "draft", false, "changes_requested"),
        row("v4", "Required pending", "draft", true, "pending"),
        row("v5", "Required open", "open", true, "approved"),
      ],
      meta: { total: 5 },
    });
    renderAt("/admin/vacancies");
    const cardOf = async (title) => (await screen.findByRole("heading", { name: title })).closest("a");
    expect(within(await cardOf("Required not sent")).getByText("Not sent to the client")).toBeInTheDocument();
    expect(within(await cardOf("Free not sent")).queryByText("Not sent to the client")).not.toBeInTheDocument();
    expect(within(await cardOf("Free sent back")).getByText("Changes requested")).toBeInTheDocument();
    expect(within(await cardOf("Required pending")).getByText("Waiting for the client")).toBeInTheDocument();
    const open = await cardOf("Required open");
    expect(within(open).queryByText("Approved by the client")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Not sent to the client|Changes requested|Waiting for the client|Approved by the client/)).toHaveLength(3);
  });
});
