// Dashboard profile card: view → edit → save (FR-PROF-05; TC-15).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { geoResponse } from "@/test/geo";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), patch: vi.fn(), post: vi.fn(async () => []) }, // post: never called since item 88 (no bank lookup)
}));

const { api } = await import("@/lib/apiClient");
const { ProfileCard } = await import("./ProfileCard");
const { DECLARATION_AGREE } = await import("@/components/shared/DeclarationDialog");

// Decision 49: Save changes opens the declaration; tick the box and confirm.
async function confirmDeclaration(user) {
  const declaration = await screen.findByRole("dialog", { name: "Declaration" });
  await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
  await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
}

const PROFILE = {
  applicantId: "a1",
  firstName: "Juan",
  middleName: null,
  lastName: "Dela Cruz",
  suffix: null,
  contactNumber: "0917-123-4567",
  birthdate: "2002-07-10",
  gender: "male",
  heightCm: 172.7,
  addressLine: "Blk 5 Lot 3",
  city: "City of Baliwag",
  province: "Bulacan",
  // decision 46: the PSGC address (src/test/geo.js)
  provinceCode: "0301400000",
  cityCode: "0301402000",
  barangayCode: "0301402002",
  barangay: "Sabang",
  zipCode: "3006",
  educationLevel: "senior_high",
  email: "juan@vera.test",
};

/** The profile, its photo link (decision 48) and the PSGC lists of the address dropdowns (decision 46). */
const routes = (profile = PROFILE, photoUrl = null) => async (path) =>
  geoResponse(path) ?? (path === "/applicant/profile/photo/url" ? { url: photoUrl } : profile);

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
    <QueryClientProvider client={queryClient}>
      <ProfileCard />
    </QueryClientProvider></MemoryRouter>,
  );
}

