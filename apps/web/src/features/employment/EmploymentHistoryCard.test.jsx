// Decision 45 (p4): Employment history on My Profile — the job cards, the reason select (A11; owner: required for
// previous jobs, a current job is "Still employed here"), Add / Remove a job, the live summary, the gap card, "Why we
// ask", and Save → declaration (49) → one PUT.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
    <QueryClientProvider client={queryClient}>
      <EmploymentHistoryCard />
    </QueryClientProvider>,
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
      "Current job: Barista · Kape Co.",
      "Previous job: Cashier · Kabayan Mart",
    ]);
    expect(api.get).toHaveBeenCalledWith("/applicant/employment");
    expect(within(card("Current job: Barista · Kape Co.")).getByText("From your resume")).toBeInTheDocument();
    expect(within(card("Current job: Barista · Kape Co.")).getByText("Mar 2024 – Present (2 yrs 10 mos)")).toBeInTheDocument();
    expect(within(card("Current job: Barista · Kape Co.")).getByText("Still employed here")).toBeInTheDocument();
    expect(within(card("Previous job: Cashier · Kabayan Mart")).getByText("Jan 2020 – Dec 2023 (4 yrs)")).toBeInTheDocument();
    expect(within(card("Previous job: Cashier · Kabayan Mart")).getByText("Missing")).toBeInTheDocument();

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

  it("Edit: a previous job chooses from the 7 leaving reasons; 'I still work here' hides the reason (Still employed here)", async () => {
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier · Kabayan Mart" }));
    const previous = card("Previous job: Cashier · Kabayan Mart");
    const select = within(previous).getByLabelText("Reason for leaving");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Choose a reason", "End of contract", "Better opportunity", "Resigned (personal reasons)", "Relocation",
      "Health reasons", "Company closed / laid off", "Other",
    ]);
    expect(within(previous).getByLabelText("Tell us more (optional)")).toBeInTheDocument();
    expect(within(previous).getByText("0/500")).toBeInTheDocument();

    await user.click(within(previous).getByRole("checkbox", { name: "I still work here" }));
    const nowCurrent = card("Current job: Cashier · Kabayan Mart");
    expect(within(nowCurrent).queryByLabelText("Reason for leaving")).not.toBeInTheDocument();
    expect(within(nowCurrent).getByText("Reason for leaving: Still employed here")).toBeInTheDocument();
    expect(within(nowCurrent).getByLabelText("End month")).toBeDisabled();
  });

  it("Save with a previous job missing its reason: the job opens with the error; no declaration, nothing sent", async () => {
    const user = renderCard();
    const gap = await screen.findByRole("region", { name: "Gap in your history" });
    await user.type(within(gap).getByRole("textbox"), "Studied"); // makes the form changed
    await user.click(screen.getByRole("button", { name: "Save employment history" }));
    const previous = card("Previous job: Cashier · Kabayan Mart");
    expect(await within(previous).findByText("Choose why you left this job")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("Save → declaration: Go back sends nothing; Confirm and save sends the whole list with the gap note", async () => {
    api.put.mockResolvedValue(saved([{ ...PREVIOUS, reasonForLeaving: "end_of_contract" }, CURRENT], [{ gapStart: "2024-01", gapEnd: "2024-02", note: "Studied" }]));
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier · Kabayan Mart" }));
    const previous = card("Previous job: Cashier · Kabayan Mart");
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

  it("Add a job: a new open card on top; the summary updates as the months are filled", async () => {
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Add a job" }));
    const added = card("Previous job: New job");
    expect(within(screen.getByRole("list", { name: "Jobs" })).getAllByRole("listitem")[0]).toBe(added);
    expect(within(added).queryByText("From your resume")).not.toBeInTheDocument();
    expect(tile("Jobs listed")).toHaveTextContent("3");

    await user.type(within(added).getByLabelText("Job title"), "Helper");
    await user.type(within(added).getByLabelText("Employer"), "Panaderia");
    fireEvent.change(within(added).getByLabelText("Start month"), { target: { value: "2019-01" } });
    fireEvent.change(within(added).getByLabelText("End month"), { target: { value: "2019-06" } });
    await waitFor(() => expect(tile("Total experience")).toHaveTextContent("7 yrs 4 mos")); // + 6 months
    // Jul–Dec 2019 between the new job and the Cashier job: a second gap card
    expect(screen.getAllByRole("region", { name: "Gap in your history" })).toHaveLength(2);
  });

  it("Remove asks first: Cancel keeps the job; Remove job drops it from the list (saved on Save)", async () => {
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Remove Barista · Kape Co." }));
    let confirm = await screen.findByRole("dialog", { name: "Remove this job?" });
    expect(confirm).toHaveTextContent("Barista at Kape Co. is removed from your employment history when you save.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(card("Current job: Barista · Kape Co.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove Barista · Kape Co." }));
    confirm = await screen.findByRole("dialog", { name: "Remove this job?" });
    await user.click(within(confirm).getByRole("button", { name: "Remove job" }));
    expect(screen.queryByRole("listitem", { name: "Current job: Barista · Kape Co." })).not.toBeInTheDocument();
    expect(tile("Jobs listed")).toHaveTextContent("1");
    expect(screen.queryByRole("region", { name: "Gap in your history" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save employment history" })).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("the API's field errors go under their fields", async () => {
    api.put.mockRejectedValue(new ApiError(400, "VALIDATION_ERROR", "Some fields are invalid", [{ path: "jobs.1.employer", message: "Use at most 150 characters" }]));
    const user = renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit Cashier · Kabayan Mart" }));
    const previous = card("Previous job: Cashier · Kabayan Mart");
    await user.selectOptions(within(previous).getByLabelText("Reason for leaving"), "other");
    await user.click(screen.getByRole("button", { name: "Save employment history" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    expect(await within(previous).findByText("Use at most 150 characters")).toBeInTheDocument();
  });

  it("empty: no jobs yet, 0 mos, 0 jobs", async () => {
    api.get.mockResolvedValue(saved([]));
    renderCard();
    expect(await screen.findByText(/No jobs yet\. Add your work history/)).toBeInTheDocument();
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
