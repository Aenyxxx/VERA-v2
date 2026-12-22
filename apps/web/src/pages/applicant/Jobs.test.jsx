// Applicant Job Vacancies list + detail (FR-VAC-04, BR-16; TC-26); decision 47 (p5): filters, counts, chips, the
// default province, the outside-your-city warning. Decision 61 (p15): on phones the filters move into a bottom sheet.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn() },
}));

const { api, ApiError } = await import("@/lib/apiClient");
const { default: Jobs } = await import("./Jobs");
const { default: JobDetailPage } = await import("./JobDetailPage");

const CARD = {
  vacancyId: "v1",
  jobTitle: "Cashier",
  summary: "Handles payments at the counter.",
  deploymentLocation: "Baliuag, Bulacan",
  employmentType: "Full-time",
  postedAt: "2026-10-07T01:00:00.000Z",
};
const JOB = {
  vacancyId: "v1",
  jobTitle: "Cashier",
  jobDescription: "Handles payments at the counter.",
  keyResponsibilities: "Process payments\nIssue receipts",
  requiredSkills: "Cash handling\nPOS system operation",
  experienceRequirement: "Cashier\nBalance the cash drawer",
  minYearsExperience: 1,
  minEducationLevel: "senior_high",
  minHeightCm: 150,
  deploymentLocation: "Baliuag, Bulacan",
  employmentType: "Full-time",
  postedAt: "2026-10-07T01:00:00.000Z",
};

function renderAt(path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/applicant/jobs", element: <Jobs /> },
      { path: "/applicant/jobs/:vacancyId", element: <JobDetailPage /> },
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

describe("Job Vacancies (applicant)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue([]); // the applicant's own applications (none)
  });

  it("TC-73 (UI): explains that an ongoing application blocks applying", async () => {
    api.list.mockResolvedValue({ data: [CARD], meta: { total: 1 } });
    api.get.mockResolvedValue([{ applicationId: "a9", vacancyId: "v9", jobTitle: "Store Crew", status: "shortlisted" }]);
    renderAt("/applicant/jobs");
    expect(
      await screen.findByText(/You have an ongoing application for Store Crew. You can apply to another job once it is finished./),
    ).toBeInTheDocument();
  });

  it("shows no notice once the earlier application is final (failed or neutral)", async () => {
    api.list.mockResolvedValue({ data: [CARD], meta: { total: 1 } });
    api.get.mockResolvedValue([{ applicationId: "a9", vacancyId: "v9", jobTitle: "Store Crew", status: "not_hired" }]);
    renderAt("/applicant/jobs");
    await screen.findByRole("heading", { name: "Cashier" });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/applicant/applications"));
    expect(screen.queryByText(/ongoing application/)).not.toBeInTheDocument();
  });

  it("lists open jobs as cards that link to the detail", async () => {
    api.list.mockResolvedValue({ data: [CARD], meta: { total: 1 } });
    renderAt("/applicant/jobs");

    expect(await screen.findByRole("heading", { name: "Cashier" })).toBeInTheDocument();
    expect(screen.getByText("Handles payments at the counter.")).toBeInTheDocument();
    expect(screen.getByText("Baliuag, Bulacan")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View details: Cashier" })).toHaveAttribute("href", "/applicant/jobs/v1");
  });

  it("searches by job title", async () => {
    api.list.mockResolvedValue({ data: [CARD], meta: { total: 1 } });
    const user = userEvent.setup();
    renderAt("/applicant/jobs");
    await screen.findByRole("heading", { name: "Cashier" });

    await user.type(screen.getByLabelText("Search job title"), "cash");
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith("/applicant/vacancies?search=cash&sort=newest&pageSize=100"));
  });

  it("shows empty, no-match, and error states", async () => {
    api.list.mockResolvedValue({ data: [], meta: { total: 0 } });
    const user = userEvent.setup();
    renderAt("/applicant/jobs");
    expect(await screen.findByText("No open jobs right now")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Search job title"), "pilot");
    expect(await screen.findByText("No matches")).toBeInTheDocument();
  });

  it("shows an error state with retry", async () => {
    api.list.mockRejectedValue(new ApiError(500, "INTERNAL", "Something went wrong."));
    renderAt("/applicant/jobs");
    expect(await screen.findByText("Jobs could not be loaded")).toBeInTheDocument();
  });
});

