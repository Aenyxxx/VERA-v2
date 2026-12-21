// Vacancy form (FR-VAC-01, BR-01..03; TC-23, TC-24) with Competency Profile section weights (S9b).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn(), get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { VacancyForm } = await import("./VacancyForm");
const { startValues, vacancyFormSchema } = await import("./schemas");
const { templateFormSchema } = await import("@/features/templates/schemas");

// Decision 50 Part A: the skills bank the picker shows (active skills, ordered by category then name).
const BANK = [
  { skillId: "s1", name: "Cash handling", categoryId: "c1", categoryName: "Customer-facing", aliases: ["till operation"] },
  { skillId: "s3", name: "Customer service", categoryId: "c1", categoryName: "Customer-facing", aliases: [] },
  { skillId: "s2", name: "POS system operation", categoryId: "c2", categoryName: "Technical", aliases: ["cash register"] },
];
const CATEGORIES = [
  { categoryId: "c1", name: "Customer-facing", skillCount: 2 },
  { categoryId: "c2", name: "Technical", skillCount: 1 },
];

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockImplementation(async (path) => {
    const search = new URL(path, "http://x").searchParams.get("search")?.toLowerCase() ?? "";
    const data = BANK.filter((s) => !search || s.name.toLowerCase().includes(search) || s.aliases.some((a) => a.includes(search)))
      .map((s) => ({ skillId: s.skillId, name: s.name, categoryId: s.categoryId, categoryName: s.categoryName }));
    return { data, meta: { truncated: false } };
  });
  api.get.mockImplementation(async (path) => (path === "/admin/skill-categories" ? CATEGORIES : undefined));
});

const RUBRIC = [
  {
    sectionCode: "A",
    sectionName: "Communication and Interpersonal Skills",
    items: [{ competencyId: "i1", competencyName: "Oral Communication/Listening" }, { competencyId: "i2", competencyName: "Customer Relations" }],
  },
  { sectionCode: "B", sectionName: "Personal Effectiveness Skills and Traits", items: [{ competencyId: "i3", competencyName: "Problem Solving" }] },
  { sectionCode: "C", sectionName: "Job Specific Skills and Experience", items: [{ competencyId: "i4", competencyName: "Technical Skills" }] },
];
const A = "A. Communication and Interpersonal Skills";
const B = "B. Personal Effectiveness Skills and Traits";
const C = "C. Job Specific Skills and Experience";
const COMPANIES = [{ companyId: "co-1", companyName: "Kabayan Mart" }];
const ROLES = [
  { jobRoleId: "r1", name: "Cashier" },
  { jobRoleId: "r2", name: "Store Crew" },
]; // decision 51: the active job roles
const DEFAULTS = { matchingThreshold: 40, capMultiplier: 8 };

