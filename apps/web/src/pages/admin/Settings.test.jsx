// Decision 51 (p8): System Settings with ONLY the "Job roles and skills" tab: job roles (add, rename, deactivate), vacancy
// templates (list, add / edit dialog with weights = 100 and bank skills, deactivate), and the Skills Bank link. Every
// change asks first (decision 49). No placeholder tabs (52 / 53 / 55 add theirs later).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn(), get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { default: Settings } = await import("./Settings");

const ROLES = [
  { jobRoleId: "r1", name: "Cashier", isActive: true, templateCount: 1, vacancyCount: 4 },
  { jobRoleId: "r2", name: "Bagger", isActive: false, templateCount: 0, vacancyCount: 1 },
];
const RUBRIC = [
  { sectionCode: "A", sectionName: "Communication and Interpersonal Skills", items: [] },
  { sectionCode: "B", sectionName: "Personal Effectiveness Skills and Traits", items: [] },
  { sectionCode: "C", sectionName: "Job Specific Skills and Experience", items: [] },
];
const WEIGHTS = [
  { sectionCode: "A", weight: 30 },
  { sectionCode: "B", weight: 30 },
  { sectionCode: "C", weight: 40 },
];
const TEMPLATE = {
  templateId: "t1", name: "Cashier · standard", jobRoleId: "r1", jobRoleName: "Cashier", jobRoleActive: true,
  jobDescription: "Handles payments.", keyResponsibilities: "Process payments", experienceRequirement: null,
  minEducationLevel: "senior_high", sectionWeights: WEIGHTS, skillCount: 1, usageCount: 6, isActive: true,
};
const BANK = [
  { skillId: "s1", name: "Cash handling", categoryId: "c1", categoryName: "Retail" },
  { skillId: "s2", name: "Bagging", categoryId: "c1", categoryName: "Retail" },
];

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/job-roles?status=all") return ROLES;
    if (path === "/admin/job-roles?status=active") return ROLES.filter((r) => r.isActive);
    if (path.startsWith("/admin/vacancy-templates?")) return [TEMPLATE];
    if (path === "/admin/vacancy-templates/t1") return { ...TEMPLATE, skills: [{ skillId: "s1", name: "Cash handling", isActive: true }] };
    if (path === "/admin/competencies") return RUBRIC;
    if (path === "/admin/skill-categories") return [{ categoryId: "c1", name: "Retail", skillCount: 2 }];
    throw new Error(`unexpected GET ${path}`);
  });
  api.list.mockResolvedValue({ data: BANK, meta: { truncated: false } });
  api.post.mockImplementation(async (_path, body) => ({ ...body, jobRoleId: "r3", templateId: "t2" }));
  api.patch.mockImplementation(async (_path, body) => body);
});

