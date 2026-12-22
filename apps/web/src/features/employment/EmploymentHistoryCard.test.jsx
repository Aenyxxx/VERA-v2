// Decision 45 (p4): Employment history on My Profile — the job cards, the reason select (A11; owner: required for
// previous jobs, a current job is "Still employed here"), the summary, the gap card, "Why we ask", and Save →
// declaration (49) → one PUT. Decision 66: the jobs are read-only (no Add / Remove, no job fields; a job changes only
// with a new resume); the API's 409 message is shown. Item 88: no Current job / Previous job title (cards are named by
// the job, or "Work history N"); the reason for leaving shows "(Required)".
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { get: vi.fn(), put: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { DECLARATION_AGREE } = await import("@/components/shared/DeclarationDialog");
const { EmploymentHistoryCard } = await import("./EmploymentHistoryCard");

const CURRENT = {
  employmentId: "e1", jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null,
  reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks", source: "resume",
};
const PREVIOUS = {
  employmentId: "e2", jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2023-12",
  reasonForLeaving: null, reasonDetail: null, duties: null, source: "resume",
};
const saved = (jobs = [PREVIOUS, CURRENT], gapNotes = []) => ({ jobs, gapNotes, summary: {} });

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <EmploymentHistoryCard />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}
const card = (name) => screen.getByRole("listitem", { name });
const tile = (label) => screen.getByText(label).nextElementSibling;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T04:00:00Z")); // this month: Dec 2026 (Manila)
  api.get.mockResolvedValue(saved());
});
afterEach(() => vi.useRealTimers());

