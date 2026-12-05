// Interview Assessment evaluation page (S14; FR-INT-06, BR-21; TC-48, TC-49): the 15 Competency Profile items grouped
// A/B/C with section weights and rating interpretations (column headers, Oct 19), the live preview from @vera/shared (worked example 77.50),
// Save only when all 15 are rated and the API allows it (ratings only in the body), and the read-only reused view.
import { COMPETENCY_SECTIONS } from "@vera/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { configure, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), post: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

// Each test clicks up to 15 rating radios with userEvent (each click re-renders the live preview). In the full parallel
// run (pnpm test: api, web and svc at once) that took over the default 5 s per test and the 1 s findBy wait, so a test
// failed on time, not on an assertion. Only the time limits are raised for this file; every assertion is unchanged.
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 5_000 });

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: InterviewEvaluation } = await import("./InterviewEvaluation");

const WEIGHTS = { A: 30, B: 30, C: 40 };
const SECTIONS = COMPETENCY_SECTIONS.map((s) => ({
  sectionCode: s.code,
  sectionName: s.name,
  weight: WEIGHTS[s.code],
  items: s.items.map((name, i) => ({ competencyId: `${s.code}${i + 1}`, competencyName: name })),
}));
const ITEMS = SECTIONS.flatMap((s) => s.items);
// ALGORITHM.md §6 worked example: A = 5, 4, 4 · B = 4, 4, 4, 4, 5, 4, 3, 4, 4 · C = 4, 4, 4
const WORKED = [5, 4, 4, 4, 4, 4, 4, 5, 4, 3, 4, 4, 4, 4, 4];

const page = (overrides = {}) => ({
  application: {
    applicationId: "a1",
    status: "interview_confirmed",
    applicantType: "experienced",
    applicantName: "Ana Cruz",
    matchingScore: 79.31,
    passingScore: 75,
  },
  vacancy: { vacancyId: "v1", jobTitle: "Cashier", companyName: "Kabayan Mart" },
  sections: SECTIONS,
  interview: { interviewId: "i1", status: "confirmed", scheduledAt: "2026-10-10T02:00:00.000Z", started: true },
  evaluation: null,
  canEvaluate: true,
  blockedReason: null,
  profileVersion: "ab".repeat(32), // decision 54: sent back with the ratings
  ...overrides,
});

let data;

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: "/admin/interviews/:vacancyId/:applicationId", element: <InterviewEvaluation /> }],
    { initialEntries: ["/admin/interviews/v1/a1"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const section = (code) => screen.getByRole("region", { name: new RegExp(`^${code}\\. `) });
const itemGroup = (name) => screen.getByRole("radiogroup", { name });
const choice = (itemName, n) => within(itemGroup(itemName)).getByRole("radio", { name: new RegExp(`^.+ ${n}$`) });
const summary = () => screen.getByRole("region", { name: "Ana Cruz" });
const saveButton = () => screen.getByRole("button", { name: "Save evaluation" });

async function rate(user, ratings) {
  for (const [i, item] of ITEMS.entries()) {
    if (ratings[i] != null) await user.click(choice(item.competencyName, ratings[i]));
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  data = page();
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/applications/a1/evaluation") return data;
    throw new Error(`unexpected ${path}`);
  });
});