function renderForm(props = {}) {
  const onSubmit = vi.fn(async () => {});
  // fast typing: the form has many fields
  const user = userEvent.setup({ delay: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <VacancyForm mode="new" defaults={DEFAULTS} rubric={RUBRIC} companies={COMPANIES} jobRoles={ROLES} onSubmit={onSubmit} {...props} />
    </QueryClientProvider>,
  );
  return { user, onSubmit };
}

// Decision 49: Save and publish / published Save changes ask first; confirm with the dialog's button.
async function confirmIn(user, title, label) {
  const dialog = await screen.findByRole("dialog", { name: title });
  await user.click(within(dialog).getByRole("button", { name: label }));
}

async function set(user, label, value) {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  if (value !== "") {
    await user.click(input);
    await user.paste(value);
  }
}

async function fillCashier(user, { c = "40" } = {}) {
  await user.selectOptions(screen.getByLabelText("Company"), "co-1");
  await user.selectOptions(screen.getByLabelText("Job role"), "r1"); // decision 51
  await set(user, "Job title", "Cashier");
  await user.selectOptions(screen.getByLabelText("Employment type"), "Full-time"); // decision 67
  await set(user, "Description", "Handles payments at the counter.");
  await set(user, "Key responsibilities", "Process payments");
  // decision 50 Part A: click the skills in the bank (browse list, grouped by category)
  await user.click(await screen.findByRole("button", { name: "Cash handling" }));
  await user.click(screen.getByRole("button", { name: "POS system operation" }));
  await set(user, "Slots needed", "2");
  await set(user, "Endorsement count", "3");
  await set(user, "Passing score (%)", "75");
  await set(user, A, "30");
  await set(user, B, "30");
  await set(user, C, c);
}

describe("VacancyForm", () => {
  it("lists each section's items", () => {
    renderForm();
    expect(screen.getByText("Oral Communication/Listening · Customer Relations")).toBeInTheDocument();
  });

  it("shows a live total in the error tone and blocks publishing when weights are 90% (TC-23)", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user, { c: "30" }); // 30 + 30 + 30

    const total = screen.getByRole("status", { name: "Total 90%" });
    expect(total).toHaveClass("text-error");
    expect(screen.getByRole("button", { name: "Save and publish" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Weights must total 100%; now 90%")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("requires the cap to be at least slots × 4 (TC-24)", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await set(user, "Application cap", "6");
    await user.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await screen.findByText("Application cap must be at least 8 (slots × 4)")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("decision 35: Selection Settings heading, short weights text, and no helper lines", () => {
    renderForm();
    expect(screen.getByRole("heading", { name: "Selection Settings" })).toBeInTheDocument();
    expect(screen.getByText("Set how much each section counts. Weights must total 100%.")).toBeInTheDocument();
    // decision 50 Part A: the "One skill per line." hint is gone with the textarea; the picker explains the clicks
    expect(screen.queryByText("One skill per line.")).not.toBeInTheDocument();
    // item 77: a chosen skill can't be picked again; only its × removes it
    expect(
      screen.getByText("Click a skill to add it. A chosen skill can't be picked again; remove it with its ×. Matching reads the skills in this order."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Matching threshold (%)")).toBeInTheDocument();
    for (const removed of [
      /Pipeline settings/,
      /How many applicants move/,
      /Used for resume matching/,
      /e\.g\. Cash handling/,
      /Job title on the first line/,
      /Basic conditions checked/,
      /Below this, applicants/,
      /HR rates all 15/,
    ]) {
      expect(screen.queryByText(removed)).not.toBeInTheDocument();
    }
  });

  it("follows slots × 8 for the cap and slots for the endorsement count until edited", async () => {
    const { user } = renderForm();
    expect(screen.getByLabelText("Application cap")).toHaveValue(8);
    await set(user, "Slots needed", "3");
    expect(screen.getByLabelText("Application cap")).toHaveValue(24);
    expect(screen.getByLabelText("Endorsement count")).toHaveValue(3);
    // decision 35: no computed shortlist line and no cap hint (the cap rule itself is unchanged, see TC-24)
    expect(screen.queryByText(/Shortlist per group/)).not.toBeInTheDocument();
    expect(screen.queryByText(/At least slots × 4/)).not.toBeInTheDocument();

    await set(user, "Application cap", "30");
    await set(user, "Slots needed", "4");
    expect(screen.getByLabelText("Application cap")).toHaveValue(30);
  });

  it("submits the payload with competencies and the publish intent", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    expect(screen.getByRole("status", { name: "Total 100%" })).toHaveClass("text-success");

    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await confirmIn(user, "Publish Cashier?", "Save and publish");

    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    const [payload, options] = onSubmit.mock.calls[0];
    expect(options).toEqual({ publish: true, sendForApproval: false });
    expect(payload).toMatchObject({
      companyId: "co-1",
      jobRoleId: "r1", // decision 51
      jobTitle: "Cashier",
      slotsNeeded: 2,
      applicationCap: 16,
      endorsementCount: 3,
      matchingThreshold: 40,
      passingScore: 75,
      minAge: null,
      genderRequirement: "any",
      minEducationLevel: null,
      skillIds: ["s1", "s2"], // decision 50 Part A: bank skills in the clicked order (no requiredSkills text)
      sectionWeights: [
        { sectionCode: "A", weight: 30 },
        { sectionCode: "B", weight: 30 },
        { sectionCode: "C", weight: 40 },
      ],
    });
    expect(payload).not.toHaveProperty("requiredSkills");
    // Decision 11: no minimum years field, nothing sent
    expect(payload).not.toHaveProperty("minYearsExperience");
    expect(screen.queryByLabelText(/Minimum years/i)).not.toBeInTheDocument();
  });

  it("allows a section at 0% (empty counts as 0)", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await set(user, A, "60");
    await set(user, B, "");
    expect(screen.getByRole("status", { name: "Total 100%" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await confirmIn(user, "Publish Cashier?", "Save and publish");
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].sectionWeights).toEqual([
      { sectionCode: "A", weight: 60 },
      { sectionCode: "B", weight: 0 },
      { sectionCode: "C", weight: 40 },
    ]);
  });

  it("sends no section weights for a draft without any", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await set(user, A, "");
    await set(user, B, "");
    await set(user, C, "");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].sectionWeights).toEqual([]);
  });

  it("decision 49: Save draft saves at once, with no confirm (answer A30)", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][1]).toEqual({ publish: false, sendForApproval: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("decision 49: Save and publish asks first; Cancel sends nothing; confirming sends exactly once", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish Cashier?" });
    expect(dialog).toHaveTextContent("applicants can see it and apply, and VERA invites fitting applicants from the applicant pool");
    expect(dialog).toHaveTextContent("After publishing, only the posting text and a higher application cap can change.");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Job title")).toHaveValue("Cashier");

    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await user.dblClick(within(await screen.findByRole("dialog", { name: "Publish Cashier?" })).getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][1]).toEqual({ publish: true, sendForApproval: false });
  });

  it("decision 49: an invalid form opens no confirm", async () => {
    const { user, onSubmit } = renderForm();
    await set(user, A, "30");
    await set(user, B, "30");
    await set(user, C, "40");
    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(screen.getByLabelText("Job title")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("locks everything but posting text and the cap after publishing (PRD FR-VAC-03)", async () => {
    const vacancy = {
      companyId: "co-1",
      jobTitle: "Cashier",
      jobDescription: "Handles payments.",
      keyResponsibilities: "Process payments",
      deploymentLocation: "Baliuag",
      employmentType: "Full-time",
      requiredSkills: "Cash handling",
      experienceRequirement: null,
      minAge: 18,
      maxAge: 35,
      genderRequirement: "any",
      minEducationLevel: "senior_high",
      minHeightCm: null,
      slotsNeeded: 2,
      applicationCap: 16,
      endorsementCount: 3,
      matchingThreshold: 40,
      passingScore: 75,
      sectionWeights: RUBRIC.map((s, i) => ({ sectionCode: s.sectionCode, sectionName: s.sectionName, weight: [30, 30, 40][i], items: [] })),
    };
    const { user, onSubmit } = renderForm({ mode: "published", vacancy });

    // decision 50 Part A: published = no skill picker; a vacancy made before the bank shows its typed text, not linked
    expect(screen.queryByRole("searchbox", { name: /skills bank/i })).not.toBeInTheDocument();
    expect(screen.getByText("Not linked to the bank")).toBeInTheDocument();
    expect(screen.getByText("Cash handling")).toBeInTheDocument();
    expect(screen.getByLabelText("Passing score (%)")).toBeDisabled();
    expect(screen.getByLabelText(A)).toBeDisabled();
    expect(screen.getByLabelText("Company")).toBeDisabled();
    expect(screen.getByLabelText("Job title")).toBeEnabled();
    expect(screen.getByLabelText("Employment type")).toBeEnabled(); // decision 67: posting text, from the list
    expect(screen.getByLabelText("Employment type")).toHaveValue("Full-time");
    expect(screen.queryByLabelText("Deployment location")).not.toBeInTheDocument(); // decision 67: follows the cities
    expect(screen.getByLabelText("Application cap")).toBeEnabled();

    await set(user, "Application cap", "12");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("The cap can only be raised (now 16)")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); // decision 49: no confirm for an invalid form

    await set(user, "Application cap", "20");
    await set(user, "Job title", "Cashier (Baliuag)");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    // decision 49: Cancel first sends nothing, then confirm
    const confirm = await screen.findByRole("dialog", { name: "Save the changes to Cashier (Baliuag)?" });
    expect(confirm).toHaveTextContent("Applicants see the new posting text right away.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await confirmIn(user, "Save the changes to Cashier (Baliuag)?", "Save changes");
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).toEqual({
      jobTitle: "Cashier (Baliuag)",
      jobDescription: "Handles payments.",
      keyResponsibilities: "Process payments",
      employmentType: "Full-time", // decision 67: no deploymentLocation (locked with the cities)
      applicationCap: 20,
    });
  });

  describe("decision 50 Part A: required skills from the skills bank", () => {
    it("an empty search shows every active skill grouped by category as clickable chips; click adds; item 77: click again adds nothing, only × removes", async () => {
      const { user } = renderForm();
      const browse = await screen.findByRole("region", { name: "Skills in the bank" });
      const customer = await within(browse).findByRole("group", { name: "Customer-facing" });
      expect(within(customer).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cash handling", "Customer service"]);
      expect(within(within(browse).getByRole("group", { name: "Technical" })).getByRole("button", { name: "POS system operation" })).toBeInTheDocument();
      expect(api.list).toHaveBeenCalledWith("/admin/skills/options"); // no search = browse all

      const option = () => within(customer).getByRole("button", { name: "Customer service" });
      expect(option()).toHaveAttribute("aria-pressed", "false");
      expect(option()).not.toHaveAttribute("aria-disabled");
      await user.click(option());
      expect(option()).toHaveAttribute("aria-pressed", "true");
      expect(option()).toHaveAttribute("aria-disabled", "true");
      expect(option()).not.toBeDisabled(); // no native disabled: it stays focusable
      const chosenItems = () => within(screen.getByRole("list", { name: "Chosen skills" })).getAllByRole("listitem").map((li) => li.textContent);
      expect(chosenItems()).toEqual(["Customer service"]);

      await user.click(option()); // again → nothing (was: removed)
      expect(chosenItems()).toEqual(["Customer service"]);
      expect(option()).toHaveAttribute("aria-pressed", "true");
      expect(option()).toHaveAttribute("aria-disabled", "true");

      // only the × in the chosen list removes it; then it can be clicked again
      await user.click(screen.getByRole("button", { name: "Remove Customer service" }));
      expect(screen.queryByRole("list", { name: "Chosen skills" })).not.toBeInTheDocument();
      expect(option()).toHaveAttribute("aria-pressed", "false");
      expect(option()).not.toHaveAttribute("aria-disabled");
      await user.click(option());
      expect(chosenItems()).toEqual(["Customer service"]);
    });

    it("item 77: keyboard: Enter adds an option once, focus stays on it, and Enter or Space again adds nothing", async () => {
      const { user } = renderForm();
      const customer = await within(await screen.findByRole("region", { name: "Skills in the bank" })).findByRole("group", { name: "Customer-facing" });
      const option = within(customer).getByRole("button", { name: "Cash handling" });
      option.focus();
      await user.keyboard("{Enter}");
      const chosenItems = () => within(screen.getByRole("list", { name: "Chosen skills" })).getAllByRole("listitem").map((li) => li.textContent);
      expect(chosenItems()).toEqual(["Cash handling"]);
      expect(document.activeElement).toBe(within(customer).getByRole("button", { name: "Cash handling" }));
      expect(document.activeElement).toHaveAttribute("aria-disabled", "true");

      await user.keyboard("{Enter}");
      await user.keyboard(" ");
      expect(chosenItems()).toEqual(["Cash handling"]);
      expect(document.activeElement).toBe(within(customer).getByRole("button", { name: "Cash handling" }));

      // Tab moves on to the next option as usual, which still adds
      await user.tab();
      expect(document.activeElement).toBe(within(customer).getByRole("button", { name: "Customer service" }));
      await user.keyboard(" ");
      expect(chosenItems()).toEqual(["Cash handling", "Customer service"]);
    });

    it("item 77: Enter in the search box adds nothing and does not submit the form", async () => {
      const { user, onSubmit } = renderForm();
      await fillCashier(user); // a valid form: Enter would have saved it
      const search = screen.getByPlaceholderText("Search the skills bank (skill or other wording)");
      await user.type(search, "Cash handling{Enter}");
      const matches = await screen.findByRole("region", { name: "Matching skills" });
      await waitFor(() => expect(within(matches).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cash handling"]));
      await user.type(search, "{Enter}");
      expect(within(screen.getByRole("list", { name: "Chosen skills" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "Cash handling",
        "POS system operation",
      ]);
      expect(onSubmit).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Save draft" })); // the form itself was valid
      await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
      expect(onSubmit.mock.calls[0][0].skillIds).toEqual(["s1", "s2"]);
    });

    it("item 77: the chosen skills and each category's options are in tidy columns (1 / sm:2 / lg:3), order kept", async () => {
      const { user } = renderForm();
      const browse = await screen.findByRole("region", { name: "Skills in the bank" });
      const customer = await within(browse).findByRole("group", { name: "Customer-facing" });
      const technical = within(browse).getByRole("group", { name: "Technical" });
      for (const group of [customer, technical]) {
        expect(within(group).getByRole("heading")).toBeInTheDocument(); // each group keeps its heading
        expect(within(group).getByRole("list")).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3");
      }
      expect(within(within(customer).getByRole("list")).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cash handling", "Customer service"]);
      await user.click(within(technical).getByRole("button", { name: "POS system operation" }));
      await user.click(within(customer).getByRole("button", { name: "Cash handling" }));
      const chosen = screen.getByRole("list", { name: "Chosen skills" });
      expect(chosen.tagName).toBe("OL");
      expect(chosen).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3");
      expect(within(chosen).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["POS system operation", "Cash handling"]);
    });

    it.each([
      ["vacancy", vacancyFormSchema],
      ["template", templateFormSchema],
    ])("item 77: the %s form schema refuses the same skill twice (as the API)", (_, schema) => {
      const result = schema.safeParse({ skillIds: ["s1", "s1"] });
      expect(result.success).toBe(false);
      expect(result.error.issues).toContainEqual(expect.objectContaining({ path: ["skillIds"], message: "Each skill can be chosen once" }));
      const once = schema.safeParse({ skillIds: ["s1", "s2"] });
      expect(once.error.issues.some((i) => i.path[0] === "skillIds")).toBe(false);
    });

    it("typing searches the bank by name or other wording (server), shown the same way; a chosen chip can be removed", async () => {
      const { user } = renderForm();
      await screen.findByRole("region", { name: "Skills in the bank" });
      await user.type(screen.getByPlaceholderText("Search the skills bank (skill or other wording)"), "till");
      const matches = await screen.findByRole("region", { name: "Matching skills" });
      await waitFor(() => expect(within(matches).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cash handling"]));
      expect(api.list).toHaveBeenCalledWith("/admin/skills/options?search=till");

      await user.click(within(matches).getByRole("button", { name: "Cash handling" }));
      await user.click(screen.getByRole("button", { name: "Remove Cash handling" }));
      expect(screen.queryByRole("list", { name: "Chosen skills" })).not.toBeInTheDocument();
    });

    it("no match and an empty bank say so", async () => {
      const { user } = renderForm();
      await screen.findByRole("region", { name: "Skills in the bank" });
      await user.type(screen.getByPlaceholderText("Search the skills bank (skill or other wording)"), "welding");
      expect(await screen.findByText('No skill or wording matches "welding".')).toBeInTheDocument();
    });

    it("at least one skill is required; the error shows on the picker and nothing is sent", async () => {
      const { user, onSubmit } = renderForm();
      await user.selectOptions(screen.getByLabelText("Company"), "co-1");
      await set(user, "Job title", "Cashier");
      await set(user, "Description", "x");
      await set(user, "Key responsibilities", "x");
      await set(user, "Passing score (%)", "75");
      await user.click(screen.getByRole("button", { name: "Save draft" }));
      expect(await screen.findByText("Choose at least one skill")).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    describe("item 86: the picker's lists scroll in their own boxes", () => {
      const scrollIntoView = vi.fn();
      beforeEach(() => {
        Element.prototype.scrollIntoView = scrollIntoView;
      });
      afterEach(() => {
        delete Element.prototype.scrollIntoView;
        scrollIntoView.mockClear();
      });

      it("the chosen skills sit in a box; the search, its error, the hint and Add a skill to the bank stay outside; a new pick is scrolled into view", async () => {
        const { user } = renderForm();
        await user.selectOptions(screen.getByLabelText("Company"), "co-1");
        await set(user, "Job title", "Cashier");
        await set(user, "Description", "x");
        await set(user, "Key responsibilities", "x");
        await set(user, "Passing score (%)", "75");
        await user.click(screen.getByRole("button", { name: "Save draft" }));
        const error = await screen.findByText("Choose at least one skill");
        expect(error.closest('[data-slot="skill-scroll"]')).toBeNull();

        const customer = await within(await screen.findByRole("region", { name: "Skills in the bank" })).findByRole("group", { name: "Customer-facing" });
        await user.click(within(customer).getByRole("button", { name: "Cash handling" }));
        expect(scrollIntoView).not.toHaveBeenCalled(); // the first pick: the box has just appeared
        await user.click(within(customer).getByRole("button", { name: "Customer service" }));
        expect(scrollIntoView).toHaveBeenCalledOnce();
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
        expect(scrollIntoView.mock.contexts[0]).toHaveTextContent("Customer service");

        const box = screen.getByRole("group", { name: "Chosen skills" });
        expect(box).toHaveAttribute("data-slot", "skill-scroll");
        expect(box).toHaveClass("max-h-64", "overflow-y-auto");
        expect(box).toContainElement(screen.getByRole("list", { name: "Chosen skills" }));
        for (const outside of [
          screen.getByPlaceholderText("Search the skills bank (skill or other wording)"),
          screen.getByText(/Click a skill to add it/),
          screen.getByRole("button", { name: "Add a skill to the bank" }),
        ]) {
          expect(box).not.toContainElement(outside);
        }
      });

      it("the bank: one box for every category (no box per grid), each heading sticky on the bank's background; the 'Only the first' note outside", async () => {
        api.list.mockResolvedValue({ data: BANK, meta: { truncated: true } });
        renderForm();
        const browse = await screen.findByRole("region", { name: "Skills in the bank" });
        const box = await within(browse).findByRole("group", { name: "Skills in the bank" });
        expect(box).toHaveAttribute("data-slot", "skill-scroll");
        expect(box).toHaveClass("max-h-64", "overflow-y-auto");
        expect(browse.querySelectorAll('[data-slot="skill-scroll"]')).toHaveLength(1); // no nested scroll box
        expect(browse).toHaveClass("bg-surface-subtle");
        for (const name of ["Customer-facing", "Technical"]) {
          const group = within(box).getByRole("group", { name });
          const heading = within(group).getByRole("heading", { name });
          expect(heading.tagName).toBe("H4"); // the same element and text as before
          expect(heading).toHaveClass("sticky", "top-0", "z-10", "bg-surface-subtle");
          expect(group.querySelector('[data-slot="skill-scroll"]')).toBeNull();
        }
        const note = screen.getByText("Only the first skills are shown. Type to search the rest.");
        expect(browse).toContainElement(note);
        expect(box).not.toContainElement(note);
      });
    });

    it("a draft made before the bank shows 'Not linked to the bank' with its typed text and must pick from the bank", async () => {
      const vacancy = {
        companyId: "co-1", jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x", deploymentLocation: "",
        employmentType: "Full-time", requiredSkills: "Cash handling\nCounting money", skills: [], skillsLinked: false,
        experienceRequirement: null, minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null,
        minHeightCm: null, slotsNeeded: 2, applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75,
        sectionWeights: [],
      };
      const { user, onSubmit } = renderForm({ mode: "draft", vacancy });
      const notice = screen.getByRole("status", { name: "" });
      expect(notice).toHaveTextContent("Not linked to the bank");
      expect(notice).toHaveTextContent("Choose its skills from the bank before saving.");
      expect(notice).toHaveTextContent("Typed skills: Cash handling Counting money");
      await user.click(screen.getByRole("button", { name: "Save draft" }));
      expect(await screen.findByText("Choose at least one skill")).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("a linked draft starts with its skills chosen, in order (an inactive one is kept and marked)", async () => {
      const vacancy = {
        companyId: "co-1", jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x", deploymentLocation: "",
        employmentType: "Full-time", requiredSkills: "POS system operation\nOld skill", skillsLinked: true, jobRoleId: "r1", jobRoleName: "Cashier",
        skills: [{ skillId: "s2", name: "POS system operation", isActive: true }, { skillId: "s9", name: "Old skill", isActive: false }],
        experienceRequirement: null, minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null,
        minHeightCm: null, slotsNeeded: 2, applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75,
        sectionWeights: [],
      };
      const { user, onSubmit } = renderForm({ mode: "draft", vacancy });
      const chosen = screen.getByRole("list", { name: "Chosen skills" });
      expect(within(chosen).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["POS system operation", "Old skill (inactive)"]);
      await user.click(screen.getByRole("button", { name: "Save draft" }));
      await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
      expect(onSubmit.mock.calls[0][0].skillIds).toEqual(["s2", "s9"]);
    });

    it("+ Add a skill to the bank opens the skill panel; the new skill is added to the vacancy; the vacancy is not submitted", async () => {
      api.post.mockResolvedValue({ skillId: "s7", name: "Barcode scanning", categoryId: "c2", categoryName: "Technical", isActive: true, aliases: [], vacancyCount: 0, vacancies: [] });
      const { user, onSubmit } = renderForm();
      await user.click(screen.getByRole("button", { name: "Add a skill to the bank" }));
      const panel = await screen.findByRole("dialog", { name: "Add skill" });
      await user.type(within(panel).getByLabelText("Skill name"), "Barcode scanning");
      await user.selectOptions(within(panel).getByLabelText("Category"), "c2");
      await user.click(within(panel).getByRole("button", { name: "Add skill" }));
      const confirm = await screen.findByRole("dialog", { name: "Add this skill to the bank?" });
      await user.click(within(confirm).getByRole("button", { name: "Add skill" }));

      await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/skills", { name: "Barcode scanning", aliases: [], categoryId: "c2" }));
      expect(await within(screen.getByRole("list", { name: "Chosen skills" })).findByText("Barcode scanning")).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    });
  });
});

describe("decision 51: job role and Save as a new template", () => {
  const DRAFT = {
    companyId: "co-1", jobRoleId: "r9", jobRoleName: "Bagger", jobTitle: "Bagger", jobDescription: "x", keyResponsibilities: "x",
    deploymentLocation: "", employmentType: "Full-time", requiredSkills: "Cash handling", skillsLinked: true,
    skills: [{ skillId: "s1", name: "Cash handling", isActive: true }], experienceRequirement: null, minAge: null, maxAge: null,
    genderRequirement: "any", minEducationLevel: null, minHeightCm: null, slotsNeeded: 2, applicationCap: 16, endorsementCount: 3,
    matchingThreshold: 40, passingScore: 75, sectionWeights: [],
  };

  it("the job role is required: the error shows at the select and nothing is sent", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await user.selectOptions(screen.getByLabelText("Job role"), "");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Choose a job role")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(within(screen.getByLabelText("Job role")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Select a job role",
      "Cashier",
      "Store Crew",
    ]);
  });

  it("a draft keeps its role when it was deactivated later (shown as inactive); published = the role is locked", () => {
    renderForm({ mode: "draft", vacancy: DRAFT });
    expect(screen.getByLabelText("Job role")).toHaveValue("r9");
    expect(screen.getByRole("option", { name: "Bagger (inactive)" })).toBeInTheDocument();
  });

  it("published: the role select is disabled and no Save as a new template", () => {
    renderForm({ mode: "published", vacancy: { ...DRAFT, sectionWeights: RUBRIC.map((s) => ({ sectionCode: s.sectionCode, weight: 0 })) } });
    expect(screen.getByLabelText("Job role")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save as a new template" })).not.toBeInTheDocument();
  });

  it("Save as a new template saves the role, text, education, weights and skills; never the company or slots; the vacancy is not submitted", async () => {
    api.post.mockResolvedValue({ templateId: "t9", name: "Cashier · standard" });
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await user.selectOptions(screen.getByLabelText("Minimum education (optional)"), "senior_high");
    await user.click(screen.getByRole("button", { name: "Save as a new template" }));
    const dialog = await screen.findByRole("dialog", { name: "Save as a new template?" });
    expect(dialog).toHaveTextContent("The company and slots are never saved.");
    expect(within(dialog).getByRole("button", { name: "Save template" })).toBeDisabled(); // a name first
    await user.type(within(dialog).getByLabelText("Template name"), "Cashier · standard");
    await user.click(within(dialog).getByRole("button", { name: "Save template" }));

    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    const [path, body] = api.post.mock.calls[0];
    expect(path).toBe("/admin/vacancy-templates");
    expect(body).toEqual({
      jobRoleId: "r1",
      name: "Cashier · standard",
      jobDescription: "Handles payments at the counter.",
      keyResponsibilities: "Process payments",
      experienceRequirement: null,
      minEducationLevel: "senior_high",
      sectionWeights: [
        { sectionCode: "A", weight: 30 },
        { sectionCode: "B", weight: 30 },
        { sectionCode: "C", weight: 40 },
      ],
      skillIds: ["s1", "s2"],
      reapply: null, // decision 52: the form uses the client's rule, so the template carries none
    });
    for (const key of ["companyId", "slotsNeeded", "applicationCap", "passingScore", "status"]) expect(body).not.toHaveProperty(key);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Company")).toHaveValue("co-1"); // the form is untouched
  });

  // Decision 68: the button is disabled until the template fields are valid, so the API's other refusals still show here.
  it("Save as a new template shows the API's reason in the dialog (e.g. a template name already used for the role)", async () => {
    const { ApiError } = await import("@/lib/apiClient");
    api.post.mockRejectedValue(
      new ApiError(409, "CONFLICT", "This job role already has a template with this name.", [
        { path: "name", message: "This job role already has a template with this name." },
      ]),
    );
    const { user } = renderForm();
    await fillCashier(user);
    await user.click(screen.getByRole("button", { name: "Save as a new template" }));
    const dialog = await screen.findByRole("dialog", { name: "Save as a new template?" });
    await user.type(within(dialog).getByLabelText("Template name"), "Cashier · standard");
    await user.click(within(dialog).getByRole("button", { name: "Save template" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This job role already has a template with this name.");
  });
});

describe("decision 47: deployment cities", () => {
  const BULACAN = "0301400000";
  const BALIWAG = "0301402000";
  const MALOLOS = "0301410000";

  beforeEach(() => {
    api.get.mockImplementation(async (path) => {
      if (path === "/geo/provinces") return [{ code: BULACAN, name: "Bulacan" }, { code: "0305400000", name: "Pampanga" }];
      if (path === `/geo/provinces/${BULACAN}/cities`) return [{ code: BALIWAG, name: "City of Baliwag" }, { code: MALOLOS, name: "City of Malolos" }];
      if (path === "/admin/skill-categories") return CATEGORIES;
      return undefined;
    });
  });

  async function pickCities(user, ...names) {
    await user.selectOptions(await screen.findByLabelText("Deployment cities (optional)"), BULACAN);
    for (const name of names) await user.click(await screen.findByRole("checkbox", { name }));
  }

  it("province → cities: chips, the location preview follows (decision 67: no input), and the payload sends the codes", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    expect(screen.queryByLabelText("Deployment location")).not.toBeInTheDocument();
    expect(screen.getByText("Any location: applicants from anywhere can pass the prescreen.")).toBeInTheDocument();
    await pickCities(user, "City of Baliwag");
    expect(within(screen.getByRole("list", { name: "Deployment cities" })).getByText("City of Baliwag, Bulacan")).toBeInTheDocument();
    expect(screen.getByText("Applicants see the location as: City of Baliwag, Bulacan")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "City of Malolos" }));
    expect(screen.getByText("Applicants see the location as: City of Baliwag, City of Malolos, Bulacan")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].cityCodes).toEqual([BALIWAG, MALOLOS]);
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("cities");
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("deploymentLocation"); // decision 67: the API writes it
  });

  it("a chip × removes the city: back to Any location, no preview, and nothing typed is ever sent", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await pickCities(user, "City of Baliwag");
    await user.click(screen.getByRole("button", { name: "Remove City of Baliwag, Bulacan" }));
    expect(screen.queryByRole("list", { name: "Deployment cities" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Applicants see the location as/)).not.toBeInTheDocument();
    expect(screen.getByText("Any location: applicants from anywhere can pass the prescreen.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].cityCodes).toEqual([]);
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("deploymentLocation");
  });

  it("a draft starts with its cities; an API error on a code shows at the picker", async () => {
    const vacancy = {
      companyId: "co-1", jobRoleId: "r1", jobRoleName: "Cashier", jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x",
      deploymentLocation: "City of Baliwag, Bulacan", employmentType: "Full-time", requiredSkills: "Cash handling", skillsLinked: true,
      skills: [{ skillId: "s1", name: "Cash handling", isActive: true }],
      cities: [{ cityCode: BALIWAG, cityName: "City of Baliwag", provinceCode: BULACAN, provinceName: "Bulacan" }],
      experienceRequirement: null, minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null, minHeightCm: null,
      slotsNeeded: 2, applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75, sectionWeights: [],
    };
    const { ApiError } = await import("@/lib/apiClient");
    const onSubmit = vi.fn(async () => {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid request", [{ path: "cityCodes.0", message: "Choose cities from the list" }]);
    });
    const user = userEvent.setup({ delay: null });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <VacancyForm mode="draft" vacancy={vacancy} defaults={DEFAULTS} rubric={RUBRIC} companies={COMPANIES} jobRoles={ROLES} onSubmit={onSubmit} />
      </QueryClientProvider>,
    );
    expect(within(screen.getByRole("list", { name: "Deployment cities" })).getByText("City of Baliwag, Bulacan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Choose cities from the list")).toBeInTheDocument();
    expect(onSubmit.mock.calls[0][0].cityCodes).toEqual([BALIWAG]);
  });

  it("published: the cities are shown, not editable, and never sent", async () => {
    const vacancy = {
      companyId: "co-1", jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x", deploymentLocation: "Baliwag",
      employmentType: "Full-time", requiredSkills: "Cash handling", skills: [], skillsLinked: false, experienceRequirement: null,
      cities: [{ cityCode: BALIWAG, cityName: "City of Baliwag", provinceCode: BULACAN, provinceName: "Bulacan" }],
      minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null, minHeightCm: null, slotsNeeded: 2,
      applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75,
      sectionWeights: RUBRIC.map((s) => ({ sectionCode: s.sectionCode, weight: 0 })),
    };
    const { user, onSubmit } = renderForm({ mode: "published", vacancy });
    expect(screen.queryByLabelText("Deployment cities (optional)")).not.toBeInTheDocument();
    expect(screen.getByText("City of Baliwag, Bulacan")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("cityCodes");
  });
});

describe("decision 52: the vacancy's reapply rule", () => {
  const OWN = { waitValue: 6, waitUnit: "month", appliesTo: "not_hired", countsFrom: "application_date", allowEarly: true };
  let effective;

  beforeEach(() => {
    effective = { source: "company", companyName: "Kabayan Mart", rule: OWN };
    api.get.mockImplementation(async (path) => {
      if (path === "/admin/reapply-rules/companies/co-1") return effective;
      if (path === "/admin/skill-categories") return CATEGORIES;
      return undefined;
    });
  });

  it("no company yet: a hint; with a company: 'Using the {client} rule' and its summary; the payload asks for the copy", async () => {
    const { user, onSubmit } = renderForm();
    expect(screen.getByText("Choose a company to see its reapply rule.")).toBeInTheDocument();
    await fillCashier(user);
    expect(await screen.findByText("Using the Kabayan Mart rule")).toBeInTheDocument();
    expect(screen.getByText("6 months after applying · Not hired only · early reapply allowed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].reapply).toEqual({ overridden: false });
  });

  it("a client on the default rule shows 'Using the default rule'", async () => {
    effective = { source: "default", companyName: "Kabayan Mart", rule: { ...OWN, waitValue: 1, waitUnit: "year" } };
    const { user } = renderForm();
    await user.selectOptions(screen.getByLabelText("Company"), "co-1");
    expect(await screen.findByText("Using the default rule")).toBeInTheDocument();
  });

  it("Override for this vacancy opens the fields from the client rule; the payload carries the override; a bad wait is refused", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await user.click(await screen.findByRole("checkbox", { name: "Override for this vacancy" }));
    const wait = screen.getByLabelText("Reapply after");
    expect(wait).toHaveValue(6);
    expect(screen.getByLabelText("Applies to")).toHaveValue("not_hired");
    expect(screen.queryByText("Using the Kabayan Mart rule")).not.toBeInTheDocument();

    await user.clear(wait);
    await user.type(wait, "0");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Use a whole number from 1 to 120")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(wait);
    await user.type(wait, "2");
    await user.selectOptions(screen.getByLabelText("Wait unit"), "year");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].reapply).toEqual({
      overridden: true, waitValue: 2, waitUnit: "year", appliesTo: "not_hired", countsFrom: "application_date", allowEarly: true,
    });
  });

  it("unticking the override goes back to the client rule", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    const box = await screen.findByRole("checkbox", { name: "Override for this vacancy" });
    await user.click(box);
    await user.click(box);
    expect(screen.getByText("Using the Kabayan Mart rule")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].reapply).toEqual({ overridden: false });
  });

  it("published: the stored rule as text (overridden or copied), never sent", async () => {
    const vacancy = {
      companyId: "co-1", jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x", deploymentLocation: "",
      employmentType: "Full-time", requiredSkills: "Cash handling", skills: [], skillsLinked: false, experienceRequirement: null,
      reapply: { ...OWN, overridden: true },
      minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null, minHeightCm: null, slotsNeeded: 2,
      applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75,
      sectionWeights: RUBRIC.map((s) => ({ sectionCode: s.sectionCode, weight: 0 })),
    };
    const { user, onSubmit } = renderForm({ mode: "published", vacancy });
    expect(screen.getByText("6 months after applying · Not hired only · early reapply allowed")).toBeInTheDocument();
    expect(screen.getByText("Overridden for this vacancy.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Override for this vacancy" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("reapply");
  });

  it("Save as a new template carries the rule when the form overrides it", async () => {
    api.post.mockResolvedValue({ templateId: "t9", name: "Cashier · strict" });
    const { user } = renderForm();
    await fillCashier(user);
    await user.click(await screen.findByRole("checkbox", { name: "Override for this vacancy" }));
    await user.click(screen.getByRole("button", { name: "Save as a new template" }));
    const dialog = await screen.findByRole("dialog", { name: "Save as a new template?" });
    await user.type(within(dialog).getByLabelText("Template name"), "Cashier · strict");
    await user.click(within(dialog).getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    expect(api.post.mock.calls[0][1].reapply).toEqual(OWN);
  });
});

// Decision 59: a company that requires client approval (TC-195 onward).
describe("decision 59: client approval in the form", () => {
  const TWO = [
    { companyId: "co-1", companyName: "Kabayan Mart", requiresClientApproval: false },
    { companyId: "co-2", companyName: "Sari Foods", requiresClientApproval: true },
  ];
  const REASON = "Waiting for client approval.";
  const WARNING = "Changing what the client sees takes this vacancy back; send it again for approval.";
  const draft = (companyId, clientApproval) => ({
    vacancyId: "v1", companyId, jobRoleId: "r1", jobRoleName: "Cashier", jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x",
    deploymentLocation: "Baliuag", employmentType: "Full-time", requiredSkills: "Cash handling", skillsLinked: true,
    skills: [{ skillId: "s1", name: "Cash handling", isActive: true }], cities: [],
    experienceRequirement: null, minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null, minHeightCm: null,
    slotsNeeded: 2, applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75,
    sectionWeights: RUBRIC.map((s, i) => ({ sectionCode: s.sectionCode, sectionName: s.sectionName, weight: [30, 30, 40][i], items: [] })),
    clientApproval,
  });
  const approval = (status, required = true) => ({
    required, status, requestedAt: status === "not_sent" ? null : "2026-12-06T01:00:00.000Z", decidedAt: null,
    publishBlockedReason: required && status !== "approved" ? REASON : null, sent: status !== "not_sent", history: [],
  });
  // Decision 68: for a company that requires approval the third button is Save and send for approval (in place of
  // Save and publish) until this draft is approved; it is disabled only while the client already has it (pending).
  const publishButton = () => screen.getByRole("button", { name: "Save and publish" });
  const sendButton = () => screen.getByRole("button", { name: "Save and send for approval" });
  function expectSend() {
    expect(screen.queryByRole("button", { name: "Save and publish" })).not.toBeInTheDocument();
    expect(sendButton()).toBeEnabled();
    expect(sendButton()).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText(REASON)).not.toBeInTheDocument();
  }
  function expectSendBlocked() {
    expect(screen.queryByRole("button", { name: "Save and publish" })).not.toBeInTheDocument();
    expect(sendButton()).toBeDisabled();
    expect(sendButton()).toHaveAttribute("aria-describedby", "save-send-blocked");
    expect(document.getElementById("save-send-blocked")).toHaveTextContent(REASON);
  }
  function expectFree() {
    expect(screen.queryByRole("button", { name: "Save and send for approval" })).not.toBeInTheDocument();
    expect(publishButton()).toBeEnabled();
    expect(publishButton()).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText(REASON)).not.toBeInTheDocument();
  }

  it("new vacancy: switching to a company that requires approval replaces Save and publish with Save and send for approval at once; switching back restores it", async () => {
    const { user, onSubmit } = renderForm({ companies: TWO });
    await fillCashier(user);
    expectFree();
    await user.selectOptions(screen.getByLabelText("Company"), "co-2");
    expectSend();
    await user.selectOptions(screen.getByLabelText("Company"), "co-1");
    expectFree();
    await user.click(publishButton());
    await confirmIn(user, "Publish Cashier?", "Save and publish");
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][1]).toEqual({ publish: true, sendForApproval: false });
  });

  it("unsent draft: both directions too; Save draft still works for the requiring company", async () => {
    const { user, onSubmit } = renderForm({ mode: "draft", vacancy: draft("co-1", approval("not_sent", false)), companies: TWO });
    expectFree();
    expect(screen.getByLabelText("Company")).toBeEnabled();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Company"), "co-2");
    expectSend();
    await user.selectOptions(screen.getByLabelText("Company"), "co-1");
    expectFree();
    await user.selectOptions(screen.getByLabelText("Company"), "co-2");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0]).toEqual([expect.objectContaining({ companyId: "co-2" }), { publish: false, sendForApproval: false }]);
  });

  it("unsent draft of a requiring company: Save and send for approval, the company still changeable", () => {
    renderForm({ mode: "draft", vacancy: draft("co-2", approval("not_sent")), companies: TWO });
    expectSend();
    expect(screen.getByLabelText("Company")).toBeEnabled();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it("pending draft: the warning, Save and send for approval disabled with the reason, the company locked (still sent with Save draft)", async () => {
    const { user, onSubmit } = renderForm({ mode: "draft", vacancy: draft("co-2", approval("pending")), companies: TWO });
    expect(screen.getByRole("note")).toHaveTextContent(WARNING);
    expectSendBlocked();
    expect(screen.getByLabelText("Company")).toBeDisabled();
    expect(screen.getByText("Sent to this client already. Start a new vacancy for another client.")).toBeInTheDocument();
    await user.click(sendButton());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].companyId).toBe("co-2");
    expect(onSubmit.mock.calls[0][1]).toEqual({ publish: false, sendForApproval: false });
  });

  it("approved draft: the warning, Save and publish enabled (no send), the company locked", async () => {
    renderForm({ mode: "draft", vacancy: draft("co-2", approval("approved")), companies: TWO });
    expect(screen.getByRole("note")).toHaveTextContent(WARNING);
    expectFree();
    expect(screen.getByLabelText("Company")).toBeDisabled();
  });

  it("sent back (changes requested): no warning, Save and send for approval enabled, the company locked", () => {
    renderForm({ mode: "draft", vacancy: draft("co-2", approval("changes_requested")), companies: TWO });
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
    expectSend();
    expect(screen.getByLabelText("Company")).toBeDisabled();
  });

  it("the company stopped requiring approval (history kept): Save and publish", () => {
    const off = [TWO[0], { ...TWO[1], requiresClientApproval: false }];
    renderForm({ mode: "draft", vacancy: draft("co-2", approval("changes_requested", false)), companies: off });
    expectFree();
  });

  it("published: only Save changes (no send, no publish, no template)", () => {
    renderForm({ mode: "published", vacancy: { ...draft("co-2", approval("approved")), status: "open" }, companies: TWO });
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
    for (const name of ["Save and send for approval", "Save and publish", "Save draft", "Save as a new template"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("Save and send for approval asks first (names the company); Cancel sends nothing; confirming sends once with sendForApproval", async () => {
    const { user, onSubmit } = renderForm({ companies: TWO });
    await fillCashier(user);
    await user.selectOptions(screen.getByLabelText("Company"), "co-2");
    await user.click(sendButton());
    const dialog = await screen.findByRole("dialog", { name: "Send Cashier to Sari Foods for approval?" });
    expect(dialog).toHaveTextContent(
      "The vacancy is saved as a draft and sent to Sari Foods. The client sees the job details (no applicants or settings) and approves it or asks for changes. You can publish it only after Sari Foods approves it.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Company")).toHaveValue("co-2");

    await user.click(sendButton());
    const again = await screen.findByRole("dialog", { name: "Send Cashier to Sari Foods for approval?" });
    await user.dblClick(within(again).getByRole("button", { name: "Save and send for approval" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0]).toEqual([expect.objectContaining({ companyId: "co-2" }), { publish: false, sendForApproval: true }]);
  });

  it("while both requests run every footer button is disabled and the send button shows the spinner; a second click sends nothing", async () => {
    let finish;
    const onSubmit = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    const { user } = renderForm({ companies: TWO, onSubmit });
    await fillCashier(user);
    await user.selectOptions(screen.getByLabelText("Company"), "co-2");
    await user.click(sendButton());
    await confirmIn(user, "Send Cashier to Sari Foods for approval?", "Save and send for approval");
    await waitFor(() => expect(sendButton()).toBeDisabled());
    expect(sendButton().querySelector(".animate-spin")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save as a new template" })).toBeDisabled();
    await user.click(sendButton());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    finish();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});

// Decision 68: Save as a new template is enabled only when a template can be saved; the footer wraps on phones.
describe("decision 68: Save as a new template readiness and the footer", () => {
  const REASON = "A template needs an active job role, at least one skill and weights that total 100%.";
  const templateButton = () => screen.getByRole("button", { name: "Save as a new template" });

  it("an empty form: disabled with the reason under it", () => {
    renderForm();
    expect(templateButton()).toBeDisabled();
    expect(templateButton()).toHaveAttribute("aria-describedby", "save-template-blocked");
    expect(document.getElementById("save-template-blocked")).toHaveTextContent(REASON);
  });

  it("enables live once the role, a skill and weights of 100% are set; disables again when a weight changes", async () => {
    const { user } = renderForm();
    await user.selectOptions(screen.getByLabelText("Job role"), "r1");
    expect(templateButton()).toBeDisabled();
    await user.click(await screen.findByRole("button", { name: "Cash handling" }));
    expect(templateButton()).toBeDisabled(); // weights still empty
    await set(user, A, "30");
    await set(user, B, "30");
    await set(user, C, "40");
    expect(templateButton()).toBeEnabled();
    expect(templateButton()).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    await set(user, C, "30");
    expect(templateButton()).toBeDisabled();
    expect(screen.getByText(REASON)).toBeInTheDocument();
    await set(user, C, "40");
    await user.selectOptions(screen.getByLabelText("Job role"), "");
    expect(templateButton()).toBeDisabled();
  });

  it("a draft whose role was deactivated later cannot be saved as a template", () => {
    const sectionWeights = RUBRIC.map((s, i) => ({ sectionCode: s.sectionCode, sectionName: s.sectionName, weight: [30, 30, 40][i], items: [] }));
    const vacancy = {
      companyId: "co-1", jobRoleId: "r9", jobRoleName: "Bagger", jobTitle: "Bagger", jobDescription: "x", keyResponsibilities: "x",
      employmentType: "Full-time", requiredSkills: "Cash handling", skillsLinked: true, skills: [{ skillId: "s1", name: "Cash handling", isActive: true }],
      cities: [], experienceRequirement: null, minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null, minHeightCm: null,
      slotsNeeded: 2, applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75, sectionWeights,
    };
    renderForm({ mode: "draft", vacancy });
    expect(screen.getByRole("status", { name: "Total 100%" })).toBeInTheDocument();
    expect(templateButton()).toBeDisabled();
    expect(screen.getByText(REASON)).toBeInTheDocument();
  });

  it("phones: the actions stack (main action on top) and wrap on wider screens; each reason sits right under its button", () => {
    const companies = [{ companyId: "co-2", companyName: "Sari Foods", requiresClientApproval: true }];
    const pending = {
      required: true, status: "pending", requestedAt: "2026-12-06T01:00:00.000Z", decidedAt: null,
      publishBlockedReason: "Waiting for client approval.", sent: true, history: [],
    };
    const vacancy = {
      vacancyId: "v1", companyId: "co-2", jobRoleId: "r9", jobRoleName: "Bagger", jobTitle: "Bagger", jobDescription: "x", keyResponsibilities: "x",
      employmentType: "Full-time", requiredSkills: "", skillsLinked: true, skills: [], cities: [], experienceRequirement: null, minAge: null,
      maxAge: null, genderRequirement: "any", minEducationLevel: null, minHeightCm: null, slotsNeeded: 2, applicationCap: 16,
      endorsementCount: 3, matchingThreshold: 40, passingScore: 75, sectionWeights: [], clientApproval: pending,
    };
    renderForm({ mode: "draft", vacancy, companies });
    const row = screen.getByRole("button", { name: "Save draft" }).parentElement;
    expect(row).toHaveClass("flex", "flex-col-reverse", "sm:flex-row", "sm:flex-wrap", "sm:justify-end");
    expect(templateButton().nextElementSibling).toHaveAttribute("id", "save-template-blocked");
    const send = screen.getByRole("button", { name: "Save and send for approval" });
    expect(send.nextElementSibling).toHaveAttribute("id", "save-send-blocked");
    // DOM order template · Save draft · send; flex-col-reverse puts the send group on top on phones
    expect([...row.children].map((child) => child.textContent)).toEqual([
      `Save as a new template${REASON}`,
      "Save draft",
      "Save and send for approvalWaiting for client approval.",
    ]);
  });
});

// Decision 67: Employment type is a required choice from EMPLOYMENT_TYPES; Job role explains what it is for.
describe("decision 67: employment type and job role", () => {
  const saved = (employmentType) => ({
    companyId: "co-1", jobRoleId: "r1", jobRoleName: "Cashier", jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x",
    deploymentLocation: null, employmentType, requiredSkills: "Cash handling", skillsLinked: true,
    skills: [{ skillId: "s1", name: "Cash handling", isActive: true }], cities: [], experienceRequirement: null,
    minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null, minHeightCm: null, slotsNeeded: 2,
    applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75,
    sectionWeights: RUBRIC.map((s, i) => ({ sectionCode: s.sectionCode, sectionName: s.sectionName, weight: [30, 30, 40][i], items: [] })),
  });
  const OLD_NOTE = 'Saved as "Contract", which is not on the list. Choose an employment type.';

  it("Employment type lists a placeholder and the five types in order; Job role has its helper text", () => {
    renderForm();
    expect(within(screen.getByLabelText("Employment type")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Select an employment type",
      "Full-time",
      "Part-time",
      "Contractual",
      "Project-based",
      "Seasonal",
    ]);
    expect(screen.getByLabelText("Employment type")).toHaveValue("");
    expect(
      screen.getByText("Groups this job for templates, the applicants' Job role filter and reports. The job posting shows the Job title."),
    ).toBeInTheDocument();
  });

  it("the employment type is required: the error shows at the select and nothing is sent", async () => {
    const { user, onSubmit } = renderForm();
    await fillCashier(user);
    await user.selectOptions(screen.getByLabelText("Employment type"), "");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("Choose an employment type")).toBeInTheDocument();
    expect(screen.getByLabelText("Employment type")).toHaveAttribute("aria-invalid", "true");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    ["draft", "Save draft"],
    ["published", "Save changes"],
  ])("a %s whose type is not on the list starts empty, names the old value and saves only after a choice", async (mode, button) => {
    const { user, onSubmit } = renderForm({ mode, vacancy: saved("Contract") });
    expect(screen.getByLabelText("Employment type")).toHaveValue("");
    expect(screen.getByText(OLD_NOTE)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: button }));
    expect(await screen.findByText("Choose an employment type")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText("Employment type"), "Contractual");
    await user.click(screen.getByRole("button", { name: button }));
    if (mode === "published") await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0].employmentType).toBe("Contractual");
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("deploymentLocation");
  });

  it("a listed type starts chosen, without the old-value note", () => {
    renderForm({ mode: "draft", vacancy: saved("Seasonal") });
    expect(screen.getByLabelText("Employment type")).toHaveValue("Seasonal");
    expect(screen.queryByText(/Saved as/)).not.toBeInTheDocument();
  });

  it("no stored type starts empty, without the old-value note", () => {
    renderForm({ mode: "draft", vacancy: saved(null) });
    expect(screen.getByLabelText("Employment type")).toHaveValue("");
    expect(screen.queryByText(/Saved as/)).not.toBeInTheDocument();
  });
});

// Item 72: the form hands its draft to the page (VacancyEdit stores it) and fills a restored draft.
describe("item 72: form draft", () => {
  const restoredValues = () => ({
    ...startValues(DEFAULTS, null),
    companyId: "co-1",
    jobRoleId: "r1",
    jobTitle: "Cashier (draft)",
    employmentType: "Full-time",
    jobDescription: "Handles payments.",
    keyResponsibilities: "Process payments",
    skillIds: ["s9"],
    slotsNeeded: "2",
    applicationCap: "50",
    endorsementCount: "2",
    passingScore: "75",
    weights: { A: "30", B: "30", C: "40" },
  });

  it("every change hands a getter: the values, the chosen skills with names and the template id", async () => {
    const onDraftChange = vi.fn();
    const { user, onSubmit } = renderForm({ onDraftChange, createdFromTemplateId: "t1" });
    await set(user, "Job title", "Cashier");
    await user.click(await screen.findByRole("button", { name: "Cash handling" }));

    await waitFor(() => expect(onDraftChange.mock.lastCall[0]().skills).toEqual([{ skillId: "s1", name: "Cash handling" }]));
    const data = onDraftChange.mock.lastCall[0]();
    expect(data.values).toMatchObject({ jobTitle: "Cashier", skillIds: ["s1"], applicationCap: "8", slotsNeeded: "1" });
    expect(data.createdFromTemplateId).toBe("t1");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("back to the start values → the getter gives null (the draft is removed)", async () => {
    const onDraftChange = vi.fn();
    const { user } = renderForm({ onDraftChange });
    await set(user, "Job title", "Cashier");
    expect(onDraftChange.mock.lastCall[0]()).not.toBeNull();
    await set(user, "Job title", "");
    expect(onDraftChange.mock.lastCall[0]()).toBeNull();
  });

  it("a draft vacancy: null when the fields equal the saved vacancy again", async () => {
    const onDraftChange = vi.fn();
    const vacancy = {
      companyId: "co-1", jobRoleId: "r1", jobRoleName: "Cashier", jobTitle: "Cashier", jobDescription: "x", keyResponsibilities: "x",
      employmentType: "Full-time", skillsLinked: true, skills: [{ skillId: "s1", name: "Cash handling", isActive: true }],
      experienceRequirement: null, minAge: null, maxAge: null, genderRequirement: "any", minEducationLevel: null, minHeightCm: null,
      slotsNeeded: 2, applicationCap: 16, endorsementCount: 3, matchingThreshold: 40, passingScore: 75, sectionWeights: [],
    };
    const { user } = renderForm({ mode: "draft", vacancy, onDraftChange });
    await set(user, "Job title", "Senior cashier");
    expect(onDraftChange.mock.lastCall[0]().values.jobTitle).toBe("Senior cashier");
    await set(user, "Job title", "Cashier");
    expect(onDraftChange.mock.lastCall[0]()).toBeNull();
  });

  it("restored: fills the fields and the stored skill names; nothing is sent", async () => {
    const restored = { values: restoredValues(), skills: [{ skillId: "s9", name: "Barcode scanning", isActive: true }] };
    const { onSubmit } = renderForm({ restored });

    await waitFor(() => expect(screen.getByLabelText("Job title")).toHaveValue("Cashier (draft)"));
    expect(screen.getByLabelText("Company")).toHaveValue("co-1");
    expect(screen.getByLabelText("Application cap")).toHaveValue(50);
    expect(within(screen.getByRole("list", { name: "Chosen skills" })).getByText("Barcode scanning")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Total 100%" })).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("restored: the cap and endorsement count keep the restored numbers when the slots change (they are changed fields)", async () => {
    const { user } = renderForm({ restored: { values: restoredValues(), skills: [] } });
    await waitFor(() => expect(screen.getByLabelText("Application cap")).toHaveValue(50));
    await set(user, "Slots needed", "3");
    expect(screen.getByLabelText("Application cap")).toHaveValue(50);
    expect(screen.getByLabelText("Endorsement count")).toHaveValue(2);
  });

  it("without a restore the cap still follows the slots (unchanged)", async () => {
    const { user } = renderForm({ onDraftChange: vi.fn() });
    await set(user, "Slots needed", "3");
    expect(screen.getByLabelText("Application cap")).toHaveValue(24);
    expect(screen.getByLabelText("Endorsement count")).toHaveValue(3);
  });

  it("restored: Save and publish still asks first; Cancel sends nothing", async () => {
    const restored = { values: restoredValues(), skills: [{ skillId: "s9", name: "Barcode scanning", isActive: true }] };
    const { user, onSubmit } = renderForm({ restored });
    await waitFor(() => expect(screen.getByLabelText("Job title")).toHaveValue("Cashier (draft)"));

    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    const dialog = await screen.findByRole("dialog", { name: "Publish Cashier (draft)?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save and publish" }));
    await confirmIn(user, "Publish Cashier (draft)?", "Save and publish");
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ jobTitle: "Cashier (draft)", skillIds: ["s9"], applicationCap: 50 });
    expect(onSubmit.mock.calls[0][1]).toEqual({ publish: true, sendForApproval: false });
  });
});
