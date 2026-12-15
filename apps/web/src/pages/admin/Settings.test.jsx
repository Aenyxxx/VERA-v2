// Decision 51 (p8): System Settings: job roles (add, rename, deactivate), vacancy templates (list, add / edit dialog
// with weights = 100 and bank skills, deactivate), and the Skills Bank link. Every change asks first (decision 49).
// Decision 52 adds Reapply rules; decision 53 adds Google Calendar and Interview defaults. No placeholder tabs.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn(), get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
let meRole = "admin";
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ data: { userId: "u1", role: meRole }, isLoading: false }) }));
vi.mock("@/features/calendar/messages", async (importOriginal) => ({ ...(await importOriginal()), goToGoogle: vi.fn() }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { goToGoogle } = await import("@/features/calendar/messages");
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

function renderSettings(path = "/admin/settings?tab=job-roles") {
  const user = userEvent.setup({ delay: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/admin/settings", element: <Settings /> }], {
    initialEntries: [path],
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
  it("has only the tabs that work (51, 52, 53, 55 remainder) and links to the Skills Bank", async () => {
    renderSettings();
    expect(screen.getByRole("heading", { name: "System Settings", level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Job roles and skills",
      "Reapply rules",
      "Google Calendar",
      "Interview defaults",
      "Email templates",
      "Email log",
    ]);
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument();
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
    // item 77: the same picker in the template dialog: columns, and a chosen skill can't be picked twice
    const chosen = within(dialog).getByRole("list", { name: "Chosen skills" });
    expect(chosen).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3");
    expect(within(dialog).getByRole("button", { name: "Bagging" })).toHaveAttribute("aria-disabled", "true");
    await user.click(within(dialog).getByRole("button", { name: "Bagging" }));
    expect(within(chosen).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Bagging", "Cash handling"]);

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
      reapply: null, // decision 52: no rule ticked = vacancies use their client's rule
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

describe("System Settings → Reapply rules (decision 52, p9)", () => {
  const KABAYAN = "55555555-5555-4555-8555-555555555551";
  const CLAYGO = "55555555-5555-4555-8555-555555555552";
  const DEFAULT = { waitValue: 1, waitUnit: "year", appliesTo: "any_failed", countsFrom: "result_date", allowEarly: false };
  const OWN = { waitValue: 6, waitUnit: "month", appliesTo: "not_hired", countsFrom: "application_date", allowEarly: true };

  beforeEach(() => {
    api.get.mockImplementation(async (path) => {
      if (path === "/admin/reapply-rules") {
        return {
          default: DEFAULT,
          companies: [
            { companyId: CLAYGO, companyName: "ClayGo", rule: null },
            { companyId: KABAYAN, companyName: "Kabayan Mart", rule: OWN },
          ],
        };
      }
      return [];
    });
    api.put.mockImplementation(async (_path, body) => body);
    api.delete.mockResolvedValue({ source: "default", companyName: "Kabayan Mart", rule: DEFAULT });
  });

  it("the tab lists the default first, then each client with its own rule or 'Default rule'", async () => {
    const { user } = renderSettings();
    await user.click(screen.getByRole("tab", { name: "Reapply rules" }));
    const rows = (await screen.findAllByRole("row")).slice(1).map((r) => within(r).getAllByRole("cell").slice(0, 4).map((c) => c.textContent));
    expect(rows).toEqual([
      ["Default (all other clients)", "1 year after the result", "Any failed result (did not pass, not hired, training failed, dropped)", "Off"],
      ["ClayGoDefault rule", "1 year after the result", "Any failed result (did not pass, not hired, training failed, dropped)", "Off"],
      ["Kabayan Mart", "6 months after applying", "Not hired only", "Allowed"],
    ]);
  });

  it("Edit rule for the default: fields, a bad wait is refused before the confirm, Save asks first, PUT /default", async () => {
    const { user } = renderSettings("/admin/settings?tab=reapply");
    await user.click(await screen.findByRole("button", { name: "Edit rule: Default (all other clients)" }));
    const dialog = await screen.findByRole("dialog", { name: "Default reapply rule" });
    const wait = within(dialog).getByLabelText("Reapply after");
    await user.clear(wait);
    await user.type(wait, "0");
    await user.click(within(dialog).getByRole("button", { name: "Save rule" }));
    expect(await within(dialog).findByText("Use a whole number from 1 to 120")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /Save the reapply rule/ })).not.toBeInTheDocument();

    await user.clear(wait);
    await user.type(wait, "18");
    await user.selectOptions(within(dialog).getByLabelText("Wait unit"), "month");
    await user.selectOptions(within(dialog).getByLabelText("Applies to"), "not_hired_or_training_failed");
    await user.click(within(dialog).getByRole("checkbox", { name: /Allow one early reapply/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save rule" }));
    const confirm = await screen.findByRole("dialog", { name: "Save the reapply rule for the default rule?" });
    expect(confirm).toHaveTextContent("18 months after the result · Not hired or training failed · early reapply allowed");
    await user.click(within(confirm).getByRole("button", { name: "Save rule" }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/admin/reapply-rules/default", {
        waitValue: 18, waitUnit: "month", appliesTo: "not_hired_or_training_failed", countsFrom: "result_date", allowEarly: true,
      }),
    );
  });

  it("a client with its own rule: edit starts from it; Use the default rule asks first and DELETEs it", async () => {
    const { user } = renderSettings("/admin/settings?tab=reapply");
    await user.click(await screen.findByRole("button", { name: "Edit rule: Kabayan Mart" }));
    const dialog = await screen.findByRole("dialog", { name: "Reapply rule: Kabayan Mart" });
    expect(within(dialog).getByLabelText("Reapply after")).toHaveValue(6);
    expect(within(dialog).getByLabelText("Counts from")).toHaveValue("application_date");
    await user.click(within(dialog).getByRole("button", { name: "Use the default rule" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Use the default rule for Kabayan Mart?" })).getByRole("button", { name: "Use the default rule" }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/admin/reapply-rules/companies/${KABAYAN}`));
  });

  it("a client on the default rule has no 'Use the default rule'; saving gives it its own rule (PUT /companies/:id)", async () => {
    const { user } = renderSettings("/admin/settings?tab=reapply");
    await user.click(await screen.findByRole("button", { name: "Edit rule: ClayGo" }));
    const dialog = await screen.findByRole("dialog", { name: "Reapply rule: ClayGo" });
    expect(dialog).toHaveTextContent("This client uses the default rule. Saving gives it its own rule.");
    expect(within(dialog).queryByRole("button", { name: "Use the default rule" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save rule" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Save the reapply rule for ClayGo?" })).getByRole("button", { name: "Save rule" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(`/admin/reapply-rules/companies/${CLAYGO}`, DEFAULT));
  });
});

describe("System Settings → Google Calendar (decision 53, p8)", () => {
  const BASE = {
    configured: true,
    missingKeys: [],
    state: "not_connected",
    accountEmail: null,
    calendarId: null,
    connectedAt: null,
    connectedByName: null,
    expiresAround: null,
    lastOkAt: null,
    lastError: null,
    settings: { autoMeet: true, inviteWithNotice: true, addInterviewerGuest: false },
    defaultDurationMinutes: 30,
    defaultReminders: [1440, 30, 10],
    emailEnabled: true,
  };
  const CONNECTED = {
    ...BASE,
    state: "connected",
    accountEmail: "agency@gmail.com",
    calendarId: "primary",
    connectedAt: "2026-12-10T02:00:00.000Z",
    connectedByName: "VERA Admin",
    expiresAround: "2026-12-17T02:00:00.000Z",
  };
  let status;

  beforeEach(() => {
    meRole = "admin";
    status = BASE;
    api.get.mockImplementation(async (path) => {
      if (path === "/admin/integrations/google") return status;
      throw new Error(`unexpected GET ${path}`);
    });
    api.post.mockImplementation(async (path) => {
      if (path === "/admin/integrations/google/connect") return { url: "https://accounts.google.com/o/oauth2/v2/auth?state=s" };
      if (path === "/admin/integrations/google/test-invite") return { eventLink: "https://cal/ev", meetLink: null, sentTo: "maria@agency.test" };
      return {};
    });
    api.put.mockImplementation(async (_path, body) => body);
    api.delete.mockResolvedValue({ disconnected: true });
  });

  it("not connected, admin: Connect goes to Google's page (no token in the browser); no Disconnect or test invite", async () => {
    const { user } = renderSettings("/admin/settings?tab=calendar");
    const card = await screen.findByRole("region", { name: "Google Calendar" });
    expect(within(card).getByText("Not connected")).toBeInTheDocument();
    expect(within(card).getByText("Philippine Time (Asia/Manila)")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Disconnect" })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Send test invite" })).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Connect Google Calendar" }));
    await waitFor(() => expect(goToGoogle).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?state=s"));
    expect(api.post).toHaveBeenCalledWith("/admin/integrations/google/connect");
  });

  it("not set up on the server: names the missing env keys and Connect is disabled", async () => {
    status = { ...BASE, configured: false, missingKeys: ["GOOGLE_CLIENT_ID", "TOKEN_ENCRYPTION_KEY"] };
    renderSettings("/admin/settings?tab=calendar");
    const card = await screen.findByRole("region", { name: "Google Calendar" });
    expect(within(card).getByRole("alert")).toHaveTextContent("Missing in apps/api/.env: GOOGLE_CLIENT_ID, TOKEN_ENCRYPTION_KEY.");
    expect(within(card).getByRole("button", { name: "Connect Google Calendar" })).toBeDisabled();
  });

  it("connected, admin: account, who and when, the 7-day Testing-mode end; Change account, test invite, Disconnect asks first", async () => {
    status = CONNECTED;
    const { user } = renderSettings("/admin/settings?tab=calendar");
    const card = await screen.findByRole("region", { name: "Google Calendar" });
    expect(within(card).getByText("Connected")).toBeInTheDocument();
    expect(card).toHaveTextContent("agency@gmail.com · connected Dec 10, 2026 by VERA Admin");
    expect(card).toHaveTextContent("Testing mode: Google ends the connection 7 days after connecting");
    expect(within(card).getByText("Primary calendar (agency@gmail.com)")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Change account" })).toBeEnabled();

    await user.click(within(card).getByRole("button", { name: "Send test invite" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Test invite sent to maria@agency.test. Check that inbox and the calendar."));

    await user.click(within(card).getByRole("button", { name: "Disconnect" }));
    const dialog = await screen.findByRole("dialog", { name: "Disconnect Google Calendar?" });
    expect(api.delete).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/admin/integrations/google"));
  });

  it("HR: no Connect / Change account / Disconnect, the admin-only line; HR can still send a test invite", async () => {
    meRole = "hr";
    status = CONNECTED;
    renderSettings("/admin/settings?tab=calendar");
    const card = await screen.findByRole("region", { name: "Google Calendar" });
    for (const name of ["Connect Google Calendar", "Change account", "Reconnect", "Disconnect"]) {
      expect(within(card).queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(card).toHaveTextContent("Only the admin can connect, change or disconnect Google Calendar.");
    expect(within(card).getByRole("button", { name: "Send test invite" })).toBeEnabled();
  });

  it("reconnect needed: the warning, Reconnect for the admin, and the test invite is disabled", async () => {
    status = { ...CONNECTED, state: "reconnect_needed", lastError: "invalid_grant" };
    renderSettings("/admin/settings?tab=calendar");
    const card = await screen.findByRole("region", { name: "Google Calendar" });
    expect(within(card).getByText("Reconnect needed")).toBeInTheDocument();
    expect(card).toHaveTextContent("Google ended the connection. Reconnect to create Meet links again");
    expect(within(card).getByRole("button", { name: "Reconnect" })).toBeEnabled();
    expect(within(card).getByRole("button", { name: "Send test invite" })).toBeDisabled();
  });

  it("Google's redirect: connected → one toast", async () => {
    status = CONNECTED;
    renderSettings("/admin/settings?tab=calendar&calendar=connected");
    await screen.findByRole("region", { name: "Google Calendar" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Google Calendar connected."));
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("Google's redirect: state lost or expired → 'The connection timed out. Start the connection again.'", async () => {
    renderSettings("/admin/settings?tab=calendar&calendar=error&reason=state_expired");
    expect(await screen.findByText("The connection timed out. Start the connection again.")).toHaveAttribute("role", "alert");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("an unknown error reason gets the general message", async () => {
    renderSettings("/admin/settings?tab=calendar&calendar=error&reason=something_else");
    expect(await screen.findByText("Google did not finish the connection. Start the connection again.")).toHaveAttribute("role", "alert");
  });

  it("options: Save stays disabled until something changes, then asks first and PUTs all three", async () => {
    const { user } = renderSettings("/admin/settings?tab=calendar");
    const card = await screen.findByRole("region", { name: "Calendar options" });
    const save = within(card).getByRole("button", { name: "Save settings" });
    expect(save).toBeDisabled();
    await user.click(within(card).getByRole("checkbox", { name: /Add the interviewer as a guest/ }));
    await user.click(save);
    const dialog = await screen.findByRole("dialog", { name: "Save the calendar options?" });
    expect(api.put).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Save settings" }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/admin/integrations/google/settings", { autoMeet: true, inviteWithNotice: true, addInterviewerGuest: true }),
    );
  });

  it("invite preview: the shared event and invite text, the reminders, and no client company", async () => {
    renderSettings("/admin/settings?tab=calendar");
    const card = await screen.findByRole("region", { name: "Invite preview" });
    expect(card).toHaveTextContent("Interview: Ana Cruz · Cashier");
    expect(card).toHaveTextContent("Online interview: Cashier");
    expect(card).toHaveTextContent("Your online interview with Confiable Manpower Solutions Inc. for Cashier.");
    expect(card).toHaveTextContent("1 day before, 30 minutes before, 10 minutes before");
    expect(card).toHaveTextContent("No client company is shown in the event or the invite.");
  });
});

describe("System Settings → Interview defaults (decision 53, p8)", () => {
  beforeEach(() => {
    api.get.mockImplementation(async (path) => {
      if (path === "/admin/integrations/google") {
        return {
          configured: true,
          missingKeys: [],
          state: "not_connected",
          settings: { autoMeet: true, inviteWithNotice: true, addInterviewerGuest: false },
          defaultDurationMinutes: 30,
          defaultReminders: [1440, 30, 10],
          emailEnabled: false,
        };
      }
      throw new Error(`unexpected GET ${path}`);
    });
    api.put.mockImplementation(async (_path, body) => body);
  });

  it("shows the stored duration and reminders; at most 5 reminders; Save asks first and PUTs them largest first", async () => {
    const { user } = renderSettings("/admin/settings?tab=interview-defaults");
    const card = await screen.findByRole("region", { name: "Interview defaults" });
    expect(within(card).getByLabelText("Default duration")).toHaveValue("30");
    const chip = (name) => within(card).getByRole("button", { name });
    expect(chip("1 day before")).toHaveAttribute("aria-pressed", "true");
    expect(chip("1 hour before")).toHaveAttribute("aria-pressed", "false");
    expect(within(card).getByRole("button", { name: "Save defaults" })).toBeDisabled();

    await user.selectOptions(within(card).getByLabelText("Default duration"), "45");
    await user.click(chip("1 hour before"));
    await user.click(chip("2 days before"));
    expect(card).toHaveTextContent("5 of at most 5 reminders.");
    expect(chip("2 hours before")).toBeDisabled();
    await user.click(chip("10 minutes before"));

    await user.click(within(card).getByRole("button", { name: "Save defaults" }));
    const dialog = await screen.findByRole("dialog", { name: "Save the interview defaults?" });
    expect(dialog).toHaveTextContent("45 minutes; reminders: 2 days before, 1 day before, 1 hour before, 30 minutes before.");
    await user.click(within(dialog).getByRole("button", { name: "Save defaults" }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/admin/interview-defaults", { defaultDurationMinutes: 45, reminders: [2880, 1440, 60, 30] }),
    );
  });
});
