// Decision 51 (p14): New vacancy, step 1 (templates, past postings, preview, Start blank) and step 2 (the vacancy form,
// filled). Runs the real VacancyEdit page and VacancyForm against a mocked API. The company and slots are never filled.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn(), get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { default: VacancyEdit } = await import("@/pages/admin/VacancyEdit");

const RUBRIC = [
  { sectionCode: "A", sectionName: "Communication and Interpersonal Skills", items: [{ competencyId: "i1", competencyName: "Customer Relations" }] },
  { sectionCode: "B", sectionName: "Personal Effectiveness Skills and Traits", items: [{ competencyId: "i2", competencyName: "Problem Solving" }] },
  { sectionCode: "C", sectionName: "Job Specific Skills and Experience", items: [{ competencyId: "i3", competencyName: "Technical Skills" }] },
];
const ROLES = [
  { jobRoleId: "r1", name: "Cashier", isActive: true },
  { jobRoleId: "r2", name: "Store Crew", isActive: true },
];
const WEIGHTS = [
  { sectionCode: "A", weight: 30 },
  { sectionCode: "B", weight: 30 },
  { sectionCode: "C", weight: 40 },
];
const TEMPLATES = [
  {
    templateId: "t1", name: "Cashier · standard", jobRoleId: "r1", jobRoleName: "Cashier", jobRoleActive: true,
    jobDescription: "Handles payments at the counter.", skillCount: 2, usageCount: 6, isActive: true, sectionWeights: WEIGHTS,
  },
  // its role was deactivated: not offered
  {
    templateId: "t2", name: "Bagger · standard", jobRoleId: "r9", jobRoleName: "Bagger", jobRoleActive: false,
    jobDescription: null, skillCount: 1, usageCount: 0, isActive: true, sectionWeights: WEIGHTS,
  },
];
const TEMPLATE_DETAIL = {
  ...TEMPLATES[0],
  keyResponsibilities: "Process payments\nIssue receipts",
  experienceRequirement: "Retail cashier experience",
  minEducationLevel: "senior_high",
  skills: [
    { skillId: "s1", name: "Cash handling", isActive: true },
    { skillId: "s9", name: "Old skill", isActive: false }, // inactive: not filled
  ],
};
const POSTINGS = [
  {
    vacancyId: "v1", jobTitle: "Cashier", companyName: "Kabayan Mart", deploymentLocation: "Baliuag, Bulacan", slotsNeeded: 3,
    status: "closed", postedAt: "2026-10-08T01:00:00.000Z", closedAt: "2026-10-30T02:00:00.000Z",
  },
];
// GET /admin/vacancies/v1/copy: never a company, slots or status
const COPY = {
  jobRoleId: "r2", jobTitle: "Store Crew (Bocaue)", jobDescription: "Keeps the store stocked.", keyResponsibilities: "Stock shelves",
  experienceRequirement: null, minEducationLevel: null, sectionWeights: [], skills: [{ skillId: "s2", name: "Shelf stocking", isActive: true }],
};
const BANK = [
  { skillId: "s1", name: "Cash handling", categoryId: "c1", categoryName: "Retail" },
  { skillId: "s2", name: "Shelf stocking", categoryId: "c1", categoryName: "Retail" },
];

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (path) => {
    const url = new URL(path, "http://x");
    const search = url.searchParams.get("search")?.toLowerCase() ?? "";
    if (path === "/admin/vacancies/defaults") return { matchingThreshold: 40, capMultiplier: 8 };
    if (path === "/admin/competencies") return RUBRIC;
    if (path === "/admin/job-roles?status=active") return ROLES;
    if (path === "/admin/skill-categories") return [{ categoryId: "c1", name: "Retail", skillCount: 2 }];
    if (url.pathname === "/admin/vacancy-templates") return TEMPLATES.filter((t) => t.name.toLowerCase().includes(search));
    if (path === "/admin/vacancy-templates/t1") return TEMPLATE_DETAIL;
    if (url.pathname === "/admin/vacancies/past-postings") return POSTINGS.filter((p) => p.jobTitle.toLowerCase().includes(search));
    if (path === "/admin/vacancies/v1/copy") return COPY;
    throw new Error(`unexpected GET ${path}`);
  });
  api.list.mockImplementation(async (path) => {
    if (path.startsWith("/admin/companies")) return { data: [{ companyId: "co-1", companyName: "Kabayan Mart" }], meta: {} };
    if (path.startsWith("/admin/skills/options")) return { data: BANK, meta: { truncated: false } };
    throw new Error(`unexpected list ${path}`);
  });
  api.post.mockImplementation(async (path, body) => ({ vacancyId: "new-1", ...body }));
});