describe("Job detail (applicant)", () => {
  // The detail page loads the job and the applicant's own applications (to show "Applied").
  const serve = (job, applications = []) =>
    api.get.mockImplementation(async (path) => (path === "/applicant/applications" ? applications : job));

  beforeEach(() => vi.clearAllMocks());

  it("shows the description, qualifications, and responsibilities", async () => {
    serve(JOB);
    renderAt("/applicant/jobs/v1");

    expect(await screen.findByRole("heading", { name: "Cashier", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Cash handling")).toBeInTheDocument();
    // item 77: the skills first, as bullets in tidy columns (2 at most), then the other qualifications as bullets
    const qualifications = screen.getByRole("region", { name: "Qualifications" });
    const skills = within(qualifications).getByRole("list", { name: "Required skills" });
    expect(within(skills).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cash handling", "POS system operation"]);
    expect(skills).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "list-disc");
    expect(skills).not.toHaveClass("lg:grid-cols-3");
    expect(within(qualifications).getAllByRole("list")).toHaveLength(2);
    expect(within(qualifications).getAllByRole("list")[0]).toBe(skills);
    expect(within(within(qualifications).getAllByRole("list")[1]).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Education: Senior high school or higher",
      "Height: at least 150 cm",
    ]);
    expect(screen.getByText("Education: Senior high school or higher")).toBeInTheDocument();
    expect(screen.getByText("Height: at least 150 cm")).toBeInTheDocument();
    expect(screen.getByText("Issue receipts")).toBeInTheDocument();
    expect(screen.getByText("Experience: Cashier")).toBeInTheDocument();
    expect(screen.getByText("Balance the cash drawer")).toBeInTheDocument();
    // Decision 11: no minimum years, even if an old API response still sends one; the job has experience text.
    expect(screen.queryByText(/years? of experience/)).not.toBeInTheDocument();
    expect(screen.queryByText("No work experience required")).not.toBeInTheDocument();
  });

  it("decision 60: the description paragraph keeps a readable measure on the full-width page", async () => {
    serve(JOB);
    renderAt("/applicant/jobs/v1");
    await screen.findByRole("heading", { name: "Cashier", level: 1 });

    const description = screen.getByText("Handles payments at the counter.");
    expect(description.tagName).toBe("P");
    expect(description).toHaveClass("max-w-prose", "whitespace-pre-line");
  });

  it("never shows age, gender, or a company, even if the API sent them (TC-26, RA 10911)", async () => {
    serve({
      ...JOB,
      minAge: 18,
      maxAge: 35,
      genderRequirement: "female",
      companyName: "Kabayan Mart",
    });
    renderAt("/applicant/jobs/v1");
    await screen.findByRole("heading", { name: "Cashier", level: 1 });

    const page = document.body.textContent;
    expect(page).not.toMatch(/Kabayan Mart/);
    expect(page).not.toMatch(/\bage\b|18|35/i);
    expect(page).not.toMatch(/female|gender/i);
  });

  it("offers Apply when the applicant has not applied yet (FR-APP-02)", async () => {
    serve(JOB);
    renderAt("/applicant/jobs/v1");
    const apply = await screen.findByRole("button", { name: "Apply" });
    await waitFor(() => expect(apply).toBeEnabled()); // disabled while the applicant's applications load
  });

  it("TC-34 (UI): after applying, the button shows Applied and the current stage instead", async () => {
    serve(JOB, [{ applicationId: "a1", vacancyId: "v1", jobTitle: "Cashier", applicantType: "experienced", status: "waiting_pool" }]);
    renderAt("/applicant/jobs/v1");
    expect(await screen.findByRole("button", { name: "Applied" })).toBeDisabled();
    expect(screen.getByText("Application received")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
  });

  it("TC-73 (UI): Apply is disabled with the reason while another application is ongoing", async () => {
    serve(JOB, [{ applicationId: "a9", vacancyId: "v9", jobTitle: "Store Crew", status: "interview_scheduled" }]);
    renderAt("/applicant/jobs/v1");
    expect(await screen.findByText(/You have an ongoing application for Store Crew/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "See your application" })).toHaveAttribute("href", "/applicant");
  });

  it("TC-82 (UI): a hired applicant cannot apply", async () => {
    serve(JOB, [{ applicationId: "a9", vacancyId: "v9", jobTitle: "Store Crew", status: "hired" }]);
    renderAt("/applicant/jobs/v1");
    expect(await screen.findByText(/You are hired as Store Crew, so you cannot apply to another job./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("says when a job is no longer open", async () => {
    api.get.mockRejectedValue(new ApiError(404, "NOT_FOUND", "This job is no longer open."));
    renderAt("/applicant/jobs/v1");
    expect(await screen.findByText("This job is no longer open")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Job Vacancies" })).toHaveAttribute("href", "/applicant/jobs");
  });

  it("says when 'no experience' is required (blank experience text)", async () => {
    serve({ ...JOB, experienceRequirement: null, minHeightCm: null, minEducationLevel: null });
    renderAt("/applicant/jobs/v1");
    expect(await screen.findByText("No work experience required")).toBeInTheDocument();
    expect(screen.queryByText(/Height:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Education:/)).not.toBeInTheDocument();
  });
});

describe("decision 47: job filters (p5)", () => {
  const BULACAN = "0301400000";
  const PAMPANGA = "0305400000";
  const BALIWAG = "0301402000";
  const MALOLOS = "0301410000";
  // decision 63: the API's place counts already include the jobs open to any location (here 2 listed + 1)
  const FACETS = {
    provinces: [{ code: BULACAN, name: "Bulacan", count: 3 }],
    cities: [{ code: BALIWAG, name: "City of Baliwag", count: 3 }],
    anyLocation: 1,
    total: 5,
    jobRoles: [{ jobRoleId: "r1", name: "Cashier", count: 2 }],
    employmentTypes: [{ value: "Full-time", count: 4 }],
  };
  const ROW = { ...CARD, slotsNeeded: 3, anyLocation: true, postedAt: "2026-10-08T01:00:00.000Z" };
  let rows;
  let profile;
  const lastQuery = () => new URL(api.list.mock.calls.at(-1)[0], "http://x").searchParams;

  beforeEach(() => {
    vi.clearAllMocks();
    rows = [ROW];
    profile = { provinceCode: BULACAN, cityCode: BALIWAG };
    api.get.mockImplementation(async (path) => {
      if (path === "/applicant/profile") return profile;
      if (path === "/geo/provinces") return [{ code: BULACAN, name: "Bulacan" }, { code: PAMPANGA, name: "Pampanga" }];
      if (path === `/geo/provinces/${BULACAN}/cities`) return [{ code: BALIWAG, name: "City of Baliwag" }, { code: MALOLOS, name: "City of Malolos" }];
      return []; // the applicant's applications
    });
    api.list.mockImplementation(async () => ({ data: rows, meta: { total: rows.length, facets: FACETS } }));
  });

  it("starts with the applicant's province: the request, the select, a chip, the city counts and the any-location note", async () => {
    renderAt("/applicant/jobs");
    await screen.findByRole("heading", { name: "Cashier" });
    expect(lastQuery().get("provinceCode")).toBe(BULACAN);
    expect(api.list).toHaveBeenCalledTimes(1); // waited for the profile: no unfiltered request first
    expect(screen.getByLabelText("Province")).toHaveValue(BULACAN);
    expect(screen.getByRole("option", { name: "Bulacan (3)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Pampanga (1)" })).toBeInTheDocument(); // decision 63: no row = anyLocation
    expect(within(screen.getByRole("list", { name: "Active filters" })).getByText("Bulacan")).toBeInTheDocument();
    expect(await screen.findByRole("checkbox", { name: /City of Baliwag/ })).toBeInTheDocument();
    expect(screen.getByLabelText("3 vacancies")).toBeInTheDocument();
    expect(screen.getByLabelText("1 vacancy")).toBeInTheDocument(); // Malolos lists none: only the any-location job (singular)
    expect(screen.queryByLabelText("0 vacancies")).not.toBeInTheDocument();
    expect(screen.getByText("Includes 1 open to any location")).toBeInTheDocument();
    expect(screen.queryByText(/^\+ \d+ vacanc/)).not.toBeInTheDocument(); // the old "+ N …" line is gone
    expect(screen.getByRole("status")).toHaveTextContent("1 vacancy");
  });

  it("decision 63: the any-location note sits under Province and also shows with All provinces; none when N = 0", async () => {
    renderAt("/applicant/jobs?province=any");
    await screen.findByRole("heading", { name: "Cashier" });
    expect(screen.getByLabelText("Province")).toHaveValue("");
    expect(screen.queryByRole("group", { name: "City / Municipality" })).not.toBeInTheDocument();
    const note = screen.getByText("Includes 1 open to any location");
    expect(screen.getByLabelText("Province").parentElement).toContainElement(note);
  });

  it("decision 63: no any-location jobs → no note, and a place without a row shows no count", async () => {
    api.list.mockImplementation(async () => ({ data: rows, meta: { total: rows.length, facets: { ...FACETS, anyLocation: 0 } } }));
    renderAt("/applicant/jobs");
    await screen.findByRole("checkbox", { name: /City of Baliwag/ });
    expect(screen.queryByText(/open to any location/)).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Pampanga" })).toBeInTheDocument();
    expect(screen.getByLabelText("0 vacancies")).toBeInTheDocument(); // Malolos
  });

  it("decision 63: Employment type lists the five fixed types in order, with counts; an old value in the link is ignored", async () => {
    renderAt("/applicant/jobs?type=Full%20time");
    await screen.findByRole("heading", { name: "Cashier" });
    const options = within(screen.getByLabelText("Employment type")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["All types", "Full-time (4)", "Part-time", "Contractual", "Project-based", "Seasonal"]);
    expect(screen.getByLabelText("Employment type")).toHaveValue("");
    expect(lastQuery().get("employmentType")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Active filters" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Bulacan"]);
  });

  it("decision 63: a chosen type with no count still shows as chosen", async () => {
    renderAt("/applicant/jobs?type=Seasonal");
    await screen.findByRole("heading", { name: "Cashier" });
    expect(lastQuery().get("employmentType")).toBe("Seasonal");
    expect(screen.getByLabelText("Employment type")).toHaveValue("Seasonal");
  });

  it("cities, job role, employment type and sort change the request; chips remove them; Clear all shows every province", async () => {
    const user = userEvent.setup();
    renderAt("/applicant/jobs");
    await user.click(await screen.findByRole("checkbox", { name: /City of Baliwag/ }));
    await waitFor(() => expect(lastQuery().get("cityCodes")).toBe(BALIWAG));
    await user.selectOptions(screen.getByLabelText("Job role"), "r1");
    await user.selectOptions(screen.getByLabelText("Employment type"), "Full-time");
    await user.selectOptions(screen.getByLabelText("Sort by"), "title");
    await waitFor(() => {
      const q = lastQuery();
      expect([q.get("provinceCode"), q.get("cityCodes"), q.get("jobRoleId"), q.get("employmentType"), q.get("sort")]).toEqual([
        BULACAN, BALIWAG, "r1", "Full-time", "title",
      ]);
    });
    const chips = screen.getByRole("list", { name: "Active filters" });
    expect(within(chips).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Bulacan", "City of Baliwag", "Cashier", "Full-time"]);

    await user.click(screen.getByRole("button", { name: "Remove City of Baliwag" }));
    await waitFor(() => expect(lastQuery().get("cityCodes")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => {
      const q = lastQuery();
      expect([q.get("provinceCode"), q.get("jobRoleId"), q.get("employmentType")]).toEqual([null, null, null]);
    });
    expect(screen.queryByRole("list", { name: "Active filters" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Province")).toHaveValue(""); // province=any, not the default again
  });

  it("the card shows the location, Any location, slots and the posted date; never a company", async () => {
    rows = [{ ...ROW, companyName: "Kabayan Mart" }];
    renderAt("/applicant/jobs");
    const card = (await screen.findByRole("heading", { name: "Cashier" })).closest("article");
    expect(card).toHaveTextContent("Baliuag, Bulacan");
    expect(card).toHaveTextContent("Any location");
    expect(card).toHaveTextContent("3 slots");
    expect(card).toHaveTextContent("Posted Oct 8, 2026");
    expect(document.body.textContent).not.toMatch(/Kabayan Mart/);
  });

  it("owner: no vacancies in the default province → that message, the count elsewhere, and Show all provinces", async () => {
    rows = [];
    const user = userEvent.setup();
    renderAt("/applicant/jobs");
    expect(await screen.findByText("No open vacancies in Bulacan right now.")).toBeInTheDocument();
    expect(screen.getByText("5 vacancies in other provinces")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show all provinces" }));
    await waitFor(() => expect(lastQuery().get("provinceCode")).toBeNull());
    expect(screen.getByLabelText("Province")).toHaveValue("");
  });

  it("owner: with no vacancies anywhere, the default-province message has no 'other provinces' line", async () => {
    rows = [];
    api.list.mockImplementation(async () => ({ data: [], meta: { total: 0, facets: { ...FACETS, total: 0, provinces: [] } } }));
    renderAt("/applicant/jobs");
    expect(await screen.findByText("No open vacancies in Bulacan right now.")).toBeInTheDocument();
    expect(screen.queryByText(/in other provinces/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show all provinces" })).toBeInTheDocument();
  });

  it("a province the applicant chose (not the default) with no match shows No matches with Clear all", async () => {
    rows = [];
    renderAt(`/applicant/jobs?province=${PAMPANGA}`);
    expect(await screen.findByText("No matches")).toBeInTheDocument();
    expect(screen.queryByText(/No open vacancies in/)).not.toBeInTheDocument();
    expect(lastQuery().get("provinceCode")).toBe(PAMPANGA);
  });

  it("a profile without a province code: no default province", async () => {
    profile = { provinceCode: null };
    renderAt("/applicant/jobs");
    await screen.findByRole("heading", { name: "Cashier" });
    expect(lastQuery().get("provinceCode")).toBeNull();
    expect(screen.queryByRole("list", { name: "Active filters" })).not.toBeInTheDocument();
  });

  it("job detail: 'This job is outside your city' when the API says so; Apply stays available", async () => {
    api.get.mockImplementation(async (path) => (path === "/applicant/applications" ? [] : { ...JOB, outsideYourCity: true }));
    renderAt("/applicant/jobs/v1");
    expect(await screen.findByText("This job is outside your city")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Apply" })).toBeEnabled());
  });

  it("job detail: no warning inside the area or for any location", async () => {
    api.get.mockImplementation(async (path) => (path === "/applicant/applications" ? [] : { ...JOB, outsideYourCity: false, anyLocation: true }));
    renderAt("/applicant/jobs/v1");
    await screen.findByRole("heading", { name: "Cashier", level: 1 });
    expect(screen.queryByText("This job is outside your city")).not.toBeInTheDocument();
  });

  describe("decision 61: phone Filters sheet (p15)", () => {
    // isPhone: every width query matches (below md); otherwise none does (desktop)
    const stubWidth = (isPhone) => {
      window.matchMedia = vi.fn((query) => ({ matches: isPhone, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    };
    const provinceFields = () => document.querySelectorAll("#filter-province");
    afterEach(() => {
      delete window.matchMedia;
    });

    it("phone: no Filters card; the default-province chip and 'Filters, 1 active'; one Province field, only in the sheet", async () => {
      stubWidth(true);
      const user = userEvent.setup();
      renderAt("/applicant/jobs");
      await screen.findByRole("heading", { name: "Cashier" });
      expect(lastQuery().get("provinceCode")).toBe(BULACAN);
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Filters" })).not.toBeInTheDocument();
      expect(within(screen.getByRole("list", { name: "Active filters" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Bulacan"]);
      expect(screen.queryByRole("button", { name: "Clear all" })).not.toBeInTheDocument(); // Clear all is in the sheet
      expect(provinceFields()).toHaveLength(0);
      expect(screen.getByRole("status")).toHaveTextContent("1 vacancy");

      await user.click(screen.getByRole("button", { name: "Filters, 1 active" }));
      const sheet = await screen.findByRole("dialog", { name: "Filters" });
      expect(provinceFields()).toHaveLength(1);
      expect(sheet).toContainElement(provinceFields()[0]);
    });

    it("the sheet holds the four fields; a city sends cityCodes and adds a chip; 'Show N vacancies' (meta.total) closes it", async () => {
      stubWidth(true);
      api.list.mockImplementation(async () => ({ data: rows, meta: { total: 7, facets: FACETS } }));
      const user = userEvent.setup();
      renderAt("/applicant/jobs");
      await screen.findByRole("heading", { name: "Cashier" });
      await user.click(screen.getByRole("button", { name: "Filters, 1 active" }));
      const sheet = await screen.findByRole("dialog", { name: "Filters" });
      expect(within(sheet).getByLabelText("Province")).toHaveValue(BULACAN);
      expect(within(sheet).getByRole("group", { name: "City / Municipality" })).toBeInTheDocument();
      expect(within(sheet).getByLabelText("Job role")).toBeInTheDocument();
      expect(within(sheet).getByLabelText("Employment type")).toBeInTheDocument();

      await user.click(await within(sheet).findByRole("checkbox", { name: /City of Baliwag/ }));
      await waitFor(() => expect(lastQuery().get("cityCodes")).toBe(BALIWAG));
      // the page behind the open sheet is hidden from assistive technology
      const chips = screen.getByRole("list", { name: "Active filters", hidden: true });
      expect(within(chips).getAllByRole("listitem", { hidden: true }).map((li) => li.textContent)).toEqual(["Bulacan", "City of Baliwag"]);

      await user.click(within(sheet).getByRole("button", { name: "Show 7 vacancies" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Filters, 2 active" })).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("7 vacancies");
    });

    it("Clear all in the sheet: province=any and no city, role or type; the sheet stays open with nothing to clear", async () => {
      stubWidth(true);
      const user = userEvent.setup();
      const router = renderAt(`/applicant/jobs?city=${BALIWAG}&role=r1&type=Full-time`);
      await screen.findByRole("heading", { name: "Cashier" });
      await user.click(screen.getByRole("button", { name: "Filters, 4 active" }));
      const sheet = await screen.findByRole("dialog", { name: "Filters" });
      await user.click(within(sheet).getByRole("button", { name: "Clear all" }));
      await waitFor(() => {
        const q = lastQuery();
        expect([q.get("provinceCode"), q.get("cityCodes"), q.get("jobRoleId"), q.get("employmentType")]).toEqual([null, null, null, null]);
      });
      expect(Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ province: "any" });
      expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
      expect(within(sheet).getByRole("button", { name: "Clear all" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Filters, 0 active", hidden: true })).toBeInTheDocument();
      expect(within(sheet).getByLabelText("Province")).toHaveValue("");
    });

    it("desktop: the Filters card and its Clear all, no Filters button; one Province field", async () => {
      stubWidth(false);
      renderAt("/applicant/jobs");
      await screen.findByRole("heading", { name: "Cashier" });
      expect(screen.getByRole("complementary", { name: "Filters" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Filters, \d+ active$/ })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Clear all" })).toBeInTheDocument();
      expect(provinceFields()).toHaveLength(1);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  describe("decision 61: the count line names the chosen cities (p15)", () => {
    const PULILAN = "0301418000";

    it("the default province alone: the plain count, never the province", async () => {
      renderAt("/applicant/jobs");
      await screen.findByRole("heading", { name: "Cashier" });
      expect(lastQuery().get("provinceCode")).toBe(BULACAN);
      expect(within(screen.getByRole("list", { name: "Active filters" })).getByText("Bulacan")).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(/^1 vacancy$/);
    });

    it("a province the applicant chose, no city: still the plain count, never the province", async () => {
      renderAt(`/applicant/jobs?province=${PAMPANGA}`);
      await screen.findByRole("heading", { name: "Cashier" });
      expect(lastQuery().get("provinceCode")).toBe(PAMPANGA);
      expect(screen.getByRole("status")).toHaveTextContent(/^1 vacancy$/);
    });

    it("chosen cities in the chosen order; a third → 'and 1 more'; never a company, even when the API row has one", async () => {
      rows = [{ ...ROW, companyName: "Kabayan Mart" }, { ...ROW, vacancyId: "v2", jobTitle: "Store Crew", companyName: "ClayGo" }];
      const base = api.get.getMockImplementation();
      api.get.mockImplementation(async (path) =>
        path === `/geo/provinces/${BULACAN}/cities`
          ? [{ code: BALIWAG, name: "City of Baliwag" }, { code: MALOLOS, name: "City of Malolos" }, { code: PULILAN, name: "Pulilan" }]
          : base(path),
      );
      const user = userEvent.setup();
      renderAt(`/applicant/jobs?city=${MALOLOS}&city=${BALIWAG}`);
      await screen.findByRole("heading", { name: "Cashier" });
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^2 vacancies in City of Malolos, City of Baliwag$/));

      await user.click(await screen.findByRole("checkbox", { name: /Pulilan/ }));
      await waitFor(() => expect(lastQuery().getAll("cityCodes").join(",")).toContain(PULILAN));
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^2 vacancies in City of Malolos, City of Baliwag and 1 more$/));
      expect(screen.getByRole("status")).not.toHaveTextContent(/Kabayan|ClayGo|Bulacan/);
      expect(document.body.textContent).not.toMatch(/Kabayan Mart|ClayGo/);
    });

    it("decision 63: with one city ticked, the count line and that city's count agree (both include any location)", async () => {
      // the API: Baliwag lists 2 jobs, 1 more is open to any location → its count and the list total are both 3
      api.list.mockImplementation(async (path) => {
        const cityChosen = new URL(path, "http://x").searchParams.get("cityCodes") === BALIWAG;
        const data = cityChosen ? [ROW, { ...ROW, vacancyId: "v2" }, { ...ROW, vacancyId: "v3" }] : rows;
        return { data, meta: { total: data.length, facets: FACETS } };
      });
      const user = userEvent.setup();
      renderAt("/applicant/jobs");
      await user.click(await screen.findByRole("checkbox", { name: /City of Baliwag/ }));
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^3 vacancies in City of Baliwag$/));
      const baliwag = screen.getByRole("checkbox", { name: /City of Baliwag/ }).closest("label");
      expect(within(baliwag).getByLabelText("3 vacancies")).toBeInTheDocument();
    });
  });
});

// Item 79: "Recommended for you" first (the API's order and meta.recommended), the no-skills line, and on the job page a
// check on each skill the applicant has (same text, same order). Item 88: no card has a "Matches N of M" line any more.
describe("item 79: recommended for you", () => {
  const REC = { ...CARD, vacancyId: "r1", jobTitle: "Cashier", matchedSkillCount: 2, requiredSkillCount: 3, companyName: "Kabayan Mart" };
  const REC_ONE = { ...CARD, vacancyId: "r2", jobTitle: "Bagger", matchedSkillCount: 1, requiredSkillCount: 1 };
  const OTHER = { ...CARD, vacancyId: "o1", jobTitle: "Store Crew", matchedSkillCount: 0, requiredSkillCount: 4 };
  const PRE_BANK = { ...CARD, vacancyId: "o2", jobTitle: "Utility", matchedSkillCount: 0, requiredSkillCount: 0 };
  const serveList = (data, meta) => api.list.mockResolvedValue({ data, meta: { total: data.length, ...meta } });
  const titles = (region) => within(region).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
  const NO_SKILLS = "Upload a resume with your skills to see jobs recommended for you.";

  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue([]); // the profile and the applicant's applications
  });

  it("two groups in the API's order, Recommended for you then Other jobs; every job listed; the count line unchanged", async () => {
    serveList([REC, REC_ONE, OTHER, PRE_BANK], { recommended: 2, hasSkills: true });
    renderAt("/applicant/jobs");
    const recommended = await screen.findByRole("region", { name: "Recommended for you" });
    const other = screen.getByRole("region", { name: "Other jobs" });
    expect(within(recommended).getByRole("heading", { level: 2, name: "Recommended for you" })).toBeInTheDocument();
    expect(within(other).getByRole("heading", { level: 2, name: "Other jobs" })).toBeInTheDocument();
    expect(recommended.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(titles(recommended)).toEqual(["Cashier", "Bagger"]);
    expect(titles(other)).toEqual(["Store Crew", "Utility"]); // a pre-bank job (0 of 0) is an other job
    expect(screen.getByRole("status")).toHaveTextContent(/^4 vacancies$/);
    expect(screen.queryByText(NO_SKILLS)).not.toBeInTheDocument();
  });

  it("item 88: no card says 'Matches N of M required skills', recommended or not; the groups keep their jobs and order; no percentage, score or company", async () => {
    serveList([REC, REC_ONE, OTHER, PRE_BANK], { recommended: 2, hasSkills: true });
    renderAt("/applicant/jobs");
    const card = (title) => screen.getByRole("heading", { name: title }).closest("article");
    await screen.findByRole("heading", { name: "Cashier" });
    for (const title of ["Cashier", "Bagger", "Store Crew", "Utility"]) {
      expect(card(title)).not.toHaveTextContent(/Matches|required skill/);
    }
    expect(screen.queryByText(/Matches \d+ of \d+/)).not.toBeInTheDocument();
    expect(titles(screen.getByRole("region", { name: "Recommended for you" }))).toEqual(["Cashier", "Bagger"]);
    expect(titles(screen.getByRole("region", { name: "Other jobs" }))).toEqual(["Store Crew", "Utility"]);
    for (const name of ["Recommended for you", "Other jobs"]) {
      expect(screen.getByRole("region", { name }).textContent).not.toMatch(/%|score|percent/i);
    }
    expect(document.body.textContent).not.toMatch(/Kabayan Mart/);
  });

  it("only the API decides the groups: a page that starts mid-list (only other jobs) shows Other jobs alone", async () => {
    serveList([OTHER, PRE_BANK], { recommended: 3, hasSkills: true }); // the 3 recommended are on earlier pages
    renderAt("/applicant/jobs");
    expect(await screen.findByRole("region", { name: "Other jobs" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Recommended for you" })).not.toBeInTheDocument();
  });

  it("no recommended job (meta.recommended 0): one plain list as before, no group headings, the titles stay h2; no line", async () => {
    serveList([OTHER, PRE_BANK], { recommended: 0, hasSkills: true }); // skills, none matching
    renderAt("/applicant/jobs");
    expect(await screen.findByRole("heading", { name: "Store Crew", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Utility", level: 2 })).toBeInTheDocument();
    expect(screen.queryByText("Recommended for you")).not.toBeInTheDocument();
    expect(screen.queryByText("Other jobs")).not.toBeInTheDocument();
    expect(screen.queryByText(NO_SKILLS)).not.toBeInTheDocument();
  });

  it("decision E: without any skill, one line above the list; the jobs are all still listed", async () => {
    serveList([OTHER, PRE_BANK], { recommended: 0, hasSkills: false });
    renderAt("/applicant/jobs");
    const line = await screen.findByText(NO_SKILLS);
    const firstCard = screen.getByRole("heading", { name: "Store Crew" });
    expect(line.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Utility" })).toBeInTheDocument();
  });

  it("an older answer without hasSkills shows no line", async () => {
    serveList([CARD], {});
    renderAt("/applicant/jobs");
    await screen.findByRole("heading", { name: "Cashier", level: 2 });
    expect(screen.queryByText(NO_SKILLS)).not.toBeInTheDocument();
  });

  describe("job page", () => {
    const serveJob = (job) => api.get.mockImplementation(async (path) => (path === "/applicant/applications" ? [] : job));
    const skillItems = () => within(screen.getByRole("list", { name: "Required skills" })).getAllByRole("listitem");

    it("a check (+ '(you have this skill)' for screen readers) on each skill the applicant has; same text, same order", async () => {
      serveJob({ ...JOB, requiredSkills: "Cash handling\nPOS system operation\nCustomer service", skillsYouHave: ["Cash handling", "customer service"] });
      renderAt("/applicant/jobs/v1");
      await screen.findByRole("heading", { name: "Cashier", level: 1 });
      const items = skillItems();
      expect(items.map((li) => li.textContent)).toEqual([
        "Cash handling (you have this skill)",
        "POS system operation",
        "Customer service (you have this skill)",
      ]);
      expect(items.map((li) => li.textContent.replace(" (you have this skill)", ""))).toEqual(["Cash handling", "POS system operation", "Customer service"]);
      for (const index of [0, 2]) {
        expect(items[index].querySelector("svg")).toHaveAttribute("aria-hidden", "true");
        expect(within(items[index]).getByText("(you have this skill)")).toHaveClass("sr-only");
      }
      expect(items[1].querySelector("svg")).toBeNull();
    });

    it("no skill of the applicant (or an older answer without skillsYouHave): no checks", async () => {
      serveJob({ ...JOB, skillsYouHave: [] });
      renderAt("/applicant/jobs/v1");
      await screen.findByRole("heading", { name: "Cashier", level: 1 });
      expect(skillItems().map((li) => li.textContent)).toEqual(["Cash handling", "POS system operation"]);
      expect(screen.queryByText("(you have this skill)")).not.toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/%|score/i);
    });
  });
});
