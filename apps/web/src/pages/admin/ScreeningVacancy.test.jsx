// Resume Screening web (FR-SCR-01..06; TC-37, TC-38, TC-39, TC-42, TC-99): vacancy list, groups, markers,
// review sheet actions, disabled next steps, and the Drop consequence. Decision 61 (p15): on phones the rows show
// Uploaded / Last change as labelled values.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PHONE_QUERY } from "@/lib/useMediaQuery";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The schedule dialog defaults the interviewer to the signed-in HR user.
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ data: { userId: "hr1", role: "hr" }, isLoading: false }) }));

const { api } = await import("@/lib/apiClient");
const { default: Screening } = await import("./Screening");
const { default: ScreeningVacancy } = await import("./ScreeningVacancy");

const V = "v1";
const entry = (overrides) => ({
  applicationId: "a1",
  applicantName: "Juan Dela Cruz",
  matchingScore: 79.31,
  appliedAt: "2026-10-08T01:00:00.000Z",
  locked: false,
  ratingsOnFile: false,
  documentsVerified: 1,
  documentsTotal: 1,
  resumeStatus: "verified",
  newUploads: 0,
  pendingRequests: 0,
  fullyVerified: true,
  ...overrides,
});
const VIEW = {
  vacancy: { vacancyId: V, jobTitle: "Cashier", companyName: "Kabayan Mart", status: "open", slotsNeeded: 2, quota: 4 },
  groups: {
    experienced: {
      quota: 4,
      shortlisted: [entry({ locked: true }), entry({ applicationId: "a2", applicantName: "Ana Cruz", newUploads: 1, fullyVerified: false })],
      waitingPool: [entry({ applicationId: "a3", applicantName: "Ben Reyes", matchingScore: 60 })],
    },
    first_time: { quota: 4, shortlisted: [entry({ applicationId: "a4", applicantName: "Cora Lim", ratingsOnFile: true })], waitingPool: [] },
  },
  notShortlisted: {
    prescreenFailed: [{ applicationId: "a5", applicantName: "Dan Uy", applicantType: "experienced", reason: "Age must be between 18 and 35 (you are 40)." }],
    belowThreshold: [{ applicationId: "a6", applicantName: "Eva Sy", applicantType: "first_time", matchingScore: 21.4, reason: "Matching score 21.4 is below the threshold 40." }],
  },
};
const sheet = (overrides = {}) => ({
  application: { applicationId: "a1", status: "shortlisted", applicantType: "experienced", locked: true },
  vacancy: { vacancyId: V, jobTitle: "Cashier", companyName: "Kabayan Mart" },
  applicant: { firstName: "Juan", lastName: "Dela Cruz", email: "juan@vera.test", age: 24, gender: "male", educationLevel: "senior_high" },
  matching: { matchingScore: 79.31, skillsScore: 87.5, experienceScore: 71.11, weights: { skills: 0.5, experience: 0.5 }, matchedSkills: ["Handling cash"], missingSkills: [] },
  resume: { resumeId: "r1", fileName: "Juan.pdf", fileSizeBytes: 2048, uploadedAt: "2026-10-07T01:00:00Z", verificationStatus: "pending" },
  documents: [
    { documentId: "d1", documentType: "diploma", fileName: "Diploma.pdf", fileSizeBytes: 1024, uploadedAt: "2026-10-08T01:00:00Z", verificationStatus: "pending", newUpload: true },
  ],
  requests: [],
  fullyVerified: false,
  nextStep: null,
  reusableEvaluation: null,
  ...overrides,
});

let review;

/** The review sheet once its data has loaded (the sheet opens first with a skeleton). */
async function openSheet() {
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByText("Cashier · Kabayan Mart");
  return dialog;
}

