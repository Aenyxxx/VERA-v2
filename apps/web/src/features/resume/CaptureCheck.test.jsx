// Decision 43 (p2): the Capture check — the file card per source, "What we read" with low-confidence OCR words
// highlighted, the checklist and Completeness % (equal weight per item shown, A21), scan tips only for OCR, Replace file.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CaptureCheck } from "./CaptureCheck";
import { captureChecklist } from "./checklist";

const ALL_FOUND = { personalInfo: true, education: true, experience: true, skills: true };
const PDF_CAPTURE = {
  fileName: "Juan_Resume.pdf",
  fileSizeBytes: 245_760,
  mimeType: "application/pdf",
  source: "pdf_text",
  pageCount: 2,
  text: "JUAN DELA CRUZ\nCashier - Kabayan Mart",
  ocr: null,
  found: ALL_FOUND,
};
const OCR_CAPTURE = {
  ...PDF_CAPTURE,
  fileName: "resume-photo.jpg",
  mimeType: "image/jpeg",
  source: "ocr",
  pageCount: 1,
  text: "JUAN DELA CRUZ\nCashier - Kabayam Mart, Baliwag\nSKILLS",
  ocr: {
    meanConfidence: 78.4,
    lowConfidenceWords: [
      { text: "Kabayam", confidence: 41, page: 1, line: 2 },
      { text: "Baliwag", confidence: 55.5, page: 1, line: 2 },
    ],
  },
  found: { personalInfo: true, education: false, experience: true, skills: true },
};

function renderCheck(capture, props = {}) {
  const onReplace = vi.fn();
  const onContinue = vi.fn();
  render(<CaptureCheck capture={capture} onReplace={onReplace} onContinue={onContinue} {...props} />);
  return { user: userEvent.setup(), onReplace, onContinue };
}

describe("CaptureCheck (decision 43, p2)", () => {
  it.each([
    ["a text PDF", PDF_CAPTURE, "PDF · 2 pages · 240.0 KB"],
    ["a scanned PDF", { ...OCR_CAPTURE, mimeType: "application/pdf", pageCount: 3 }, "Scanned PDF (read by OCR) · 3 pages"],
    ["an image", OCR_CAPTURE, "Image (read by OCR) · 1 page"],
    ["a Word file without a page count", { ...PDF_CAPTURE, source: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pageCount: null }, "Word document · 240.0 KB"],
  ])("file card for %s", (_label, capture, details) => {
    renderCheck(capture);
    expect(screen.getByText(capture.fileName)).toBeInTheDocument();
    expect(screen.getByText((text) => text.startsWith(details))).toBeInTheDocument();
  });

  it("What we read: the text, with each low-confidence word marked (punctuation ignored) and its confidence as a title", () => {
    renderCheck(OCR_CAPTURE);
    const region = screen.getByRole("region", { name: "What we read" });
    expect(region).toHaveTextContent("JUAN DELA CRUZ Cashier - Kabayam Mart, Baliwag SKILLS");
    const marks = region.querySelectorAll("mark");
    expect([...marks].map((m) => [m.textContent, m.title])).toEqual([
      ["Kabayam", "Low confidence (41%)"],
      ["Baliwag", "Low confidence (55.5%)"],
    ]);
    expect(screen.getByText("Read with 78.4% average confidence.")).toBeInTheDocument();
  });

  it("checklist and completeness: equal weight per item shown; the OCR item counts only for OCR reads", () => {
    renderCheck(OCR_CAPTURE);
    const items = within(screen.getByRole("list", { name: "Checklist" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual([
      "Personal information (name and email or contact number): found",
      "Education: not found — you can add it in the next step.",
      "Work experience: found",
      "Skills: found",
      "2 low-confidence words (highlighted below): not found",
    ]);
    // 3 of 5 items pass → 60%
    expect(screen.getByText("Completeness 60%")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Completeness" })).toHaveAttribute("aria-valuenow", "60");

    expect(captureChecklist(PDF_CAPTURE)).toMatchObject({ completeness: 100 });
    expect(captureChecklist(PDF_CAPTURE).items).toHaveLength(4); // no OCR item for a text PDF
    expect(captureChecklist({ ...PDF_CAPTURE, found: { ...ALL_FOUND, skills: false } }).completeness).toBe(75);
    expect(captureChecklist({ ...OCR_CAPTURE, ocr: { meanConfidence: 92, lowConfidenceWords: [] } }).items.at(-1)).toEqual({
      key: "lowConfidence", label: "No low-confidence words", ok: true,
    });
  });

  it("scan tips only for OCR reads; no marks and no tips for a text PDF", () => {
    renderCheck(PDF_CAPTURE);
    expect(screen.queryByText("For a cleaner scan")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "What we read" }).querySelectorAll("mark")).toHaveLength(0);
    expect(screen.queryByText(/average confidence/)).not.toBeInTheDocument();
  });

  it("an OCR read shows the scan tips", () => {
    renderCheck(OCR_CAPTURE);
    expect(screen.getByText("For a cleaner scan")).toBeInTheDocument();
    expect(screen.getByText(/Scan at 300 dpi/)).toBeInTheDocument();
  });

  it("Replace file and Review extracted details call back; without onContinue there is no continue button", async () => {
    const { user, onReplace, onContinue } = renderCheck(PDF_CAPTURE);
    await user.click(screen.getByRole("button", { name: "Replace file" }));
    await user.click(screen.getByRole("button", { name: "Review extracted details" }));
    expect(onReplace).toHaveBeenCalledOnce();
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("the Replace dialog form: no continue button", () => {
    render(<CaptureCheck capture={PDF_CAPTURE} onReplace={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Review extracted details" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Replace file" })).toBeInTheDocument();
  });
});

describe("decision 45: the 'Reason for leaving' item", () => {
  it("shown when there are jobs; missing until the applicant fills it (with where to add it), and counted equally", () => {
    renderCheck({ ...PDF_CAPTURE, found: { ...ALL_FOUND, reasonForLeaving: false } });
    const items = within(screen.getByRole("list", { name: "Checklist" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(items.at(-1)).toBe("Reason for leaving: not found — add it on My Profile → Employment history.");
    expect(screen.getByText("Completeness 80%")).toBeInTheDocument(); // 4 of 5
    expect(captureChecklist({ ...PDF_CAPTURE, found: { ...ALL_FOUND, reasonForLeaving: true } })).toMatchObject({ completeness: 100 });
  });

  it("hidden without jobs (null) and for an older answer without the field", () => {
    expect(captureChecklist({ ...PDF_CAPTURE, found: { ...ALL_FOUND, reasonForLeaving: null } }).items.map((i) => i.key)).not.toContain("reasonForLeaving");
    expect(captureChecklist(PDF_CAPTURE).items).toHaveLength(4);
  });
});
