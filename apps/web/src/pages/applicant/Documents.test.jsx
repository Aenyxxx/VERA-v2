// My Documents: list, upload, re-upload, and pop-up-safe View (FR-DOC-01/02/04; TC-18, TC-19).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), post: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } })); // item 87: + info

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: Documents } = await import("./Documents");
const { ReplaceResumeDialog } = await import("@/features/documents/ReplaceResumeDialog");

const RESUME = {
  resumeId: "r1",
  fileName: "Juan_Resume.pdf",
  fileSizeBytes: 1_258_291,
  uploadedAt: "2026-10-07T02:00:00.000Z",
  verificationStatus: "pending",
  verificationRemarks: null,
};
const DIPLOMA = {
  documentId: "d1",
  documentType: "diploma",
  label: null,
  fileName: "Diploma.pdf",
  fileSizeBytes: 12_390,
  uploadedAt: "2026-10-08T01:14:00.000Z",
  verificationStatus: "pending",
  verificationRemarks: null,
};
const CERT = { ...DIPLOMA, documentId: "d2", documentType: "certificate", label: "Food safety training", fileName: "Cert.pdf" };

let documents;

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <Documents />
    </QueryClientProvider>,
  );
}

const pdf = () => new File([new Uint8Array(300)], "doc.pdf", { type: "application/pdf" });

let requests = [];

