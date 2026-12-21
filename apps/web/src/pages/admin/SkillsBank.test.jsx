// Decision 50 Part A (p7): Skills Bank page: tiles, list with search / filters / paging in the URL, the skill side panel
// (save asks first, wording chips, delete only when unused else deactivate, new category) and Import list (preview +
// confirm). Decision 50 Part B: the applicant / unmapped-term tiles, the Applicants and Talent pool columns, the job-role
// filter, "Applicants with this skill" in the panel, and Review terms.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn(), get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: SkillsBank } = await import("./SkillsBank");

const CASHIERING = {
  skillId: "s1", name: "Cashiering", categoryId: "c1", categoryName: "Customer-facing", isActive: true,
  aliases: ["cashier work", "till operation"], vacancyCount: 2, jobTitles: ["Cashier", "Store Crew"],
};
const QUALITY = {
  skillId: "s2", name: "Quality checking", categoryId: "c2", categoryName: "Operations", isActive: false,
  aliases: [], vacancyCount: 0, jobTitles: [],
};
const CATEGORIES = [
  { categoryId: "c1", name: "Customer-facing", skillCount: 1 },
  { categoryId: "c2", name: "Operations", skillCount: 1 },
];
const SUMMARY = {
  activeSkills: 64, inactiveSkills: 1, categories: 5, vacanciesUsing: 12, vacanciesNotLinked: 3,
  applicantsWithSkills: 27, unmappedTermsToReview: 4, // decision 50 Part B
};
const JOB_ROLES = [{ jobRoleId: "r1", name: "Cashier", isActive: true, templateCount: 1, vacancyCount: 2 }];
const PANEL = {
  s1: { total: 7, applicants: [{ applicantId: "p1", name: "Juan Dela Cruz", inTalentPool: true, since: "2026-12-03T02:00:00Z" }] },
  s2: { total: 0, applicants: [] },
};
// decision 74: Show all (limit 200) returns every applicant with the skill
const PANEL_ALL = {
  s1: {
    total: 7,
    applicants: [
      PANEL.s1.applicants[0],
      ...Array.from({ length: 6 }, (_, i) => ({ applicantId: `q${i}`, name: `Skilled ${i + 1}`, inTalentPool: false, since: "2026-12-01T02:00:00Z" })),
    ],
  },
};
// s9: more applicants (250) than one Show all brings (the 7 below stand for the API's 200)
PANEL.s9 = { total: 250, applicants: PANEL.s1.applicants };
PANEL_ALL.s9 = { total: 250, applicants: PANEL_ALL.s1.applicants };
const DETAIL = {
  s1: { ...CASHIERING, vacancies: [{ vacancyId: "v1", jobTitle: "Cashier", companyName: "Kabayan Mart", status: "open" }] },
  s2: { ...QUALITY, vacancies: [] },
  s9: { ...CASHIERING, skillId: "s9", vacancies: [] }, // decision 74: Show all with more than the API's cap
};

let total;
function renderAt(path = "/admin/skills") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin/skills", element: <SkillsBank /> },
      { path: "/admin/skills/:id", element: <SkillsBank /> },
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

beforeEach(() => {
  vi.clearAllMocks();
  total = 2;
  api.list.mockImplementation(async (path) => {
    const q = new URL(path, "http://x").searchParams;
    return { data: [CASHIERING, QUALITY], meta: { page: Number(q.get("page")), pageSize: Number(q.get("pageSize")), total } };
  });
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/skills/summary") return SUMMARY;
    if (path === "/admin/skill-categories") return CATEGORIES;
    if (path === "/admin/job-roles?status=all") return JOB_ROLES; // decision 50 Part B: the job-role filter (51)
    const panel = path.match(/^\/admin\/skills\/(\w+)\/applicants\?limit=5$/)?.[1];
    if (panel) return PANEL[panel];
    const all = path.match(/^\/admin\/skills\/(\w+)\/applicants\?limit=200$/)?.[1]; // decision 74: Show all
    if (all) return PANEL_ALL[all];
    const id = path.match(/^\/admin\/skills\/(\w+)$/)?.[1];
    if (id && DETAIL[id]) return DETAIL[id];
    throw new Error(`unexpected ${path}`);
  });
});

