// Competency score sheet page (decision 56, p11): the stored values with 2 decimals (A22), Avg with 1, the weights, the
// data version line (audit M8), reused ratings, Print and Download PDF, Edit ratings only before an evaluation exists
// and while it can be rated (evaluations are final), the Sheet contents checklist, the photo, and the phone layout.
// Item 92: Download PDF = the sheet + the resume (X-Resume: added → one file; word → the Word resume as a second
// download; missing → a warning; a lost connection → the item 87 message).
import { COMPETENCY_SECTIONS } from "@vera/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), download: vi.fn() },
  saveFile: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const { api, ApiError, saveFile } = await import("@/lib/apiClient");
const { RESUME_MISSING_MESSAGE, RESUME_WORD_MESSAGE } = await import("@/features/score-sheet/api");
const { toast } = await import("sonner");
const { default: ScoreSheet } = await import("./ScoreSheet");

const WORKED = { A: [5, 4, 4], B: [4, 4, 4, 4, 5, 4, 3, 4, 4], C: [4, 4, 4] };
const AVERAGE = { A: 4.3, B: 4, C: 4 };
const SCORE = { A: 83.33, B: 75, C: 75 };
const WEIGHT = { A: 30, B: 30, C: 40 };
const RENAMED = "Oral Communication (wording at the interview)";

const sheet = (overrides = {}) => ({
  applicationId: "a1",
  applicantId: "p1",
  vacancyId: "v1",
  agencyName: "Confiable Manpower Solutions Inc.",
  title: "Competency Score Sheet",
  sheetNumber: "CS-C1C1C1C1",
  printedAt: "2026-12-06T02:00:00.000Z",
  applicant: {
    fullName: "Juan Santos Peña",
    firstName: "Juan",
    lastName: "Peña",
    position: "Cashier",
    client: "Kabayan Mart",
    mobile: "09175550142",
    email: "juan@vera.test",
    hasPhoto: true,
  },
  interview: { scheduledAt: "2026-12-04T02:00:00.000Z", interviewerName: "Ana Reyes" },
  version: {
    versionNumber: 2,
    recordedAt: "2026-12-01T01:00:00.000Z",
    cutoffAt: "2026-12-02T01:00:00.000Z",
    cutoffKind: "interview",
    afterCutoff: false,
    label: "Data version 2 · the latest at or before the first interview (Dec 2, 2026)",
  },
  workExperience: {
    jobs: [
      { company: "ClayGo Retail", position: "Cashier", startMonth: "2023-01", endMonth: null, period: "Jan 2023 to Present", reason: "Still employed here", reasonDetail: null },
      { company: "Lola Ising Bakery", position: "Sales Clerk", startMonth: "2021-06", endMonth: "2022-12", period: "Jun 2021 to Dec 2022", reason: "End of contract", reasonDetail: "Seasonal" },
    ],
    totalMonths: 67,
    total: "5 yrs 7 mos",
    asOfMonth: "2026-12",
  },
  matchedSkills: ["Cash handling", "POS system operation"],
  sections: COMPETENCY_SECTIONS.map((s) => ({
    sectionCode: s.code,
    sectionName: s.name,
    weight: WEIGHT[s.code],
    average: AVERAGE[s.code],
    score: SCORE[s.code],
    items: s.items.map((name, i) => ({ competencyId: `${s.code}${i}`, label: s.code === "A" && i === 0 ? RENAMED : name, rating: WORKED[s.code][i] })),
  })),
  scores: { matching: 71.13, interview: 77.5, final: 74.32, passingScore: 75, passed: false },
  reused: null,
  signatures: ["Interviewer signature", "Date"],
  ...overrides,
});

let data;
let sheetError;
let evaluation;

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: "/admin/interviews/:vacancyId/:applicationId/score-sheet", element: <ScoreSheet /> }],
    { initialEntries: ["/admin/interviews/v1/a1/score-sheet"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  data = sheet();
  sheetError = null;
  evaluation = { canEvaluate: false };
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/applications/a1/score-sheet") {
      if (sheetError) throw sheetError;
      return data;
    }
    if (path === "/admin/applicants/p1/photo/url") return { url: "https://storage.test/photos/p1/juan.jpg" };
    if (path === "/admin/applications/a1/evaluation") return evaluation;
    throw new Error(`unexpected ${path}`);
  });
});

afterEach(() => vi.restoreAllMocks());