describe("My Documents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    documents = [DIPLOMA, CERT];
    requests = [];
    api.get.mockImplementation(async (path) => {
      if (path === "/applicant/resume") return RESUME;
      if (path === "/applicant/documents") return documents;
      if (path === "/applicant/document-requests") return requests;
      if (path.endsWith("/url")) return { url: `https://storage.test${path}` };
      throw new Error(`unexpected ${path}`);
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lists supporting documents with type, size, date, and 'For verification' (TC-18)", async () => {
    renderPage();
    const diploma = (await screen.findByText("Diploma")).closest("tr");
    expect(within(diploma).getByText("Diploma.pdf")).toBeInTheDocument();
    expect(within(diploma).getByText("12.1 KB")).toBeInTheDocument();
    expect(within(diploma).getByText("Oct 8, 2026, 9:14 AM")).toBeInTheDocument();
    expect(within(diploma).getByText("For verification")).toBeInTheDocument();
    const cert = screen.getByText("Certificate").closest("tr");
    expect(within(cert).getByText("Food safety training")).toBeInTheDocument();
    expect(within(cert).getByText("Cert.pdf")).toBeInTheDocument();
    // decision 36: the page header has no description
    const heading = screen.getByRole("heading", { name: "My Documents", level: 1 });
    expect(heading.nextElementSibling).toBeNull();
    expect(screen.queryByText(/HR checks them during screening/)).not.toBeInTheDocument();
  });

  it("decision 36: no requests → the empty state is its title only", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Requests" }));
    const empty = await screen.findByText("No requests");
    expect(empty.nextElementSibling).toBeNull();
    expect(screen.queryByText(/When HR asks for a document/)).not.toBeInTheDocument();
  });

  it("decision 40-1: the Resume tab has no 'One current resume' note; the Supporting note no longer mentions replacing", async () => {
    const user = userEvent.setup();
    renderPage();
    // supporting tab (the default): the note is still there, with the shortened sentence only
    expect(await screen.findByText("Optional. Upload them early to speed up screening.")).toBeInTheDocument();
    expect(screen.queryByText(/uploading a document again replaces it/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Resume" }));
    const panel = screen.getByRole("tabpanel", { name: "Resume" });
    expect(await within(panel).findByText("Juan_Resume.pdf")).toBeInTheDocument();
    expect(within(panel).queryByText(/One current resume/)).not.toBeInTheDocument();
    expect(within(panel).queryByText(/does not change applications you/)).not.toBeInTheDocument();
  });

  it("decision 16 (TC-16): Replace resume reads the PDF, shows the notes, then replaces it (profile unchanged)", async () => {
    api.post.mockImplementation(async (path) => {
      if (path === "/applicant/resume/parse") {
        return { fileName: "Juan_2026.pdf", warnings: ["no skills section found: the whole resume was used for skills"], yearsExperience: 1 };
      }
      if (path === "/applicant/resume/replace") return { ...RESUME, resumeId: "r2", fileName: "Juan_2026.pdf" };
      throw new Error(`unexpected ${path}`);
    });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Resume" }));
    const row = (await screen.findByText("Juan_Resume.pdf")).closest("tr");
    expect(within(row).getByText("1.2 MB")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Re-upload Resume" }));

    const dialog = await screen.findByRole("dialog", { name: "Replace resume" });
    expect(within(dialog).getByText(/Applications you already sent keep their resume/)).toBeInTheDocument();
    const use = within(dialog).getByRole("button", { name: "Use this resume" });
    expect(use).toBeDisabled(); // nothing read yet

    await user.upload(within(dialog).getByLabelText("Choose your resume file"), pdf());
    expect(await within(dialog).findByText("Juan_2026.pdf is ready")).toBeInTheDocument();
    expect(within(dialog).getByText(/whole resume was used for skills/)).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/applicant/resume/parse", expect.any(FormData));

    await user.click(use);
    // decision 49: Use this resume asks first
    const confirmReplace = await screen.findByRole("dialog", { name: "Replace your resume?" });
    expect(confirmReplace).toHaveTextContent("Juan_2026.pdf becomes your current resume.");
    expect(api.post.mock.calls.some(([path]) => path === "/applicant/resume/replace")).toBe(false);
    await user.click(within(confirmReplace).getByRole("button", { name: "Replace resume" }));
    // decision 66: an older parse answer has no skills or jobs, so the body is empty (the API reads the file as it is)
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/applicant/resume/replace", {}));
    expect(api.post.mock.calls.filter(([path]) => path === "/applicant/resume/replace")).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith("Resume replaced. The agency will check it again.");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Replace resume" })).not.toBeInTheDocument());
    expect(await screen.findByText("Juan_2026.pdf")).toBeInTheDocument();
  });

  it("decision 16 (TC-17): a pending job offer or invitation → the 409 message stays in the dialog", async () => {
    api.post.mockImplementation(async (path) => {
      if (path === "/applicant/resume/parse") return { fileName: "Juan_2026.pdf", warnings: [], yearsExperience: 1 };
      throw new ApiError(409, "CONFLICT", "Answer your pending job offer or invitation first.");
    });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Resume" }));
    await user.click(await screen.findByRole("button", { name: "Re-upload Resume" }));
    const dialog = await screen.findByRole("dialog", { name: "Replace resume" });
    await user.upload(within(dialog).getByLabelText("Choose your resume file"), pdf());
    await user.click(await within(dialog).findByRole("button", { name: "Use this resume" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Replace your resume?" })).getByRole("button", { name: "Replace resume" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Answer your pending job offer or invitation first.");
    expect(screen.getByRole("dialog", { name: "Replace resume" })).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("decision 49: Cancel on 'Replace your resume?' sends nothing and keeps the read file", async () => {
    api.post.mockImplementation(async (path) => {
      if (path === "/applicant/resume/parse") return { fileName: "Juan_2026.pdf", warnings: [], yearsExperience: 1 };
      throw new Error(`unexpected ${path}`);
    });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Resume" }));
    await user.click(await screen.findByRole("button", { name: "Re-upload Resume" }));
    const dialog = await screen.findByRole("dialog", { name: "Replace resume" });
    await user.upload(within(dialog).getByLabelText("Choose your resume file"), pdf());
    await user.click(await within(dialog).findByRole("button", { name: "Use this resume" }));
    const confirm = await screen.findByRole("dialog", { name: "Replace your resume?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Replace your resume?" })).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledTimes(1); // only the parse
    expect(api.post.mock.calls.some(([path]) => path === "/applicant/resume/replace")).toBe(false);
    expect(screen.getByRole("dialog", { name: "Replace resume" })).toHaveTextContent("Juan_2026.pdf is ready");
  });

  it("shows an empty state with an upload action", async () => {
    documents = [];
    renderPage();
    expect(await screen.findByText("No supporting documents yet")).toBeInTheDocument();
  });

  it("shows an error state with retry", async () => {
    api.get.mockImplementation(async (path) => {
      if (path === "/applicant/documents") throw new ApiError(500, "INTERNAL", "boom");
      if (path === "/applicant/document-requests") return [];
      return RESUME;
    });
    renderPage();
    expect(await screen.findByText("This list could not be loaded")).toBeInTheDocument();
  });

  it("decision 29/30/35: the upload dialog offers only Certificate, Diploma, Other and has no helper line", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Upload document" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Upload document" })).toBeInTheDocument();
    const options = within(within(dialog).getByLabelText("Document type")).getAllByRole("option");
    expect(options.map((o) => [o.value, o.textContent])).toEqual([
      ["", "Select a document type"],
      ["certificate", "Certificate"],
      ["diploma", "Diploma"],
      ["other", "Other"],
    ]);
    expect(within(dialog).queryByText(/HR verifies each document/)).not.toBeInTheDocument();

    // The rule itself stays (PDF only, 10 MB); decision 35: the file area says it in one sentence.
    await user.selectOptions(within(dialog).getByLabelText("Document type"), "certificate");
    expect(within(dialog).getByText("Upload your document as a PDF, up to 10 MB.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Scan or save the document/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/PDF only, up to 10 MB\./)).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Choose a PDF file")).toHaveAttribute("accept", "application/pdf,.pdf");
  });

  it("uploads a new document type with FormData", async () => {
    documents = [];
    api.post.mockResolvedValue({ documentId: "d3" });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Upload document" }));
    await user.selectOptions(screen.getByLabelText("Document type"), "diploma");
    expect(screen.queryByText(/This replaces your current/)).not.toBeInTheDocument();
    await user.upload(screen.getByLabelText("Choose a PDF file"), pdf());
    await user.click(screen.getByRole("button", { name: "Upload document" }));
    // decision 49: Upload document asks first
    const confirm = await screen.findByRole("dialog", { name: "Upload Diploma?" });
    expect(confirm).toHaveTextContent("doc.pdf is added to your documents. The agency verifies each document.");
    await user.click(within(confirm).getByRole("button", { name: "Upload" }));

    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    const [path, form] = api.post.mock.calls[0];
    expect(path).toBe("/applicant/documents");
    expect(form.get("documentType")).toBe("diploma");
    expect(form.get("file").name).toBe("doc.pdf");
    expect(form.get("replacesDocumentId")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Document uploaded");
  });

  it("warns that uploading a type you already have replaces it (TC-19)", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Upload document" }));
    await user.selectOptions(screen.getByLabelText("Document type"), "diploma");
    expect(screen.getByText(/This replaces your current Diploma/)).toBeInTheDocument();
  });

  it("requires a name for 'Other'", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Upload document" }));
    await user.selectOptions(screen.getByLabelText("Document type"), "other");
    await user.upload(screen.getByLabelText("Choose a PDF file"), pdf());
    await user.click(screen.getByRole("button", { name: "Upload document" }));

    expect(await screen.findByText("Name this document")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Upload Other?" })).not.toBeInTheDocument(); // no confirm for an invalid form
    expect(api.post).not.toHaveBeenCalled();
  });

  it("decision 49: Cancel on the upload confirm sends nothing; Upload then sends exactly once", async () => {
    documents = [];
    api.post.mockResolvedValue({ documentId: "d3" });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Upload document" }));
    await user.selectOptions(screen.getByLabelText("Document type"), "certificate");
    await user.upload(screen.getByLabelText("Choose a PDF file"), pdf());
    await user.click(screen.getByRole("button", { name: "Upload document" }));

    await user.click(within(await screen.findByRole("dialog", { name: "Upload Certificate?" })).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Upload Certificate?" })).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Document type")).toHaveValue("certificate"); // the form keeps its choices

    await user.click(screen.getByRole("button", { name: "Upload document" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Upload Certificate?" })).getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Document uploaded"));
    expect(api.post).toHaveBeenCalledOnce();
  });

  it("re-uploads a row with replacesDocumentId and a locked type (TC-19)", async () => {
    api.post.mockResolvedValue({ documentId: "d4" });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Re-upload Diploma" }));
    expect(screen.getByRole("heading", { name: "Re-upload Diploma" })).toBeInTheDocument();
    expect(screen.getByLabelText("Document type")).toBeDisabled();
    await user.upload(screen.getByLabelText("Choose a PDF file"), pdf());
    await user.click(screen.getByRole("button", { name: "Upload document" }));
    const confirm = await screen.findByRole("dialog", { name: "Upload Diploma?" });
    expect(confirm).toHaveTextContent("doc.pdf replaces your current Diploma; it will need verification again.");
    await user.click(within(confirm).getByRole("button", { name: "Upload" }));

    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    const form = api.post.mock.calls[0][1];
    expect(form.get("replacesDocumentId")).toBe("d1");
    expect(form.get("documentType")).toBe("diploma");
  });

  describe("View (pop-up safe)", () => {
    it("opens a blank tab synchronously, then points it at the signed URL", async () => {
      const tab = { location: { href: "" }, close: vi.fn(), opener: {} };
      const open = vi.fn(() => {
        // the tab must exist before the URL request starts (still inside the click)
        expect(api.get).not.toHaveBeenCalledWith("/applicant/documents/d1/url");
        return tab;
      });
      vi.stubGlobal("open", open);
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole("button", { name: "View Diploma" }));

      expect(open).toHaveBeenCalledWith("", "_blank");
      await waitFor(() => expect(tab.location.href).toBe("https://storage.test/applicant/documents/d1/url"));
      expect(tab.opener).toBeNull();
      expect(tab.close).not.toHaveBeenCalled();
    });

    it("closes the blank tab and shows a toast when the URL request fails", async () => {
      const tab = { location: { href: "" }, close: vi.fn(), opener: {} };
      vi.stubGlobal("open", vi.fn(() => tab));
      api.get.mockImplementation(async (path) => {
        if (path.endsWith("/url")) throw new ApiError(404, "NOT_FOUND", "That document was not found.");
        if (path === "/applicant/document-requests") return [];
        return path === "/applicant/resume" ? RESUME : documents;
      });
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole("button", { name: "View Diploma" }));

      await waitFor(() => expect(tab.close).toHaveBeenCalledOnce());
      expect(tab.location.href).toBe("");
      expect(toast.error).toHaveBeenCalledWith("That document was not found.", expect.any(Object));
    });

    it("opens the resume through its own URL endpoint", async () => {
      const tab = { location: { href: "" }, close: vi.fn(), opener: {} };
      vi.stubGlobal("open", vi.fn(() => tab));
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole("tab", { name: "Resume" }));
      await user.click(await screen.findByRole("button", { name: "View Resume" }));
      await waitFor(() => expect(tab.location.href).toBe("https://storage.test/applicant/resume/url"));
    });
  });

  describe("Requests (FR-DOC-03; TC-39/40)", () => {
    const PENDING = {
      requestId: "q1",
      documentType: "diploma",
      reason: "The copy is blurred.",
      status: "pending",
      dueAt: "2026-10-11T04:00:00.000Z",
      targetDocumentId: null,
      jobTitle: "Cashier",
    };

    it("opens on Requests with the reason, deadline, and an upload action when HR asked for a document", async () => {
      requests = [PENDING, { ...PENDING, requestId: "q0", documentType: "certificate", status: "fulfilled", reason: "Expired ID." }];
      renderPage();

      expect(await screen.findByText(/HR asked for 1 document/)).toBeInTheDocument();
      expect(await screen.findByText("Reason: The copy is blurred.")).toBeInTheDocument();
      expect(screen.getByText("Due Oct 11, 2026, 12:00 PM (Philippine time)")).toBeInTheDocument();
      expect(screen.getAllByText("For your application: Cashier")).toHaveLength(2);
      expect(screen.getByText("Uploaded")).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/kabayan|company/i);
    });

    it("Upload pre-selects the requested type", async () => {
      requests = [PENDING];
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Upload Diploma" }));
      expect(await screen.findByLabelText("Document type")).toHaveValue("diploma");
    });

    it("a request for a new copy re-uploads that copy", async () => {
      requests = [{ ...PENDING, documentType: "certificate", targetDocumentId: CERT.documentId }];
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole("button", { name: "Upload Certificate" }));
      expect(await screen.findByRole("heading", { name: "Re-upload Certificate" })).toBeInTheDocument();
      expect(screen.getByLabelText("Certificate name (optional)")).toHaveValue("Food safety training");
    });
  });
});

