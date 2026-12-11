// Decision 60: the vacancy form page has no width cap of its own (was max-w-5xl); it uses the full width beside the
// sidebar, and VacancyForm's own 2–3 column grids lay the fields out (UI_REDESIGN §6).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VACANCY_STATUS } from "@vera/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
const loaded = (data) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const DRAFT = { vacancyId: "v1", status: VACANCY_STATUS.DRAFT, jobTitle: "Cashier", companyName: "Kabayan Mart", editable: { postingText: true } };

vi.mock("@/features/vacancies/api", () => ({
  useVacancy: (id) => loaded(id ? DRAFT : undefined),
  useVacancyDefaults: () => loaded({ matchingThreshold: 40, capMultiplier: 8 }),
  useCompetencies: () => loaded([]),
  useCreateVacancy: () => ({ mutateAsync: mocks.create }),
  useUpdateVacancy: () => ({ mutateAsync: mocks.update }),
  vacanciesKey: ["vacancies"],
}));
vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { post: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/features/companies/api", () => ({ useCompanies: () => loaded({ data: [] }) }));
vi.mock("@/features/templates/api", () => ({ useJobRoles: () => loaded([{ jobRoleId: "r1", name: "Cashier" }]) }));
// decision 51: a new vacancy starts on New vacancy (step 1); "Start blank" opens the form (step 2)
vi.mock("@/features/vacancies/NewVacancyStart", () => ({
  NewVacancyStart: ({ onStart }) => (
    <button type="button" onClick={() => onStart({ start: null, createdFromTemplateId: null })}>
      Start blank
    </button>
  ),
}));
vi.mock("@/features/vacancies/VacancyForm", () => ({
  // decision 68: a stand-in for the confirmed Save and send for approval (the real form is tested in VacancyForm.test)
  VacancyForm: ({ mode, jobRoles, onSubmit }) => (
    <form aria-label="Vacancy form" data-mode={mode} data-roles={jobRoles.length}>
      <button type="button" onClick={() => onSubmit({ jobTitle: "Cashier" }, { publish: false, sendForApproval: true })}>
        Send stand-in
      </button>
    </form>
  ),
}));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: VacancyEdit } = await import("./VacancyEdit");

function renderAt(path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/vacancies/new", element: <VacancyEdit /> },
      { path: "/admin/vacancies/:id/edit", element: <VacancyEdit /> },
      { path: "/admin/vacancies/:id", element: <p>Vacancy detail</p> },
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

// The page wrapper = the element that holds both the page heading and the form.
function pageWrapper(headingName) {
  const heading = screen.getByRole("heading", { name: headingName, level: 1 });
  const form = screen.getByRole("form", { name: "Vacancy form" });
  const wrapper = form.parentElement;
  expect(wrapper).toContainElement(heading);
  return wrapper;
}

describe("decision 60: vacancy form page width", () => {
  it("Create job vacancy: the page wrapper has no max-width cap", async () => {
    renderAt("/admin/vacancies/new");
    expect(screen.queryByRole("form", { name: "Vacancy form" })).not.toBeInTheDocument(); // decision 51: step 1 first
    await userEvent.click(screen.getByRole("button", { name: "Start blank" }));
    expect(screen.getByRole("form", { name: "Vacancy form" })).toHaveAttribute("data-mode", "new");
    expect(screen.getByRole("form", { name: "Vacancy form" })).toHaveAttribute("data-roles", "1");
    const wrapper = pageWrapper("Create job vacancy");
    expect(wrapper).not.toHaveClass("max-w-5xl");
    expect(wrapper).not.toHaveClass("mx-auto");
    expect(wrapper.className).not.toMatch(/max-w-/);
  });

  it("Edit a draft: the page wrapper has no max-width cap either", () => {
    renderAt("/admin/vacancies/v1/edit");
    expect(screen.getByRole("form", { name: "Vacancy form" })).toHaveAttribute("data-mode", "draft");
    expect(screen.getByText("Kabayan Mart")).toBeInTheDocument();
    const wrapper = pageWrapper("Edit Cashier");
    expect(wrapper).not.toHaveClass("max-w-5xl");
    expect(wrapper.className).not.toMatch(/max-w-/);
  });
});

// Decision 68: Save and send for approval on an existing draft = PATCH the draft, then POST send-for-approval (two
// separate requests, as publish). A failed send keeps the saved draft and opens it with the reason.
describe("decision 68: Save and send for approval on a draft", () => {
  const SAVED = { vacancyId: "v1", companyId: "co-2", jobTitle: "Cashier", companyName: "Sari Foods" };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.update.mockResolvedValue(SAVED);
  });

  it("saves the draft first, then sends it; says so and opens the vacancy", async () => {
    const order = [];
    mocks.update.mockImplementation(async () => (order.push("patch"), SAVED));
    api.post.mockImplementation(async (path) => (order.push(path), SAVED));
    const router = renderAt("/admin/vacancies/v1/edit");
    await userEvent.click(screen.getByRole("button", { name: "Send stand-in" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/v1"));
    expect(order).toEqual(["patch", "/admin/vacancies/v1/send-for-approval"]);
    expect(mocks.update).toHaveBeenCalledWith({ jobTitle: "Cashier" });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledWith("/admin/vacancies/v1/send-for-approval", {});
    expect(toast.success).toHaveBeenCalledWith("Cashier was sent to Sari Foods for approval.");
    expect(router.state.location.state).toBeNull();
  });

  it("the send fails: the draft stays saved and the vacancy opens with the reason (no client account → the company for the link)", async () => {
    const message = "Sari Foods has no active client account yet. Add one in User Management.";
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", message));
    const router = renderAt("/admin/vacancies/v1/edit");
    await userEvent.click(screen.getByRole("button", { name: "Send stand-in" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/v1"));
    expect(mocks.update).toHaveBeenCalledOnce();
    expect(router.state.location.state).toEqual({ sendError: { vacancyId: "v1", message, addFor: "co-2" } });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("another 409 (already waiting): the reason without the company", async () => {
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "Already waiting for the client."));
    const router = renderAt("/admin/vacancies/v1/edit");
    await userEvent.click(screen.getByRole("button", { name: "Send stand-in" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/v1"));
    expect(router.state.location.state).toEqual({ sendError: { vacancyId: "v1", message: "Already waiting for the client.", addFor: null } });
  });
});