function renderAt(path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/screening", element: <Screening /> },
      { path: "/admin/screening/:vacancyId", element: <ScreeningVacancy /> },
      { path: "/admin/screening/:vacancyId/:applicationId", element: <ScreeningVacancy /> },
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

beforeEach(() => {
  vi.clearAllMocks();
  review = sheet();
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/screening") return [{ vacancyId: V, jobTitle: "Cashier", companyName: "Kabayan Mart", status: "open", quota: 4, experiencedShortlisted: 2, firstTimeShortlisted: 1, waiting: 1, notShortlisted: 2 }];
    if (path === `/admin/screening/${V}`) return VIEW;
    if (path === "/admin/applications/a1") return review;
    if (path === "/admin/interviewers") {
      return [
        { userId: "hr1", fullName: "Maria Santos", role: "hr" },
        { userId: "ad1", fullName: "Admin User", role: "admin" },
      ];
    }
    throw new Error(`unexpected ${path}`);
  });
  api.patch.mockResolvedValue({});
  api.post.mockResolvedValue({});
});

describe("Resume Screening list", () => {
  it("shows each vacancy with company and shortlist counts per group", async () => {
    renderAt("/admin/screening");
    const card = await screen.findByRole("link", { name: "Screen Cashier at Kabayan Mart" });
    expect(within(card).getByText("2 of 4")).toBeInTheDocument();
    expect(within(card).getByText("1 of 4")).toBeInTheDocument();
    expect(within(card).getByText("1 waiting · 2 not shortlisted")).toBeInTheDocument();
    // decision 36: the page header has no description
    const heading = screen.getByRole("heading", { name: "Resume Screening", level: 1 });
    expect(heading.nextElementSibling).toBeNull();
    expect(screen.queryByText(/Shortlists update automatically/)).not.toBeInTheDocument();
  });
});

describe("Vacancy shortlist (TC-37)", () => {
  it("has both group tabs with quota, locked marker, New upload to verify, waiting pool, and not-shortlisted reasons", async () => {
    renderAt(`/admin/screening/${V}`);
    expect(await screen.findByRole("tab", { name: "Applicants with Work Experience (2/4)" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "First-Time Job Seekers (1/4)" })).toBeInTheDocument();
    expect(screen.getByText("Shortlist · 2 of 4")).toBeInTheDocument();

    const juan = screen.getByRole("link", { name: "Review Juan Dela Cruz" });
    expect(within(juan).getByLabelText("Locked: verification started")).toBeInTheDocument();
    expect(within(juan).getByText("Fully verified")).toBeInTheDocument();
    expect(within(juan).getByText("79.31%")).toBeInTheDocument(); // the matching score stays in the row link
    const ana = screen.getByRole("link", { name: "Review Ana Cruz" });
    expect(within(ana).getByText("New upload to verify")).toBeInTheDocument();

    expect(screen.getByText("Waiting pool · 1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review Ben Reyes" })).toBeInTheDocument();
    expect(screen.getByText(/Age must be between 18 and 35/)).toBeInTheDocument();
    expect(screen.getByText(/below the threshold 40/)).toBeInTheDocument();
  });

  it("decision 36: short locked-slot note and empty waiting-pool line", async () => {
    const user = userEvent.setup();
    renderAt(`/admin/screening/${V}`);
    expect(await screen.findByText("Shortlist · 2 of 4")).toBeInTheDocument();
    expect(screen.getByText("Locked slots stay with their applicants.")).toBeInTheDocument();
    expect(screen.queryByText(/never displaced/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "First-Time Job Seekers (1/4)" }));
    expect(await screen.findByText("Waiting pool · 0")).toBeInTheDocument();
    expect(screen.getByText("No one is waiting.")).toBeInTheDocument();
    expect(screen.queryByText(/A freed slot stays open/)).not.toBeInTheDocument();
  });
});

