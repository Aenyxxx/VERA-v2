// Decision 42 / A8: the applicant's talent-pool choice on My Profile. Changing it asks first (decision 49) and sends
// PATCH /api/applicant/consents/talent-pool; Cancel sends nothing.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { get: vi.fn(), patch: vi.fn() } }));
const auth = { session: { user: { id: "u1" } }, loading: false, signOut: vi.fn() };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { TalentPoolCard, TALENT_POOL_LABEL } = await import("./TalentPoolCard");

let optIn;
function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <TalentPoolCard />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  optIn = false;
  api.get.mockImplementation(async () => ({ userId: "u1", role: "applicant", hasProfile: true, talentPoolOptIn: optIn }));
  api.patch.mockImplementation(async (_path, body) => {
    optIn = body.optIn;
    return { talentPoolOptIn: body.optIn };
  });
});

describe("TalentPoolCard (decision 42, A8)", () => {
  it("shows the current choice from /api/me", async () => {
    optIn = true;
    renderCard();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: TALENT_POOL_LABEL })).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByText("The agency may invite you to new jobs that fit your profile.")).toBeInTheDocument();
  });

  it("opting in asks first; Cancel sends nothing; confirming sends { optIn: true } once and shows the new state", async () => {
    const user = userEvent.setup();
    renderCard();
    const box = await screen.findByRole("checkbox", { name: TALENT_POOL_LABEL });
    await waitFor(() => expect(box).toHaveAttribute("aria-checked", "false"));
    expect(screen.getByText(/You are not invited to new jobs from the talent pool/)).toBeInTheDocument();

    await user.click(box);
    let dialog = await screen.findByRole("dialog", { name: "Stay in the talent pool?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();
    expect(box).toHaveAttribute("aria-checked", "false");

    await user.click(box);
    dialog = await screen.findByRole("dialog", { name: "Stay in the talent pool?" });
    await user.click(within(dialog).getByRole("button", { name: "Stay in the talent pool" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledOnce());
    expect(api.patch).toHaveBeenCalledWith("/applicant/consents/talent-pool", { optIn: true });
    await waitFor(() => expect(screen.getByRole("checkbox", { name: TALENT_POOL_LABEL })).toHaveAttribute("aria-checked", "true"));
  });

  it("opting out says what it means and sends { optIn: false }", async () => {
    optIn = true;
    const user = userEvent.setup();
    renderCard();
    const box = await screen.findByRole("checkbox", { name: TALENT_POOL_LABEL });
    await waitFor(() => expect(box).toHaveAttribute("aria-checked", "true"));
    await user.click(box);
    const dialog = await screen.findByRole("dialog", { name: "Leave the talent pool?" });
    expect(dialog).toHaveTextContent("The agency will not invite you to new jobs from the talent pool. Your applications are not affected");
    await user.click(within(dialog).getByRole("button", { name: "Leave the talent pool" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/applicant/consents/talent-pool", { optIn: false }));
  });
});
