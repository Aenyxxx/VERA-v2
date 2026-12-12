// Decision 60: the vacancy form page has no width cap of its own (was max-w-5xl); it uses the full width beside the
// sidebar, and VacancyForm's own 2–3 column grids lay the fields out (UI_REDESIGN §6).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VACANCY_STATUS } from "@vera/shared";
import { render, screen, waitFor, within } from "@testing-library/react";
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
  // item 72: it shows what was restored and hands the page a draft getter ("Type stand-in")
  VacancyForm: ({ mode, jobRoles, onSubmit, restored, onDraftChange, createdFromTemplateId }) => (
    <form
      aria-label="Vacancy form"
      data-mode={mode}
      data-roles={jobRoles.length}
      data-restored={restored ? JSON.stringify(restored) : ""}
      data-template={createdFromTemplateId ?? ""}
    >
      <button type="button" onClick={() => onSubmit({ jobTitle: "Cashier" }, { publish: false, sendForApproval: true })}>
        Send stand-in
      </button>
      <button type="button" onClick={() => onSubmit({ jobTitle: "Cashier" }, { publish: false, sendForApproval: false }).catch(() => {})}>
        Save stand-in
      </button>
      {onDraftChange && (
        <button type="button" onClick={() => onDraftChange(() => ({ values: { jobTitle: "Typed" }, skills: [], createdFromTemplateId: null }))}>
          Type stand-in
        </button>
      )}
    </form>
  ),
}));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: VacancyEdit } = await import("./VacancyEdit");
const { AuthContext } = await import("@/hooks/authContext");
const { DRAFT_FORMS, draftKey, readDraft, writeDraft } = await import("@/lib/formDrafts");