describe("ProfileCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation(routes());
  });

  it("shows the stored profile read-only", async () => {
    renderCard();
    expect(await screen.findByRole("heading", { name: "Juan Dela Cruz" })).toBeInTheDocument();
    expect(screen.getByLabelText("House number / street")).toHaveValue("Blk 5 Lot 3");
    expect(screen.getByLabelText("House number / street")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it("decision 31/35: initials avatar (first + last name) and no Upload photo in view mode", async () => {
    api.get.mockImplementation(routes({ ...PROFILE, firstName: "Ana Marie", lastName: "Santos" }));
    const { container } = render(
      <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProfileCard />
      </QueryClientProvider></MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Ana Marie Santos" })).toBeInTheDocument();
    expect(screen.getByText("AS")).toBeInTheDocument(); // first + last, not the first two words ("AM")
    expect(screen.getByRole("button", { name: "Edit profile" })).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: "Upload photo" })).not.toBeInTheDocument();
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(0);
    // only the skills (decision 66), the profile, its photo link (decision 48) and the PSGC lists (decision 46) are
    // read; nothing is uploaded
    const reads = api.get.mock.calls.map(([path]) => path).filter((path) => !path.startsWith("/geo/"));
    expect(reads.sort()).toEqual(["/applicant/extracted", "/applicant/profile", "/applicant/profile/photo/url"]);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("decision 48: the header avatar shows the saved photo instead of the initials", async () => {
    api.get.mockImplementation(routes(PROFILE, "https://storage.test/photos/p1/x.jpg"));
    const { container } = render(
      <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProfileCard />
      </QueryClientProvider></MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Juan Dela Cruz" })).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector("img")).toHaveAttribute("src", "https://storage.test/photos/p1/x.jpg"));
    expect(screen.queryByText("JD")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload photo" })).not.toBeInTheDocument();
  });

  it("decision 35: no Upload photo in edit mode either; the initials avatar stays", async () => {
    const user = userEvent.setup();
    renderCard();
    expect(await screen.findByText("JD")).toBeInTheDocument(); // Juan + Dela Cruz
    await user.click(screen.getByRole("button", { name: "Edit profile" }));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    expect(screen.getByText("JD")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload photo" })).not.toBeInTheDocument();
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("locks the Gender and education selects in view mode and unlocks them on Edit profile (S18 C3)", async () => {
    const user = userEvent.setup();
    renderCard();
    expect(await screen.findByRole("heading", { name: "Juan Dela Cruz" })).toBeInTheDocument();

    for (const label of ["Gender", "Highest education level"]) {
      const select = screen.getByLabelText(label);
      expect(select.tagName).toBe("SELECT");
      expect(select).toBeDisabled();
      // decision 39-1: disabled = light gray with readable text (no fading); the view mode keeps the heading colour
      expect(select).toHaveClass("bg-card", "disabled:pointer-events-none", "disabled:cursor-not-allowed", "disabled:bg-surface-subtle");
      expect(select).not.toHaveClass("disabled:opacity-50");
      expect(select.closest("fieldset[disabled]")).toHaveClass("[&_select:disabled]:text-heading", "[&_input:disabled]:text-heading");
    }
    expect(screen.getByLabelText("Gender")).toHaveValue("male");
    expect(screen.getByLabelText("Highest education level")).toHaveValue("senior_high");

    await user.click(screen.getByRole("button", { name: "Edit profile" }));

    expect(screen.getByLabelText("Gender")).toBeEnabled();
    expect(screen.getByLabelText("Highest education level")).toBeEnabled();
  });

  it("edits the address and saves it; the email stays locked (TC-15)", async () => {
    api.patch.mockResolvedValue({ ...PROFILE, addressLine: "45 Mabini St." });
    const user = userEvent.setup();
    renderCard();

    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    expect(screen.getByLabelText("Email")).toBeDisabled();
    const address = screen.getByLabelText("House number / street");
    expect(address).toBeEnabled();
    await user.clear(address);
    await user.type(address, "45 Mabini St.");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await confirmDeclaration(user);

    await waitFor(() => expect(api.patch).toHaveBeenCalledOnce());
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe("/applicant/profile");
    expect(body).toMatchObject({
      addressLine: "45 Mabini St.", provinceCode: "0301400000", cityCode: "0301402000", barangayCode: "0301402002", zipCode: "3006", heightCm: 172.7,
    });
    expect(body).not.toHaveProperty("email");
    expect(body).not.toHaveProperty("city"); // decision 46: the API writes the names from the codes
    expect(body).not.toHaveProperty("province");

    await waitFor(() => expect(screen.getByLabelText("House number / street")).toBeDisabled());
    expect(screen.getByLabelText("House number / street")).toHaveValue("45 Mabini St.");
  });

  it("decision 49: Save changes asks for the declaration; Go back sends nothing; Confirm is off until ticked, then saves once", async () => {
    api.patch.mockResolvedValue({ ...PROFILE, city: "City of Malolos", cityCode: "0301410000", barangayCode: "0301410002", barangay: "Atlag" });
    const user = userEvent.setup();
    renderCard();

    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await screen.findByRole("option", { name: "City of Malolos" });
    await user.selectOptions(screen.getByLabelText("City / municipality"), "0301410000");
    await screen.findByRole("option", { name: "Atlag" });
    await user.selectOptions(screen.getByLabelText("Barangay"), "0301410002");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    let declaration = await screen.findByRole("dialog", { name: "Declaration" });
    expect(declaration).toHaveTextContent("Please confirm before we save your details.");
    expect(declaration).toHaveTextContent(/I hereby declare that all the information I have provided is true/);
    await user.click(within(declaration).getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByLabelText("City / municipality")).toHaveValue("0301410000"); // still editing, nothing lost

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    declaration = await screen.findByRole("dialog", { name: "Declaration" });
    const confirm = within(declaration).getByRole("button", { name: "Confirm and save" });
    expect(confirm).toBeDisabled();
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(api.patch).toHaveBeenCalledOnce());
    expect(api.patch.mock.calls[0][1]).toMatchObject({ cityCode: "0301410000", barangayCode: "0301410002" });
    expect(api.patch.mock.calls[0][1]).toHaveProperty("declarationAccepted", true); // Part B: the API stores it
    await waitFor(() => expect(screen.getByLabelText("City / municipality")).toBeDisabled());
    expect(api.patch).toHaveBeenCalledOnce();
  });

  it("discards changes on Cancel", async () => {
    const user = userEvent.setup();
    renderCard();

    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await screen.findByRole("option", { name: "City of Malolos" });
    await user.selectOptions(screen.getByLabelText("City / municipality"), "0301410000");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.getByLabelText("City / municipality")).toHaveValue("0301402000"));
    expect(screen.getByLabelText("Barangay")).toHaveValue("0301402002");
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("decision 46: the stored address shows in the dropdowns (view mode, disabled) with the ZIP", async () => {
    renderCard();
    await waitFor(() => expect(screen.getByLabelText("Barangay")).toHaveValue("0301402002"));
    expect(screen.getByLabelText("Province")).toHaveValue("0301400000");
    expect(screen.getByLabelText("City / municipality")).toHaveValue("0301402000");
    expect(screen.getByRole("option", { name: "Sabang", selected: true })).toBeInTheDocument();
    expect(screen.getByLabelText("ZIP code")).toHaveValue("3006");
    for (const label of ["Province", "City / municipality", "Barangay", "ZIP code"]) expect(screen.getByLabelText(label)).toBeDisabled();
    expect(screen.queryByText("Complete your address")).not.toBeInTheDocument(); // complete: no banner
  });

  it("decision 46: a new province clears the city and barangay; a new city clears the barangay", async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await screen.findByRole("option", { name: "Sabang" });

    await user.selectOptions(screen.getByLabelText("City / municipality"), "0301410000");
    expect(screen.getByLabelText("Barangay")).toHaveValue(""); // reset
    await screen.findByRole("option", { name: "Atlag" }); // the new city's barangays

    await user.selectOptions(screen.getByLabelText("Province"), "0305400000");
    expect(screen.getByLabelText("City / municipality")).toHaveValue("");
    expect(screen.getByLabelText("Barangay")).toHaveValue("");
    expect(screen.getByLabelText("Barangay")).toBeDisabled(); // until a city is chosen
    await screen.findByRole("option", { name: "Angeles City" }); // HUC under its geographic province

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Choose your city or municipality")).toBeInTheDocument();
    expect(screen.getByText("Choose your barangay")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("decision 46: the ZIP must be 4 digits", async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await user.clear(screen.getByLabelText("ZIP code"));
    await user.type(screen.getByLabelText("ZIP code"), "30a");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Enter your 4-digit ZIP code")).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("decision 46 / A9: an older profile without the PSGC address shows the 'Complete your address' banner", async () => {
    const OLD = { ...PROFILE, city: "Baliuag", provinceCode: null, cityCode: null, barangayCode: null, barangay: null, zipCode: null };
    api.get.mockImplementation(routes(OLD));
    const user = userEvent.setup();
    renderCard();
    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent("Complete your address — choose your province, city or municipality and barangay, and enter your ZIP code.");
    expect(banner).toHaveTextContent("You need it before your next application.");
    expect(screen.getByLabelText("Province")).toHaveValue("");

    await user.click(within(banner).getByRole("button", { name: "Edit profile" }));
    expect(screen.getByLabelText("Province")).toBeEnabled();
    expect(within(screen.getByRole("status")).queryByRole("button", { name: "Edit profile" })).not.toBeInTheDocument();
  });

  it("item 88: edit mode shows '(Required)' (view mode none); a save's 400 lists its fields at the bottom and beside them", async () => {
    const { ApiError } = await import("@/lib/apiClient");
    api.patch.mockRejectedValue(new ApiError(400, "VALIDATION_ERROR", "Some fields are invalid", [{ path: "zipCode", message: "Enter your 4-digit ZIP code" }]));
    const user = userEvent.setup();
    renderCard();
    await screen.findByRole("heading", { name: "Juan Dela Cruz" });
    expect(document.querySelectorAll('[data-slot="required-mark"]')).toHaveLength(0);
    expect(screen.getByLabelText("ZIP code")).not.toHaveAttribute("aria-required");
    await user.click(screen.getByRole("button", { name: "Edit profile" }));
    expect(screen.getByText("ZIP code", { selector: "label" }).parentElement).toHaveTextContent("ZIP code(Required)");
    expect(screen.getByLabelText("ZIP code")).toHaveAttribute("aria-required", "true");
    expect(document.querySelectorAll('[data-slot="required-mark"]')).toHaveLength(11);

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await confirmDeclaration(user);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/^Some fields are invalid: ZIP code$/);
    expect(within(alert).getByRole("button", { name: "ZIP code" })).toBeInTheDocument();
    expect(alert).not.toHaveTextContent("3006"); // never the value
    expect(screen.getByLabelText("ZIP code")).toHaveAccessibleDescription("Enter your 4-digit ZIP code");
  });

  it("shows an error with retry when the profile cannot load", async () => {
    api.get.mockRejectedValue(new Error("Network down"));
    renderCard();
    expect(await screen.findByText("Your profile could not be loaded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("decision 66: the skills are read-only on My Profile", () => {
  const EXTRACTED = { skills: ["Cash handling", "Cashiering"], skillsFromResume: [], educationLevel: "senior_high", contactNumber: "0917-123-4567", email: "juan@vera.test", lowConfidenceWords: [] };
  const withSkills = (extracted) => async (path) => (path === "/applicant/extracted" ? extracted : routes()(path));

  it("no 'Edit extracted data'; the skills as chips without × or Add (item 88: the names only, no lookup); the link to upload a new resume", async () => {
    api.get.mockImplementation(withSkills(EXTRACTED));
    renderCard();
    const skills = await screen.findByRole("region", { name: "Skills" });
    await waitFor(() =>
      expect(within(within(skills).getByRole("list", { name: "Skills" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "Cash handling",
        "Cashiering",
      ]),
    );
    expect(api.post).not.toHaveBeenCalled(); // no POST /applicant/skills/lookup
    // item 77: tidy columns, 2 at most (the card is the wider of two columns)
    expect(within(skills).getByRole("list", { name: "Skills" })).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2");
    expect(within(skills).getByRole("list", { name: "Skills" })).not.toHaveClass("lg:grid-cols-3");
    expect(within(skills).queryByRole("button", { name: /^Remove / })).not.toBeInTheDocument();
    expect(within(skills).queryByLabelText("Add a skill")).not.toBeInTheDocument();
    expect(within(skills).getByRole("link", { name: "Upload a new resume to change your skills or jobs" })).toHaveAttribute("href", "/applicant/documents");
    expect(screen.queryByRole("link", { name: "Edit extracted data" })).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/applicant/review"]')).toBeNull();
    expect(api.get).toHaveBeenCalledWith("/applicant/extracted");
  });

  it("no skills: a line instead of the chips; an error: a message (the profile still shows)", async () => {
    api.get.mockImplementation(withSkills({ ...EXTRACTED, skills: [] }));
    renderCard();
    expect(await screen.findByText("No skills were read from your resume.")).toBeInTheDocument();

    vi.clearAllMocks();
    api.get.mockImplementation(async (path) => {
      if (path === "/applicant/extracted") throw new Error("boom");
      return routes()(path);
    });
    renderCard();
    expect(await screen.findByText("Your skills could not be loaded.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Edit profile" }).length).toBeGreaterThan(0);
  });
});