function renderNew() {
  const user = userEvent.setup({ delay: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/vacancies/new", element: <VacancyEdit /> },
      { path: "/admin/vacancies/:id", element: <p>Vacancy detail</p> },
    ],
    { initialEntries: ["/admin/vacancies/new"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { user, router };
}

async function set(user, label, value) {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  await user.click(input);
  await user.paste(value);
}

describe("decision 51: New vacancy (p14)", () => {
  it("lists the job role templates (one of an inactive role is hidden) and the past postings; Manage templates links to Settings", async () => {
    const { user } = renderNew();
    expect(await screen.findByRole("heading", { name: "New vacancy", level: 1 })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Job role templates" });
    const item = within(list).getByRole("button", { name: /Cashier · standard/ });
    expect(item).toHaveTextContent("Cashier · 2 skills");
    expect(item).toHaveTextContent("Used 6 times");
    expect(within(list).queryByText(/Bagger/)).not.toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/admin/vacancy-templates?search=&status=active");
    expect(screen.getByRole("link", { name: "Manage templates" })).toHaveAttribute("href", "/admin/settings?tab=job-roles");
    expect(screen.getByRole("button", { name: "Use this template" })).toBeDisabled();
    expect(screen.getByText(/Choose a template or a past posting to see what it fills/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Past postings" }));
    const postings = await screen.findByRole("list", { name: "Past postings" });
    const posting = within(postings).getByRole("button", { name: /Cashier · Kabayan Mart, Oct 2026/ });
    expect(posting).toHaveTextContent("Past posting · Baliuag, Bulacan · 3 slots");
    expect(posting).toHaveTextContent("Closed Oct 30");

    await user.type(screen.getByRole("searchbox", { name: "Search past postings" }), "crew");
    expect(await screen.findByText("No earlier vacancy matches \"crew\".")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/admin/vacancies/past-postings?search=crew");
  });

  it("preview: what the template fills, tagged Autofilled · editable; the company and slots are never filled", async () => {
    const { user } = renderNew();
    await user.click(await screen.findByRole("button", { name: /Cashier · standard/ }));
    expect(screen.getByRole("button", { name: /Cashier · standard/ })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("From template: Cashier · standard")).toBeInTheDocument();
    // role, title, description, responsibilities, skills, experience, education, weights
    expect(screen.getByText("8 fields filled")).toBeInTheDocument();
    expect(screen.getAllByText("Autofilled · editable")).toHaveLength(8);
    expect(screen.getByText("Not in the template. Choose a company.")).toBeInTheDocument();
    expect(screen.getByText("Enter for this vacancy.")).toBeInTheDocument();
    // item 77: the skills in tidy columns (2 at most: the preview is half the page)
    const skills = screen.getByRole("list", { name: "Required skills" });
    expect(within(skills).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cash handling"]);
    expect(skills).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2");
    expect(skills).not.toHaveClass("lg:grid-cols-3");
    expect(screen.queryByText(/Old skill/)).not.toBeInTheDocument(); // an inactive skill is not filled
    expect(screen.getByText("A 30% · B 30% · C 40%")).toBeInTheDocument();
  });

  it("item 77: a template with no active skill: Required skills is 'Not set', not counted, and no empty list", async () => {
    const getDefault = api.get.getMockImplementation();
    api.get.mockImplementation(async (path) =>
      path === "/admin/vacancy-templates/t1" ? { ...TEMPLATE_DETAIL, skills: [{ skillId: "s9", name: "Old skill", isActive: false }] } : getDefault(path),
    );
    const { user } = renderNew();
    await user.click(await screen.findByRole("button", { name: /Cashier · standard/ }));
    expect(await screen.findByText("From template: Cashier · standard")).toBeInTheDocument();
    expect(screen.getByText("7 fields filled")).toBeInTheDocument(); // the 8 above minus skills
    expect(screen.getAllByText("Autofilled · editable")).toHaveLength(7);
    expect(screen.getByText("Required skills").parentElement.nextElementSibling).toHaveTextContent("Not set. Fill it in on the form.");
    expect(screen.queryByRole("list", { name: "Required skills" })).not.toBeInTheDocument();
  });

  it("Use this template fills the form (company empty, slots at the default); the saved vacancy carries createdFromTemplateId", async () => {
    const { user, router } = renderNew();
    await user.click(await screen.findByRole("button", { name: /Cashier · standard/ }));
    await screen.findByText("From template: Cashier · standard");
    await user.click(screen.getByRole("button", { name: "Use this template" }));

    expect(await screen.findByRole("heading", { name: "Create job vacancy", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("Company")).toHaveValue("");
    expect(screen.getByLabelText("Slots needed")).toHaveValue(1);
    expect(screen.getByLabelText("Employment type")).toHaveValue(""); // decision 67: not in a template
    expect(screen.getByLabelText("Job role")).toHaveValue("r1");
    expect(screen.getByLabelText("Job title")).toHaveValue("Cashier");
    expect(screen.getByLabelText("Description")).toHaveValue("Handles payments at the counter.");
    expect(screen.getByLabelText("Key responsibilities")).toHaveValue("Process payments\nIssue receipts");
    expect(screen.getByLabelText("Experience requirement (optional)")).toHaveValue("Retail cashier experience");
    expect(screen.getByLabelText("Minimum education (optional)")).toHaveValue("senior_high");
    expect(screen.getByLabelText("A. Communication and Interpersonal Skills")).toHaveValue(30);
    expect(screen.getByLabelText("C. Job Specific Skills and Experience")).toHaveValue(40);
    expect(within(screen.getByRole("list", { name: "Chosen skills" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Cash handling",
    ]);

    await user.selectOptions(screen.getByLabelText("Company"), "co-1");
    await user.selectOptions(screen.getByLabelText("Employment type"), "Full-time"); // decision 67: never filled
    await set(user, "Passing score (%)", "75");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/vacancies", expect.anything()));
    const payload = api.post.mock.calls.find(([path]) => path === "/admin/vacancies")[1];
    expect(payload).toMatchObject({
      companyId: "co-1",
      jobRoleId: "r1",
      createdFromTemplateId: "t1",
      employmentType: "Full-time", // decision 67: a template carries no employment type; HR picks it
      skillIds: ["s1"],
      slotsNeeded: 1,
      minEducationLevel: "senior_high",
      sectionWeights: WEIGHTS,
    });
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/new-1"));
  });

  it("a past posting copies its fields but never the company or slots, and is not a template (no createdFromTemplateId)", async () => {
    const { user } = renderNew();
    await user.click(await screen.findByRole("tab", { name: "Past postings" }));
    await user.click(await screen.findByRole("button", { name: /Cashier · Kabayan Mart/ }));
    expect(await screen.findByText("From past posting: Cashier")).toBeInTheDocument();
    expect(screen.getByText("Not copied. Choose a company.")).toBeInTheDocument();
    expect(screen.getByText("5 fields filled")).toBeInTheDocument(); // role, title, description, responsibilities, skills
    expect(api.get).toHaveBeenCalledWith("/admin/vacancies/v1/copy");

    await user.click(screen.getByRole("button", { name: "Continue to vacancy form" }));
    expect(await screen.findByLabelText("Job title")).toHaveValue("Store Crew (Bocaue)");
    expect(screen.getByLabelText("Company")).toHaveValue(""); // never Kabayan Mart
    expect(screen.getByLabelText("Slots needed")).toHaveValue(1); // never the posting's 3
    expect(screen.getByLabelText("Job role")).toHaveValue("r2");

    await user.selectOptions(screen.getByLabelText("Company"), "co-1");
    await user.selectOptions(screen.getByLabelText("Employment type"), "Full-time"); // decision 67: never filled
    await set(user, "Passing score (%)", "75");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/vacancies", expect.anything()));
    const payload = api.post.mock.calls.find(([path]) => path === "/admin/vacancies")[1];
    expect(payload).not.toHaveProperty("createdFromTemplateId");
    expect(payload).toMatchObject({ jobRoleId: "r2", skillIds: ["s2"], sectionWeights: [] });
  });

  it("decision 47: a past posting also carries its deployment cities (preview row, the form, the payload)", async () => {
    const BALIWAG = { cityCode: "0301402000", cityName: "City of Baliwag", provinceCode: "0301400000", provinceName: "Bulacan" };
    api.get.mockImplementation(async (path) => {
      if (path === "/admin/vacancies/v1/copy") return { ...COPY, cities: [BALIWAG] };
      if (path === "/admin/vacancies/defaults") return { matchingThreshold: 40, capMultiplier: 8 };
      if (path === "/admin/competencies") return RUBRIC;
      if (path === "/admin/job-roles?status=active") return ROLES;
      if (path.startsWith("/admin/vacancies/past-postings")) return POSTINGS;
      if (path.startsWith("/admin/vacancy-templates")) return TEMPLATES;
      return [];
    });
    const { user } = renderNew();
    await user.click(await screen.findByRole("tab", { name: "Past postings" }));
    await user.click(await screen.findByRole("button", { name: /Cashier · Kabayan Mart/ }));
    expect(await screen.findByText("6 fields filled")).toBeInTheDocument();
    expect(screen.getByText("City of Baliwag, Bulacan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue to vacancy form" }));
    expect(within(await screen.findByRole("list", { name: "Deployment cities" })).getByText("City of Baliwag, Bulacan")).toBeInTheDocument();
    expect(screen.getByText("Applicants see the location as: City of Baliwag, Bulacan")).toBeInTheDocument(); // decision 67
    expect(screen.queryByLabelText("Deployment location")).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Company"), "co-1");
    await user.selectOptions(screen.getByLabelText("Employment type"), "Full-time"); // decision 67: never filled
    await set(user, "Passing score (%)", "75");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/vacancies", expect.anything()));
    expect(api.post.mock.calls.find(([p]) => p === "/admin/vacancies")[1].cityCodes).toEqual(["0301402000"]);
  });

  it("decision 52: a template's reapply rule shows in the preview and arrives as this vacancy's override", async () => {
    const RULE = { waitValue: 6, waitUnit: "month", appliesTo: "not_hired", countsFrom: "result_date", allowEarly: false };
    const base = api.get.getMockImplementation();
    api.get.mockImplementation(async (path) => {
      if (path === "/admin/vacancy-templates/t1") return { ...TEMPLATE_DETAIL, reapply: RULE };
      if (path.startsWith("/admin/reapply-rules/companies/")) return { source: "default", companyName: "Kabayan Mart", rule: RULE };
      return base(path);
    });
    const { user } = renderNew();
    await user.click(await screen.findByRole("button", { name: /Cashier · standard/ }));
    expect(await screen.findByText("6 months after the result · Not hired only · early reapply off")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Use this template" }));
    expect(await screen.findByRole("checkbox", { name: "Override for this vacancy" })).toBeChecked();
    expect(screen.getByLabelText("Reapply after")).toHaveValue(6);

    await user.selectOptions(screen.getByLabelText("Company"), "co-1");
    await user.selectOptions(screen.getByLabelText("Employment type"), "Full-time"); // decision 67: never filled
    await set(user, "Passing score (%)", "75");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/vacancies", expect.anything()));
    expect(api.post.mock.calls.find(([p]) => p === "/admin/vacancies")[1].reapply).toEqual({ overridden: true, ...RULE });
  });

  it("Start blank opens an empty form; Back to templates returns to the choice", async () => {
    const { user } = renderNew();
    await user.click(await screen.findByRole("button", { name: "Start blank" }));
    expect(await screen.findByRole("heading", { name: "Create job vacancy", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("Job role")).toHaveValue("");
    expect(screen.getByLabelText("Job title")).toHaveValue("");
    expect(screen.queryByRole("list", { name: "Chosen skills" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to templates" }));
    expect(await screen.findByRole("heading", { name: "New vacancy", level: 1 })).toBeInTheDocument();
  });
});

// Decision 54 (Q32): a template's or past posting's weights first; otherwise the Competency Profile's default weights
// (GET /admin/vacancies/defaults → sectionWeights). Defaults here differ from the template's 30 / 30 / 40 on purpose.
describe("decision 54: section weight precedence for a new vacancy", () => {
  const PROFILE_DEFAULTS = [
    { sectionCode: "A", weight: 25 },
    { sectionCode: "B", weight: 25 },
    { sectionCode: "C", weight: 50 },
  ];
  const withDefaults = (copy = COPY) => {
    const base = api.get.getMockImplementation();
    api.get.mockImplementation(async (path) => {
      if (path === "/admin/vacancies/defaults") return { matchingThreshold: 40, capMultiplier: 8, sectionWeights: PROFILE_DEFAULTS };
      if (path === "/admin/vacancies/v1/copy") return copy;
      return base(path);
    });
  };
  const weightFields = () => [
    screen.getByLabelText("A. Communication and Interpersonal Skills"),
    screen.getByLabelText("B. Personal Effectiveness Skills and Traits"),
    screen.getByLabelText("C. Job Specific Skills and Experience"),
  ];
  async function saveDraft(user) {
    await user.selectOptions(screen.getByLabelText("Company"), "co-1");
    await user.selectOptions(screen.getByLabelText("Employment type"), "Full-time"); // decision 67: never filled
    if (screen.getByLabelText("Job role").value === "") await user.selectOptions(screen.getByLabelText("Job role"), "r1");
    if (screen.getByLabelText("Job title").value === "") await set(user, "Job title", "Cashier");
    await set(user, "Passing score (%)", "75");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/vacancies", expect.anything()));
    return api.post.mock.calls.find(([path]) => path === "/admin/vacancies")[1];
  }

  it("Start blank: the form starts at the profile's default weights", async () => {
    withDefaults();
    const { user } = renderNew();
    await user.click(await screen.findByRole("button", { name: "Start blank" }));
    await screen.findByRole("heading", { name: "Create job vacancy", level: 1 });
    expect(weightFields().map((f) => f.value)).toEqual(["25", "25", "50"]);
  });

  it("a template's weights win over the profile's defaults", async () => {
    withDefaults();
    const { user } = renderNew();
    await user.click(await screen.findByRole("button", { name: /Cashier · standard/ }));
    await screen.findByText("From template: Cashier · standard");
    await user.click(screen.getByRole("button", { name: "Use this template" }));
    await screen.findByRole("heading", { name: "Create job vacancy", level: 1 });
    expect(weightFields().map((f) => f.value)).toEqual(["30", "30", "40"]);
    expect((await saveDraft(user)).sectionWeights).toEqual(WEIGHTS);
  });

  it("a past posting's own weights win over the profile's defaults", async () => {
    withDefaults({ ...COPY, sectionWeights: [{ sectionCode: "A", weight: 50 }, { sectionCode: "B", weight: 50 }, { sectionCode: "C", weight: 0 }] });
    const first = renderNew();
    await first.user.click(await screen.findByRole("tab", { name: "Past postings" }));
    await first.user.click(await screen.findByRole("button", { name: /Cashier · Kabayan Mart/ }));
    await first.user.click(await screen.findByRole("button", { name: "Continue to vacancy form" }));
    await screen.findByRole("heading", { name: "Create job vacancy", level: 1 });
    expect(weightFields().map((f) => f.value)).toEqual(["50", "50", "0"]);
  });

  it("a past posting without weights → the profile's defaults are saved with the vacancy", async () => {
    withDefaults(); // COPY has sectionWeights: []
    const { user } = renderNew();
    await user.click(await screen.findByRole("tab", { name: "Past postings" }));
    await user.click(await screen.findByRole("button", { name: /Cashier · Kabayan Mart/ }));
    await user.click(await screen.findByRole("button", { name: "Continue to vacancy form" }));
    await screen.findByRole("heading", { name: "Create job vacancy", level: 1 });
    expect(weightFields().map((f) => f.value)).toEqual(["25", "25", "50"]);
    expect((await saveDraft(user)).sectionWeights).toEqual(PROFILE_DEFAULTS);
  });
});

// Decision 68: Save and send for approval on a new vacancy of a company that requires client approval: the draft is
// created first (POST /admin/vacancies), then sent (POST …/send-for-approval). A failed send keeps the draft and lands
// on it with the reason (VacancyDetail shows it); "no active client account" also carries the company for the link.
describe("decision 68: Save and send for approval on a new vacancy", () => {
  const SEND_PATH = "/admin/vacancies/new-1/send-for-approval";
  const NO_CLIENT = "Sari Foods has no active client account yet. Add one in User Management.";

  beforeEach(() => {
    const baseList = api.list.getMockImplementation();
    api.list.mockImplementation(async (path) => {
      if (path.startsWith("/admin/companies")) {
        return { data: [{ companyId: "co-1", companyName: "Kabayan Mart" }, { companyId: "co-2", companyName: "Sari Foods", requiresClientApproval: true }], meta: {} };
      }
      return baseList(path);
    });
  });

  function postReplies(send) {
    api.post.mockImplementation(async (path, body) => {
      if (path === "/admin/vacancies") return { vacancyId: "new-1", ...body, companyName: "Sari Foods" };
      if (path === SEND_PATH) return send();
      throw new Error(`unexpected POST ${path}`);
    });
  }

  async function sendNew(user) {
    await user.click(await screen.findByRole("button", { name: /Cashier · standard/ }));
    await screen.findByText("From template: Cashier · standard");
    await user.click(screen.getByRole("button", { name: "Use this template" }));
    await screen.findByRole("heading", { name: "Create job vacancy", level: 1 });
    await user.selectOptions(screen.getByLabelText("Company"), "co-2");
    await user.selectOptions(screen.getByLabelText("Employment type"), "Full-time");
    await set(user, "Passing score (%)", "75");
    expect(screen.queryByRole("button", { name: "Save and publish" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save and send for approval" }));
    const dialog = await screen.findByRole("dialog", { name: "Send Cashier to Sari Foods for approval?" });
    await user.click(within(dialog).getByRole("button", { name: "Save and send for approval" }));
  }

  it("success: creates the draft, then sends it (in that order), says so and opens the vacancy", async () => {
    const { toast } = await import("sonner");
    postReplies(async () => ({ vacancyId: "new-1", jobTitle: "Cashier", companyName: "Sari Foods" }));
    const { user, router } = renderNew();
    await sendNew(user);
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/new-1"));
    expect(api.post.mock.calls.map(([path]) => path)).toEqual(["/admin/vacancies", SEND_PATH]);
    expect(api.post.mock.calls[0][1]).toMatchObject({ companyId: "co-2", jobRoleId: "r1", createdFromTemplateId: "t1" });
    expect(api.post.mock.calls[1][1]).toEqual({});
    expect(toast.success).toHaveBeenCalledWith("Cashier was sent to Sari Foods for approval.");
    expect(router.state.location.state).toBeNull();
  });

  it("no active client account: the draft stays saved and the vacancy opens with the reason and the company for the link", async () => {
    const { toast } = await import("sonner");
    const { ApiError } = await import("@/lib/apiClient");
    postReplies(async () => {
      throw new ApiError(409, "CONFLICT", NO_CLIENT);
    });
    const { user, router } = renderNew();
    await sendNew(user);
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/new-1"));
    expect(api.post.mock.calls.map(([path]) => path)).toEqual(["/admin/vacancies", SEND_PATH]);
    expect(router.state.location.state).toEqual({ sendError: { vacancyId: "new-1", message: NO_CLIENT, addFor: "co-2" } });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    ["a 409 in the wrong state", () => ({ status: 409, code: "CONFLICT", message: "Only a draft can be sent for approval." })],
    ["the flag turned off meanwhile", () => ({ status: 409, code: "CONFLICT", message: "This client does not approve vacancies in VERA." })],
    ["the network", () => ({ status: 0, code: "NETWORK", message: "Can't reach VERA right now. Check your connection and try again." })],
  ])("%s: the draft stays saved and the vacancy opens with the reason, no link", async (_why, failure) => {
    const { ApiError } = await import("@/lib/apiClient");
    const { status, code, message } = failure();
    postReplies(async () => {
      throw new ApiError(status, code, message);
    });
    const { user, router } = renderNew();
    await sendNew(user);
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/vacancies/new-1"));
    expect(router.state.location.state).toEqual({ sendError: { vacancyId: "new-1", message, addFor: null } });
  });

  it("the save fails: nothing is sent, the form stays with the field error", async () => {
    const { ApiError } = await import("@/lib/apiClient");
    api.post.mockImplementation(async (path) => {
      if (path === "/admin/vacancies") {
        throw new ApiError(422, "VALIDATION_ERROR", "Invalid request", [{ path: "jobTitle", message: "This title is too long" }]);
      }
      throw new Error(`unexpected POST ${path}`);
    });
    const { user, router } = renderNew();
    await sendNew(user);
    expect(await screen.findByText("This title is too long")).toBeInTheDocument();
    expect(api.post.mock.calls.map(([path]) => path)).toEqual(["/admin/vacancies"]);
    expect(router.state.location.pathname).toBe("/admin/vacancies/new");
    expect(screen.getByRole("button", { name: "Save and send for approval" })).toBeEnabled();
  });
});

// Item 91: on New vacancy step 1 the template / past posting list and the preview scroll inside their own cards (the
// shared ScrollBox), so the page does not. jsdom applies no CSS: the classes are checked here, the built CSS (valid
// calc, print wins) in the item 91 diff header.
describe("item 91: step 1's list and preview scroll inside their own cards", () => {
  const LIST_BOX = [
    "max-h-[max(10rem,calc(100dvh-18rem))]",
    "lg:max-h-[max(10rem,calc(100dvh-28rem))]",
    "overscroll-contain",
  ];
  // ScrollBox's base: its own scroll, and on paper it opens up (item 86)
  const BASE = ["overflow-y-auto", "overflow-x-hidden", "print:max-h-none", "print:overflow-visible", "print:mask-none"];

  function overflow(box, { scrollHeight, clientHeight, scrollTop }) {
    for (const [key, value] of Object.entries({ scrollHeight, clientHeight, scrollTop })) {
      Object.defineProperty(box, key, { configurable: true, value });
    }
    fireEvent.scroll(box);
  }

  function expectOutside(box) {
    const card = screen.getByRole("region", { name: "Templates" });
    expect(card).toContainElement(box);
    for (const el of [
      screen.getByRole("heading", { name: "Templates", level: 2 }),
      screen.getByRole("link", { name: "Manage templates" }),
      screen.getByRole("tablist", { name: "Start from" }),
      screen.getByRole("searchbox"),
      screen.getByRole("button", { name: "Start blank" }),
    ]) {
      expect(box).not.toContainElement(el);
    }
  }

  it("the template list scrolls inside its own box (max height from the screen, overscroll contained); title, tabs, search and buttons stay outside", async () => {
    renderNew();
    const list = await screen.findByRole("list", { name: "Job role templates" });
    const box = screen.getByRole("group", { name: "Job role templates" });
    expect(box).toContainElement(list);
    expect(box).toHaveAttribute("data-slot", "choice-scroll");
    expect(box).toHaveClass(...LIST_BOX, ...BASE);
    expectOutside(box);
    expect(box).not.toContainElement(screen.getByRole("button", { name: "Use this template" }));
  });

  it("the past posting list gets the same box", async () => {
    const { user } = renderNew();
    await user.click(await screen.findByRole("tab", { name: "Past postings" }));
    const list = await screen.findByRole("list", { name: "Past postings" });
    const box = screen.getByRole("group", { name: "Past postings" });
    expect(box).toContainElement(list);
    expect(box).toHaveAttribute("data-slot", "choice-scroll");
    expect(box).toHaveClass(...LIST_BOX, ...BASE);
    expectOutside(box);
    expect(box).not.toContainElement(screen.getByRole("button", { name: "Use this template" })); // "Use this posting" once one is chosen
    expect(screen.queryByRole("group", { name: "Job role templates" })).not.toBeInTheDocument();
  });

  it("a short list keeps its natural height (no Tab stop, no fade); a long one can be focused and fades until its end; an empty result shows no box", async () => {
    const { user } = renderNew();
    await screen.findByRole("list", { name: "Job role templates" });
    const box = screen.getByRole("group", { name: "Job role templates" });
    expect(box).not.toHaveAttribute("tabindex");
    expect(box.className).not.toMatch(/mask-image/);

    overflow(box, { scrollHeight: 900, clientHeight: 300, scrollTop: 0 });
    expect(box).toHaveAttribute("tabindex", "0"); // keyboard: Tab to the box, arrow keys scroll it
    expect(box.className).toMatch(/mask-image/);
    overflow(box, { scrollHeight: 900, clientHeight: 300, scrollTop: 600 });
    expect(box.className).not.toMatch(/mask-image/); // at the end: the last choice is never covered
    expect(box).toHaveAttribute("tabindex", "0");

    await user.click(screen.getByRole("tab", { name: "Past postings" }));
    await screen.findByRole("list", { name: "Past postings" });
    await user.type(screen.getByRole("searchbox", { name: "Search past postings" }), "crew");
    expect(await screen.findByText("No earlier vacancy matches \"crew\".")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Past postings" })).not.toBeInTheDocument();
    expect(document.querySelector('[data-slot="choice-scroll"]')).toBeNull();
  });

  it("loading and a failed list show no box", async () => {
    const base = api.get.getMockImplementation();
    let fail;
    api.get.mockImplementation((path) => {
      if (path.startsWith("/admin/vacancy-templates?")) return new Promise((_resolve, reject) => (fail = reject));
      return base(path);
    });
    renderNew();
    await screen.findByRole("heading", { name: "New vacancy", level: 1 });
    expect(screen.getByRole("region", { name: "Templates" }).querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="choice-scroll"]')).toBeNull();
    fail(new Error("Server unavailable"));
    expect(await screen.findByText(/The list could not be loaded/)).toBeInTheDocument();
    expect(document.querySelector('[data-slot="choice-scroll"]')).toBeNull();
  });

  it("the preview scrolls inside its own box from lg (natural height below: the phone page scrolls as before); the skills box inside keeps item 86's rule; a new choice starts at the top", async () => {
    const { user } = renderNew();
    await user.click(await screen.findByRole("button", { name: /Cashier · standard/ }));
    const from = await screen.findByText("From template: Cashier · standard");
    const box = screen.getByRole("group", { name: "Vacancy preview fields" });
    expect(box).toHaveAttribute("data-slot", "preview-scroll");
    expect(box).toHaveClass("lg:max-h-[max(10rem,calc(100dvh-27rem))]", "lg:overscroll-contain", ...BASE);
    const own = box.className.split(/\s+/);
    expect(own.filter((c) => c.startsWith("max-h-"))).toEqual([]); // below lg: no max height
    expect(own).not.toContain("overscroll-contain");
    expect(box).not.toHaveAttribute("tabindex");
    expect(screen.getByRole("region", { name: "Vacancy preview" })).toContainElement(box);
    expect(box).not.toContainElement(from);
    expect(box).not.toContainElement(screen.getByRole("button", { name: "Continue to vacancy form" }));
    expect(box).not.toContainElement(screen.getByText("8 fields filled"));
    expect(box).toContainElement(screen.getByText("Not in the template. Choose a company."));
    expect(box).toContainElement(screen.getByText("Enter for this vacancy."));
    const skills = screen.getByRole("list", { name: "Required skills" });
    expect(box).toContainElement(skills);
    const skillBox = skills.closest('[data-slot="skill-scroll"]');
    expect(skillBox).toHaveClass("max-h-64");
    expect(skillBox.className).not.toMatch(/overscroll/); // item 86: skill boxes keep scroll chaining

    overflow(box, { scrollHeight: 1200, clientHeight: 400, scrollTop: 0 });
    expect(box).toHaveAttribute("tabindex", "0");

    // t1 → v1 → t1 again (cached, no loading state between): a new box each time
    await user.click(screen.getByRole("tab", { name: "Past postings" }));
    await user.click(await screen.findByRole("button", { name: /Cashier · Kabayan Mart/ }));
    await screen.findByText("From past posting: Cashier");
    const postingBox = screen.getByRole("group", { name: "Vacancy preview fields" });
    expect(postingBox).not.toBe(box);
    await user.click(screen.getByRole("tab", { name: "Job role" }));
    await user.click(await screen.findByRole("button", { name: /Cashier · standard/ }));
    await screen.findByText("From template: Cashier · standard");
    expect(screen.getByRole("group", { name: "Vacancy preview fields" })).not.toBe(postingBox);
  });

  it("choosing an item inside the box still fills the form as before (template and past posting)", async () => {
    const { user } = renderNew();
    const templates = await screen.findByRole("group", { name: "Job role templates" });
    await user.click(within(templates).getByRole("button", { name: /Cashier · standard/ }));
    expect(within(templates).getByRole("button", { name: /Cashier · standard/ })).toHaveAttribute("aria-pressed", "true");
    await screen.findByText("From template: Cashier · standard");
    await user.click(screen.getByRole("button", { name: "Use this template" }));
    expect(await screen.findByRole("heading", { name: "Create job vacancy", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("Job role")).toHaveValue("r1");
    expect(screen.getByLabelText("Job title")).toHaveValue("Cashier");
    expect(screen.getByLabelText("Company")).toHaveValue("");
    expect(within(screen.getByRole("list", { name: "Chosen skills" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Cash handling",
    ]);

    await user.click(screen.getByRole("button", { name: "Back to templates" }));
    await user.click(await screen.findByRole("tab", { name: "Past postings" }));
    const postings = await screen.findByRole("group", { name: "Past postings" });
    await user.click(within(postings).getByRole("button", { name: /Cashier · Kabayan Mart/ }));
    await user.click(await screen.findByRole("button", { name: "Continue to vacancy form" }));
    expect(await screen.findByLabelText("Job title")).toHaveValue("Store Crew (Bocaue)");
    expect(screen.getByLabelText("Job role")).toHaveValue("r2");
    expect(screen.getByLabelText("Slots needed")).toHaveValue(1);
  });
});