// Item 72: `userId` signs a user in (drafts need one); without it the page runs as before.
function renderAt(path, { userId } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/vacancies/new", element: <VacancyEdit /> },
      { path: "/admin/vacancies/:id/edit", element: <VacancyEdit /> },
      { path: "/admin/vacancies/:id", element: <p>Vacancy detail</p> },
    ],
    { initialEntries: [path] },
  );
  const page = (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  render(userId ? <AuthContext.Provider value={{ session: { user: { id: userId } }, loading: false }}>{page}</AuthContext.Provider> : page);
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

// Item 72: the vacancy form's draft (new + draft edit) in sessionStorage, per user and record; Restore / Discard.
describe("item 72: vacancy form draft", () => {
  const KEY_NEW = draftKey("u1", DRAFT_FORMS.vacancy, "new");
  const KEY_V1 = draftKey("u1", DRAFT_FORMS.vacancy, "v1");
  const STORED = { values: { jobTitle: "Cashier (draft)" }, skills: [{ skillId: "s1", name: "Cash handling" }], createdFromTemplateId: "t1" };
  const banner = () => screen.queryByRole("region", { name: "Restore draft?" });
  const form = () => screen.getByRole("form", { name: "Vacancy form" });

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.clearAllMocks();
    mocks.update.mockResolvedValue({ vacancyId: "v1", companyId: "co-1", jobTitle: "Cashier", companyName: "Kabayan Mart" });
    mocks.create.mockResolvedValue({ vacancyId: "v2", companyId: "co-1", jobTitle: "Cashier", companyName: "Kabayan Mart" });
  });

  it("new: the banner shows on New vacancy; Restore opens the form with the draft and its template; nothing is sent", async () => {
    writeDraft(KEY_NEW, STORED);
    renderAt("/admin/vacancies/new", { userId: "u1" });
    expect(banner()).toHaveTextContent("You have changes on this form that were not saved.");
    await userEvent.click(within(banner()).getByRole("button", { name: "Restore" }));

    expect(JSON.parse(form().dataset.restored)).toEqual(STORED);
    expect(form()).toHaveAttribute("data-template", "t1");
    expect(banner()).not.toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(readDraft(KEY_NEW)).toEqual(STORED); // kept until it is saved or replaced
  });

  it("new: Discard removes the draft and stays on New vacancy", async () => {
    writeDraft(KEY_NEW, STORED);
    renderAt("/admin/vacancies/new", { userId: "u1" });
    await userEvent.click(within(banner()).getByRole("button", { name: "Discard" }));
    expect(sessionStorage.getItem(KEY_NEW)).toBeNull();
    expect(banner()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start blank" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Start blank" }));
    expect(form()).toHaveAttribute("data-restored", "");
  });

  it("draft edit: the banner shows above the form; Restore fills it", async () => {
    writeDraft(KEY_V1, STORED);
    renderAt("/admin/vacancies/v1/edit", { userId: "u1" });
    expect(form()).toHaveAttribute("data-restored", "");
    await userEvent.click(within(banner()).getByRole("button", { name: "Restore" }));
    expect(JSON.parse(form().dataset.restored)).toEqual(STORED);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("writes the form's draft after the delay, under this user's key for this record", async () => {
    renderAt("/admin/vacancies/v1/edit", { userId: "u1" });
    await userEvent.click(screen.getByRole("button", { name: "Type stand-in" }));
    await waitFor(() =>
      expect(JSON.parse(sessionStorage.getItem(KEY_V1))).toEqual({ v: 1, data: { values: { jobTitle: "Typed" }, skills: [], createdFromTemplateId: null } }),
    );
    expect(sessionStorage.getItem(KEY_NEW)).toBeNull();
  });

  it("while the banner waits for an answer, nothing overwrites the stored draft", async () => {
    writeDraft(KEY_V1, STORED);
    renderAt("/admin/vacancies/v1/edit", { userId: "u1" });
    await userEvent.click(screen.getByRole("button", { name: "Type stand-in" }));
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(readDraft(KEY_V1)).toEqual(STORED);
  });

  it("a successful save removes the draft", async () => {
    writeDraft(KEY_V1, STORED);
    const router = renderAt("/admin/vacancies/v1/edit", { userId: "u1" });
    await userEvent.click(within(banner()).getByRole("button", { name: "Restore" }));
    await userEvent.click(screen.getByRole("button", { name: "Save stand-in" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/v1"));
    expect(sessionStorage.getItem(KEY_V1)).toBeNull();
  });

  it("a failed save keeps the draft", async () => {
    mocks.update.mockRejectedValue(new ApiError(409, "CONFLICT", "Someone else changed this vacancy."));
    writeDraft(KEY_V1, STORED);
    renderAt("/admin/vacancies/v1/edit", { userId: "u1" });
    await userEvent.click(within(banner()).getByRole("button", { name: "Restore" }));
    await userEvent.click(screen.getByRole("button", { name: "Save stand-in" }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledOnce());
    expect(readDraft(KEY_V1)).toEqual(STORED);
  });

  it("saved but the send for approval failed: the draft is on the server, so the local one is removed", async () => {
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "Already waiting for the client."));
    writeDraft(KEY_V1, STORED);
    const router = renderAt("/admin/vacancies/v1/edit", { userId: "u1" });
    await userEvent.click(within(banner()).getByRole("button", { name: "Restore" }));
    await userEvent.click(screen.getByRole("button", { name: "Send stand-in" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/v1"));
    expect(sessionStorage.getItem(KEY_V1)).toBeNull();
  });

  it.each([
    ["bad JSON", "{oops"],
    ["another format version", JSON.stringify({ v: 2, data: STORED })],
  ])("%s: no banner, the value is deleted", (_label, raw) => {
    sessionStorage.setItem(KEY_V1, raw);
    renderAt("/admin/vacancies/v1/edit", { userId: "u1" });
    expect(banner()).not.toBeInTheDocument();
    expect(sessionStorage.getItem(KEY_V1)).toBeNull();
  });

  it("another user's draft is never read or touched", async () => {
    const other = draftKey("u2", DRAFT_FORMS.vacancy, "v1");
    writeDraft(other, STORED);
    renderAt("/admin/vacancies/v1/edit", { userId: "u1" });
    expect(banner()).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Type stand-in" }));
    await waitFor(() => expect(readDraft(KEY_V1)).toEqual({ values: { jobTitle: "Typed" }, skills: [], createdFromTemplateId: null }));
    expect(readDraft(other)).toEqual(STORED);
  });
});