describe("EmploymentHistoryCard (decision 45)", () => {
  it("one card per job, newest first, with 'From your resume', the period and the reason; the summary and 'Why we ask'", async () => {
    renderCard();
    const jobs = await screen.findByRole("list", { name: "Jobs" });
    expect(within(jobs).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual([
      "Barista · Kape Co.",
      "Cashier · Kabayan Mart",
    ]);
    expect(api.get).toHaveBeenCalledWith("/applicant/employment");
    // item 88: no Current / Previous title; the current job still reads Present + Still employed here, the previous
    // one has its end month and no Present
    expect(within(jobs).queryByText(/Current job|Previous job/)).not.toBeInTheDocument();
    expect(within(card("Barista · Kape Co.")).getByText("From your resume")).toBeInTheDocument();
    expect(within(card("Barista · Kape Co.")).getByText("Mar 2024 – Present (2 yrs 10 mos)")).toBeInTheDocument();
    expect(within(card("Barista · Kape Co.")).getByText("Still employed here")).toBeInTheDocument();
    expect(within(card("Cashier · Kabayan Mart")).getByText("Jan 2020 – Dec 2023 (4 yrs)")).toBeInTheDocument();
    expect(within(card("Cashier · Kabayan Mart")).queryByText(/Present|Still employed here/)).not.toBeInTheDocument();
    expect(within(card("Cashier · Kabayan Mart")).getByText("Missing")).toBeInTheDocument();

    // 48 + 34 months; overlaps would count once (shared employmentSummary)
    expect(tile("Total experience")).toHaveTextContent("6 yrs 10 mos");
    expect(tile("Jobs listed")).toHaveTextContent("2");
    expect(
      screen.getByText((_, el) => el?.tagName === "SPAN" && el.textContent === "Why we ask: reasons for leaving help HR understand your work history during screening. Only HR can see them."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save employment history" })).not.toBeInTheDocument(); // nothing changed
  });

  it("a gap of 2+ months between jobs gets the gap card (optional note); 1 month does not", async () => {
    renderCard();
    const gap = await screen.findByRole("region", { name: "Gap in your history" });
    expect(gap).toHaveTextContent("Jan 2024 – Feb 2024 · 2 months");
    expect(within(gap).getByText("Needs a note")).toBeInTheDocument();
    expect(within(gap).getByLabelText("What were you doing in this period? (optional)")).toHaveValue("");
  });

  it("no gap card for a 1-month gap", async () => {
    api.get.mockResolvedValue(saved([PREVIOUS, { ...CURRENT, startMonth: "2024-02" }]));
    renderCard();
    await screen.findByRole("list", { name: "Jobs" });
    expect(screen.queryByRole("region", { name: "Gap in your history" })).not.toBeInTheDocument();
  });

  it("decision 66: Edit (previous jobs only) opens just the 7 leaving reasons and 'Tell us more'; no job fields", async () => {
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier · Kabayan Mart" }));
    const previous = card("Cashier · Kabayan Mart");
    const select = within(previous).getByLabelText("Reason for leaving");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Choose a reason", "End of contract", "Better opportunity", "Resigned (personal reasons)", "Relocation",
      "Health reasons", "Company closed / laid off", "Other",
    ]);
    expect(within(previous).getByLabelText("Tell us more (optional)")).toBeInTheDocument();
    expect(within(previous).getByText("0/500")).toBeInTheDocument();
    for (const label of ["Job title", "Employer", "Start month", "End month", "Duties (optional)"]) {
      expect(within(previous).queryByLabelText(label)).not.toBeInTheDocument();
    }
    expect(within(previous).queryByRole("checkbox", { name: "I still work here" })).not.toBeInTheDocument();
    // a current job is always "Still employed here": nothing to edit
    expect(within(card("Barista · Kape Co.")).queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
  });

  it("decision 66: no Add a job and no Remove; the note says a new resume changes the jobs (link to My Documents)", async () => {
    renderCard();
    await screen.findByRole("list", { name: "Jobs" });
    expect(screen.queryByRole("button", { name: "Add a job" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Remove / })).not.toBeInTheDocument();
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent(
      "Your jobs come from your resume. To change, add or remove a job, upload a new resume. Here you add the reason for leaving and a note for each gap.",
    );
    expect(within(note).getByRole("link", { name: "upload a new resume" })).toHaveAttribute("href", "/applicant/documents");
  });

  it("decision 66: the API's 409 for a job change shows its message; nothing else changes", async () => {
    api.put.mockRejectedValue(new ApiError(409, "CONFLICT", "Upload a new resume to change your work history."));
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier · Kabayan Mart" }));
    await user.selectOptions(within(card("Cashier · Kabayan Mart")).getByLabelText("Reason for leaving"), "other");
    await user.click(screen.getByRole("button", { name: "Save employment history" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Upload a new resume to change your work history.");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("decision 66 (D2(a)): a saved job read without an employer still saves its reason (the content is sent as saved)", async () => {
    api.get.mockResolvedValue(saved([{ ...PREVIOUS, employer: "" }]));
    api.put.mockResolvedValue(saved([{ ...PREVIOUS, employer: "", reasonForLeaving: "other" }]));
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier" }));
    await user.selectOptions(within(card("Cashier")).getByLabelText("Reason for leaving"), "other");
    await user.click(screen.getByRole("button", { name: "Save employment history" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledOnce());
    expect(api.put.mock.calls[0][1].jobs).toEqual([
      { employmentId: "e2", jobTitle: "Cashier", employer: "", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: "other", reasonDetail: null, duties: null },
    ]);
  });

  it("Save with a previous job missing its reason: the job opens with the error; no declaration, nothing sent", async () => {
    const user = renderCard();
    const gap = await screen.findByRole("region", { name: "Gap in your history" });
    await user.type(within(gap).getByRole("textbox"), "Studied"); // makes the form changed
    await user.click(screen.getByRole("button", { name: "Save employment history" }));
    const previous = card("Cashier · Kabayan Mart");
    expect(await within(previous).findByText("Choose why you left this job")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("Save → declaration: Go back sends nothing; Confirm and save sends the whole list with the gap note", async () => {
    api.put.mockResolvedValue(saved([{ ...PREVIOUS, reasonForLeaving: "end_of_contract" }, CURRENT], [{ gapStart: "2024-01", gapEnd: "2024-02", note: "Studied" }]));
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier · Kabayan Mart" }));
    const previous = card("Cashier · Kabayan Mart");
    await user.selectOptions(within(previous).getByLabelText("Reason for leaving"), "end_of_contract");
    await user.type(within(previous).getByLabelText("Tell us more (optional)"), "Contract ended");
    await user.type(within(screen.getByRole("region", { name: "Gap in your history" })).getByRole("textbox"), "Studied");

    await user.click(screen.getByRole("button", { name: "Save employment history" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("button", { name: "Go back" }));
    expect(api.put).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save employment history" }));
    const again = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(again).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(again).getByRole("button", { name: "Confirm and save" }));

    await waitFor(() => expect(api.put).toHaveBeenCalledOnce());
    expect(api.put).toHaveBeenCalledWith("/applicant/employment", {
      jobs: [
        { employmentId: "e1", jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null,
          reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks" },
        { employmentId: "e2", jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2023-12",
          reasonForLeaving: "end_of_contract", reasonDetail: "Contract ended", duties: null },
      ],
      gapNotes: [{ gapStart: "2024-01", gapEnd: "2024-02", note: "Studied" }],
      declarationAccepted: true,
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Employment history saved."));
  });

  it("the API's field errors go under their fields", async () => {
    api.put.mockRejectedValue(new ApiError(400, "VALIDATION_ERROR", "Some fields are invalid", [{ path: "jobs.1.reasonDetail", message: "Use at most 500 characters" }]));
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier · Kabayan Mart" }));
    const previous = card("Cashier · Kabayan Mart");
    await user.selectOptions(within(previous).getByLabelText("Reason for leaving"), "other");
    await user.click(screen.getByRole("button", { name: "Save employment history" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    expect(await within(previous).findByText("Use at most 500 characters")).toBeInTheDocument();
  });

  it("item 88: the reason for leaving (required here, per employmentSchema) shows '(Required)' and aria-required; Tell us more does not", async () => {
    const { employmentSchema, toFormJobs } = await import("./schemas");
    const [previousForm] = toFormJobs([PREVIOUS]);
    const issuesWhenEmpty = (name) => (employmentSchema.safeParse({ jobs: [{ ...previousForm, [name]: "" }] }).error?.issues ?? []).some((i) => i.path.join(".") === `jobs.0.${name}`);
    expect(issuesWhenEmpty("reasonForLeaving")).toBe(true);
    expect(issuesWhenEmpty("reasonDetail")).toBe(false);

    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier · Kabayan Mart" }));
    const previous = card("Cashier · Kabayan Mart");
    const markOf = (label) => within(previous).getByText(label, { selector: "label" }).parentElement.querySelector('[data-slot="required-mark"]');
    expect(markOf("Reason for leaving")).toHaveTextContent("(Required)");
    expect(markOf("Reason for leaving")).toHaveAttribute("aria-hidden", "true");
    expect(within(previous).getByLabelText("Reason for leaving")).toHaveAttribute("aria-required", "true");
    expect(markOf("Tell us more (optional)")).toBeNull();
    expect(within(previous).getByLabelText("Tell us more (optional)")).not.toHaveAttribute("aria-required");
  });

  it("item 88: a job without a title or employer is 'Work history N' (Edit work history 2); two same jobs get their numbers", async () => {
    api.get.mockResolvedValue(
      saved([
        PREVIOUS,
        { ...PREVIOUS, employmentId: "e3", jobTitle: "", employer: "", startMonth: "2016-01", endMonth: "2017-06" },
        { ...PREVIOUS, employmentId: "e4", startMonth: "2018-01", endMonth: "2019-06" },
        CURRENT,
      ]),
    );
    renderCard();
    const jobs = await screen.findByRole("list", { name: "Jobs" });
    expect(within(jobs).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual([
      "Barista · Kape Co.",
      "Cashier · Kabayan Mart (work history 2)",
      "Cashier · Kabayan Mart (work history 3)",
      "Work history 4",
    ]);
    for (const name of ["Edit Cashier · Kabayan Mart (work history 2)", "Edit Cashier · Kabayan Mart (work history 3)", "Edit work history 4"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("empty: no jobs, 0 mos, 0 jobs (decision 66: a new resume adds them)", async () => {
    api.get.mockResolvedValue(saved([]));
    renderCard();
    expect(await screen.findByText("No jobs in your employment history. To add your work history, upload a resume that lists it.")).toBeInTheDocument();
    expect(tile("Total experience")).toHaveTextContent("0 mos");
    expect(tile("Jobs listed")).toHaveTextContent("0");
  });

  it("loading, then an error with Try again", async () => {
    api.get.mockRejectedValueOnce(new ApiError(500, "INTERNAL", "boom")).mockResolvedValueOnce(saved());
    const user = renderCard();
    expect(screen.getByLabelText("Loading employment history")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your employment history could not be loaded.");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("list", { name: "Jobs" })).toBeInTheDocument();
  });
});
