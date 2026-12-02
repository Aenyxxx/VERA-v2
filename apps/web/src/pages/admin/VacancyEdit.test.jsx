// Decision 60: the vacancy form page has no width cap of its own (was max-w-5xl); it uses the full width beside the
// sidebar, and VacancyForm's own 2–3 column grids lay the fields out (UI_REDESIGN §6).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VACANCY_STATUS } from "@vera/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const loaded = (data) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const DRAFT = { vacancyId: "v1", status: VACANCY_STATUS.DRAFT, jobTitle: "Cashier", companyName: "Kabayan Mart", editable: { postingText: true } };

vi.mock("@/features/vacancies/api", () => ({
  useVacancy: (id) => loaded(id ? DRAFT : undefined),
  useVacancyDefaults: () => loaded({ matchingThreshold: 40, capMultiplier: 8 }),
  useCompetencies: () => loaded([]),
  useCreateVacancy: () => ({ mutateAsync: vi.fn() }),
  useUpdateVacancy: () => ({ mutateAsync: vi.fn() }),
  vacanciesKey: ["vacancies"],
}));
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
  VacancyForm: ({ mode, jobRoles }) => <form aria-label="Vacancy form" data-mode={mode} data-roles={jobRoles.length} />,
}));

const { default: VacancyEdit } = await import("./VacancyEdit");

function renderAt(path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/vacancies/new", element: <VacancyEdit /> },
      { path: "/admin/vacancies/:id/edit", element: <VacancyEdit /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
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
