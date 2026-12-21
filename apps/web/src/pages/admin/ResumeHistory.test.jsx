// Decision 44 (p6): HR's Resume history — the 4 tiles, the flag lines, the version timeline, What changed (removed
// struck through, added green) and the file buttons (short signed links), plus loading / error states.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { get: vi.fn() } }));
vi.mock("@/features/documents/api", async (importOriginal) => ({ ...(await importOriginal()), openSignedUrl: vi.fn() }));

const { api, ApiError } = await import("@/lib/apiClient");
const { openSignedUrl } = await import("@/features/documents/api");
const { default: ResumeHistory } = await import("./ResumeHistory");

const HISTORY = {
  application: { applicationId: "a1", vacancyId: "v1", jobTitle: "Cashier", applicantName: "Juan Dela Cruz", status: "shortlisted", appliedAt: "2026-11-01T01:00:00Z" },
  tiles: {
    firstUploaded: { at: "2026-11-01T02:00:00Z", fileName: "Juan.pdf" },
    latestVersion: { versionNumber: 3, at: "2026-12-01T02:00:00Z", kind: "upload" },
    changes: { fields: 3, versions: 2 },
    matching: { score: 71.5, state: "recomputed", label: "Recomputed after v3", versionNumber: 3 },
  },
  flags: { changedAfterInterview: false, newResumeToVerify: true, warning: null },
  timeline: [
    { versionNumber: 3, kind: "upload", at: "2026-12-01T02:00:00Z", fileName: "Juan_2026.pdf", changedFields: ["Contact number", "Resume file"] },
    { versionNumber: 2, kind: "edit", at: "2026-11-15T02:00:00Z", fileName: "Juan.pdf", changedFields: ["Skills"] },
    { versionNumber: 1, kind: "upload", at: "2026-11-01T02:00:00Z", fileName: "Juan.pdf", changedFields: [] },
  ],
  whatChanged: [
    { field: "contactNumber", label: "Contact number", before: "0917-123-4567", now: "0918-000-0000" },
    { field: "skills", label: "Skills", before: ["Cash handling", "POS system"], now: ["Cash handling", "Inventory"], added: ["Inventory"], removed: ["POS system"] },
  ],
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: "/admin/screening/:vacancyId/:applicationId/history", element: <ResumeHistory /> }],
    { initialEntries: ["/admin/screening/v1/a1/history"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const tile = (label) => screen.getByText(label).parentElement;

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue(HISTORY);
});

describe("Resume history (decision 44)", () => {
  it("the 4 tiles and the 'New resume, needs verification' line", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Resume history" })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/admin/applications/a1/history");
    expect(screen.getByText("Juan Dela Cruz · Cashier")).toBeInTheDocument();
    expect(tile("First uploaded")).toHaveTextContent("Nov 1, 2026Juan.pdf");
    expect(tile("Latest version")).toHaveTextContent("v3Dec 1, 2026 · New file");
    expect(tile("Changes since first upload")).toHaveTextContent("3across 2 versions");
    expect(tile("Matching score")).toHaveTextContent("71.5Recomputed after v3");
    expect(screen.getByText(/New resume, needs verification/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the review sheet" })).toHaveAttribute("href", "/admin/screening/v1/a1");
  });

  it("the timeline, newest first, with what each version changed", async () => {
    renderPage();
    const items = within(await screen.findByRole("list", { name: "Versions" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent.replace(/\d{1,2}:\d{2}\s?[AP]M/, "TIME"))).toEqual([
      "v3New file · Dec 1, 2026, TIMEJuan_2026.pdfChanged: Contact number, Resume file",
      "v2Edited · Nov 15, 2026, TIMEJuan.pdfChanged: Skills",
      "v1New file · Nov 1, 2026, TIMEJuan.pdfFirst version",
    ]);
  });

  it("What changed: before (v1) struck through where removed, now (v3) green where added", async () => {
    renderPage();
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Now (v3)" })).toBeInTheDocument();
    expect(within(table).getByText("0917-123-4567")).toHaveClass("line-through");
    expect(within(table).getByText("0918-000-0000")).toHaveClass("text-success");
    expect(within(table).getByText("POS system")).toHaveClass("line-through");
    expect(within(table).getByText("Inventory")).toHaveClass("text-success");
    expect(within(table).getAllByText("Cash handling").every((el) => !el.className.includes("line-through"))).toBe(true);
  });

  it("item 86: the before / now skills each scroll in their own box, still one per line with the same marks; text stays plain", async () => {
    renderPage();
    const table = await screen.findByRole("table");
    for (const [name, items, marked] of [
      ["Skills before", ["Cash handling", "POS system"], ["POS system", "line-through"]],
      ["Skills now", ["Cash handling", "Inventory"], ["Inventory", "text-success"]],
    ]) {
      const box = within(table).getByRole("group", { name });
      expect(box).toHaveAttribute("data-slot", "skill-scroll");
      expect(box).toHaveClass("max-h-64", "overflow-y-auto", "print:max-h-none");
      const list = within(box).getByRole("list");
      expect(list).toHaveClass("flex", "flex-col"); // one per line, no columns
      expect(list).not.toHaveClass("grid");
      expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(items);
      expect(within(list).getByText(marked[0])).toHaveClass(marked[1]);
    }
    expect(within(table).getAllByRole("group")).toHaveLength(2); // the contact number is text, not boxed
  });

  it("Download v1 / Download latest / Open latest resume ask for short signed links", async () => {
    const user = renderPage();
    await user.click(await screen.findByRole("button", { name: "Download v1" }));
    await user.click(screen.getByRole("button", { name: "Download latest" }));
    await user.click(screen.getByRole("button", { name: "Open latest resume" }));
    expect(openSignedUrl.mock.calls.map(([path]) => path)).toEqual([
      "/admin/applications/a1/history/resume-url?version=first",
      "/admin/applications/a1/history/resume-url?version=latest",
      "/admin/applications/a1/history/resume-url?version=latest",
    ]);
  });

  it("changed after interview scheduled: the warning line; frozen score label", async () => {
    api.get.mockResolvedValue({
      ...HISTORY,
      tiles: { ...HISTORY.tiles, matching: { score: 71.5, state: "frozen", label: "Frozen since interview" } },
      flags: { changedAfterInterview: true, newResumeToVerify: false, warning: "Changed after interview scheduled: the matching score stays as it was at the interview. Check the changes before deciding." },
    });
    renderPage();
    expect(await screen.findByText(/^Changed after interview scheduled/)).toBeInTheDocument();
    expect(tile("Matching score")).toHaveTextContent("Frozen since interview");
    expect(screen.queryByText(/New resume, needs verification/)).not.toBeInTheDocument();
  });

  it("only v1: 'No changes since the first upload.'", async () => {
    api.get.mockResolvedValue({ ...HISTORY, whatChanged: [], timeline: [HISTORY.timeline[2]] });
    renderPage();
    expect(await screen.findByText("No changes since the first upload.")).toBeInTheDocument();
  });

  it("loading, then not found", async () => {
    api.get.mockRejectedValue(new ApiError(404, "NOT_FOUND", "Application not found."));
    renderPage();
    expect(screen.getByLabelText("Loading the resume history")).toBeInTheDocument();
    expect(await screen.findByText("Application not found")).toBeInTheDocument();
  });
});