describe("decision 43: Replace resume shows the Capture check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    documents = [DIPLOMA, CERT];
    requests = [];
    api.get.mockImplementation(async (path) => {
      if (path === "/applicant/resume") return RESUME;
      if (path === "/applicant/documents") return documents;
      if (path === "/applicant/document-requests") return requests;
      throw new Error(`unexpected ${path}`);
    });
  });

  const CAPTURE = {
    fileName: "Juan_2026.docx", fileSizeBytes: 50_000, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    source: "docx", pageCount: 2, text: "JUAN DELA CRUZ\nCashier", ocr: null,
    found: { personalInfo: true, education: true, experience: true, skills: true },
  };

  it("after reading: the check (decision 66: 'Check skills and jobs' continues; Use this resume waits for the review), and Replace file brings the upload back", async () => {
    api.post.mockImplementation(async (path) => {
      if (path === "/applicant/resume/parse") return { fileName: "Juan_2026.docx", warnings: [], yearsExperience: 1, capture: CAPTURE };
      throw new Error(`unexpected ${path}`);
    });
    const user = userEvent.setup({ applyAccept: false });
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Resume" }));
    const row = (await screen.findByText("Juan_Resume.pdf")).closest("tr");
    await user.click(within(row).getByRole("button", { name: "Re-upload Resume" }));
    const dialog = await screen.findByRole("dialog", { name: "Replace resume" });
    expect(within(dialog).getByLabelText("Choose your resume file").getAttribute("accept")).toContain(".docx");

    await user.upload(within(dialog).getByLabelText("Choose your resume file"), new File(["docx"], "Juan_2026.docx"));
    expect(await within(dialog).findByRole("heading", { name: "Check your file" })).toBeInTheDocument();
    expect(within(dialog).getByText(/Word document · 2 pages/)).toBeInTheDocument();
    expect(within(dialog).getByText("Completeness 100%")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Review extracted details" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Check skills and jobs" })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Use this resume" })).toBeDisabled(); // decision 66: review first
    expect(within(dialog).queryByLabelText("Choose your resume file")).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Replace file" }));
    expect(within(dialog).getByLabelText("Choose your resume file")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Use this resume" })).toBeDisabled();
  });
});