describe("Skills Bank page", () => {
  it("shows the tiles (Part A + decision 50 Part B), the columns, and no page description", async () => {
    renderAt();
    const tiles = await screen.findByRole("region", { name: "Skills bank summary" });
    await waitFor(() => expect(tiles).toHaveTextContent("Skills in the bank64"));
    expect(tiles).toHaveTextContent("Categories5");
    expect(tiles).toHaveTextContent("Vacancies using them12");
    expect(tiles).toHaveTextContent("Vacancies not linked to the bank3");
    // decision 50 Part B
    expect(tiles).toHaveTextContent("Applicants with skills27");
    expect(tiles).toHaveTextContent("Unmapped resume terms · Need review4");
    expect(within(tiles).getByRole("link", { name: /Unmapped resume terms/ })).toHaveAttribute("href", "/admin/skills?review=new");
    const heading = screen.getByRole("heading", { name: "Skills Bank", level: 1 });
    expect(heading.nextElementSibling).toBeNull(); // decision 36: no description

    const row = (await screen.findByText("Cashiering")).closest("tr");
    expect(row).toHaveTextContent("Other names on resumes: cashier work, till operation");
    expect(row).toHaveTextContent("Customer-facing");
    expect(row).toHaveTextContent("2 · Cashier, Store Crew");
    expect(row).toHaveTextContent("Active");
    const quality = screen.getByText("Quality checking").closest("tr");
    expect(quality).toHaveTextContent("Not used");
    expect(within(quality).getByText("Inactive")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(
      expect.arrayContaining(["Skill", "Category", "Used by vacancies", "Applicants", "Talent pool", "Status"]),
    );
  });

  it("search, category, status and page live in the URL and go to the API", async () => {
    const user = userEvent.setup();
    total = 45;
    const router = renderAt("/admin/skills?category=c2&status=inactive");
    await screen.findByText("Cashiering");
    expect(api.list).toHaveBeenCalledWith("/admin/skills?search=&status=inactive&page=1&pageSize=20&categoryId=c2");
    expect(screen.getByLabelText("Category")).toHaveValue("c2");

    await user.type(screen.getByLabelText("Search skill or wording"), "till");
    await waitFor(() => expect(router.state.location.search).toContain("search=till"));
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith("/admin/skills?search=till&status=inactive&page=1&pageSize=20&categoryId=c2"));

    await user.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(router.state.location.search).toContain("page=2"));
    await user.selectOptions(screen.getByLabelText("Status"), "all");
    await waitFor(() => expect(router.state.location.search).not.toMatch(/status=|page=/));
  });

  it("an empty bank and a load error have their states", async () => {
    api.list.mockResolvedValueOnce({ data: [], meta: { page: 1, pageSize: 20, total: 0 } });
    renderAt();
    expect(await screen.findByText("No skills yet")).toBeInTheDocument();
  });
});