describe("Interview Assessment evaluation page", () => {
  it("groups the 15 items into A (3) / B (9) / C (3) with the section weights and interpretations on each choice", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Interview Assessment" })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/admin/applications/a1/evaluation");
    // decision 35: the header names the applicant, job, and company only
    expect(screen.getByText("Ana Cruz · Cashier · Kabayan Mart")).toBeInTheDocument();
    expect(screen.queryByText(/Rate every Competency Profile item/)).not.toBeInTheDocument();

    expect(within(section("A")).getAllByRole("radiogroup")).toHaveLength(3);
    expect(within(section("B")).getAllByRole("radiogroup")).toHaveLength(9);
    expect(within(section("C")).getAllByRole("radiogroup")).toHaveLength(3);
    expect(within(section("A")).getByText("Weight 30%")).toBeInTheDocument();
    expect(within(section("B")).getByText("Weight 30%")).toBeInTheDocument();
    expect(within(section("C")).getByText("Weight 40%")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "A. Communication and Interpersonal Skills" })).toBeInTheDocument();

    // every item offers 1–5, each with its interpretation
    const oral = within(itemGroup("Oral Communication/Listening")).getAllByRole("radio");
    expect(oral.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "false", "false", "false", "false"]);
    expect(choice("Oral Communication/Listening", 1)).toHaveAccessibleName("Does not achieve expectations 1");
    expect(choice("Oral Communication/Listening", 5)).toHaveAccessibleName("Greatly exceeds expectations 5");
    expect(within(summary()).getByText("79.31%")).toBeInTheDocument(); // matching slot
  });

  it("Oct 19 change 2: the five labels once per section as column headers; each row shows only 1–5 and the radios", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    const LABELS = [
      "Does not achieve expectations",
      "Partially achieves expectations",
      "Achieves expectations",
      "Exceeds expectations",
      "Greatly exceeds expectations",
    ];
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    for (const code of ["A", "B", "C"]) {
      // one header row per section (hidden from screen readers and on phones), the labels in order, above the items
      const headers = section(code).querySelectorAll("[data-rating-header]");
      expect(headers).toHaveLength(1);
      expect(headers[0]).toHaveAttribute("aria-hidden", "true");
      expect(headers[0]).toHaveClass("hidden", "sm:flex");
      expect([...headers[0].querySelectorAll(".grid > span")].map((s) => s.textContent)).toEqual(LABELS);
      expect(follows(headers[0], within(section(code)).getAllByRole("radiogroup")[0])).toBe(true);
    }

    // each row: the label text is screen-reader only (never shown from sm up), the visible text is the number
    for (const item of ITEMS) {
      const group = itemGroup(item.competencyName);
      const labels = group.querySelectorAll("label");
      expect(labels).toHaveLength(5);
      labels.forEach((label, i) => {
        const [srText, number] = label.querySelectorAll("span");
        expect(srText).toHaveTextContent(LABELS[i]);
        expect(srText.className).toBe("sr-only");
        expect(number).toHaveTextContent(String(i + 1));
        expect(number).not.toHaveClass("sr-only");
      });
    }
    // the radios keep their label in the accessible name
    expect(choice("Oral Communication/Listening", 3)).toHaveAccessibleName("Achieves expectations 3");

    // phones: the compact Rating scale key stays
    const key = screen.getByText("Rating scale").parentElement;
    expect(key).toHaveClass("sm:hidden");
    expect(within(key).getAllByRole("listitem").map((li) => li.textContent)).toEqual(LABELS.map((l, i) => `${i + 1} ${l}`));

    expect(follows(section("C"), summary())).toBe(true); // every section card before the applicant card
    expect(follows(summary(), saveButton())).toBe(true);
  });

  it("TC-48: the worked example previews 83.33 / 75 / 75 → interview 77.50, overall rating 4, final 78.41", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    await rate(user, WORKED);

    expect(within(section("A")).getByText("Section score 83.33%")).toBeInTheDocument();
    expect(within(section("B")).getByText("Section score 75.00%")).toBeInTheDocument();
    expect(within(section("C")).getByText("Section score 75.00%")).toBeInTheDocument();
    expect(within(summary()).getByText("77.50%")).toBeInTheDocument(); // interview
    expect(within(summary()).getByText("78.41%")).toBeInTheDocument(); // final
    expect(within(summary()).getByText(/Good probability of success \(60–80%\)/)).toBeInTheDocument();
    expect(within(summary()).getByText("Passes with these ratings")).toBeInTheDocument();
  });

  it("decision 40-1: the Scores block keeps its heading and scores, without the 'Final = (matching + interview) ÷ 2' line", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    await rate(user, WORKED);
    expect(within(summary()).getByRole("heading", { name: "Scores" })).toBeInTheDocument();
    expect(within(summary()).getByText("77.50%")).toBeInTheDocument(); // interview
    expect(within(summary()).getByText("78.41%")).toBeInTheDocument(); // final
    expect(summary().textContent).not.toMatch(/Final = \(matching \+ interview\)/);
    expect(summary().textContent).not.toMatch(/÷ 2/);
    expect(summary().textContent).not.toMatch(/passing score 75/i);
  });

  it("a section score appears only once all its items are rated", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    await user.click(choice("Oral Communication/Listening", 5));
    await user.click(choice("Co-Worker Relations/Teamwork", 4));
    expect(within(section("A")).getByText("Section score – rate all 3 items")).toBeInTheDocument();
    await user.click(choice("Customer Relations", 4));
    expect(within(section("A")).getByText("Section score 83.33%")).toBeInTheDocument();
  });

  it("TC-49: Save stays disabled until all 15 are rated; then it confirms and posts the ratings only", async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValue({ applicationId: "a1", status: "passed", finalScore: 78.41, passed: true });
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });

    await rate(user, WORKED.slice(0, 14));
    expect(saveButton()).toBeDisabled();
    // decision 35: no "Rate all 15 items" caption; Save alone shows the state
    expect(screen.queryByText(/Rate all 15 items|of 15 rated/)).not.toBeInTheDocument();
    expect(saveButton()).not.toHaveAttribute("aria-describedby");

    await user.click(choice("Technical Skills", 4));
    expect(saveButton()).toBeEnabled();
    expect(screen.getByText("The ratings cannot be changed after saving.")).toBeInTheDocument();

    await user.click(saveButton());
    const dialog = await screen.findByRole("dialog", { name: "Save the evaluation for Ana Cruz?" });
    expect(within(dialog).getByText(/^Final score 78\.41%: the applicant passes Cashier\./)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save evaluation" }));

    await vi.waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/applications/a1/evaluation", {
        ratings: ITEMS.map((item, i) => ({ competencyId: item.competencyId, rating: WORKED[i] })),
        profileVersion: "ab".repeat(32), // decision 54: the version the page loaded
      }),
    );
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Evaluation saved: passed"));
  });

  it("below the passing score: the confirm states the consequence with the company", async () => {
    const user = userEvent.setup();
    data = page({ application: { ...page().application, passingScore: 80 } });
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    await rate(user, WORKED);
    expect(within(summary()).getByText("Below the passing score with these ratings")).toBeInTheDocument();
    await user.click(saveButton());
    const dialog = await screen.findByRole("dialog", { name: "Save the evaluation for Ana Cruz?" });
    expect(within(dialog).getByText(/below the passing score: .* can no longer apply to Kabayan Mart's jobs\./)).toBeInTheDocument();
  });

  it("before the interview time: Save disabled with the API's reason even when all items are rated", async () => {
    const user = userEvent.setup();
    data = page({ canEvaluate: false, blockedReason: "The interview has not started yet." });
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    await rate(user, WORKED);
    expect(saveButton()).toBeDisabled();
    expect(screen.getByText("The interview has not started yet.")).toBeInTheDocument();
  });

  it("a race answered with 409 shows the API message in the confirm dialog", async () => {
    const user = userEvent.setup();
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "Only a confirmed interview can be evaluated. Refresh the page."));
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    await rate(user, WORKED);
    await user.click(saveButton());
    const dialog = await screen.findByRole("dialog", { name: "Save the evaluation for Ana Cruz?" });
    await user.click(within(dialog).getByRole("button", { name: "Save evaluation" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Only a confirmed interview can be evaluated. Refresh the page.");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("reused ratings (BR-21): the banner names the source, the original ratings are read-only, the stored scores show", async () => {
    data = page({
      application: { ...page().application, status: "passed", matchingScore: 80 },
      vacancy: { vacancyId: "v2", jobTitle: "Store Crew", companyName: "ClayGo" },
      sections: SECTIONS.map((s) => ({ ...s, weight: { A: 20, B: 80, C: 0 }[s.sectionCode] })),
      interview: null,
      canEvaluate: false,
      blockedReason: "This application already has an evaluation.",
      evaluation: {
        ratings: ITEMS.map((item, i) => ({ competencyId: item.competencyId, rating: WORKED[i] })),
        sectionScores: { A: 83.33, B: 75, C: 75 },
        interviewScore: 76.67,
        overallRating: 4,
        matchingScore: 80,
        finalScore: 78.34,
        passingScore: 75,
        passed: true,
        computedAt: "2026-10-10T05:00:00.000Z",
        reused: true,
        source: { applicationId: "a0", jobTitle: "Cashier", companyName: "Kabayan Mart", ratedAt: "2026-10-09T01:00:00.000Z" },
      },
    });
    renderPage();
    expect(await screen.findByText(/^Ratings from Cashier \(Kabayan Mart\), Oct 9, 2026, 9:00 AM\./)).toBeInTheDocument();

    const oralFive = choice("Oral Communication/Listening", 5);
    expect(oralFive).toBeChecked();
    expect(oralFive).toHaveAttribute("aria-disabled", "true");
    expect(choice("Stress Tolerance", 3)).toBeChecked();
    expect(within(section("B")).getByText("Weight 80%")).toBeInTheDocument();
    expect(within(section("A")).getByText("Section score 83.33%")).toBeInTheDocument();
    expect(within(summary()).getByText("76.67%")).toBeInTheDocument();
    expect(within(summary()).getByText("78.34%")).toBeInTheDocument();
    expect(within(summary()).getByText("Passed")).toBeInTheDocument(); // the application status badge
    expect(within(summary()).getByText("Final score meets the passing score")).toBeInTheDocument();
    expect(within(summary()).getByText("No interview (reused ratings)")).toBeInTheDocument();
  });

  it("decision 48: the header disc shows the applicant's photo from the staff route", async () => {
    data = page({ application: { ...page().application, applicantId: "p1" } });
    api.get.mockImplementation(async (path) => {
      if (path === "/admin/applications/a1/evaluation") return data;
      if (path === "/admin/applicants/p1/photo/url") return { url: "https://storage.test/photos/p1/ana.jpg" };
      throw new Error(`unexpected ${path}`);
    });
    renderPage();
    expect(await screen.findByRole("heading", { name: "Interview Assessment" })).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="photo-disc"] img')).toHaveAttribute("src", "https://storage.test/photos/p1/ana.jpg"),
    );
    expect(document.querySelector('[data-slot="photo-disc"]')).toHaveAttribute("aria-hidden", "true");
  });

  it("decision 56: a saved (or reused) evaluation offers its Score sheet", async () => {
    data = page({
      application: { ...page().application, status: "did_not_pass" },
      canEvaluate: false,
      blockedReason: "This application already has an evaluation.",
      evaluation: {
        ratings: ITEMS.map((item, i) => ({ competencyId: item.competencyId, rating: WORKED[i] })),
        sectionScores: { A: 83.33, B: 75, C: 75 },
        interviewScore: 77.5,
        overallRating: 4,
        matchingScore: 79.31,
        finalScore: 78.41,
        passingScore: 80,
        passed: false,
        computedAt: "2026-10-10T05:00:00.000Z",
        reused: false,
        source: null,
      },
    });
    renderPage();
    const link = await screen.findByRole("link", { name: "Score sheet" });
    expect(link).toHaveAttribute("href", "/admin/interviews/v1/a1/score-sheet");
  });

  it("decision 56: before the evaluation is saved there is no Score sheet button", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Interview Assessment" })).toBeInTheDocument();
    expect(saveButton()).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Score sheet" })).not.toBeInTheDocument();
  });

  it("an unknown application shows the not-found state with a way back", async () => {
    api.get.mockRejectedValue(new ApiError(404, "NOT_FOUND", "Application not found."));
    renderPage();
    expect(await screen.findByText("Application not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Interview Assessment" })).toHaveAttribute("href", "/admin/interviews/v1");
  });
});