const article = async () => screen.findByRole("article", { name: "Competency Score Sheet" });

describe("Competency score sheet page", () => {
  it("shows the header, the applicant block with the client, the version, work experience and the stored scores (2 dp)", async () => {
    renderPage();
    const sheetEl = await article();
    expect(api.get).toHaveBeenCalledWith("/admin/applications/a1/score-sheet");
    expect(within(sheetEl).getByText("Confiable Manpower Solutions Inc.")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Sheet no. CS-C1C1C1C1")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Printed Dec 6, 2026")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Juan Santos Peña")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Kabayan Mart")).toBeInTheDocument(); // internal sheet (A16)
    expect(within(sheetEl).getByText("Dec 4, 2026, 10:00 AM")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Ana Reyes")).toBeInTheDocument();
    expect(within(sheetEl).getByText("09175550142 / juan@vera.test")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Data version 2 · the latest at or before the first interview (Dec 2, 2026)")).toBeInTheDocument();

    const rows = within(within(sheetEl).getByRole("table")).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
      ["ClayGo Retail", "Cashier", "Jan 2023 to Present", "Still employed here"],
      ["Lola Ising Bakery", "Sales Clerk", "Jun 2021 to Dec 2022", "End of contractSeasonal"],
    ]);
    // item 77: Total experience on its own line; the matched skills in tidy columns (3 on paper), in order
    expect(within(sheetEl).getByText(/5 yrs 7 mos/).textContent).toBe("Total experience: 5 yrs 7 mos");
    const matched = within(sheetEl).getByRole("list", { name: "Matched skills" });
    expect(within(matched).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cash handling", "POS system operation"]);
    expect(matched).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3", "print:grid-cols-3");
    // item 86: the list scrolls in its own box (opened up on paper), still right under its label
    const box = within(sheetEl).getByRole("group", { name: "Matched skills" });
    expect(box).toContainElement(matched);
    expect(box).toHaveClass("max-h-64", "print:max-h-none", "print:overflow-visible", "print:mask-none");
    expect(box.parentElement.previousElementSibling.textContent).toBe("Matched skills:");

    expect(within(sheetEl).getByText("71.13")).toBeInTheDocument();
    expect(within(sheetEl).getByText("77.50")).toBeInTheDocument();
    expect(within(sheetEl).getByText("74.32")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Interviewer signature")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Date")).toBeInTheDocument();
  });

  it("each section: weight, Avg with 1 dp and the stored S with 2 dp; the items with their own wording and 1–5 boxes", async () => {
    renderPage();
    await article();
    const a = screen.getByRole("region", { name: "A. Communication and Interpersonal Skills (weight 30%)" });
    expect(within(a).getByText("Avg 4.3 · 83.33%")).toBeInTheDocument();
    const b = screen.getByRole("region", { name: /^B\. .+\(weight 30%\)$/ });
    expect(within(b).getByText("Avg 4.0 · 75.00%")).toBeInTheDocument();
    expect(within(b).getAllByRole("listitem")).toHaveLength(9);
    const c = screen.getByRole("region", { name: /^C\. .+\(weight 40%\)$/ });
    expect(within(c).getByText("Avg 4.0 · 75.00%")).toBeInTheDocument();

    const first = within(a).getAllByRole("listitem")[0];
    expect(first).toHaveTextContent(RENAMED);
    expect(within(first).getByRole("img", { name: "Rated 5 of 5" })).toBeInTheDocument();
    expect(first.querySelectorAll("[data-chosen]")).toHaveLength(1);
    expect(first.querySelector("[data-chosen]")).toHaveTextContent("5");
    expect(screen.getAllByRole("img", { name: /^Rated \d of 5$/ })).toHaveLength(15);
  });

  it("reused ratings and a version recorded after the interview are said on the sheet and in the side note", async () => {
    data = sheet({
      reused: { sourceApplicationId: "a0", jobTitle: "Cashier", companyName: "Kabayan Mart", note: "Ratings reused from the Cashier (Kabayan Mart) interview of Dec 4, 2026 (WSM-03); interview score weighted for this vacancy." },
      version: { ...sheet().version, versionNumber: 1, afterCutoff: true, label: "Version 1 (recorded after the interview)" },
    });
    renderPage();
    const sheetEl = await article();
    expect(within(sheetEl).getByText(/^Ratings reused from the Cashier \(Kabayan Mart\) interview of Dec 4, 2026 \(WSM-03\)/)).toBeInTheDocument();
    expect(within(sheetEl).getByText("Dec 4, 2026, 10:00 AM (reused ratings)")).toBeInTheDocument();
    expect(within(sheetEl).getByText("Version 1 (recorded after the interview)")).toBeInTheDocument();
    const aside = screen.getByRole("complementary", { name: "Sheet contents" });
    expect(within(aside).getByText("Work experience is from data version 1 (recorded after the interview), so later edits do not change this sheet.")).toBeInTheDocument();
  });

  it("the Sheet contents checklist (p11), print-hidden; no photo on file is said", async () => {
    data = sheet({ applicant: { ...sheet().applicant, hasPhoto: false } });
    renderPage();
    await article();
    const aside = screen.getByRole("complementary", { name: "Sheet contents" });
    expect(within(aside).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Applicant details (no photo on file)",
      "Work experience and reason for leaving",
      "15 competency ratings",
      "Section scores and weights",
      "Matching, interview and final score",
      "Signature lines",
    ]);
    expect(within(aside).getByText("Work experience is from data version 2, the latest at or before the first interview, so later edits do not change this sheet.")).toBeInTheDocument();
    expect(aside).toHaveClass("print:hidden");
  });

  it("the photo comes from the staff route", async () => {
    renderPage();
    await article();
    expect(api.get).toHaveBeenCalledWith("/admin/applicants/p1/photo/url");
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="photo-disc"] img')).toHaveAttribute("src", "https://storage.test/photos/p1/juan.jpg"),
    );
  });

  it("Print opens the browser's print; Download PDF saves the API's PDF; a failed download is toasted", async () => {
    const user = userEvent.setup();
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const file = { blob: new Blob(["%PDF-"]), filename: "Pena_Juan_Cashier_ScoreSheet.pdf" };
    api.download.mockResolvedValueOnce(file);
    renderPage();
    await article();

    await user.click(screen.getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Download PDF" }));
    expect(api.download).toHaveBeenCalledWith("/admin/applications/a1/score-sheet.pdf");
    await vi.waitFor(() => expect(saveFile).toHaveBeenCalledWith(file));
    expect(saveFile).toHaveBeenCalledTimes(1); // item 92: no X-Resume header → nothing more
    expect(api.download).toHaveBeenCalledTimes(1);

    api.download.mockRejectedValueOnce(new ApiError(409, "CONFLICT", "This application has no evaluation yet."));
    await user.click(screen.getByRole("button", { name: "Download PDF" }));
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("This application has no evaluation yet."));
  });

  /** Download PDF with the given X-Resume answer; returns the user. */
  async function downloadWith(xResume, ...more) {
    const user = userEvent.setup();
    const pdf = { blob: new Blob(["%PDF-"]), filename: "Pena_Juan_Cashier_ScoreSheet.pdf", headers: new Headers({ "X-Resume": xResume }) };
    api.download.mockResolvedValueOnce(pdf);
    for (const next of more) next instanceof Error ? api.download.mockRejectedValueOnce(next) : api.download.mockResolvedValueOnce(next);
    renderPage();
    await article();
    await user.click(screen.getByRole("button", { name: "Download PDF" }));
    await vi.waitFor(() => expect(saveFile).toHaveBeenCalled());
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Download PDF" })).toBeEnabled());
    return pdf;
  }

  it("item 92: X-Resume added (the resume is inside the PDF) → one file, no message", async () => {
    const pdf = await downloadWith("added");
    expect(saveFile.mock.calls).toEqual([[pdf]]);
    expect(api.download.mock.calls).toEqual([["/admin/applications/a1/score-sheet.pdf"]]);
    for (const kind of ["error", "warning", "info"]) expect(toast[kind]).not.toHaveBeenCalled();
  });

  it("item 92: a Word resume → the PDF, then the Word file as a second download, and a note", async () => {
    const word = { blob: new Blob(["PK"]), filename: "Pena_Juan_Cashier_Resume.docx", headers: new Headers() };
    const pdf = await downloadWith("word", word);
    expect(api.download.mock.calls).toEqual([["/admin/applications/a1/score-sheet.pdf"], ["/admin/applications/a1/score-sheet/resume"]]);
    expect(saveFile.mock.calls).toEqual([[pdf], [word]]);
    expect(toast.info).toHaveBeenCalledWith(RESUME_WORD_MESSAGE);
    expect(RESUME_WORD_MESSAGE).toBe("The resume is a Word file, so it was downloaded as a second file.");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("item 92: the resume could not be added (X-Resume: missing) → the sheet is saved and a warning says so", async () => {
    const pdf = await downloadWith("missing");
    expect(saveFile.mock.calls).toEqual([[pdf]]);
    expect(api.download).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith(RESUME_MISSING_MESSAGE);
    expect(RESUME_MISSING_MESSAGE).toBe("The score sheet was downloaded, but the resume could not be added. Check the resume in Resume Screening.");
  });

  it("item 92: a lost connection → the item 87 message; the Word file failing after the PDF says the PDF was saved", async () => {
    const network = new ApiError(0, "NETWORK", "Can't reach VERA right now. Check your connection and try again.");
    const user = userEvent.setup();
    api.download.mockRejectedValueOnce(network);
    renderPage();
    await article();
    await user.click(screen.getByRole("button", { name: "Download PDF" }));
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Can't reach VERA right now. Check your connection and try again."));
    expect(saveFile).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Download PDF" })).toBeEnabled());

    vi.clearAllMocks();
    const pdf = { blob: new Blob(["%PDF-"]), filename: "Pena_Juan_Cashier_ScoreSheet.pdf", headers: new Headers({ "X-Resume": "word" }) };
    api.download.mockResolvedValueOnce(pdf).mockRejectedValueOnce(network);
    await user.click(screen.getByRole("button", { name: "Download PDF" }));
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("The score sheet was downloaded. The Word resume was not: Can't reach VERA right now. Check your connection and try again."),
    );
    expect(saveFile.mock.calls).toEqual([[pdf]]);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("evaluated: no Edit ratings (an evaluation is final); Open evaluation goes to the read-only page", async () => {
    renderPage();
    await article();
    expect(screen.queryByRole("link", { name: "Edit ratings" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open evaluation" })).toHaveAttribute("href", "/admin/interviews/v1/a1");
    expect(api.get).not.toHaveBeenCalledWith("/admin/applications/a1/evaluation");
  });

  it("not evaluated yet and the interview can be rated now: Edit ratings goes to the evaluation page", async () => {
    sheetError = new ApiError(409, "CONFLICT", "This application has no evaluation yet.");
    evaluation = { canEvaluate: true };
    renderPage();
    expect(await screen.findByText("No evaluation yet")).toBeInTheDocument();
    expect(screen.getByText("This application has no evaluation yet.")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Edit ratings" })).toHaveAttribute("href", "/admin/interviews/v1/a1");
  });

  it("not evaluated and it cannot be rated now: no Edit ratings", async () => {
    sheetError = new ApiError(409, "CONFLICT", "This application has no evaluation yet.");
    evaluation = { canEvaluate: false, blockedReason: "The interview has not started yet." };
    renderPage();
    expect(await screen.findByText("No evaluation yet")).toBeInTheDocument();
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledWith("/admin/applications/a1/evaluation"));
    expect(screen.queryByRole("link", { name: "Edit ratings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("an unknown application: its own state, no Try again", async () => {
    sheetError = new ApiError(404, "NOT_FOUND", "Application not found.");
    renderPage();
    expect(await screen.findByText("Application not found")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit ratings" })).not.toBeInTheDocument();
  });

  it("a failed load offers Try again", async () => {
    sheetError = new ApiError(500, "INTERNAL", "Something went wrong.");
    renderPage();
    expect(await screen.findByText("The score sheet could not be loaded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/admin/interviews/v1/a1");
  });

  it("phones: one column, the sheet then the checklist, full-width buttons below sm", async () => {
    renderPage();
    const sheetEl = await article();
    const layout = sheetEl.closest("main").parentElement;
    expect(layout).toHaveClass("flex-col", "xl:flex-row", "print:block");
    expect(layout.lastElementChild).toBe(screen.getByRole("complementary", { name: "Sheet contents" }));
    for (const name of ["Print", "Download PDF"]) expect(screen.getByRole("button", { name })).toHaveClass("w-full", "sm:w-auto");
    expect(screen.getByRole("link", { name: "Open evaluation" })).toHaveClass("w-full", "sm:w-auto");
    expect(screen.getByRole("button", { name: "Print" }).closest(".print\\:hidden")).not.toBeNull();
  });
});