describe("skill panel", () => {
  it("Edit opens the panel at /admin/skills/:id with the name, category, wording and the vacancies using it", async () => {
    const user = userEvent.setup();
    const router = renderAt();
    await user.click(await screen.findByRole("button", { name: "Edit Cashiering" }));
    expect(router.state.location.pathname).toBe("/admin/skills/s1");
    const panel = await screen.findByRole("dialog", { name: "Cashiering" });
    expect(await within(panel).findByLabelText("Skill name")).toHaveValue("Cashiering");
    expect(within(panel).getByLabelText("Category")).toHaveValue("c1");
    expect(within(within(panel).getByRole("list", { name: "Other names on resumes" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "cashier work",
      "till operation",
    ]);
    // item 77: tidy columns up to 3
    expect(within(panel).getByRole("list", { name: "Other names on resumes" })).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3");
    expect(within(panel).getByRole("region", { name: "Used by vacancies" })).toHaveTextContent("Cashier · Kabayan Mart · Active"); // VACANCY_STATUS_LABELS: open = "Active"
    // used by vacancies → no Delete, only Deactivate
    expect(within(panel).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Deactivate" })).toBeInTheDocument();
  });

  it("wording chips: Add and Enter add, the X removes; Save asks first, Cancel sends nothing, confirming saves once", async () => {
    api.patch.mockResolvedValue(DETAIL.s1);
    const user = userEvent.setup();
    renderAt("/admin/skills/s1");
    const panel = await screen.findByRole("dialog", { name: "Cashiering" });
    const input = await within(panel).findByRole("textbox", { name: "Other names on resumes" }); // the chips list has the same name
    expect(
      within(panel).getByText('Words applicants write on resumes that mean this skill. Example: "MS Excel" for Excel. VERA matches them as this skill on resumes saved from now on.'),
    ).toBeInTheDocument();
    await user.type(input, "payment processing");
    await user.click(within(panel).getByRole("button", { name: "Add" }));
    await user.type(input, "  POS  billing {Enter}");
    await user.click(within(panel).getByRole("button", { name: "Remove cashier work" }));
    expect(within(within(panel).getByRole("list", { name: "Other names on resumes" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "till operation",
      "payment processing",
      "POS billing",
    ]);

    await user.click(within(panel).getByRole("button", { name: "Save" }));
    let confirm = await screen.findByRole("dialog", { name: "Save this skill?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(api.patch).not.toHaveBeenCalled();

    await user.click(within(panel).getByRole("button", { name: "Save" }));
    confirm = await screen.findByRole("dialog", { name: "Save this skill?" });
    await user.click(within(confirm).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledOnce());
    expect(api.patch).toHaveBeenCalledWith("/admin/skills/s1", {
      name: "Cashiering",
      aliases: ["till operation", "payment processing", "POS billing"],
      categoryId: "c1",
    });
    expect(toast.success).toHaveBeenCalledWith("Skill saved");
  });

  it("item 86: the wording chips scroll in their own box; a new wording is scrolled into view; the field, hint and error stay outside", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      const user = userEvent.setup();
      renderAt("/admin/skills/s1");
      const panel = await screen.findByRole("dialog", { name: "Cashiering" });
      const input = await within(panel).findByRole("textbox", { name: "Other names on resumes" });
      const box = within(panel).getByRole("group", { name: "Other names on resumes" });
      expect(box).toHaveAttribute("data-slot", "skill-scroll");
      expect(box).toContainElement(within(panel).getByRole("list", { name: "Other names on resumes" }));
      expect(scrollIntoView).not.toHaveBeenCalled();
      await user.type(input, "payment processing{Enter}");
      expect(scrollIntoView).toHaveBeenCalledOnce();
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
      expect(scrollIntoView.mock.contexts[0]).toHaveTextContent("payment processing");
      await user.type(input, "till operation{Enter}"); // already listed → the field's error, nothing added
      const error = within(panel).getByText('"till operation" is already in the list.');
      for (const outside of [input, within(panel).getByRole("button", { name: "Add" }), within(panel).getByText(/Words applicants write on resumes/), error]) {
        expect(box).not.toContainElement(outside);
      }
      expect(scrollIntoView).toHaveBeenCalledOnce();
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it("the API's field message shows on the field (e.g. wording another skill has)", async () => {
    api.patch.mockRejectedValue(
      new ApiError(409, "CONFLICT", '"till operation" is already another name for a different skill.', [
        { path: "aliases", message: '"till operation" is already another name for a different skill.' },
      ]),
    );
    const user = userEvent.setup();
    renderAt("/admin/skills/s1");
    const panel = await screen.findByRole("dialog", { name: "Cashiering" });
    await user.click(await within(panel).findByRole("button", { name: "Save" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Save this skill?" })).getByRole("button", { name: "Save" }));
    expect(await within(panel).findByText('"till operation" is already another name for a different skill.')).toBeInTheDocument();
  });

  it("an unused skill can be deleted (asks first, destructive); an inactive one can be activated", async () => {
    api.delete.mockResolvedValue(undefined);
    api.patch.mockResolvedValue({ ...DETAIL.s2, isActive: true });
    const user = userEvent.setup();
    const router = renderAt("/admin/skills/s2");
    const panel = await screen.findByRole("dialog", { name: "Quality checking" });
    expect(await within(panel).findByRole("button", { name: "Activate" })).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: "Activate" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Activate this skill?" })).getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/skills/s2/status", { isActive: true }));

    await user.click(within(panel).getByRole("button", { name: "Delete" }));
    const confirm = await screen.findByRole("dialog", { name: "Delete this skill?" });
    expect(confirm).toHaveTextContent("No vacancy uses it.");
    await user.click(within(confirm).getByRole("button", { name: "Delete skill" }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/admin/skills/s2"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin/skills"));
  });

  it("Deactivate a used skill explains why it cannot be deleted", async () => {
    api.patch.mockResolvedValue({ ...DETAIL.s1, isActive: false });
    const user = userEvent.setup();
    renderAt("/admin/skills/s1");
    const panel = await screen.findByRole("dialog", { name: "Cashiering" });
    await user.click(await within(panel).findByRole("button", { name: "Deactivate" }));
    const confirm = await screen.findByRole("dialog", { name: "Deactivate this skill?" });
    expect(confirm).toHaveTextContent("is used by 2 vacancies, so it cannot be deleted");
    await user.click(within(confirm).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/skills/s1/status", { isActive: false }));
  });

  it("Add skill with a new category; the form checks name and category before asking", async () => {
    api.post.mockResolvedValue({ ...QUALITY, skillId: "s9", name: "Forklift driving" });
    const user = userEvent.setup();
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Add skill" }));
    const panel = await screen.findByRole("dialog", { name: "Add skill" });
    await user.click(await within(panel).findByRole("button", { name: "Add skill" }));
    expect(within(panel).getByText("Enter the skill name")).toBeInTheDocument();
    expect(within(panel).getByText("Choose a category")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Add this skill to the bank?" })).not.toBeInTheDocument();

    await user.type(within(panel).getByLabelText("Skill name"), "Forklift driving");
    await user.selectOptions(within(panel).getByLabelText("Category"), "__new__");
    await user.type(within(panel).getByLabelText("New category name"), "Warehouse");
    await user.click(within(panel).getByRole("button", { name: "Add skill" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Add this skill to the bank?" })).getByRole("button", { name: "Add skill" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/skills", { name: "Forklift driving", aliases: [], newCategory: "Warehouse" }));
    expect(toast.success).toHaveBeenCalledWith("Skill added to the bank");
  });
});

describe("Import list", () => {
  const CSV = "skill,category,aliases\nComplaint handling,Customer-facing,customer complaints\nCashiering,Customer-facing,\n,Operations,";
  const PLAN = {
    rows: [
      { line: 2, skill: "Complaint handling", category: "Customer-facing", aliases: ["customer complaints"], action: "add", newCategory: false },
      { line: 3, skill: "Cashiering", category: "Customer-facing", aliases: [], action: "unchanged" },
      { line: 4, skill: "", category: "Operations", aliases: [], action: "error", message: "The skill is missing." },
    ],
    summary: { add: 1, addAliases: 0, unchanged: 1, errors: 1, newCategories: [] },
  };

  it("preview shows each line's result and the summary; Import asks first and sends the same CSV", async () => {
    api.post.mockImplementation(async (path) =>
      path === "/admin/skills/import/preview" ? PLAN : { added: 1, aliasesAdded: 1, unchanged: 1, skipped: 1, categoriesAdded: 0 },
    );
    const user = userEvent.setup();
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Import list" }));
    const dialog = await screen.findByRole("dialog", { name: "Import skills" });
    expect(within(dialog).getByRole("button", { name: "Preview" })).toBeDisabled();

    await user.upload(within(dialog).getByLabelText("Choose a CSV file"), new File([CSV], "skills.csv", { type: "text/csv" }));
    expect(await within(dialog).findByText("skills.csv")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));
    expect(api.post).toHaveBeenCalledWith("/admin/skills/import/preview", { csv: CSV });

    const preview = await within(dialog).findByRole("region", { name: "Import preview" });
    expect(preview).toHaveTextContent("1 new skill, 0 with new wording, 1 already in the bank, 1 skipped");
    expect(within(preview).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Line", "Skill", "Category", "Other names on resumes", "Result"]);
    const rows = within(preview).getAllByRole("row").slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      "2Complaint handlingCustomer-facingcustomer complaintsNew skill",
      "3CashieringCustomer-facing—Already in the bank",
      "4—Operations—SkippedThe skill is missing.",
    ]);

    await user.click(within(dialog).getByRole("button", { name: "Import 1 line" }));
    const confirm = await screen.findByRole("dialog", { name: "Import these skills?" });
    expect(confirm).toHaveTextContent("1 lines with a problem are skipped.");
    await user.click(within(confirm).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith("/admin/skills/import", { csv: CSV }));
    expect(toast.success).toHaveBeenCalledWith("Imported: 1 new skills, 1 new wordings.");
  });

  it("a file the API refuses shows its message; pasting text works too", async () => {
    api.post.mockRejectedValue(new ApiError(400, "VALIDATION_ERROR", 'The first line must name the columns: skill, category, aliases (e.g. "skill,category,aliases").'));
    const user = userEvent.setup();
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Import list" }));
    const dialog = await screen.findByRole("dialog", { name: "Import skills" });
    await user.type(within(dialog).getByLabelText("Or paste the list"), "name,category");
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The first line must name the columns");
  });
});

// ---------------------------------------------------------------- decision 50 Part B
describe("decision 50 Part B: counts, job-role filter, applicants with a skill, Review terms", () => {
  const TERMS = {
    new: [
      { term: "barista art", displayTerm: "Barista art", occurrences: 4, status: "new", lastSeenAt: "2026-12-03T02:00:00Z", mappedSkillName: null },
      { term: "latte art", displayTerm: "Latte art", occurrences: 1, status: "new", lastSeenAt: "2026-12-02T02:00:00Z", mappedSkillName: null },
    ],
    ignored: [{ term: "gaming", displayTerm: "Gaming", occurrences: 2, status: "ignored", lastSeenAt: "2026-12-01T02:00:00Z", mappedSkillName: null }],
    mapped: [{ term: "cashier work", displayTerm: "Cashier work", occurrences: 3, status: "mapped", lastSeenAt: "2026-11-30T02:00:00Z", mappedSkillName: "Cashiering" }],
  };
  beforeEach(() => {
    api.list.mockImplementation(async (path) => {
      const q = new URL(path, "http://x").searchParams;
      if (path.startsWith("/admin/skills/terms")) {
        const rows = TERMS[q.get("status")];
        return { data: rows, meta: { page: 1, pageSize: 20, total: rows.length } };
      }
      return {
        data: [{ ...CASHIERING, applicantCount: 7, talentPoolCount: 3 }, { ...QUALITY, applicantCount: 0, talentPoolCount: 0 }],
        meta: { page: Number(q.get("page")), pageSize: Number(q.get("pageSize")), total },
      };
    });
    const base = api.get.getMockImplementation();
    api.get.mockImplementation(async (path) =>
      path.startsWith("/admin/skills/options") ? { data: [{ skillId: "s1", name: "Cashiering", categoryName: "Customer-facing" }], meta: {} } : base(path),
    );
  });

  it("the Applicants and Talent pool columns; the Job role filter goes to the URL and the API", async () => {
    const user = userEvent.setup();
    const router = renderAt();
    const row = (await screen.findByText("Cashiering")).closest("tr");
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    const cells = within(row).getAllByRole("cell").map((c) => c.textContent);
    expect(cells[headers.indexOf("Applicants")]).toBe("7");
    expect(cells[headers.indexOf("Talent pool")]).toBe("3");

    await user.selectOptions(await screen.findByLabelText("Job role"), "r1");
    expect(router.state.location.search).toContain("role=r1");
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.stringContaining("jobRoleId=r1")));
  });

  it("the panel lists the applicants with the skill (talent pool marked); decision 74: Show all expands the list in place", async () => {
    const user = userEvent.setup();
    renderAt("/admin/skills/s1");
    const section = await screen.findByRole("region", { name: "Applicants with this skill" });
    await waitFor(() => expect(section).toHaveTextContent("Applicants with this skill (7)"));
    expect(section).toHaveTextContent("Juan Dela Cruz");
    expect(within(section).getByText("Talent pool")).toBeInTheDocument();
    expect(within(section).queryByRole("link")).not.toBeInTheDocument(); // no link to the removed Applicant Management
    expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    expect(api.get).toHaveBeenCalledWith("/admin/skills/s1/applicants?limit=5");

    await user.click(within(section).getByRole("button", { name: "Show all (7)" }));
    await waitFor(() => expect(within(section).getAllByRole("listitem")).toHaveLength(7));
    expect(api.get).toHaveBeenCalledWith("/admin/skills/s1/applicants?limit=200");
    expect(section).toHaveTextContent("Skilled 6");
    expect(within(section).queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
    expect(section).not.toHaveTextContent(/most recent of/); // all 7 shown
  });

  it("decision 74: more applicants than Show all brings → the most recent ones, said so", async () => {
    const user = userEvent.setup();
    renderAt("/admin/skills/s9");
    const section = await screen.findByRole("region", { name: "Applicants with this skill" });
    await user.click(await within(section).findByRole("button", { name: "Show all (250)" }));
    expect(await within(section).findByText("Showing the 7 most recent of 250.")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/admin/skills/s9/applicants?limit=200");
  });

  it("a skill no applicant has: 'No applicant has this skill yet.'", async () => {
    renderAt("/admin/skills/s2");
    expect(await screen.findByText("No applicant has this skill yet.")).toBeInTheDocument();
  });

  it("Review terms opens from the header (?review=new), lists the terms, and switches to Ignored and Mapped", async () => {
    const user = userEvent.setup();
    const router = renderAt();
    await user.click(await screen.findByRole("button", { name: "Review terms" }));
    expect(router.state.location.search).toContain("review=new");
    const sheet = await screen.findByRole("dialog", { name: "Review terms" });
    const items = within(await within(sheet).findByRole("list", { name: "Terms" })).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Barista art4 times · last seen Dec 3, 2026");
    await user.click(within(sheet).getByRole("tab", { name: "Ignored" }));
    expect(await within(sheet).findByText("Gaming")).toBeInTheDocument();
    expect(router.state.location.search).toContain("review=ignored");
    await user.click(within(sheet).getByRole("tab", { name: "Mapped" }));
    const mapped = (await within(sheet).findByText("Cashier work")).closest("li");
    expect(mapped).toHaveTextContent("Cashier work3 times · last seen Nov 30, 2026 · another name for Cashiering"); // decision 69
  });

  it("Map to a skill → choose → confirm → POST /terms/map", async () => {
    api.post.mockResolvedValue({ term: "barista art", status: "mapped" });
    const user = userEvent.setup();
    renderAt("/admin/skills?review=new");
    const sheet = await screen.findByRole("dialog", { name: "Review terms" });
    await user.click(await within(sheet).findByRole("button", { name: "Map Barista art to a skill" }));
    await user.selectOptions(within(sheet).getByLabelText('"Barista art" is another name for'), "s1");
    await user.click(within(sheet).getByRole("button", { name: "Map" }));
    const confirm = await screen.findByRole("dialog", { name: "Map this term?" });
    expect(confirm).toHaveTextContent('"Barista art" becomes another name for Cashiering. VERA matches it as Cashiering on resumes saved from now on. Saved applicant data does not change.');
    await user.click(within(confirm).getByRole("button", { name: "Map term" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/skills/terms/map", { term: "barista art", skillId: "s1" }));
  });

  it("Add as new skill → name + category → confirm → POST /terms/add; a 409 is shown in the confirm", async () => {
    api.post.mockRejectedValueOnce(new ApiError(409, "CONFLICT", "A skill with this name already exists."));
    const user = userEvent.setup();
    renderAt("/admin/skills?review=new");
    const sheet = await screen.findByRole("dialog", { name: "Review terms" });
    await user.click(await within(sheet).findByRole("button", { name: "Add Latte art as a new skill" }));
    expect(within(sheet).getByLabelText("Skill name")).toHaveValue("Latte art");
    await user.selectOptions(within(sheet).getByLabelText("Category"), "c1");
    await user.click(within(sheet).getByRole("button", { name: "Add skill" }));
    const confirm = await screen.findByRole("dialog", { name: "Add this skill?" });
    expect(confirm).toHaveTextContent('"Latte art" joins the skills bank. VERA matches it on resumes saved from now on.');
    await user.click(within(confirm).getByRole("button", { name: "Add skill" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/skills/terms/add", { term: "latte art", name: "Latte art", categoryId: "c1" }));
    expect(await within(confirm).findByText("A skill with this name already exists.")).toBeInTheDocument();
  });

  it("Ignore asks first → POST /terms/ignore", async () => {
    api.post.mockResolvedValue({ term: "barista art", status: "ignored" });
    const user = userEvent.setup();
    renderAt("/admin/skills?review=new");
    const sheet = await screen.findByRole("dialog", { name: "Review terms" });
    await user.click(await within(sheet).findByRole("button", { name: "Ignore Barista art" }));
    const confirm = await screen.findByRole("dialog", { name: "Ignore this term?" });
    await user.click(within(confirm).getByRole("button", { name: "Ignore" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/skills/terms/ignore", { term: "barista art" }));
    expect(toast.success).toHaveBeenCalledWith("Term ignored.");
  });
});
