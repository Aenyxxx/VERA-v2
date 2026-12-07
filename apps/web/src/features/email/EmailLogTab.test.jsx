// Decision 55 remainder: System Settings → Email log (A14 HR and admin). Filters in the URL and the request
// (Philippine calendar days), the delivery badges with the error code, server paging, the application filter from the
// review sheet / Schedule interview page, and Export CSV with the same filters. Decision 61: on phones every email is
// a card with the same data.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatDateTime } from "@/lib/format";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn(), get: vi.fn(), post: vi.fn(), download: vi.fn() },
  saveFile: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ data: { userId: "u1", role: "admin" }, isLoading: false }) }));

const { api, ApiError, saveFile } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: Settings } = await import("@/pages/admin/Settings");

const V1 = "66666666-6666-4666-8666-666666666666";
const APP = "77777777-7777-4777-8777-777777777777";
const ROW = { notificationId: "n1", createdAt: "2026-12-05T01:00:00.000Z", sentAt: "2026-12-05T01:00:20.000Z", applicantName: "Ana Cruz", email: "ana@example.test", jobTitle: "Cashier", title: "Interview scheduled: Cashier", delivery: "sent", attempts: 1, errorCode: null };
const ROWS = [
  ROW,
  { ...ROW, notificationId: "n2", applicantName: "Ben Reyes", email: "ben@example.test", delivery: "failed", attempts: 3, errorCode: "EAUTH 535", sentAt: null },
  { ...ROW, notificationId: "n3", applicantName: "Cara Lim", email: "cara@example.test", delivery: "expired", attempts: 0, errorCode: "expired before sending", sentAt: null },
  { ...ROW, notificationId: "n4", applicantName: "Dan Cruz", email: "dan@example.test", delivery: "pending", attempts: 1, errorCode: "ECONNECTION", sentAt: null, jobTitle: null },
];
let total;

beforeEach(() => {
  vi.clearAllMocks();
  total = 41;
  api.list.mockImplementation(async (path) => {
    if (path.startsWith("/admin/email-log?")) {
      const page = Number(new URL(path, "http://x").searchParams.get("page"));
      return { data: page === 1 ? ROWS : [{ ...ROW, notificationId: "p2", applicantName: "Page Two" }], meta: { page, pageSize: 20, total } };
    }
    if (path.startsWith("/admin/vacancies?")) return { data: [{ vacancyId: V1, jobTitle: "Cashier", companyName: "Kabayan Mart" }], meta: {} };
    throw new Error(`unexpected list ${path}`);
  });
  api.download.mockResolvedValue({ blob: new Blob(["x"]), filename: "vera-email-log-2026-12-06.csv" });
});