// Decision 54: the Competency Profile is editable, so a section may have any number of items (each section keeps at
// least one); the form rates every item shown, and a 409 "profile changed" offers Reload the form.
describe("decision 54: an edited Competency Profile", () => {
  const VERSION_2 = "cd".repeat(32);
  // A with 4 items, B as before (9), C with 5 items: 18 in all.
  const EDITED = [
    { ...SECTIONS[0], items: [...SECTIONS[0].items, { competencyId: "A4", competencyName: "Active listening" }] },
    SECTIONS[1],
    {
      ...SECTIONS[2],
      items: [...SECTIONS[2].items, { competencyId: "C4", competencyName: "Safety awareness" }, { competencyId: "C5", competencyName: "Use of tools" }],
    },
  ];
  const EDITED_ITEMS = EDITED.flatMap((s) => s.items);
  // A = 5, 4, 4, 3 → (16 − 4) × 2500 / 4 = 7500 → 75.00 · B as the worked example → 75.00 · C = 5 × 5 → 100.00
  const EDITED_RATINGS = [5, 4, 4, 3, 4, 4, 4, 4, 5, 4, 3, 4, 4, 5, 5, 5, 5, 5];
  async function rateEdited(user, ratings) {
    for (const [i, item] of EDITED_ITEMS.entries()) {
      if (ratings[i] != null) await user.click(choice(item.competencyName, ratings[i]));
    }
  }

  it("4 items in A and 5 in C: every item is shown, Save waits for all 18, and the POST sends the 18 ratings with the version", async () => {
    const user = userEvent.setup();
    data = page({ sections: EDITED, profileVersion: VERSION_2 });
    api.post.mockResolvedValue({ applicationId: "a1", status: "passed", finalScore: 82.16, passed: true });
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    expect(within(section("A")).getAllByRole("radiogroup")).toHaveLength(4);
    expect(within(section("B")).getAllByRole("radiogroup")).toHaveLength(9);
    expect(within(section("C")).getAllByRole("radiogroup")).toHaveLength(5);
    expect(within(section("A")).getByText("Section score – rate all 4 items")).toBeInTheDocument();
    expect(within(section("C")).getByText("Section score – rate all 5 items")).toBeInTheDocument();

    await rateEdited(user, EDITED_RATINGS.slice(0, 17));
    expect(saveButton()).toBeDisabled();
    expect(within(section("A")).getByText("Section score 75.00%")).toBeInTheDocument();
    await user.click(choice("Use of tools", 5));
    expect(saveButton()).toBeEnabled();
    expect(within(section("C")).getByText("Section score 100.00%")).toBeInTheDocument();
    // (3000 × 7500 + 3000 × 7500 + 4000 × 10000) / 10000 = 8500 → 85.00; final (7931 + 8500) / 2 = 8215.5 → 82.16
    expect(within(summary()).getByText("85.00%")).toBeInTheDocument();
    expect(within(summary()).getByText("82.16%")).toBeInTheDocument();

    await user.click(saveButton());
    const dialog = await screen.findByRole("dialog", { name: "Save the evaluation for Ana Cruz?" });
    await user.click(within(dialog).getByRole("button", { name: "Save evaluation" }));
    await vi.waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/applications/a1/evaluation", {
        ratings: EDITED_ITEMS.map((item, i) => ({ competencyId: item.competencyId, rating: EDITED_RATINGS[i] })),
        profileVersion: VERSION_2,
      }),
    );
  });

  it("409 'profile changed' → Reload the form reads the page again (new items, new version) and clears every rating", async () => {
    const user = userEvent.setup();
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "The competency profile changed. Reload the form."));
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    await rate(user, WORKED);
    await user.click(saveButton());
    const dialog = await screen.findByRole("dialog", { name: "Save the evaluation for Ana Cruz?" });
    await user.click(within(dialog).getByRole("button", { name: "Save evaluation" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The competency profile changed. Reload the form.");

    data = page({ sections: EDITED, profileVersion: VERSION_2 }); // what the API now answers
    const reads = api.get.mock.calls.filter(([path]) => path === "/admin/applications/a1/evaluation").length;
    await user.click(within(dialog).getByRole("button", { name: "Reload the form" }));

    expect(await screen.findByRole("radiogroup", { name: "Safety awareness" })).toBeInTheDocument();
    expect(api.get.mock.calls.filter(([path]) => path === "/admin/applications/a1/evaluation").length).toBeGreaterThan(reads);
    expect(screen.queryByRole("dialog", { name: "Save the evaluation for Ana Cruz?" })).not.toBeInTheDocument();
    expect(within(itemGroup("Oral Communication/Listening")).getAllByRole("radio").map((r) => r.getAttribute("aria-checked"))).toEqual([
      "false", "false", "false", "false", "false",
    ]);
    expect(saveButton()).toBeDisabled();
    expect(toast.info).toHaveBeenCalledWith("The form was reloaded with the current competency profile. Rate the items again.");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("any other 409 shows its message without Reload the form", async () => {
    const user = userEvent.setup();
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "This application was already evaluated. Refresh the page."));
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    await rate(user, WORKED);
    await user.click(saveButton());
    const dialog = await screen.findByRole("dialog", { name: "Save the evaluation for Ana Cruz?" });
    await user.click(within(dialog).getByRole("button", { name: "Save evaluation" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("already evaluated");
    expect(within(dialog).queryByRole("button", { name: "Reload the form" })).not.toBeInTheDocument();
  });

  it("a saved evaluation shows the items it was rated on (the API sends them), read-only", async () => {
    data = page({
      sections: EDITED,
      canEvaluate: false,
      blockedReason: "This application already has an evaluation.",
      evaluation: {
        ratings: EDITED_ITEMS.map((item, i) => ({ competencyId: item.competencyId, rating: EDITED_RATINGS[i] })),
        sectionScores: { A: 75, B: 75, C: 100 }, interviewScore: 85, overallRating: 5, matchingScore: 79.31, finalScore: 82.16,
        passingScore: 75, passed: true, computedAt: "2026-12-05T02:00:00.000Z", reused: false, source: null,
      },
    });
    renderPage();
    await screen.findByRole("heading", { name: "Interview Assessment" });
    expect(within(section("A")).getAllByRole("radiogroup")).toHaveLength(4);
    expect(choice("Active listening", 3)).toBeChecked();
    expect(screen.queryByRole("button", { name: "Save evaluation" })).not.toBeInTheDocument();
  });
});
