// Decision 52: "Allow early reapply" (Applicant Management / Applicant Pool rows): the applicant's clients with the date
// and the client rule's early flag; only allowed clients without a waiting exception can be chosen; reason 5–500;
// Confirm posts once.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), post: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { EarlyReapplyDialog } = await import("./EarlyReapplyDialog");

const APPLICANT = { applicantId: "a1", applicantName: "Ana Cruz" };
const COMPANIES = [
  { companyId: "c-claygo", companyName: "ClayGo", allowEarly: false, opensOn: "2027-10-01T00:00:00.000Z", pending: null },
  { companyId: "c-kabayan", companyName: "Kabayan Mart", allowEarly: true, opensOn: "2027-12-01T00:00:00.000Z", pending: null },
  { companyId: "c-zz", companyName: "ZZ Store", allowEarly: true, opensOn: null, pending: { reason: "Asked by the client", grantedAt: "2027-06-01T00:00:00.000Z" } },
];

function renderDialog() {
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EarlyReapplyDialog applicant={APPLICANT} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { user, onClose };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ companies: COMPANIES });
  api.post.mockResolvedValue({ exceptionId: "e1" });
});

describe("EarlyReapplyDialog (decision 52)", () => {
  it("lists each client with its date and early flag; only an allowed client without a waiting exception can be chosen", async () => {
    renderDialog();
    const dialog = await screen.findByRole("dialog", { name: "Allow early reapply for Ana Cruz?" });
    expect(api.get).toHaveBeenCalledWith("/admin/applicants/a1/reapply");
    const claygo = await within(dialog).findByRole("radio", { name: /ClayGo/ });
    expect(claygo).toBeDisabled();
    expect(claygo.closest("label")).toHaveTextContent("Can apply again on Oct 1, 2027 · early reapply not allowed by the client rule");
    expect(within(dialog).getByRole("radio", { name: /Kabayan Mart/ })).toBeEnabled();
    const zz = within(dialog).getByRole("radio", { name: /ZZ Store/ });
    expect(zz).toBeDisabled();
    expect(zz.closest("label")).toHaveTextContent("Can apply now");
    expect(zz.closest("label")).toHaveTextContent("An early reapply is already waiting: Asked by the client");
  });

  it("needs a client and a reason of 5–500 characters; Confirm posts once and closes", async () => {
    const { user, onClose } = renderDialog();
    const dialog = await screen.findByRole("dialog", { name: "Allow early reapply for Ana Cruz?" });
    const confirm = within(dialog).getByRole("button", { name: "Allow early reapply" });
    expect(confirm).toBeDisabled();
    await user.click(await within(dialog).findByRole("radio", { name: /Kabayan Mart/ }));
    await user.type(within(dialog).getByLabelText("Reason"), "ok");
    expect(within(dialog).getByText("Write 5 to 500 characters.")).toBeInTheDocument();
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Reason"), " – the client asked to see her again");
    await user.dblClick(confirm);
    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    expect(api.post).toHaveBeenCalledWith("/admin/applicants/a1/reapply-exceptions", {
      companyId: "c-kabayan",
      reason: "ok – the client asked to see her again",
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("Early reapply allowed for Ana Cruz at Kabayan Mart");
  });

  it("shows the API's refusal in the dialog (e.g. one already waiting)", async () => {
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "An early reapply for this client is already waiting to be used."));
    const { user } = renderDialog();
    const dialog = await screen.findByRole("dialog", { name: "Allow early reapply for Ana Cruz?" });
    await user.click(await within(dialog).findByRole("radio", { name: /Kabayan Mart/ }));
    await user.type(within(dialog).getByLabelText("Reason"), "The client asked again");
    await user.click(within(dialog).getByRole("button", { name: "Allow early reapply" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("An early reapply for this client is already waiting to be used.");
  });

  it("an applicant with no earlier application at any client says so", async () => {
    api.get.mockResolvedValue({ companies: [] });
    renderDialog();
    expect(await screen.findByText("This applicant has no earlier application at any client.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Allow early reapply" })).toBeDisabled();
  });
});