function renderAt(search = "") {
  const user = userEvent.setup({ delay: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/admin/settings", element: <Settings /> }], { initialEntries: [`/admin/settings?tab=email-log${search}`] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { user, router };
}
const logCalls = () => api.list.mock.calls.map(([path]) => path).filter((p) => p.startsWith("/admin/email-log?"));
const lastQuery = () => new URL(logCalls().at(-1), "http://x").searchParams;
const rowOf = async (name) => (await screen.findByText(name)).closest("tr");

describe("Email log tab", () => {
  it("lists the queued emails: created, sent, applicant + email, job, update, delivery with the error code, attempts", async () => {
    renderAt();
    const ana = await rowOf("Ana Cruz");
    expect(ana).toHaveTextContent("ana@example.test");
    expect(ana).toHaveTextContent("Cashier");
    expect(ana).toHaveTextContent("Interview scheduled: Cashier");
    expect(within(ana).getByText("Sent")).toBeInTheDocument();
    const ben = await rowOf("Ben Reyes");
    expect(within(ben).getByText("Failed")).toHaveAttribute("title", "EAUTH 535");
    expect(ben).toHaveTextContent("EAUTH 535");
    expect(ben).toHaveTextContent("—"); // not sent
    expect(within(await rowOf("Cara Lim")).getByText("Expired")).toBeInTheDocument();
    expect(within(await rowOf("Dan Cruz")).getByText("Pending")).toBeInTheDocument();
    expect(lastQuery().toString()).toBe("page=1&pageSize=20");
    expect(screen.getByText("Showing 1–4 of 41")).toBeInTheDocument();
  });

  it("filters live in the URL and the request (Philippine calendar days), each starting again at page 1", async () => {
    const { user, router } = renderAt("&page=2");
    await screen.findByText("Page Two");
    await user.selectOptions(screen.getByLabelText("Delivery"), "failed");
    await waitFor(() => expect(lastQuery().get("status")).toBe("failed"));
    expect(lastQuery().get("page")).toBe("1");
    await user.type(screen.getByLabelText("From (Philippine time)"), "2026-12-01");
    await user.type(screen.getByLabelText("To (Philippine time)"), "2026-12-05");
    await user.selectOptions(await screen.findByLabelText("Vacancy"), V1);
    await user.type(screen.getByLabelText("Applicant"), "ana");
    await waitFor(() => expect(lastQuery().get("q")).toBe("ana"));
    const query = lastQuery();
    expect(Object.fromEntries(query)).toEqual({ status: "failed", from: "2026-12-01", to: "2026-12-05", vacancyId: V1, q: "ana", page: "1", pageSize: "20" });
    const url = new URLSearchParams(router.state.location.search);
    expect(Object.fromEntries(url)).toMatchObject({ tab: "email-log", status: "failed", from: "2026-12-01", to: "2026-12-05", vacancyId: V1, q: "ana" });
    expect(screen.getByRole("option", { name: "Cashier · Kabayan Mart" })).toBeInTheDocument();
  });

  it("paging: Next asks for page 2; Previous is disabled on page 1", async () => {
    const { user } = renderAt();
    await rowOf("Ana Cruz");
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Page Two");
    expect(lastQuery().get("page")).toBe("2");
  });

  it("the application filter from the review sheet / Schedule interview page is sent, shown as a chip and removable", async () => {
    const { user } = renderAt(`&applicationId=${APP}`);
    await rowOf("Ana Cruz");
    expect(lastQuery().get("applicationId")).toBe(APP);
    await user.click(screen.getByRole("button", { name: /Remove the application filter/ }));
    await waitFor(() => expect(lastQuery().get("applicationId")).toBeNull());
  });

  it("Export CSV downloads the same filters (no page) and saves the file", async () => {
    const { user } = renderAt(`&status=failed&from=2026-12-01&applicationId=${APP}&page=3`);
    await screen.findAllByRole("row");
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(api.download).toHaveBeenCalledWith(`/admin/email-log/export.csv?status=failed&from=2026-12-01&applicationId=${APP}`));
    await waitFor(() => expect(saveFile).toHaveBeenCalledWith({ blob: expect.any(Blob), filename: "vera-email-log-2026-12-06.csv" }));
  });

  it("an export error is shown as a toast; nothing is saved", async () => {
    api.download.mockRejectedValueOnce(new ApiError(400, "VALIDATION_ERROR", "The end date is before the start date."));
    const { user } = renderAt();
    await rowOf("Ana Cruz");
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The end date is before the start date."));
    expect(saveFile).not.toHaveBeenCalled();
  });

  it("empty state: no queued email yet", async () => {
    total = 0;
    api.list.mockImplementation(async (path) => (path.startsWith("/admin/email-log?") ? { data: [], meta: { page: 1, pageSize: 20, total: 0 } } : { data: [], meta: {} }));
    renderAt();
    expect(await screen.findByText("No emails yet")).toBeInTheDocument();
  });
});

describe("decision 61: Email log cards on phones", () => {
  beforeEach(() => {
    // a phone: every width query matches (below sm and below md)
    window.matchMedia = vi.fn((query) => ({ matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });
  afterEach(() => {
    delete window.matchMedia;
  });

  const cardOf = async (name) => (await screen.findByText(name)).closest("li");
  const valueOf = (card, term) => within(card).getByText(term, { selector: "dt" }).nextElementSibling;

  it("each email is a card: applicant + email, delivery with the error code, update, job, attempts, created, sent; no table", async () => {
    renderAt();
    const ana = await cardOf("Ana Cruz");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(ana).toHaveTextContent("Ana Cruzana@example.testSentInterview scheduled: Cashier");
    expect(valueOf(ana, "Job")).toHaveTextContent(/^Cashier$/);
    expect(valueOf(ana, "Attempts")).toHaveTextContent(/^1$/);
    expect(valueOf(ana, "Created")).toHaveTextContent(formatDateTime(ROW.createdAt));
    expect(valueOf(ana, "Sent")).toHaveTextContent(formatDateTime(ROW.sentAt));

    const ben = await cardOf("Ben Reyes");
    expect(within(ben).getByText("Failed")).toHaveAttribute("title", "EAUTH 535");
    expect(ben).toHaveTextContent("EAUTH 535");
    expect(valueOf(ben, "Sent")).toHaveTextContent(/^—$/); // not sent
    expect(valueOf(ben, "Attempts")).toHaveTextContent(/^3$/);
    expect(within(await cardOf("Cara Lim")).getByText("Expired")).toBeInTheDocument();
    const dan = await cardOf("Dan Cruz");
    expect(within(dan).getByText("Pending")).toBeInTheDocument();
    expect(valueOf(dan, "Job")).toHaveTextContent(/^—$/); // no job
    expect(screen.getByText("Showing 1–4 of 41")).toBeInTheDocument();
  });

  it("filters and paging work the same under the cards", async () => {
    const { user } = renderAt("&page=2");
    expect(await cardOf("Page Two")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Delivery"), "failed");
    await waitFor(() => expect(lastQuery().get("status")).toBe("failed"));
    expect(lastQuery().get("page")).toBe("1");
    await cardOf("Ana Cruz");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await cardOf("Page Two");
    expect(lastQuery().get("page")).toBe("2");
  });
});