describe("decision 66: Replace resume reviews the new file's skills and jobs", () => {
  const CAPTURE = {
    fileName: "Juan_2026.pdf", fileSizeBytes: 50_000, mimeType: "application/pdf", source: "pdf_text", pageCount: 1,
    text: "JUAN DELA CRUZ", ocr: null, jobsFound: 2,
    found: { personalInfo: true, education: true, experience: true, skills: true, reasonForLeaving: true },
  };
  const BARISTA = { jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks" };
  const CASHIER = { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: "end_of_contract", reasonDetail: "Seasonal", duties: null };
  const PARSED = { fileName: "Juan_2026.pdf", warnings: [], yearsExperience: 1, capture: CAPTURE, skills: ["Cash handling", "POS system"], jobs: [BARISTA, CASHIER] };
  const saved = (jobTitle, employer, startMonth, employmentId) => ({
    employmentId, jobTitle, employer, startMonth, endMonth: "2019-06", reasonForLeaving: "other", reasonDetail: null, duties: null, source: "resume",
  });
  let savedJobs;

  beforeEach(() => {
    vi.clearAllMocks();
    savedJobs = [];
    api.get.mockImplementation(async (path) => {
      if (path === "/applicant/resume") return RESUME;
      if (path === "/applicant/documents") return [];
      if (path === "/applicant/document-requests") return [];
      if (path === "/applicant/employment") return { jobs: savedJobs, gapNotes: [], summary: {} };
      throw new Error(`unexpected ${path}`);
    });
    api.post.mockImplementation(async (path) => {
      if (path === "/applicant/resume/parse") return PARSED; // item 88: no /applicant/skills/lookup any more
      if (path === "/applicant/resume/replace") return { ...RESUME, resumeId: "r2", fileName: "Juan_2026.pdf" };
      throw new Error(`unexpected ${path}`);
    });
  });

  async function openReview(user) {
    renderPage();
    await user.click(await screen.findByRole("tab", { name: "Resume" }));
    await user.click(await screen.findByRole("button", { name: "Re-upload Resume" }));
    const dialog = await screen.findByRole("dialog", { name: "Replace resume" });
    await user.upload(within(dialog).getByLabelText("Choose your resume file"), pdf());
    await user.click(await within(dialog).findByRole("button", { name: "Check skills and jobs" }));
    return dialog;
  }
  const replaceCalls = () => api.post.mock.calls.filter(([path]) => path === "/applicant/resume/replace");
  async function useThisResume(user, dialog) {
    await user.click(within(dialog).getByRole("button", { name: "Use this resume" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Replace your resume?" })).getByRole("button", { name: "Replace resume" }));
    await waitFor(() => expect(replaceCalls()).toHaveLength(1));
  }

  it("the review shows the chips and the jobs, says the list replaces the Employment history; left as read → { skills, jobs } exactly as parsed, once", async () => {
    const user = userEvent.setup();
    const dialog = await openReview(user);
    expect(within(dialog).queryByRole("heading", { name: "Check your file" })).not.toBeInTheDocument();
    // item 88: the names only (no bank label), and the "matched to each job" sentence is gone
    expect(within(within(dialog).getByRole("list", { name: "Skills" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Cash handling",
      "POS system",
    ]);
    expect(within(dialog).queryByText(/These are matched to each job/)).not.toBeInTheDocument();
    expect(within(dialog).getByText("Remove what is wrong and add what is missing.")).toBeInTheDocument();
    // item 77: tidy columns, 2 at most in the dialog
    expect(within(dialog).getByRole("list", { name: "Skills" })).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2");
    expect(within(dialog).getByRole("list", { name: "Skills" })).not.toHaveClass("lg:grid-cols-3");
    const jobs = within(dialog).getByRole("list", { name: "Jobs" });
    expect(within(jobs).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual([
      "Barista · Kape Co.",
      "Cashier · Kabayan Mart",
    ]);
    // item 88: no Current / Previous title; the current job reads Present + Still employed here, the previous one its end
    const [barista, cashier] = within(jobs).getAllByRole("listitem");
    expect(within(barista).getByText(/^Mar 2024 – Present \(/)).toBeInTheDocument(); // the length depends on today's date
    expect(within(barista).getByText("Still employed here")).toBeInTheDocument();
    expect(within(cashier).queryByText(/Present/)).not.toBeInTheDocument();
    expect(within(cashier).getByText("Jan 2020 – Dec 2023 (4 yrs)")).toBeInTheDocument();
    expect(within(jobs).queryByText(/Current job|Previous job/)).not.toBeInTheDocument();
    expect(within(jobs).getByText("End of contract")).toBeInTheDocument(); // the reason carried over by the API
    expect(within(dialog).getByRole("note")).toHaveTextContent("This list replaces your Employment history.");

    await useThisResume(user, dialog);
    expect(replaceCalls()[0][1]).toEqual({ skills: ["Cash handling", "POS system"], jobs: [BARISTA, CASHIER] });
    expect(replaceCalls()[0][1].jobs[0]).toBe(BARISTA); // an unchanged job goes back as it came (byte identity)
    expect(api.post.mock.calls.map(([path]) => path)).toEqual(["/applicant/resume/parse", "/applicant/resume/replace"]); // no lookup
  });

  it("chips and jobs corrected in the review go with Use this resume; Back to the check keeps them", async () => {
    const user = userEvent.setup();
    const dialog = await openReview(user);
    await user.click(within(dialog).getByRole("button", { name: "Remove POS system" }));
    await user.type(within(dialog).getByLabelText("Add a skill"), "Inventory{Enter}");
    await user.click(within(dialog).getByRole("button", { name: "Edit Barista · Kape Co." }));
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    await user.clear(within(edit).getByLabelText("Job title"));
    await user.type(within(edit).getByLabelText("Job title"), "Head Barista");
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    await user.click(within(dialog).getByRole("button", { name: "Remove Cashier · Kabayan Mart" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Remove this job?" })).getByRole("button", { name: "Remove job" }));

    await user.click(within(dialog).getByRole("button", { name: "Back to the check" }));
    expect(within(dialog).getByRole("heading", { name: "Check your file" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Check skills and jobs" }));

    await useThisResume(user, dialog);
    expect(replaceCalls()[0][1]).toEqual({
      skills: ["Cash handling", "Inventory"],
      jobs: [{ ...BARISTA, jobTitle: "Head Barista", reasonDetail: null }],
    });
  });

  it("owner: fewer jobs than the saved Employment history → the warning with N, M and the saved jobs not carried over", async () => {
    savedJobs = [
      saved("Cashier", "Kabayan Mart", "2020-01", "e1"), // the same job as the new file's Cashier: carried over
      saved("Bagger", "SM", "2018-01", "e2"),
      saved("Helper", "", "2017-01", "e3"),
    ];
    const user = userEvent.setup();
    const dialog = await openReview(user);
    expect(
      await within(dialog).findByText("Your new resume shows 2 jobs; your Employment history has 3. Jobs not in this list will be removed."),
    ).toBeInTheDocument();
    expect(within(within(dialog).getByRole("list", { name: "Jobs that will be removed" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Bagger at SM",
      "Helper",
    ]);

    // removing one more job updates the count and names it too
    await user.click(within(dialog).getByRole("button", { name: "Remove Cashier · Kabayan Mart" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Remove this job?" })).getByRole("button", { name: "Remove job" }));
    expect(within(dialog).getByText("Your new resume shows 1 job; your Employment history has 3. Jobs not in this list will be removed.")).toBeInTheDocument();
    expect(within(within(dialog).getByRole("list", { name: "Jobs that will be removed" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Cashier at Kabayan Mart",
      "Bagger at SM",
      "Helper",
    ]);
  });

  it.each([
    ["the same number of jobs", 2],
    ["more jobs in the new file", 1],
    ["no saved jobs", 0],
  ])("no warning with %s", async (_label, count) => {
    savedJobs = [saved("Cashier", "Kabayan Mart", "2020-01", "e1"), saved("Bagger", "SM", "2018-01", "e2")].slice(0, count);
    const user = userEvent.setup();
    const dialog = await openReview(user);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/applicant/employment"));
    await screen.findByRole("list", { name: "Jobs" });
    expect(within(dialog).queryByText(/Jobs not in this list will be removed/)).not.toBeInTheDocument();
  });

  it("item 90: a blank or future month VERA left is listed by name on Use this resume, and nothing is sent until it is fixed", async () => {
    const blank = { jobTitle: "Store Operations Intern", employer: "ClayGo", startMonth: "", endMonth: "", reasonForLeaving: null, reasonDetail: null, duties: "486 hours" };
    const future = { ...CASHIER, startMonth: "2045-01", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null };
    api.post.mockImplementation(async (path) => {
      if (path === "/applicant/resume/parse") return { ...PARSED, jobs: [blank, future] };
      if (path === "/applicant/resume/replace") return { ...RESUME, resumeId: "r2", fileName: "Juan_2026.pdf" };
      throw new Error(`unexpected ${path}`);
    });
    const user = userEvent.setup();
    const dialog = await openReview(user);
    const jobsList = within(dialog).getByRole("list", { name: "Jobs" });
    const [intern] = within(jobsList).getAllByRole("listitem");
    expect(within(intern).queryByText(/Present|Still employed here/)).not.toBeInTheDocument(); // a blank end is no current job
    // Stop 2b: the blank months say so in words (before: an empty line), never Invalid / NaN / undefined / a bare dash
    expect(within(intern).getByText("Dates not found. Please add them.")).toBeInTheDocument();
    expect(jobsList.textContent).not.toMatch(/Invalid|NaN|undefined|…/);

    await user.click(within(dialog).getByRole("button", { name: "Use this resume" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Some fields are invalid: Work history 1: Start month, Work history 1: End month, Work history 2: Start month",
    );
    expect(screen.queryByRole("dialog", { name: "Replace your resume?" })).not.toBeInTheDocument();
    expect(replaceCalls()).toHaveLength(0);
  });

  it("a 409 from the replace stays in the dialog", async () => {
    api.post.mockImplementation(async (path) => {
      if (path === "/applicant/resume/parse") return PARSED;
      throw new ApiError(409, "CONFLICT", "Answer your pending job offer or invitation first.");
    });
    const user = userEvent.setup();
    const dialog = await openReview(user);
    await useThisResume(user, dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Answer your pending job offer or invitation first.");
  });

  // Item 87: what the dialog does after a failed press; nothing is ever sent again by itself.
  describe("item 87: after a failed press", () => {
    const LOST = new ApiError(503, "CONNECTION", "Connection problem. Please try again.");
    const NO_DRAFT = new ApiError(422, "NO_DRAFT", "Upload your new resume first.");
    async function pressAgain(user, dialog, count) {
      await user.click(within(dialog).getByRole("button", { name: "Use this resume" }));
      await user.click(within(await screen.findByRole("dialog", { name: "Replace your resume?" })).getByRole("button", { name: "Replace resume" }));
      await waitFor(() => expect(replaceCalls()).toHaveLength(count));
    }
    const replaceAnswers = (...answers) => {
      api.post.mockImplementation(async (path) => {
        if (path === "/applicant/resume/parse") return PARSED;
        const answer = answers.shift();
        if (answer instanceof Error) throw answer;
        return answer;
      });
    };

    it("503: the message shows, the review stays as it was, the button works again, and nothing is resent", async () => {
      replaceAnswers(LOST);
      const user = userEvent.setup();
      const dialog = await openReview(user);
      await useThisResume(user, dialog);
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("Connection problem. Please try again.");
      expect(within(dialog).getByRole("heading", { name: "Skills" })).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "Use this resume" })).toBeEnabled();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(replaceCalls()).toHaveLength(1);
    });

    it("UPLOAD_AGAIN: back to the upload step with 'Please upload your resume again.'", async () => {
      replaceAnswers(new ApiError(422, "UPLOAD_AGAIN", "Please upload your resume again."));
      const user = userEvent.setup();
      const dialog = await openReview(user);
      await useThisResume(user, dialog);
      expect(await within(dialog).findByText("Please upload your resume again.")).toBeInTheDocument();
      expect(within(dialog).getByLabelText("Choose your resume file")).toBeInTheDocument();
    });

    it("503, then NO_DRAFT and the current resume changed → saved by the lost press: 'check your details', the dialog closes", async () => {
      let current = RESUME;
      replaceAnswers(LOST, NO_DRAFT);
      const baseGet = api.get.getMockImplementation();
      api.get.mockImplementation(async (path) => (path === "/applicant/resume" ? current : baseGet(path)));
      const user = userEvent.setup();
      const dialog = await openReview(user);
      await useThisResume(user, dialog);
      await within(dialog).findByRole("alert");
      current = { ...RESUME, resumeId: "r2", fileName: "Juan_2026.pdf" }; // the lost press had saved
      await pressAgain(user, dialog, 2);
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Your new resume is saved. Please check your details."));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Replace resume" })).not.toBeInTheDocument());
    });

    it("503, then NO_DRAFT and the current resume is the same → not saved: back to the upload step, never 'saved'", async () => {
      replaceAnswers(LOST, NO_DRAFT);
      const user = userEvent.setup();
      const dialog = await openReview(user);
      await useThisResume(user, dialog);
      await within(dialog).findByRole("alert");
      await pressAgain(user, dialog, 2);
      expect(await within(dialog).findByText("Please upload your resume again.")).toBeInTheDocument();
      expect(toast.success).not.toHaveBeenCalled();
    });

    it("the resume before the press was never loaded: 503, then NO_DRAFT → refreshed, closed, 'check your current resume'; never 'saved'", async () => {
      replaceAnswers(LOST, NO_DRAFT);
      const resumeReads = [];
      api.get.mockImplementation(async (path) => {
        if (path === "/applicant/resume") {
          resumeReads.push(path);
          throw new ApiError(0, "NETWORK", "Can't reach VERA right now. Check your connection and try again.");
        }
        if (path === "/applicant/employment") return { jobs: [], gapNotes: [], summary: {} };
        throw new Error(`unexpected ${path}`);
      });
      const onOpenChange = vi.fn();
      const user = userEvent.setup();
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <ReplaceResumeDialog open onOpenChange={onOpenChange} />
        </QueryClientProvider>,
      );
      const dialog = await screen.findByRole("dialog", { name: "Replace resume" });
      await user.upload(within(dialog).getByLabelText("Choose your resume file"), pdf());
      await user.click(await within(dialog).findByRole("button", { name: "Check skills and jobs" }));
      await useThisResume(user, dialog);
      await within(dialog).findByRole("alert");
      const readsBefore = resumeReads.length;
      await pressAgain(user, dialog, 2);

      await waitFor(() => expect(toast.info).toHaveBeenCalledWith("Please check your current resume before uploading again."));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(resumeReads.length).toBeGreaterThan(readsBefore); // refreshed
      expect(toast.success).not.toHaveBeenCalled();
    });

    it("NO_DRAFT without a lost press before it → the message stays (nothing is assumed)", async () => {
      replaceAnswers(NO_DRAFT);
      const user = userEvent.setup();
      const dialog = await openReview(user);
      await useThisResume(user, dialog);
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("Upload your new resume first.");
      expect(toast.success).not.toHaveBeenCalled();
    });
  });
});

