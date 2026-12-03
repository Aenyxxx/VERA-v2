// Decision 44 (p2): Review extracted details — skills as chips (add / remove, the MAT-01 one-phrase rules), the words OCR
// was unsure of marked, education and contact; Save → declaration (49) → PUT; loading and error states.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { DECLARATION_AGREE } = await import("@/components/shared/DeclarationDialog");
const { default: ReviewExtracted } = await import("./ReviewExtracted");

const DATA = {
  skills: ["Cash handling", "POS system", "Kabayam inventory"],
  skillsFromResume: ["Cash handling", "POS system", "Kabayam inventory"],
  educationLevel: "senior_high",
  contactNumber: "0917-123-4567",
  email: "juan@vera.test",
  lowConfidenceWords: ["Kabayam"],
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/applicant/review", element: <ReviewExtracted /> },
      { path: "/applicant", element: <p>My Profile</p> },
    ],
    { initialEntries: ["/applicant/review"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), router };
}
const chips = () => within(screen.getByRole("list", { name: "Skills" })).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue(DATA);
});

describe("Review extracted details (decision 44)", () => {
  it("shows the chips, marks the one with an unsure OCR word, and the education and contact", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Review extracted details" })).toBeInTheDocument();
    await screen.findByRole("list", { name: "Skills" });
    expect(api.get).toHaveBeenCalledWith("/applicant/extracted");
    expect(chips()).toEqual(["Cash handling", "POS system", "Kabayam inventory · Check this"]);
    expect(screen.getByRole("note")).toHaveTextContent("was unsure of: Kabayam");
    expect(screen.getByLabelText("Highest education level")).toHaveValue("senior_high");
    expect(screen.getByLabelText("Contact number")).toHaveValue("0917-123-4567");
    expect(screen.getByLabelText("Email")).toBeDisabled();
    expect(screen.getByText("3 of 50 skills · one skill per chip, as it should be matched to jobs.")).toBeInTheDocument();
  });

  it("remove (×) and add one at a time; the rules MAT-01 needs are explained", async () => {
    const { user } = renderPage();
    await screen.findByRole("list", { name: "Skills" });
    await user.click(screen.getByRole("button", { name: "Remove POS system" }));
    expect(chips()).toEqual(["Cash handling", "Kabayam inventory · Check this"]);

    const input = screen.getByLabelText("Add a skill");
    for (const [text, message] of [
      ["Forklift, Inventory", "Add one skill at a time (no commas or semicolons)."],
      ["Go", "A skill needs at least 3 characters."],
      ["cash handling", "This skill is already listed."],
    ]) {
      await user.clear(input);
      await user.type(input, text);
      await user.click(screen.getByRole("button", { name: "Add" }));
      expect(screen.getByText(message)).toBeInTheDocument();
    }
    await user.clear(input);
    await user.type(input, "Forklift operation{Enter}"); // Enter adds too
    expect(chips()).toContain("Forklift operation");
    expect(input).toHaveValue("");
  });

  it("Save → declaration (Go back sends nothing) → PUT with the chips, education and contact → back to My Profile", async () => {
    api.put.mockResolvedValue(DATA);
    const { user, router } = renderPage();
    await screen.findByRole("list", { name: "Skills" });
    await user.click(screen.getByRole("button", { name: "Remove Kabayam inventory" }));
    await user.selectOptions(screen.getByLabelText("Highest education level"), "college_graduate");

    await user.click(screen.getByRole("button", { name: "Save details" }));
    let declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("button", { name: "Go back" }));
    expect(api.put).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save details" }));
    declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/applicant/extracted", {
        skills: ["Cash handling", "POS system"],
        educationLevel: "college_graduate",
        contactNumber: "0917-123-4567",
        declarationAccepted: true,
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
    expect(toast.success).toHaveBeenCalledWith("Your details are saved.");
  });

  it("an invalid contact number stops before the declaration", async () => {
    const { user } = renderPage();
    const contact = await screen.findByLabelText("Contact number");
    await user.clear(contact);
    await user.type(contact, "call me");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("Enter a valid contact number")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
  });

  it("no skills: an empty line instead of the list", async () => {
    api.get.mockResolvedValue({ ...DATA, skills: [], lowConfidenceWords: [] });
    renderPage();
    expect(await screen.findByText("No skills yet. Add the skills you have, one at a time.")).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("loading, then an error with Try again", async () => {
    api.get.mockRejectedValueOnce(new ApiError(500, "INTERNAL", "boom")).mockResolvedValueOnce(DATA);
    const { user } = renderPage();
    expect(screen.getByLabelText("Loading your details")).toBeInTheDocument();
    expect(await screen.findByText("Your details could not be loaded")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("list", { name: "Skills" })).toBeInTheDocument();
  });
});

describe("decision 50 Part B: chips say whether the skills bank knows them", () => {
  it("'Skills bank' for a name hit, '→ Cash handling' for an alias, 'Not in the bank' otherwise", async () => {
    api.get.mockResolvedValue({ ...DATA, skills: ["Cash handling", "Cashiering", "Barista art"], lowConfidenceWords: [] });
    api.post.mockImplementation(async (path, body) => {
      expect(path).toBe("/applicant/skills/lookup");
      const bank = { "Cash handling": ["Cash handling", "name"], Cashiering: ["Cash handling", "alias"] };
      return body.skills.map((text) => ({ text, skillName: bank[text]?.[0] ?? null, via: bank[text]?.[1] ?? null }));
    });
    renderPage();
    await waitFor(() => expect(chips()).toEqual(["Cash handling · Skills bank", "Cashiering → Cash handling", "Barista art · Not in the bank"]));
    expect(api.post).toHaveBeenCalledWith("/applicant/skills/lookup", { skills: ["Cash handling", "Cashiering", "Barista art"] });
  });

  it("without an answer from the lookup the chips show no bank label", async () => {
    api.post.mockRejectedValue(new Error("offline"));
    api.get.mockResolvedValue({ ...DATA, lowConfidenceWords: [] });
    renderPage();
    await screen.findByRole("list", { name: "Skills" });
    expect(chips()).toEqual(["Cash handling", "POS system", "Kabayam inventory"]);
  });
});