function renderSettings() {
  const user = userEvent.setup({ delay: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/admin/settings", element: <Settings /> }], {
    initialEntries: ["/admin/settings?tab=job-roles"],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { user };
}

const rolesCard = () => screen.getByRole("region", { name: "Job roles" });
const templatesCard = () => screen.getByRole("region", { name: "Vacancy templates" });

describe("System Settings (decision 51, p8)", () => {
  it("has only the Job roles and skills tab (no placeholder tabs) and links to the Skills Bank", async () => {
    renderSettings();
    expect(screen.getByRole("heading", { name: "System Settings", level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Job roles and skills"]);
    for (const later of [/Google Calendar/, /Interview defaults/, /Reapply rules/, /Email templates/, /coming soon/i]) {
      expect(screen.queryByText(later)).not.toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: "Manage skills in the Skills Bank" })).toHaveAttribute("href", "/admin/skills");
  });

  it("lists the job roles with their template and vacancy counts and status", async () => {
    renderSettings();
    const row = (await within(rolesCard()).findByText("Cashier")).closest("tr");
    expect(within(row).getAllByRole("cell").map((c) => c.textContent).slice(0, 4)).toEqual(["Cashier", "1", "4", "Active"]);
    expect(within(within(rolesCard()).getByText("Bagger").closest("tr")).getByText("Inactive")).toBeInTheDocument();
  });

  it("adds a job role after asking; a duplicate name shows the API's message in the dialog", async () => {
    const { user } = renderSettings();
    await within(rolesCard()).findByText("Cashier");
    api.post.mockRejectedValueOnce(new ApiError(409, "CONFLICT", "A job role with this name already exists."));
    await user.type(screen.getByLabelText("New job role"), "  cashier ");
    await user.click(within(rolesCard()).getByRole("button", { name: "Add job role" }));
    let dialog = await screen.findByRole("dialog", { name: "Add the job role cashier?" });
    await user.click(within(dialog).getByRole("button", { name: "Add job role" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("A job role with this name already exists.");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await user.clear(screen.getByLabelText("New job role"));
    await user.type(screen.getByLabelText("New job role"), "Store   Crew");
    await user.click(within(rolesCard()).getByRole("button", { name: "Add job role" }));
    dialog = await screen.findByRole("dialog", { name: "Add the job role Store Crew?" });
    await user.click(within(dialog).getByRole("button", { name: "Add job role" }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith("/admin/job-roles", { name: "Store Crew" }));
    await waitFor(() => expect(screen.getByLabelText("New job role")).toHaveValue(""));
  });

  it("renames and deactivates a job role, each after asking", async () => {
    const { user } = renderSettings();
    await within(rolesCard()).findByText("Cashier");
    await user.click(screen.getByRole("button", { name: "Rename Cashier" }));
    let dialog = await screen.findByRole("dialog", { name: "Rename Cashier" });
    const input = within(dialog).getByLabelText("Job role name");
    expect(input).toHaveValue("Cashier");
    await user.clear(input);
    expect(within(dialog).getByRole("button", { name: "Save name" })).toBeDisabled();
    await user.type(input, "Cashier (Grocery)");
    await user.click(within(dialog).getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/job-roles/r1", { name: "Cashier (Grocery)" }));

    await user.click(screen.getByRole("button", { name: "Deactivate Cashier" }));
    dialog = await screen.findByRole("dialog", { name: "Deactivate Cashier?" });
    expect(dialog).toHaveTextContent("Vacancies and templates that use it keep it.");
    await user.click(within(dialog).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/job-roles/r1/status", { isActive: false }));
    await user.click(screen.getByRole("button", { name: "Activate Bagger" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Activate Bagger?" })).getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/job-roles/r2/status", { isActive: true }));
  });

  it("lists the templates: name, role, skills, used, status", async () => {
    renderSettings();
    const row = (await within(templatesCard()).findByText("Cashier · standard")).closest("tr");
    expect(within(row).getAllByRole("cell").map((c) => c.textContent).slice(1, 5)).toEqual(["Cashier", "1", "6 times", "Active"]);
  });

  it("adds a template: weights must total 100 before the confirm; the body has bank skills and never a company or slots", async () => {
    const { user } = renderSettings();
    await within(templatesCard()).findByText("Cashier · standard");
    await user.click(within(templatesCard()).getByRole("button", { name: "Add template" }));
    const dialog = await screen.findByRole("dialog", { name: "Add template" });
    await user.selectOptions(within(dialog).getByLabelText("Job role"), "r1");
    expect(within(within(dialog).getByLabelText("Job role")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Select a job role",
      "Cashier", // the inactive Bagger is not offered
    ]);
    await user.type(within(dialog).getByLabelText("Template name"), "Cashier · night");
    await user.type(within(dialog).getByLabelText("Description (optional)"), "Night shift counter.");
    await user.type(within(dialog).getByLabelText("A. Communication and Interpersonal Skills"), "50");
    await user.type(within(dialog).getByLabelText("C. Job Specific Skills and Experience"), "40");
    await user.click(await within(dialog).findByRole("button", { name: "Bagging" }));
    await user.click(within(dialog).getByRole("button", { name: "Cash handling" }));

    await user.click(within(dialog).getByRole("button", { name: "Add template" }));
    expect(await within(dialog).findByText("Weights must total 100%; now 90%")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /Add the template/ })).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("B. Personal Effectiveness Skills and Traits"), "10");
    expect(within(dialog).getByRole("status", { name: "Total 100%" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add template" }));
    const confirm = await screen.findByRole("dialog", { name: "Add the template Cashier · night?" });
    await user.click(within(confirm).getByRole("button", { name: "Add template" }));

    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    const [path, body] = api.post.mock.calls[0];
    expect(path).toBe("/admin/vacancy-templates");
    expect(body).toEqual({
      jobRoleId: "r1",
      name: "Cashier · night",
      jobDescription: "Night shift counter.",
      keyResponsibilities: null,
      experienceRequirement: null,
      minEducationLevel: null,
      sectionWeights: [
        { sectionCode: "A", weight: 50 },
        { sectionCode: "B", weight: 10 },
        { sectionCode: "C", weight: 40 },
      ],
      skillIds: ["s2", "s1"],
    });
  });

  it("edits a template from its stored values (PATCH), and deactivates one after asking", async () => {
    const { user } = renderSettings();
    await within(templatesCard()).findByText("Cashier · standard");
    await user.click(screen.getByRole("button", { name: "Edit Cashier · standard" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit template" });
    expect(await within(dialog).findByLabelText("Template name")).toHaveValue("Cashier · standard");
    expect(within(dialog).getByLabelText("Minimum education (optional)")).toHaveValue("senior_high");
    expect(within(dialog).getByLabelText("C. Job Specific Skills and Experience")).toHaveValue(40);
    expect(within(within(dialog).getByRole("list", { name: "Chosen skills" })).getByText("Cash handling")).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Template name"));
    await user.type(within(dialog).getByLabelText("Template name"), "Cashier · day");
    await user.click(within(dialog).getByRole("button", { name: "Save template" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Save the changes to Cashier · day?" })).getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/vacancy-templates/t1", expect.objectContaining({ name: "Cashier · day", skillIds: ["s1"] })));

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit template" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Deactivate Cashier · standard" }));
    const confirm = await screen.findByRole("dialog", { name: "Deactivate Cashier · standard?" });
    expect(confirm).toHaveTextContent("It is no longer offered on New vacancy.");
    await user.click(within(confirm).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/vacancy-templates/t1/status", { isActive: false }));
  });
});
