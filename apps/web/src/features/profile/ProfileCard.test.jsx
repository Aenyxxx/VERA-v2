// Dashboard profile card: view → edit → save (FR-PROF-05; TC-15).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), patch: vi.fn() },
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
  city: "Baliuag",
  province: "Bulacan",
  educationLevel: "senior_high",
  email: "juan@vera.test",
};

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ProfileCard />
    </QueryClientProvider>,
  );
}

describe("ProfileCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // decision 48: the header avatar also reads the photo link
    api.get.mockImplementation(async (path) => (path === "/applicant/profile/photo/url" ? { url: null } : PROFILE));
  });

  it("shows the stored profile read-only", async () => {
    renderCard();
    expect(await screen.findByRole("heading", { name: "Juan Dela Cruz" })).toBeInTheDocument();
    expect(screen.getByLabelText("House number / street")).toHaveValue("Blk 5 Lot 3");
    expect(screen.getByLabelText("House number / street")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it("decision 31/35: initials avatar (first + last name) and no Upload photo in view mode", async () => {
    api.get.mockImplementation(async (path) =>
      path === "/applicant/profile/photo/url" ? { url: null } : { ...PROFILE, firstName: "Ana Marie", lastName: "Santos" },
    );
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProfileCard />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "Ana Marie Santos" })).toBeInTheDocument();
    expect(screen.getByText("AS")).toBeInTheDocument(); // first + last, not the first two words ("AM")
    expect(screen.getByRole("button", { name: "Edit profile" })).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: "Upload photo" })).not.toBeInTheDocument();
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(0);
    // only the profile and its photo link are read (decision 48); nothing is uploaded from this card
    expect(api.get.mock.calls.map(([path]) => path).sort()).toEqual(["/applicant/profile", "/applicant/profile/photo/url"]);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("decision 48: the header avatar shows the saved photo instead of the initials", async () => {
    api.get.mockImplementation(async (path) =>
      path === "/applicant/profile/photo/url" ? { url: "https://storage.test/photos/p1/x.jpg" } : PROFILE,
    );
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProfileCard />
      </QueryClientProvider>,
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
    expect(body).toMatchObject({ addressLine: "45 Mabini St.", city: "Baliuag", heightCm: 172.7 });
    expect(body).not.toHaveProperty("email");

    await waitFor(() => expect(screen.getByLabelText("House number / street")).toBeDisabled());
    expect(screen.getByLabelText("House number / street")).toHaveValue("45 Mabini St.");
  });

  it("decision 49: Save changes asks for the declaration; Go back sends nothing; Confirm is off until ticked, then saves once", async () => {
    api.patch.mockResolvedValue({ ...PROFILE, city: "Malolos" });
    const user = userEvent.setup();
    renderCard();

    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await user.clear(screen.getByLabelText("Municipality / city"));
    await user.type(screen.getByLabelText("Municipality / city"), "Malolos");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    let declaration = await screen.findByRole("dialog", { name: "Declaration" });
    expect(declaration).toHaveTextContent("Please confirm before we save your details.");
    expect(declaration).toHaveTextContent(/I hereby declare that all the information I have provided is true/);
    await user.click(within(declaration).getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Municipality / city")).toHaveValue("Malolos"); // still editing, nothing lost

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    declaration = await screen.findByRole("dialog", { name: "Declaration" });
    const confirm = within(declaration).getByRole("button", { name: "Confirm and save" });
    expect(confirm).toBeDisabled();
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(api.patch).toHaveBeenCalledOnce());
    expect(api.patch.mock.calls[0][1]).toMatchObject({ city: "Malolos" });
    expect(api.patch.mock.calls[0][1]).toHaveProperty("declarationAccepted", true); // Part B: the API stores it
    await waitFor(() => expect(screen.getByLabelText("Municipality / city")).toBeDisabled());
    expect(api.patch).toHaveBeenCalledOnce();
  });

  it("discards changes on Cancel", async () => {
    const user = userEvent.setup();
    renderCard();

    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await user.clear(screen.getByLabelText("Municipality / city"));
    await user.type(screen.getByLabelText("Municipality / city"), "Malolos");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByLabelText("Municipality / city")).toHaveValue("Baliuag");
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("shows an error with retry when the profile cannot load", async () => {
    api.get.mockRejectedValue(new Error("Network down"));
    renderCard();
    expect(await screen.findByText("Your profile could not be loaded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