describe("Review sheet (FR-SCR-02..06)", () => {
  it("shows company and matching to HR, and the New upload to verify marker on the document (TC-99)", async () => {
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getByText("Cashier · Kabayan Mart")).toBeInTheDocument();
    expect(within(dialog).getByText(/Matched:/)).toBeInTheDocument();
    // item 77: Matched in its own grid (up to 3 columns) under its label; Missing is empty here → "none", no list
    const matched = within(dialog).getByRole("list", { name: "Matched" });
    expect(within(matched).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Handling cash"]);
    expect(matched).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3");
    // item 86: the list scrolls in its own box, still right under its label
    const matchedBox = within(dialog).getByRole("group", { name: "Matched" });
    expect(matchedBox).toContainElement(matched);
    expect(matchedBox).toHaveClass("max-h-64", "overflow-y-auto");
    expect(matchedBox.parentElement.previousElementSibling.textContent).toBe("Matched:");
    expect(within(dialog).getByText("Missing:").nextElementSibling.textContent).toBe("none");
    expect(within(dialog).queryByRole("list", { name: "Missing" })).not.toBeInTheDocument();
    // only the stored values: matching score and the two section scores
    expect(within(dialog).getByText("79.31%")).toBeInTheDocument();
    expect(within(dialog).getByText("87.5%")).toBeInTheDocument();
    expect(within(dialog).getByText("71.11%")).toBeInTheDocument();
    expect(within(dialog).getByText("New upload to verify")).toBeInTheDocument();
    expect(within(dialog).queryByRole("list", { name: "Matching notes" })).not.toBeInTheDocument(); // no warnings → no notes
  });

  it("decision 48: the sheet header loads the applicant's photo from the staff route by applicant id", async () => {
    review = sheet({ applicant: { ...sheet().applicant, applicantId: "p1" } });
    const routes = api.get.getMockImplementation();
    api.get.mockImplementation(async (path) =>
      path === "/admin/applicants/p1/photo/url" ? { url: "https://storage.test/photos/p1/juan.jpg" } : routes(path),
    );
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    await waitFor(() =>
      expect(dialog.querySelector('[data-slot="photo-disc"] img')).toHaveAttribute("src", "https://storage.test/photos/p1/juan.jpg"),
    );
    expect(api.get).toHaveBeenCalledWith("/admin/applicants/p1/photo/url");
  });

  it("decision 16 (TC-113): a document attached when applying carries the badge; the others do not", async () => {
    review = sheet({
      documents: [
        { ...sheet().documents[0], attachedWhenApplying: true },
        { documentId: "d2", documentType: "certificate", fileName: "Cert.pdf", fileSizeBytes: 512, uploadedAt: "2026-10-08T02:00:00Z", verificationStatus: "verified", newUpload: false, attachedWhenApplying: false },
      ],
    });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getAllByText("Attached when applying")).toHaveLength(1);
    const diplomaRow = within(dialog).getByText(/Diploma\.pdf/).closest("li");
    const certRow = within(dialog).getByText(/Cert\.pdf/).closest("li");
    expect(within(diplomaRow).getByText("Attached when applying")).toBeInTheDocument();
    expect(within(certRow).getByText("Verified")).toBeInTheDocument();
    expect(within(certRow).queryByText("Attached when applying")).not.toBeInTheDocument();
  });

  it("decision 40-1: svc warnings are sent, but Matching details show no notes (scores and skills unchanged)", async () => {
    review = sheet({
      matching: {
        ...sheet().matching,
        warnings: ["no skills section found: the whole resume was used for skills", "no dates found in experience (years counted as 0)"],
      },
    });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    // Matching details are still there, with the stored scores and the skills
    expect(within(dialog).getByText(/Matched:/)).toBeInTheDocument();
    expect(within(dialog).getByText("79.31%")).toBeInTheDocument();
    expect(within(dialog).getByText("87.5%")).toBeInTheDocument();
    // the notes list (answer 15) is gone, also when the API sends warnings
    expect(within(dialog).queryByRole("list", { name: "Matching notes" })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/^Note: /)).not.toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/whole resume was used for skills|no dates found in experience/);
  });

  it("TC-38: Mark as verified sends the application id (slot lock)", async () => {
    const user = userEvent.setup();
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    const [resumeVerify] = within(dialog).getAllByRole("button", { name: "Mark as verified" });
    await user.click(resumeVerify);
    // decision 49: asks first
    const confirm = await screen.findByRole("dialog", { name: "Mark the resume as verified?" });
    expect(confirm).toHaveTextContent("The first verification also locks this applicant's place in the shortlist.");
    expect(api.patch).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Mark as verified" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/resumes/r1/verification", { status: "verified", applicationId: "a1" });
  });

  it("decision 49: Mark as verified on a document — Cancel sends nothing; confirming sends exactly once", async () => {
    const user = userEvent.setup();
    api.patch.mockResolvedValue({});
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    await user.click(within(dialog).getAllByRole("button", { name: "Mark as verified" })[1]);
    let confirm = await screen.findByRole("dialog", { name: "Mark Diploma as verified?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "Mark Diploma as verified?" })).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();

    await user.click(within(dialog).getAllByRole("button", { name: "Mark as verified" })[1]);
    confirm = await screen.findByRole("dialog", { name: "Mark Diploma as verified?" });
    await user.click(within(confirm).getByRole("button", { name: "Mark as verified" }));
    await vi.waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/documents/d1/verification", { status: "verified", applicationId: "a1" }));
    expect(api.patch).toHaveBeenCalledOnce();
  });

  it("decision 49: Withdraw request asks first; Cancel sends nothing; confirming deletes the request once", async () => {
    const user = userEvent.setup();
    review = sheet({
      requests: [{ requestId: "q1", documentType: "certificate", reason: "Upload your training certificate.", dueAt: "2030-01-10T01:00:00Z", status: "pending" }],
    });
    api.delete.mockResolvedValue({});
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    await user.click(within(dialog).getByRole("button", { name: "Withdraw request" }));
    let confirm = await screen.findByRole("dialog", { name: "Withdraw the Certificate request?" });
    expect(confirm).toHaveTextContent("The applicant no longer needs to upload it for this request.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "Withdraw the Certificate request?" })).not.toBeInTheDocument());
    expect(api.delete).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Withdraw request" }));
    confirm = await screen.findByRole("dialog", { name: "Withdraw the Certificate request?" });
    await user.click(within(confirm).getByRole("button", { name: "Withdraw request" }));
    await vi.waitFor(() => expect(api.delete).toHaveBeenCalledWith("/admin/document-requests/q1"));
    expect(api.delete).toHaveBeenCalledOnce();
  });

  it("Reject needs remarks and never drops", async () => {
    const user = userEvent.setup();
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    await user.click(within(dialog).getAllByRole("button", { name: "Reject" })[1]);
    const reject = await screen.findByRole("dialog", { name: "Reject Diploma?" });
    await user.click(within(reject).getByRole("button", { name: "Reject" }));
    expect(within(reject).getByText("Say why the document is rejected.")).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();

    await user.type(within(reject).getByLabelText("Remarks"), "Expired clearance");
    await user.click(within(reject).getByRole("button", { name: "Reject" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/documents/d1/verification", {
      status: "rejected",
      applicationId: "a1",
      remarks: "Expired clearance",
    });
    expect(api.post).not.toHaveBeenCalled();
  });

  it("TC-39: Request new copy sends the type, target copy, and reason", async () => {
    const user = userEvent.setup();
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    await user.click(within(dialog).getByRole("button", { name: "Request new copy" }));
    const request = await screen.findByRole("dialog", { name: "Request a new copy of Diploma" });
    await user.type(within(request).getByLabelText("Reason (shown to the applicant)"), "The copy is blurred.");
    await user.click(within(request).getByRole("button", { name: "Send request" }));
    expect(api.post).toHaveBeenCalledWith("/admin/document-requests", {
      applicationId: "a1",
      documentType: "diploma",
      reason: "The copy is blurred.",
      targetDocumentId: "d1",
    });
  });

  it("decision 29: Request a document offers only Certificate, Diploma, Other", async () => {
    const user = userEvent.setup();
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    await user.click(within(dialog).getByRole("button", { name: "Request a document" }));
    const request = await screen.findByRole("dialog", { name: "Request a document" });
    const options = within(within(request).getByLabelText("Document type")).getAllByRole("option");
    expect(options.map((o) => [o.value, o.textContent])).toEqual([
      ["", "Select a document type"],
      ["certificate", "Certificate"],
      ["diploma", "Diploma"],
      ["other", "Other"],
    ]);
  });

  it("TC-42: not fully verified → no next-step button, only the explanation", async () => {
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getByText(/Next step opens when the resume and every document are verified/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Schedule interview" })).not.toBeInTheDocument();
  });

  it("fully verified → Schedule interview opens the Schedule interview page (decision 53; the form is tested in ScheduleInterview.test.jsx)", async () => {
    review = sheet({ fullyVerified: true, nextStep: "schedule_interview" });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    const link = within(dialog).getByRole("link", { name: "Schedule interview" });
    expect(link).toHaveAttribute("href", `/admin/screening/${V}/a1/schedule`);
    expect(within(dialog).queryByText("Available in S13")).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("once scheduled, the sheet points to Interview Assessment instead of a next-step button", async () => {
    review = sheet({ application: { applicationId: "a1", status: "interview_scheduled", locked: false }, fullyVerified: true, nextStep: null });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getByRole("link", { name: "Interview Assessment" })).toHaveAttribute("href", "/admin/interviews");
    expect(within(dialog).queryByRole("button", { name: "Schedule interview" })).not.toBeInTheDocument();
  });

  it("ratings on file → Compute final score (reused ratings) confirms with the source and posts without a body (S14)", async () => {
    const user = userEvent.setup();
    const { toast } = await import("sonner");
    review = sheet({
      fullyVerified: true,
      nextStep: "reuse_ratings",
      reusableEvaluation: { sourceApplicationId: "x", jobTitle: "Store Crew", companyName: "ClayGo", ratedAt: "2026-10-09T01:00:00Z" },
    });
    api.post.mockImplementation(async (path) => {
      // after the computation the sheet reloads with the stored result
      review = sheet({
        application: { applicationId: "a1", status: "passed", applicantType: "experienced", locked: true },
        fullyVerified: true,
        nextStep: null,
        reusableEvaluation: review.reusableEvaluation,
        evaluation: { interviewScore: 76.67, finalScore: 78.34, passed: true, overallRating: 4, reused: true },
      });
      return { applicationId: "a1", status: "passed", interviewScore: 76.67, finalScore: 78.34, passed: true, reused: true, path };
    });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    const compute = within(dialog).getByRole("button", { name: "Compute final score (reused ratings)" });
    expect(compute).toBeEnabled();
    expect(within(dialog).getByText(/^Applicants with ratings on file are not interviewed again/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Schedule interview" })).not.toBeInTheDocument(); // BR-21
    expect(within(dialog).getAllByText("Ratings on file").length).toBeGreaterThan(0);

    await user.click(compute);
    const confirm = await screen.findByRole("dialog", { name: "Compute the final score for Juan Dela Cruz?" });
    expect(
      within(confirm).getByText(
        /^Uses the 15 ratings from Store Crew \(ClayGo\), Oct 9, 2026, 9:00 AM, with Cashier's section weights.*can no longer apply to Kabayan Mart's jobs\.$/,
      ),
    ).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "Compute final score" }));

    expect(api.post).toHaveBeenCalledWith("/admin/applications/a1/evaluation/reuse");
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Final score 78.34%: passed"));
    const link = await within(dialog).findByRole("link", { name: "View evaluation" });
    expect(link).toHaveAttribute("href", `/admin/interviews/${V}/a1`);
    expect(within(dialog).getByText("76.67%")).toBeInTheDocument();
    expect(within(dialog).getByText("78.34%")).toBeInTheDocument();
    expect(within(dialog).getByText("Computed from reused ratings (no interview).")).toBeInTheDocument();
  });

  it("a 422 from Compute final score shows the API message in the confirm dialog", async () => {
    const user = userEvent.setup();
    const { ApiError } = await import("@/lib/apiClient");
    review = sheet({
      fullyVerified: true,
      nextStep: "reuse_ratings",
      reusableEvaluation: { sourceApplicationId: "x", jobTitle: "Store Crew", companyName: "ClayGo", ratedAt: "2026-10-09T01:00:00Z" },
    });
    api.post.mockRejectedValue(new ApiError(422, "BUSINESS_RULE", "Verify the resume and every document before computing the final score."));
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    await user.click(within(dialog).getByRole("button", { name: "Compute final score (reused ratings)" }));
    const confirm = await screen.findByRole("dialog", { name: "Compute the final score for Juan Dela Cruz?" });
    await user.click(within(confirm).getByRole("button", { name: "Compute final score" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("Verify the resume and every document before computing the final score.");
  });

  it("an interviewed, evaluated application shows its result and links to the evaluation", async () => {
    review = sheet({
      application: { applicationId: "a1", status: "did_not_pass", applicantType: "experienced", locked: false },
      fullyVerified: true,
      evaluation: { interviewScore: 50, finalScore: 64.66, passed: false, overallRating: 3, reused: false },
    });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getByText("From the interview evaluation.")).toBeInTheDocument();
    expect(within(dialog).getByText("64.66%")).toBeInTheDocument();
    expect(within(dialog).getAllByText("Did not pass").length).toBeGreaterThan(0);
    expect(within(dialog).getByRole("link", { name: "View evaluation" })).toHaveAttribute("href", `/admin/interviews/${V}/a1`);
  });

  it("Drop states the consequence with the company and sends the reason", async () => {
    const user = userEvent.setup();
    const router = renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    await user.click(within(dialog).getByRole("button", { name: "Drop application" }));
    const confirm = await screen.findByRole("dialog", { name: "Drop Juan Dela Cruz's application?" });
    expect(
      within(confirm).getByText(/This closes the application and the applicant can no longer apply to Kabayan Mart's jobs\./),
    ).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: "Drop application" }));
    expect(api.post).toHaveBeenCalledWith("/admin/applications/a1/drop", { reason: "failed_verification" });
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/admin/screening/${V}`));
  });

  it("closed actions once the application left screening", async () => {
    review = sheet({ application: { applicationId: "a1", status: "dropped", locked: false } });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getByText(/no longer in screening/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Mark as verified" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Drop application" })).not.toBeInTheDocument();
  });

  it("decision 62: a large centered dialog named by the applicant, not a side drawer; only its body scrolls; tab list scrolls inside itself", async () => {
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(dialog).toHaveAccessibleName("Juan Dela Cruz");
    expect(dialog).toHaveAttribute("data-layout", "centered");
    expect(dialog).not.toHaveAttribute("data-side");
    expect(dialog).toHaveClass("max-w-4xl", "max-h-[90dvh]", "overflow-hidden");
    expect(dialog.className).not.toMatch(/sm:max-w-\[480px\]|right-0/);
    expect(dialog.querySelector('[data-slot="detail-dialog-body"]')).toHaveClass("overflow-y-auto", "[scrollbar-width:thin]");
    expect(screen.getByRole("tablist", { hidden: true }).className).toContain("overflow-x-auto");
  });

  it("decision 62: a confirm opened from the dialog opens on top of it; Cancel keeps the dialog open and returns focus into it", async () => {
    const user = userEvent.setup();
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    const verifyDiploma = within(dialog).getAllByRole("button", { name: "Mark as verified" })[1];
    await user.click(verifyDiploma);
    const confirm = await screen.findByRole("dialog", { name: "Mark Diploma as verified?" });
    // portalled after the review dialog, so it paints above it (same z-50)
    expect(dialog.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dialog).not.toContainElement(confirm);
    expect(confirm).toContainElement(document.activeElement);

    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "Mark Diploma as verified?" })).not.toBeInTheDocument());
    expect(screen.getByRole("dialog", { name: "Juan Dela Cruz" })).toBe(dialog);
    await vi.waitFor(() => expect(verifyDiploma).toHaveFocus());
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe("decision 45: Employment history on the review sheet (HR only)", () => {
  it("lists the jobs with period and reason for leaving, the total experience, and each gap with its note", async () => {
    review = sheet({
      employmentHistory: {
        jobs: [
          { employmentId: "e1", jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: "2025-08",
            reasonForLeaving: "better_opportunity", reasonDetail: "Higher pay", duties: null, source: "applicant" },
          { employmentId: "e2", jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2023-12",
            reasonForLeaving: null, reasonDetail: null, duties: null, source: "resume" },
        ],
        totalMonths: 66,
        jobCount: 2,
        gaps: [{ start: "2024-01", end: "2024-02", months: 2, note: "Took care of family" }],
      },
    });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    const list = within(dialog).getByRole("list", { name: "Employment history" });
    const items = within(list).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Barista · Kape Co.");
    expect(items[0]).toHaveTextContent("Mar 2024 – Aug 2025 (1 yr 6 mos)");
    expect(items[0]).toHaveTextContent("Reason for leaving: Better opportunity — Higher pay");
    expect(items[1]).toHaveTextContent("Reason for leaving: Not given");
    expect(within(dialog).getByText("Total experience").nextElementSibling).toHaveTextContent("5 yrs 6 mos");
    expect(within(dialog).getByText("Gap: Jan 2024 – Feb 2024 (2 months).").parentElement).toHaveTextContent("Took care of family");
  });

  it("no rows: 'No employment history on file.'", async () => {
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getByText("No employment history on file.")).toBeInTheDocument();
  });
});

describe("decision 44: Resume uploaded, Last changed and the HR flags", () => {
  it("each row says when the resume was uploaded and when the data last changed; the two flags are badges", async () => {
    const view = structuredClone(VIEW);
    view.groups.experienced.shortlisted = [
      entry({ applicationId: "a1", applicantName: "Juan Dela Cruz", resumeUploadedAt: "2026-11-01T02:00:00Z", lastChange: { at: "2026-12-01T03:00:00Z", kind: "edit" } }),
      entry({ applicationId: "a2", applicantName: "Ana Cruz", resumeUploadedAt: "2026-12-02T02:00:00Z", lastChange: { at: "2026-12-02T02:00:00Z", kind: "upload" }, newResumeToVerify: true }),
    ];
    view.groups.experienced.waitingPool = [
      entry({ applicationId: "a3", applicantName: "Ben Reyes", resumeUploadedAt: "2026-10-01T02:00:00Z", lastChange: null, changedAfterInterview: true }),
    ];
    api.get.mockImplementation(async (path) => (path === `/admin/screening/${V}` ? view : null));
    renderAt(`/admin/screening/${V}`);
    const juan = await screen.findByRole("link", { name: "Review Juan Dela Cruz" });
    expect(juan).toHaveTextContent("Resume uploaded Nov 1, 2026 · Last changed Dec 1, 2026 · edited");
    const ana = screen.getByRole("link", { name: "Review Ana Cruz" });
    expect(ana).toHaveTextContent("Last changed Dec 2, 2026 · new file");
    expect(within(ana).getByText("New resume, needs verification")).toBeInTheDocument();
    expect(within(juan).queryByText("New resume, needs verification")).not.toBeInTheDocument();
  });

  it("the waiting pool row: 'No changes' and the 'Changed after interview scheduled' badge", async () => {
    const view = structuredClone(VIEW);
    view.groups.experienced.waitingPool = [entry({ applicationId: "a3", applicantName: "Ben Reyes", resumeUploadedAt: "2026-10-01T02:00:00Z", lastChange: null, changedAfterInterview: true })];
    api.get.mockImplementation(async (path) => (path === `/admin/screening/${V}` ? view : null));
    renderAt(`/admin/screening/${V}`);
    const ben = await screen.findByRole("link", { name: "Review Ben Reyes" });
    expect(ben).toHaveTextContent("Last changed No changes");
    expect(within(ben).getByText("Changed after interview scheduled")).toBeInTheDocument();
  });

  it("the review sheet: the two flag lines and the Resume history link", async () => {
    review = sheet({ application: { ...sheet().application, newResumeToVerify: true, changedAfterInterview: true } });
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getByText(/^New resume, needs verification/)).toBeInTheDocument();
    expect(within(dialog).getByText(/^Changed after interview scheduled/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Resume history" })).toHaveAttribute("href", `/admin/screening/${V}/a1/history`);
  });

  it("decision 55 remainder: the review sheet links to this application's email log", async () => {
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).getByRole("link", { name: "Email log" })).toHaveAttribute("href", "/admin/settings?tab=email-log&applicationId=a1");
  });

  it("the review sheet without flags shows neither line", async () => {
    renderAt(`/admin/screening/${V}/a1`);
    const dialog = await openSheet();
    expect(within(dialog).queryByText(/^New resume, needs verification/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/^Changed after interview scheduled/)).not.toBeInTheDocument();
  });
});

describe("decision 61: phone shortlist rows (p15)", () => {
  // isPhone: every width query matches (below sm); otherwise none does (sm and up)
  const stubWidth = (isPhone) => {
    window.matchMedia = vi.fn((query) => ({ matches: isPhone, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  };
  const valueOf = (row, term) => within(row).getByText(term, { selector: "dt" }).nextElementSibling;
  afterEach(() => {
    delete window.matchMedia;
  });

  /** The decision 44 rows (Juan edited, Ana new file, Ben no changes) plus Cora without an upload date. */
  function renderRows() {
    const view = structuredClone(VIEW);
    view.groups.experienced.shortlisted = [
      entry({ applicationId: "a1", applicantName: "Juan Dela Cruz", resumeUploadedAt: "2026-11-01T02:00:00Z", lastChange: { at: "2026-12-01T03:00:00Z", kind: "edit" } }),
      entry({ applicationId: "a2", applicantName: "Ana Cruz", resumeUploadedAt: "2026-12-02T02:00:00Z", lastChange: { at: "2026-12-02T02:00:00Z", kind: "upload" }, newResumeToVerify: true }),
      entry({ applicationId: "a4", applicantName: "Cora Lim", lastChange: null }),
    ];
    view.groups.experienced.waitingPool = [
      entry({ applicationId: "a3", applicantName: "Ben Reyes", resumeUploadedAt: "2026-10-01T02:00:00Z", lastChange: null, changedAfterInterview: true }),
    ];
    api.get.mockImplementation(async (path) => (path === `/admin/screening/${V}` ? view : null));
    renderAt(`/admin/screening/${V}`);
  }

  it("phone: Uploaded and Last change as labelled values, the change in warning text; the one-line text is gone", async () => {
    stubWidth(true);
    renderRows();
    const juan = await screen.findByRole("link", { name: "Review Juan Dela Cruz" });
    expect(window.matchMedia).toHaveBeenCalledWith(PHONE_QUERY);
    expect(valueOf(juan, "Uploaded")).toHaveTextContent(/^Nov 1, 2026$/);
    expect(valueOf(juan, "Last change")).toHaveTextContent(/^Dec 1, 2026 · edited$/);
    expect(valueOf(juan, "Last change")).toHaveClass("text-warning");

    const ana = screen.getByRole("link", { name: "Review Ana Cruz" });
    expect(valueOf(ana, "Uploaded")).toHaveTextContent(/^Dec 2, 2026$/);
    expect(valueOf(ana, "Last change")).toHaveTextContent(/^Dec 2, 2026 · new file$/);
    expect(valueOf(ana, "Last change")).toHaveClass("text-warning");
    expect(within(ana).getByText("New resume, needs verification")).toBeInTheDocument();

    const ben = screen.getByRole("link", { name: "Review Ben Reyes" });
    expect(valueOf(ben, "Uploaded")).toHaveTextContent(/^Oct 1, 2026$/);
    expect(valueOf(ben, "Last change")).toHaveTextContent(/^No changes$/);
    expect(valueOf(ben, "Last change")).not.toHaveClass("text-warning");
    expect(within(ben).getByText("Changed after interview scheduled")).toBeInTheDocument();

    const cora = screen.getByRole("link", { name: "Review Cora Lim" });
    expect(valueOf(cora, "Uploaded")).toHaveTextContent(/^—$/); // no upload date on the row

    for (const row of [juan, ana, ben, cora]) {
      expect(row).not.toHaveTextContent(/Resume uploaded|Last changed/);
      expect(row).toHaveTextContent("Resume: Verified · Documents 1 of 1 verified"); // the rest of the row stays
    }
  });

  it("desktop (sm and up): the one-line text as before, no labelled values", async () => {
    stubWidth(false);
    renderRows();
    const juan = await screen.findByRole("link", { name: "Review Juan Dela Cruz" });
    expect(juan).toHaveTextContent("Resume uploaded Nov 1, 2026 · Last changed Dec 1, 2026 · edited");
    expect(screen.getByRole("link", { name: "Review Cora Lim" })).toHaveTextContent("Resume uploaded — · Last changed No changes");
    for (const name of ["Juan Dela Cruz", "Ana Cruz", "Ben Reyes", "Cora Lim"]) {
      const row = screen.getByRole("link", { name: `Review ${name}` });
      expect(row.querySelector("dl")).toBeNull();
      expect(within(row).queryByText("Uploaded", { selector: "dt" })).not.toBeInTheDocument();
    }
  });
});
