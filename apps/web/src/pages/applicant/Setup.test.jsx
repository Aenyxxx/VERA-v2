// First-time setup: upload → pre-filled card (TC-12) → confirm (TC-13).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { geoResponse } from "@/test/geo";

const auth = { session: { user: { id: "u1" } }, loading: false, signOut: vi.fn() };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
// decision 48: jsdom cannot decode images or draw on a canvas, so the browser-side preparation is mocked
vi.mock("@/features/profile/photo", async (importOriginal) => ({ ...(await importOriginal()), preparePhoto: vi.fn() }));
vi.mock("sonner", async (importOriginal) => ({
  ...(await importOriginal()),
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() }, // item 87: + info
}));

const { api, ApiError } = await import("@/lib/apiClient");
const { default: Setup } = await import("./Setup");
const { DECLARATION_AGREE } = await import("@/components/shared/DeclarationDialog");
const { preparePhoto } = await import("@/features/profile/photo");
const { toast } = await import("sonner");
const { PHOTO_ERRORS } = await import("@vera/shared");
const { AuthContext } = await import("@/hooks/authContext");
const { DRAFT_FORMS, draftKey, readDraft, writeDraft } = await import("@/lib/formDrafts");
const { ALREADY_SAVED, CHECK_AGAIN_NOTE, RESUME_NOT_FOUND, SETUP_DRAFT_TEXT } = await import("./Setup");

const PREPARED = { blob: new Blob(["jpg"], { type: "image/jpeg" }), previewUrl: "blob:photo-preview" };
const photoFile = (bytes = 200, type = "image/png") => new File([new Uint8Array(bytes)], "me.png", { type });

const requirementsCard = () => screen.findByRole("dialog", { name: "Photo requirements" });
const cardClosed = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Photo requirements" })).not.toBeInTheDocument());

// Item 78: Upload photo → the Photo requirements card → Choose photo (opens the hidden input) → the file is picked.
async function choosePhoto(user, file) {
  await user.click(await screen.findByRole("button", { name: "Upload photo" }));
  await user.click(within(await requirementsCard()).getByRole("button", { name: "Choose photo" }));
  await cardClosed();
  await user.upload(screen.getByLabelText("Choose a profile photo"), file);
}

const PARSED = {
  profile: {
    firstName: "JUAN",
    middleName: "",
    lastName: "DELA CRUZ",
    suffix: "",
    email: "juan@vera.test",
    contactNumber: "0917-123-4567",
    birthdate: "2000-01-15",
    gender: "male",
    heightCm: 172.7,
    addressLine: "Blk 5 Lot 3, Brgy. San Jose",
    city: "Baliuag",
    province: "Bulacan",
    // decision 46: the API matched the extracted names (Bulacan → City of Baliwag); barangay and ZIP are typed
    provinceCode: "0301400000",
    cityCode: "0301402000",
    educationLevel: "senior_high",
  },
  warnings: ["no dates found in experience (years counted as 0)"],
  fileName: "Juan_Resume.pdf",
  yearsExperience: 0,
};

// Item 72: `userId` provides the signed-in session the draft is keyed by; without it the page keeps no draft.
function renderSetup({ userId } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/applicant/setup", element: <Setup /> },
      { path: "/applicant", element: <p>Dashboard</p> },
    ],
    { initialEntries: ["/applicant/setup"] },
  );
  const page = (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  render(userId ? <AuthContext.Provider value={{ session: { user: { id: userId } }, loading: false }}>{page}</AuthContext.Provider> : page);
  return { router, queryClient };
}

const resumePdf = () => new File([new Uint8Array(500)], "Juan_Resume.pdf", { type: "application/pdf" });

/** Runs `fn` with URL.createObjectURL / revokeObjectURL stubbed, then puts the originals back. */
async function withObjectUrls(fn) {
  const original = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
  const stubs = { createObjectURL: vi.fn(() => "blob:photo-preview"), revokeObjectURL: vi.fn() };
  Object.assign(URL, stubs);
  try {
    await fn(stubs);
  } finally {
    Object.assign(URL, original);
  }
}

/** Decision 46: the barangay and ZIP the resume does not give (the province and city are pre-selected). */
async function completeAddress(user) {
  await screen.findByRole("option", { name: "Sabang" }); // the pre-selected city's barangays have loaded
  await user.selectOptions(screen.getByLabelText("Barangay"), "0301402002");
  await user.type(screen.getByLabelText("ZIP code"), "3006");
}

describe("Setup page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // /me, plus the PSGC lists of the address dropdowns (decision 46)
    api.get.mockImplementation(
      async (path) => geoResponse(path) ?? { userId: "u1", email: "juan@vera.test", role: "applicant", hasProfile: false },
    );
  });

  it("decision 60 (audit L1): the page wrapper has no max-width cap (was max-w-4xl)", async () => {
    renderSetup();
    const heading = await screen.findByRole("heading", { name: "Set up your profile", level: 1 });
    const wrapper = screen.getByRole("list", { name: "Setup steps" }).parentElement; // the page's own wrapper
    expect(wrapper).toContainElement(heading);
    expect(wrapper.className).not.toMatch(/max-w-/);
    expect(wrapper).not.toHaveClass("mx-auto");
  });

  it("uploads the resume and shows the pre-filled profile with the computed age (TC-12)", async () => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup();

    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());

    expect(await screen.findByLabelText("First name")).toHaveValue("JUAN");
    const [path, body] = api.post.mock.calls[0];
    expect(path).toBe("/applicant/resume/parse");
    expect(body.get("resume").name).toBe("Juan_Resume.pdf");

    expect(screen.getByLabelText("Last name")).toHaveValue("DELA CRUZ");
    expect(screen.getByLabelText("Birthday")).toHaveValue("2000-01-15");
    expect(Number(screen.getByLabelText("Age").value)).toBeGreaterThanOrEqual(26);
    expect(screen.getByLabelText("Highest education level")).toHaveValue("senior_high");
    expect(screen.getByLabelText("Email")).toHaveValue("juan@vera.test");
    expect(screen.getByText(/no dates found in experience/)).toBeInTheDocument();
  });

  it("decision 35: short texts, no '(optional)' on Contact number and Height, and white inputs", async () => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup();
    expect(screen.getByText("Upload your resume to get started.")).toBeInTheDocument();
    expect(screen.queryByText(/VERA fills in your profile/)).not.toBeInTheDocument();

    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    expect(await screen.findByText("Check your profile and fill in any missing fields.")).toBeInTheDocument();
    expect(screen.queryByText(/Fields we could not find/)).not.toBeInTheDocument();
    expect(screen.queryByText("Juan_Resume.pdf")).not.toBeInTheDocument();

    // label change only: both stay optional (TC-13 confirms with a blank middle name; see the empty-fields test)
    expect(screen.getByLabelText("Contact number")).toHaveValue("0917-123-4567");
    expect(screen.getByLabelText("Height in cm")).toHaveValue(172.7);
    expect(screen.queryByText(/Contact number \(optional\)|Height in cm \(optional\)/)).not.toBeInTheDocument();

    // decision 39-1: editable fields white with the normal border, no autofill tint, no gray in OS dark mode
    for (const label of ["First name", "Contact number"]) {
      const field = screen.getByLabelText(label);
      expect(field).toBeEnabled();
      expect(field).toHaveClass("bg-card", "border-input", "autofill:shadow-[inset_0_0_0_1000px_var(--color-card)]");
      expect(field).not.toHaveClass("disabled:opacity-50", "dark:bg-input/30");
    }
    // decision 39-1 (amends 35-3): Age and Email are disabled, so light gray with readable text (not faded, not white)
    for (const label of ["Age", "Email"]) {
      const field = screen.getByLabelText(label);
      expect(field).toBeDisabled();
      expect(field).toHaveClass("border-input", "disabled:bg-surface-subtle", "disabled:text-muted-foreground");
      expect(field).not.toHaveClass("disabled:opacity-50", "disabled:opacity-100", "dark:bg-card", "dark:bg-input/30");
    }
  });

  it("decision 48 (was 35): the chosen photo is prepared and previewed in the avatar; nothing is sent before Confirm", async () => {
    await withObjectUrls(async ({ revokeObjectURL }) => {
      preparePhoto.mockResolvedValue(PREPARED);
      api.post.mockResolvedValueOnce(PARSED);
      const user = userEvent.setup();
      renderSetup();
      await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
      expect(await screen.findByText("JD")).toBeInTheDocument(); // initials of JUAN DELA CRUZ

      const picker = screen.getByLabelText("Choose a profile photo");
      expect(picker).toHaveAttribute("type", "file");
      expect(picker).toHaveAttribute("accept", "image/jpeg,image/png");
      expect(screen.getByText("JPG or PNG · up to 2 MB · at least 400 × 400 px. Saved with your profile.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Upload photo" })).toBeEnabled();

      const file = photoFile();
      await choosePhoto(user, file);
      expect(await screen.findByRole("img", { name: "Profile photo preview" })).toHaveAttribute("src", "blob:photo-preview");
      expect(preparePhoto).toHaveBeenCalledWith(file);
      expect(screen.queryByText("JD")).not.toBeInTheDocument();

      // nothing uploaded or saved yet: the only calls are the resume parse and the /me read
      expect(api.post).toHaveBeenCalledTimes(1);
      expect(api.post.mock.calls[0][0]).toBe("/applicant/resume/parse");
      expect(api.put).not.toHaveBeenCalled();
      expect(api.get.mock.calls.every(([path]) => path === "/me" || path.startsWith("/geo/"))).toBe(true); // + PSGC lists (46)

      // Remove (local) brings the initials back and frees the preview
      await user.click(screen.getByRole("button", { name: "Remove" }));
      expect(screen.getByText("JD")).toBeInTheDocument();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:photo-preview");
    });
  });

  it("decision 48: the picker refuses a wrong type, a file over 2 MB, and a photo under 400 × 400 px", async () => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup({ applyAccept: false }); // let the wrong files reach the handler
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    const picker = await screen.findByLabelText("Choose a profile photo");

    await choosePhoto(user, resumePdf());
    expect(screen.getByText(PHOTO_ERRORS.TYPE)).toBeInTheDocument();
    expect(picker).toHaveAttribute("aria-invalid", "true");

    await choosePhoto(user, photoFile(2 * 1024 * 1024 + 1));
    expect(screen.getByText(PHOTO_ERRORS.SIZE)).toBeInTheDocument();
    expect(preparePhoto).not.toHaveBeenCalled(); // type and size are checked on the chosen file first

    preparePhoto.mockRejectedValueOnce(new Error(PHOTO_ERRORS.SMALL));
    await choosePhoto(user, photoFile());
    expect(await screen.findByText(PHOTO_ERRORS.SMALL)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Profile photo preview" })).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.put).not.toHaveBeenCalled();
  });

  // Item 78: the Photo requirements card comes before every photo on Setup.
  it.each([
    ["a click", (user, button) => user.click(button)],
    ["Enter", (user, button) => (button.focus(), user.keyboard("{Enter}"))],
    ["Space", (user, button) => (button.focus(), user.keyboard(" "))],
  ])("item 78: Upload photo (%s) opens the requirements card first; nothing is read; the focus moves into it", async (_label, act) => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await act(user, await screen.findByRole("button", { name: "Upload photo" }));

    const card = await requirementsCard();
    expect(card).toHaveTextContent("Your photo goes on your endorsement to employers. Use a formal, ID-style photo.");
    expect(within(card).getAllByRole("listitem")).toHaveLength(9);
    expect(within(card).getAllByRole("listitem").at(-1)).toHaveTextContent("JPG or PNG · up to 2 MB · at least 400 × 400 px");
    expect(within(card).getByRole("button", { name: "Choose photo" })).toBeInTheDocument();
    await waitFor(() => expect(card).toContainElement(document.activeElement));
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(screen.getByText("JD")).toBeInTheDocument();
  });

  it("item 78: Choose photo opens the file input during its own click, before the card closes", async () => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await user.click(await screen.findByRole("button", { name: "Upload photo" }));
    const card = await requirementsCard();
    const input = screen.getByLabelText("Choose a profile photo");
    let cardStillOpen = null;
    const inputClicked = vi.fn(() => {
      cardStillOpen = card.isConnected;
    });
    input.addEventListener("click", inputClicked);

    fireEvent.click(within(card).getByRole("button", { name: "Choose photo" }));
    expect(inputClicked).toHaveBeenCalledTimes(1); // synchronously: no await, effect or animation first
    expect(cardStillOpen).toBe(true);
    await cardClosed();
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it.each([
    ["Cancel", (user, card) => user.click(within(card).getByRole("button", { name: "Cancel" }))],
    ["Escape", (user) => user.keyboard("{Escape}")],
  ])("item 78: Upload photo → %s: no file picker, the initials stay, the focus is back on Upload photo", async (_label, act) => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    const button = await screen.findByRole("button", { name: "Upload photo" });
    const inputClicked = vi.fn();
    screen.getByLabelText("Choose a profile photo").addEventListener("click", inputClicked);
    await user.click(button);
    await act(user, await requirementsCard());

    await cardClosed();
    await waitFor(() => expect(button).toHaveFocus());
    expect(inputClicked).not.toHaveBeenCalled();
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(screen.getByText("JD")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Profile photo preview" })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("item 78: the hidden photo input is out of the Tab order; a file reaching it without the card opens the card holding it", async () => {
    await withObjectUrls(async () => {
      preparePhoto.mockResolvedValue(PREPARED);
      api.post.mockResolvedValueOnce(PARSED);
      const user = userEvent.setup();
      renderSetup();
      await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
      const input = await screen.findByLabelText("Choose a profile photo");
      expect(input).toHaveAttribute("tabindex", "-1");

      // Cancel: the held file is dropped
      await user.upload(input, photoFile());
      await user.click(within(await requirementsCard()).getByRole("button", { name: "Cancel" }));
      await cardClosed();
      expect(input).toHaveValue("");
      expect(preparePhoto).not.toHaveBeenCalled();
      expect(screen.getByText("JD")).toBeInTheDocument();

      // Use this photo: the normal checks and the preview
      const file = photoFile();
      await user.upload(input, file);
      const card = await requirementsCard();
      expect(within(card).queryByRole("button", { name: "Choose photo" })).not.toBeInTheDocument();
      expect(preparePhoto).not.toHaveBeenCalled();
      await user.click(within(card).getByRole("button", { name: "Use this photo" }));
      expect(await screen.findByRole("img", { name: "Profile photo preview" })).toHaveAttribute("src", "blob:photo-preview");
      expect(preparePhoto).toHaveBeenCalledWith(file);
      expect(api.put).not.toHaveBeenCalled();
    });
  });

  it("item 78: the photo input is cleared after every change, so the same photo can be chosen again", async () => {
    await withObjectUrls(async () => {
      preparePhoto.mockResolvedValue(PREPARED);
      api.post.mockResolvedValueOnce(PARSED);
      const user = userEvent.setup();
      renderSetup();
      await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
      const file = photoFile();
      await choosePhoto(user, file);
      await screen.findByRole("img", { name: "Profile photo preview" });
      expect(screen.getByLabelText("Choose a profile photo")).toHaveValue("");

      await choosePhoto(user, file);
      await waitFor(() => expect(preparePhoto).toHaveBeenCalledTimes(2));
      expect(preparePhoto).toHaveBeenLastCalledWith(file);
    });
  });

  async function confirmWithPhoto(user) {
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await choosePhoto(user, photoFile());
    await screen.findByRole("img", { name: "Profile photo preview" });
    await completeAddress(user);
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
  }

  it("decision 48: after Confirm profile succeeds, the prepared photo is uploaded (PUT), then the dashboard", async () => {
    await withObjectUrls(async () => {
      preparePhoto.mockResolvedValue(PREPARED);
      api.post.mockResolvedValueOnce(PARSED).mockResolvedValueOnce({ applicantId: "a1" });
      api.put.mockResolvedValueOnce({ url: "https://storage.test/photos/a1/x.jpg", updatedAt: "2026-12-02T06:00:00Z" });
      const user = userEvent.setup();
      const { router } = renderSetup();
      await confirmWithPhoto(user);

      await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
      expect(api.post).toHaveBeenLastCalledWith("/applicant/profile/confirm", expect.objectContaining({ declarationAccepted: true }));
      expect(api.put).toHaveBeenCalledTimes(1);
      const [path, form] = api.put.mock.calls[0];
      expect(path).toBe("/applicant/profile/photo");
      expect(form.get("photo")).toBeInstanceOf(Blob);
      expect(form.get("photo").name).toBe("photo.jpg");
      expect(api.put.mock.invocationCallOrder[0]).toBeGreaterThan(api.post.mock.invocationCallOrder[1]); // after the confirm
      expect(toast.warning).not.toHaveBeenCalled();
    });
  });

  it("decision 48: a failed photo upload keeps the saved profile: a warning, and still the dashboard", async () => {
    await withObjectUrls(async () => {
      preparePhoto.mockResolvedValue(PREPARED);
      api.post.mockResolvedValueOnce(PARSED).mockResolvedValueOnce({ applicantId: "a1" });
      api.put.mockRejectedValueOnce(new Error("The file could not be saved. Please try again."));
      const user = userEvent.setup();
      const { router } = renderSetup();
      await confirmWithPhoto(user);

      await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
      expect(toast.warning).toHaveBeenCalledWith("Your profile is saved, but the photo was not uploaded. Add it on My Profile.");
    });
  });

  // Item 87: what Setup does after a failed Confirm; nothing is ever sent again by itself.
  async function confirmAgain(user) {
    await user.click(await screen.findByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
  }
  const LOST = new ApiError(503, "CONNECTION", "Connection problem. Please try again.");
  const confirmCalls = () => api.post.mock.calls.filter(([path]) => path === "/applicant/profile/confirm");

  it("item 87: a 503 keeps every typed value, shows the message, and Confirm works again; nothing is resent", async () => {
    api.post.mockResolvedValueOnce(PARSED).mockRejectedValueOnce(LOST);
    const user = userEvent.setup();
    const { router } = renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    const firstName = await screen.findByLabelText("First name");
    await user.clear(firstName);
    await user.type(firstName, "Juanito");
    await completeAddress(user);
    await confirmAgain(user);

    expect(await screen.findByText("Connection problem. Please try again.")).toBeInTheDocument();
    expect(screen.getByLabelText("First name")).toHaveValue("Juanito");
    expect(screen.getByLabelText("ZIP code")).toHaveValue("3006");
    expect(screen.getByRole("button", { name: "Confirm profile" })).toBeEnabled();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(confirmCalls()).toHaveLength(1);
    expect(router.state.location.pathname).toBe("/applicant/setup");
  });

  it("item 87: PROFILE_EXISTS after a 503 → My Profile with 'check your details'; the chosen photo is uploaded", async () => {
    await withObjectUrls(async () => {
      preparePhoto.mockResolvedValue(PREPARED);
      api.post
        .mockResolvedValueOnce(PARSED)
        .mockRejectedValueOnce(LOST)
        .mockRejectedValueOnce(new ApiError(409, "PROFILE_EXISTS", "Your profile is already set up."));
      api.put.mockResolvedValueOnce({ url: "https://storage.test/photos/a1/x.jpg", updatedAt: "2026-12-23T06:00:00Z" });
      const user = userEvent.setup();
      const { router } = renderSetup();
      await confirmWithPhoto(user);
      await screen.findByText("Connection problem. Please try again.");
      await confirmAgain(user);

      await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
      expect(toast.info).toHaveBeenCalledWith(ALREADY_SAVED);
      expect(ALREADY_SAVED).toBe("Your profile is already saved. Please check your details.");
      expect(toast.success).not.toHaveBeenCalled(); // never "Profile confirmed" for a save this press did not make
      expect(api.put).toHaveBeenCalledTimes(1);
    });
  });

  it("item 87: PROFILE_EXISTS on the first press (another tab saved) → My Profile; the photo is NOT uploaded", async () => {
    await withObjectUrls(async () => {
      preparePhoto.mockResolvedValue(PREPARED);
      api.post.mockResolvedValueOnce(PARSED).mockRejectedValueOnce(new ApiError(409, "PROFILE_EXISTS", "Your profile is already set up."));
      const user = userEvent.setup();
      const { router } = renderSetup();
      await confirmWithPhoto(user);

      await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
      expect(toast.info).toHaveBeenCalledWith(ALREADY_SAVED);
      expect(api.put).not.toHaveBeenCalled();
    });
  });

  it.each([
    ["422 (the file is gone)", 422],
    ["409 (another tab changed the upload)", 409],
  ])("item 87: UPLOAD_AGAIN %s → the upload step; after the new parse the typed simple fields come back and skills / jobs are the new file's", async (_label, status) => {
    const NEW_FILE = { ...PARSED, profile: { ...PARSED.profile, lastName: "SANTOS", contactNumber: "0918-000-1111" } };
    api.post
      .mockResolvedValueOnce(PARSED)
      .mockRejectedValueOnce(new ApiError(status, "UPLOAD_AGAIN", "Please upload your resume again."))
      .mockResolvedValueOnce(NEW_FILE);
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    const firstName = await screen.findByLabelText("First name");
    await user.clear(firstName);
    await user.type(firstName, "Juanito"); // typed by the applicant
    await completeAddress(user);
    await confirmAgain(user);

    expect(await screen.findByText(RESUME_NOT_FOUND)).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());

    expect(await screen.findByLabelText("First name")).toHaveValue("Juanito"); // kept
    expect(screen.getByLabelText("Last name")).toHaveValue("SANTOS"); // not typed: the new file's
    expect(screen.getByLabelText("Contact number")).toHaveValue("0918-000-1111");
    expect(screen.getByText(CHECK_AGAIN_NOTE)).toBeInTheDocument();
    expect(confirmCalls()).toHaveLength(1);
  });

  it("decision 48: no photo chosen → Confirm profile sends no photo", async () => {
    api.post.mockResolvedValueOnce(PARSED).mockResolvedValueOnce({ applicantId: "a1" });
    const user = userEvent.setup();
    const { router } = renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await completeAddress(user);
    await user.click(await screen.findByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
    expect(api.put).not.toHaveBeenCalled();
  });

  it("shows the API's message when the resume cannot be read (TC-11)", async () => {
    api.post.mockRejectedValueOnce(
      new ApiError(400, "VALIDATION_ERROR", "This PDF has no selectable text. Upload a text-based PDF (not a scanned image)."),
    );
    const user = userEvent.setup();
    renderSetup();

    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());

    expect(await screen.findByRole("alert")).toHaveTextContent("no selectable text");
    expect(screen.queryByLabelText("First name")).not.toBeInTheDocument();
  });

  it("confirms the edited profile and continues to the dashboard (TC-13)", async () => {
    api.post.mockResolvedValueOnce(PARSED).mockResolvedValueOnce({ applicantId: "a1" });
    const user = userEvent.setup();
    const { router } = renderSetup();

    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    const firstName = await screen.findByLabelText("First name");
    await user.clear(firstName);
    await user.type(firstName, "Juan");
    await user.clear(screen.getByLabelText("Last name"));
    await user.type(screen.getByLabelText("Last name"), "Dela Cruz");
    await completeAddress(user);
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    // decision 49: the declaration first
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
    expect(api.post).toHaveBeenCalledTimes(2); // the parse, then exactly one confirm
    expect(api.post).toHaveBeenLastCalledWith("/applicant/profile/confirm", {
      firstName: "Juan",
      middleName: null,
      lastName: "Dela Cruz",
      suffix: null,
      contactNumber: "0917-123-4567",
      birthdate: "2000-01-15",
      gender: "male",
      heightCm: 172.7,
      addressLine: "Blk 5 Lot 3, Brgy. San Jose",
      // decision 46: codes only (the API writes the names); no city / province text is sent
      provinceCode: "0301400000",
      cityCode: "0301402000",
      barangayCode: "0301402002",
      zipCode: "3006",
      educationLevel: "senior_high",
      declarationAccepted: true, // decision 49 Part B
    });
  });

  it("decision 42 owner change 2: no sign-up pre-fill; even with names and mobile in the metadata, the card shows the resume's values", async () => {
    auth.session = { user: { id: "u1", user_metadata: { first_name: "Ana", last_name: " Cruz ", mobile: "0918 555 0101" } } };
    try {
      api.post.mockResolvedValueOnce(PARSED);
      const user = userEvent.setup();
      renderSetup();
      await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
      expect(await screen.findByLabelText("First name")).toHaveValue("JUAN");
      expect(screen.getByLabelText("Last name")).toHaveValue("DELA CRUZ");
      expect(screen.getByLabelText("Contact number")).toHaveValue("0917-123-4567");
      await waitFor(() => expect(screen.getByLabelText("City / municipality")).toHaveValue("0301402000")); // from the resume
    } finally {
      auth.session = { user: { id: "u1" } };
    }
  });

  it("owner change (Dec 2, 2026): the contact number is required; Confirm profile with it empty opens no declaration", async () => {
    api.post.mockResolvedValueOnce({ ...PARSED, profile: { ...PARSED.profile, contactNumber: "" } });
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    expect(await screen.findByLabelText("Contact number")).toHaveAttribute("aria-required", "true");
    await completeAddress(user);
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    expect(await screen.findByText("Enter your contact number")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1); // only the parse
  });

  it("decision 49: Confirm profile asks for the declaration; Go back sends nothing; Confirm is off until ticked", async () => {
    api.post.mockResolvedValueOnce(PARSED).mockResolvedValueOnce({ applicantId: "a1" });
    const user = userEvent.setup();
    const { router } = renderSetup();

    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await completeAddress(user);
    await user.click(await screen.findByRole("button", { name: "Confirm profile" }));
    let declaration = await screen.findByRole("dialog", { name: "Declaration" });
    expect(declaration).toHaveTextContent("I authorize Confiable Manpower Solutions Inc. to verify the information and documents I submit.");
    await user.click(within(declaration).getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledTimes(1); // only the parse
    expect(router.state.location.pathname).toBe("/applicant/setup");
    expect(screen.getByLabelText("First name")).toHaveValue("JUAN"); // the card is still there

    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    declaration = await screen.findByRole("dialog", { name: "Declaration" });
    expect(within(declaration).getByRole("button", { name: "Confirm and save" })).toBeDisabled();
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post).toHaveBeenLastCalledWith("/applicant/profile/confirm", expect.objectContaining({ declarationAccepted: true })); // Part B
  });

  it("keeps the applicant on the card with field errors when required fields are empty", async () => {
    // decision 46: no province matched from the resume → the dropdowns start empty
    api.post.mockResolvedValueOnce({ ...PARSED, profile: { ...PARSED.profile, provinceCode: null, cityCode: null, educationLevel: "" } });
    const user = userEvent.setup();
    renderSetup();

    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await user.click(await screen.findByRole("button", { name: "Confirm profile" }));

    expect(await screen.findByText("Choose your province")).toBeInTheDocument();
    expect(screen.getByText("Choose your city or municipality")).toBeInTheDocument();
    expect(screen.getByText("Choose your barangay")).toBeInTheDocument();
    expect(screen.getByText("Enter your 4-digit ZIP code")).toBeInTheDocument();
    expect(screen.getByText("Select your highest education level")).toBeInTheDocument();
    // item 88: the bottom message names them all, in form order
    expect(screen.getByRole("alert")).toHaveTextContent(
      /^Some fields are invalid: Province, City \/ municipality, Barangay, ZIP code, Highest education level$/,
    );
    expect(api.post).toHaveBeenCalledTimes(1); // only the parse
  });

  it("lets the applicant upload a different resume", async () => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup();

    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await user.click(await screen.findByRole("button", { name: "Upload a different resume" }));
    expect(screen.getByText("Upload your resume")).toBeInTheDocument();
  });
});

describe("decision 43: Setup has a Capture check step between upload and review (p2)", () => {
  const CAPTURE = {
    fileName: "resume-photo.png", fileSizeBytes: 300_000, mimeType: "image/png", source: "ocr", pageCount: 1,
    text: "JUAN DELA CRUZ\nCashier - Kabayam Mart", ocr: { meanConfidence: 74, lowConfidenceWords: [{ text: "Kabayam", confidence: 40, page: 1, line: 2 }] },
    found: { personalInfo: true, education: true, experience: true, skills: false },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation(
      async (path) => geoResponse(path) ?? { userId: "u1", email: "juan@vera.test", role: "applicant", hasProfile: false },
    );
  });

  it("the resume dropzone takes PDF, DOCX, JPG and PNG; the copy no longer asks for a text-based PDF", () => {
    renderSetup();
    const input = screen.getByLabelText("Choose your resume file");
    expect(input.getAttribute("accept")).toContain(".docx");
    expect(input.getAttribute("accept")).toContain("image/png");
    expect(input.getAttribute("accept")).toContain("image/jpeg");
    expect(screen.getByText(/PDF, Word \(DOCX\), JPG or PNG, up to 10 MB\./)).toBeInTheDocument();
    expect(screen.queryByText(/text-based PDF/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent).slice(0, 3)).toEqual(["1Upload resume", "2Check your file", "3Review your profile"]);
  });

  it("upload → Check your file (what we read, checklist) → Review extracted details → the profile card", async () => {
    api.post.mockResolvedValueOnce({ ...PARSED, capture: CAPTURE });
    const user = userEvent.setup({ applyAccept: false });
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), new File([new Uint8Array(300)], "resume-photo.png", { type: "image/png" }));

    expect(await screen.findByRole("heading", { name: "Check your file" })).toBeInTheDocument();
    expect(screen.getByText("resume-photo.png")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "What we read" }).querySelector("mark")).toHaveTextContent("Kabayam");
    expect(screen.getByText("Completeness 60%")).toBeInTheDocument(); // 3 of 5: skills missing, 1 low-confidence word
    expect(screen.queryByLabelText("First name")).not.toBeInTheDocument(); // not on the review yet

    await user.click(screen.getByRole("button", { name: "Review extracted details" }));
    expect(await screen.findByLabelText("First name")).toHaveValue("JUAN");
  });

  it("Replace file on the check goes back to the upload; nothing is confirmed", async () => {
    api.post.mockResolvedValueOnce({ ...PARSED, capture: CAPTURE });
    const user = userEvent.setup({ applyAccept: false });
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), new File([new Uint8Array(300)], "resume-photo.png", { type: "image/png" }));
    await user.click(await screen.findByRole("button", { name: "Replace file" }));
    expect(screen.getByLabelText("Choose your resume file")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1); // the parse only
  });

  it("the browser refuses a file type a resume cannot be (before uploading)", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), new File(["gif"], "resume.gif", { type: "image/gif" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Upload your resume as a PDF, Word (DOCX), JPG or PNG file.");
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe("decisions 45 / 66: the resume's jobs on the review step", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation(
      async (path) => geoResponse(path) ?? { userId: "u1", email: "juan@vera.test", role: "applicant", hasProfile: false },
    );
  });

  const capture = (jobsFound) => ({
    fileName: "Juan_Resume.pdf", fileSizeBytes: 500, mimeType: "application/pdf", source: "pdf_text", pageCount: 1,
    text: "JUAN", ocr: null, jobsFound,
    found: { personalInfo: true, education: true, experience: true, skills: true, reasonForLeaving: jobsFound ? false : null },
  });

  const BARISTA = { jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks" };
  const CASHIER = { jobTitle: "Cashier", employer: "", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null };

  /** Confirm profile → the declaration → the confirm body. */
  async function confirmAndGetBody(user) {
    await completeAddress(user);
    api.post.mockResolvedValueOnce({ applicantId: "a1" });
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(api.post.mock.calls.some(([p]) => p === "/applicant/profile/confirm")).toBe(true));
    expect(api.post.mock.calls.filter(([p]) => p === "/applicant/profile/confirm")).toHaveLength(1);
    return api.post.mock.calls.find(([p]) => p === "/applicant/profile/confirm")[1];
  }

  it("decision 66: the check lists Reason for leaving; the review shows the jobs read (Work history) and sends them back as read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T04:00:00Z"));
    try {
      api.post.mockResolvedValueOnce({ ...PARSED, capture: capture(2), jobs: [BARISTA, CASHIER] });
      const user = userEvent.setup();
      renderSetup();
      await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
      expect(await screen.findByText("Reason for leaving")).toBeInTheDocument();
      expect(screen.getByText("Completeness 80%")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Review extracted details" }));

      expect(await screen.findByRole("heading", { name: "Work history" })).toBeInTheDocument();
      const jobs = screen.getByRole("list", { name: "Jobs" });
      expect(within(jobs).getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["Barista · Kape Co.", "Cashier"]);
      // item 88: no Current / Previous title; the current job reads Present + Still employed here, the previous one
      // its end month
      const [barista, cashier] = within(jobs).getAllByRole("listitem");
      expect(within(barista).getByText("Mar 2024 – Present (2 yrs 10 mos)")).toBeInTheDocument();
      expect(within(barista).getByText("Still employed here")).toBeInTheDocument();
      expect(within(cashier).getByText("Jan 2020 – Dec 2023 (4 yrs)")).toBeInTheDocument();
      expect(within(cashier).queryByText(/Present/)).not.toBeInTheDocument();
      expect(within(jobs).queryByText(/Current job|Previous job/)).not.toBeInTheDocument();
      expect(within(jobs).getByText("Not given yet")).toBeInTheDocument(); // the reason is optional here
      expect(screen.queryByText(/We found 2 jobs in your resume/)).not.toBeInTheDocument(); // the old note is gone

      const body = await confirmAndGetBody(user);
      expect(body.jobs).toEqual([BARISTA, CASHIER]);
      expect(body.jobs[1]).toBe(CASHIER); // unchanged jobs go back exactly as they came (byte identity)
    } finally {
      vi.useRealTimers();
    }
  });

  it("decision 66: Edit a job (the title required, the employer optional, a reason optional), Add a job, Remove a job → Confirm sends the reviewed list", async () => {
    api.post.mockResolvedValueOnce({ ...PARSED, capture: capture(2), jobs: [BARISTA, CASHIER] });
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await user.click(await screen.findByRole("button", { name: "Review extracted details" }));

    // Edit: an empty title is refused; the employer may stay empty; a reason is added
    await user.click(await screen.findByRole("button", { name: "Edit Cashier" }));
    let edit = await screen.findByRole("dialog", { name: "Edit job" });
    expect(within(edit).getByLabelText("Employer (optional)")).toHaveValue("");
    await user.clear(within(edit).getByLabelText("Job title"));
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    expect(await within(edit).findByText("Enter the job title")).toBeInTheDocument();
    await user.type(within(edit).getByLabelText("Job title"), "Store Cashier");
    await user.selectOptions(within(edit).getByLabelText("Reason for leaving (optional)"), "end_of_contract");
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit job" })).not.toBeInTheDocument());

    // Add a job: the months are checked
    await user.click(screen.getByRole("button", { name: "Add a job" }));
    edit = await screen.findByRole("dialog", { name: "Add a job" });
    await user.type(within(edit).getByLabelText("Job title"), "Helper");
    await user.type(within(edit).getByLabelText("Employer (optional)"), "Panaderia");
    fireEvent.change(within(edit).getByLabelText("Start month"), { target: { value: "2019-01" } });
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    expect(await within(edit).findByText("Enter the end month, or tick I still work here")).toBeInTheDocument();
    fireEvent.change(within(edit).getByLabelText("End month"), { target: { value: "2019-06" } });
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add a job" })).not.toBeInTheDocument());

    // Remove asks first
    await user.click(screen.getByRole("button", { name: "Remove Barista · Kape Co." }));
    const remove = await screen.findByRole("dialog", { name: "Remove this job?" });
    expect(remove).toHaveTextContent("Barista at Kape Co. is not saved with this resume.");
    await user.click(within(remove).getByRole("button", { name: "Remove job" }));

    const body = await confirmAndGetBody(user);
    expect(body.jobs).toEqual([
      { jobTitle: "Store Cashier", employer: "", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: "end_of_contract", reasonDetail: null, duties: null },
      { jobTitle: "Helper", employer: "Panaderia", startMonth: "2019-01", endMonth: "2019-06", reasonForLeaving: null, reasonDetail: null, duties: null },
    ]);
  });

  it("decision 66: a resume without jobs → an empty list with Add a job; jobs: [] is sent", async () => {
    api.post.mockResolvedValueOnce({ ...PARSED, capture: capture(0), jobs: [] });
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await user.click(await screen.findByRole("button", { name: "Review extracted details" }));
    expect(await screen.findByText("No jobs found. Add your work history, or leave it empty if this is your first job.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a job" })).toBeInTheDocument();
    const body = await confirmAndGetBody(user);
    expect(body.jobs).toEqual([]);
  });

  it("decision 66: an older parse answer without jobs shows no Work history and sends none", async () => {
    api.post.mockResolvedValueOnce({ ...PARSED, capture: capture(0) });
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await user.click(await screen.findByRole("button", { name: "Review extracted details" }));
    await screen.findByLabelText("First name");
    expect(screen.queryByRole("heading", { name: "Work history" })).not.toBeInTheDocument();
    const body = await confirmAndGetBody(user);
    expect(body).not.toHaveProperty("jobs");
  });

  // ---- item 88
  async function review(parsed) {
    api.post.mockResolvedValueOnce({ ...PARSED, capture: capture(2), ...parsed });
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await user.click(await screen.findByRole("button", { name: "Review extracted details" }));
    await screen.findByLabelText("First name");
    return user;
  }
  const alertText = () => screen.getByRole("alert").textContent;

  it("item 88: the two matching sentences are gone (nothing described by them); '(Required)' beside the required fields only", async () => {
    await review({ skills: ["Cash handling"], jobs: [BARISTA, CASHIER] });
    expect(screen.queryByText(/These are matched to each job/)).not.toBeInTheDocument();
    expect(screen.getByText("Remove what is wrong and add what is missing.")).toBeInTheDocument();
    expect(screen.getByText(/^Fix what we read wrong, add a missing job or remove one\. After you confirm/)).toBeInTheDocument();
    for (const element of document.querySelectorAll("[aria-describedby]")) {
      for (const id of element.getAttribute("aria-describedby").split(" ")) expect(document.getElementById(id)?.textContent ?? "").not.toMatch(/matched to each job/);
    }
    const markOf = (id) => document.querySelector(`label[for="${id}"]`).parentElement.querySelector('[data-slot="required-mark"]');
    expect(markOf("zipCode")).toHaveTextContent("(Required)");
    expect(markOf("birthdate")).toHaveTextContent("(Required)");
    expect(markOf("middleName")).toBeNull();
    expect(markOf("heightCm")).toBeNull();
    expect(screen.getByLabelText("ZIP code")).toHaveAttribute("aria-required", "true");
  });

  it("item 88 (addition 1): one Confirm lists an invalid ZIP code and a job without a start month together; nothing is sent; each entry leads to its field", async () => {
    const user = await review({ jobs: [BARISTA, { ...CASHIER, startMonth: "" }] });
    await screen.findByRole("option", { name: "Sabang" });
    await user.selectOptions(screen.getByLabelText("Barangay"), "0301402002");
    await user.type(screen.getByLabelText("ZIP code"), "30");
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    await waitFor(() => expect(alertText()).toBe("Some fields are invalid: Work history 2: Start month, ZIP code"));
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1); // only the parse

    // the job entry opens that job with Start month focused and its message; saved → the entry goes, the focus on its Edit
    await user.click(within(screen.getByRole("alert")).getByRole("button", { name: "Work history 2: Start month" }));
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    await waitFor(() => expect(within(edit).getByLabelText("Start month")).toHaveFocus());
    expect(within(edit).getByText("Enter the start month")).toBeInTheDocument();
    fireEvent.change(within(edit).getByLabelText("Start month"), { target: { value: "2020-01" } });
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(alertText()).toBe("Some fields are invalid: ZIP code"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit Cashier" })).toHaveFocus());

    await user.type(screen.getByLabelText("ZIP code"), "06");
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    api.post.mockResolvedValueOnce({ applicantId: "a1" });
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const [path, body] = api.post.mock.calls[1];
    expect(path).toBe("/applicant/profile/confirm");
    expect(body.zipCode).toBe("3006");
    expect(body.jobs[1]).toEqual({ ...CASHIER, startMonth: "2020-01" });
  });

  it("item 90: blank fields VERA left (title, start, end) and a future month are listed on Confirm by name; a blank end is never a current job; nothing is sent", async () => {
    const blank = { jobTitle: "", employer: "ClayGo", startMonth: "", endMonth: "", reasonForLeaving: null, reasonDetail: null, duties: "486 hours" };
    const future = { jobTitle: "Bagger", employer: "SM", startMonth: "2045-01", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null, duties: null };
    const user = await review({ jobs: [blank, future] });
    const jobsList = screen.getByRole("list", { name: "Jobs" });
    const [first, second] = within(jobsList).getAllByRole("listitem");
    expect(first).toHaveAttribute("aria-label", "ClayGo");
    expect(within(first).queryByText(/Present|Still employed here/)).not.toBeInTheDocument();
    // Stop 2b: the blank months say so in words (before: an empty line); a future month shows as read
    expect(within(first).getByText("Dates not found. Please add them.")).toBeInTheDocument();
    expect(within(second).getByText("Jan 2045 – Present")).toBeInTheDocument();
    expect(jobsList.textContent).not.toMatch(/Invalid|NaN|undefined|…/);
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    await waitFor(() => expect(alertText()).toMatch(
      /^Some fields are invalid: Work history 1: Job title, Work history 1: Start month, Work history 1: End month, Work history 2: Start month/,
    ));
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1); // only the parse

    // the blank end opens with "I still work here" unticked and the end month asked for
    await user.click(within(screen.getByRole("alert")).getByRole("button", { name: "Work history 1: End month" }));
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    expect(within(edit).getByRole("checkbox", { name: /I still work here/ })).not.toBeChecked();
    expect(within(edit).getByText("Enter the end month, or tick I still work here")).toBeInTheDocument();
  });

  it("item 88: a 400's fields join the list (labels only) and stand beside their fields; a job entry opens its dialog; fixed entries go", async () => {
    const user = await review({ jobs: [BARISTA, CASHIER] });
    await completeAddress(user);
    api.post.mockRejectedValueOnce(
      new ApiError(400, "VALIDATION_ERROR", "Some fields are invalid", [
        { path: "zipCode", message: "This ZIP code does not match the city" },
        { path: "jobs.1.duties", message: "Use at most 2000 characters" },
      ]),
    );
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(alertText()).toBe("Some fields are invalid: Work history 2: Duties, ZIP code"));
    expect(alertText()).not.toMatch(/3006|Cashier/);
    expect(screen.getByLabelText("ZIP code")).toHaveAccessibleDescription("This ZIP code does not match the city");

    await user.click(within(screen.getByRole("alert")).getByRole("button", { name: "Work history 2: Duties" }));
    const edit = await screen.findByRole("dialog", { name: "Edit job" });
    await waitFor(() => expect(within(edit).getByLabelText("Duties (optional)")).toHaveFocus());
    await user.type(within(edit).getByLabelText("Duties (optional)"), "Counted the till");
    await user.click(within(edit).getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(alertText()).toBe("Some fields are invalid: ZIP code")); // the edited job's entry went
    await user.clear(screen.getByLabelText("ZIP code"));
    await user.type(screen.getByLabelText("ZIP code"), "3007");
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});


describe("decision 44: the skills as chips on the review step", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockImplementation(
      async (path) => geoResponse(path) ?? { userId: "u1", email: "juan@vera.test", role: "applicant", hasProfile: false },
    );
  });

  it("item 88: a chip the API would refuse (under 3 characters): Confirm lists 'Skill N', sends nothing; the entry focuses that chip's Remove button", async () => {
    api.post.mockResolvedValueOnce({ ...PARSED, skills: ["Cash handling", "Go"] }); // made-up: a 2-letter chip as read
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await screen.findByRole("list", { name: "Skills" });
    await completeAddress(user);
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/^Some fields are invalid: Skill 2$/);
    expect(screen.queryByRole("dialog", { name: "Declaration" })).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1); // only the parse
    await user.click(within(alert).getByRole("button", { name: "Skill 2" }));
    expect(screen.getByRole("button", { name: "Remove Go" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Remove Go" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument()); // fixed: the entry goes
  });

  it("the parse's skills show as chips; a removed and an added skill go with Confirm profile", async () => {
    api.post.mockResolvedValueOnce({ ...PARSED, skills: ["Cash handling", "POS system"] });
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    const list = await screen.findByRole("list", { name: "Skills" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cash handling", "POS system"]);
    expect(list).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3"); // item 77: full page, up to 3
    await user.click(screen.getByRole("button", { name: "Remove POS system" }));
    await user.type(screen.getByLabelText("Add a skill"), "Inventory{Enter}");
    expect(within(screen.getByRole("list", { name: "Skills" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cash handling", "Inventory"]);

    await completeAddress(user);
    api.post.mockResolvedValueOnce({ applicantId: "a1" });
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    // item 88: no bank lookup any more (decision 50 Part B's labels are gone): the parse, then the confirm, nothing else
    await waitFor(() => expect(api.post.mock.calls.some(([p]) => p === "/applicant/profile/confirm")).toBe(true));
    expect(api.post.mock.calls.map(([p]) => p)).toEqual(["/applicant/resume/parse", "/applicant/profile/confirm"]);
    const [, body] = api.post.mock.calls.find(([p]) => p === "/applicant/profile/confirm");
    expect(body.skills).toEqual(["Cash handling", "Inventory"]);
  });

  it("an older parse answer without skills shows no chips and sends none", async () => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    await screen.findByLabelText("First name");
    expect(screen.queryByRole("list", { name: "Skills" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Add a skill")).not.toBeInTheDocument();
  });
});

// Item 72: the parse answer and the review are kept in this tab (sessionStorage), so a reload returns to the step the
// applicant was on. Restoring sends nothing; only Confirm saves (rule 5). The photo and the file are never kept.
describe("item 72: Setup draft", () => {
  const KEY = draftKey("u1", DRAFT_FORMS.setup, "profile");
  const STORED = { parsed: PARSED, checked: false, skills: null, jobs: null, profile: null };
  const banner = () => screen.queryByRole("region", { name: "Restore draft?" });
  /** A reload: the page is gone, the tab's sessionStorage stays. */
  function reload() {
    cleanup();
    return renderSetup({ userId: "u1" });
  }
  async function confirmWithDeclaration(user) {
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" });
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.clearAllMocks();
    api.get.mockImplementation(
      async (path) => geoResponse(path) ?? { userId: "u1", email: "juan@vera.test", role: "applicant", hasProfile: false },
    );
  });

  it("after the parse the answer and the edits are stored; after a reload Restore returns to the review; Confirm still asks and then clears it", async () => {
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup({ userId: "u1" });
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    const firstName = await screen.findByLabelText("First name");
    await waitFor(() => expect(readDraft(KEY)).toMatchObject({ parsed: PARSED, checked: false, skills: null, jobs: null }));
    await user.clear(firstName);
    await user.type(firstName, "Juan");
    await waitFor(() => expect(readDraft(KEY).profile).toMatchObject({ firstName: "Juan", lastName: "DELA CRUZ" }));
    expect(JSON.stringify(readDraft(KEY))).not.toContain("blob:"); // no photo, no file

    reload();
    expect(banner()).toHaveTextContent(SETUP_DRAFT_TEXT);
    expect(screen.getByLabelText("Choose your resume file")).toBeInTheDocument(); // never restored by itself
    await user.click(within(banner()).getByRole("button", { name: "Restore" }));
    expect(await screen.findByLabelText("First name")).toHaveValue("Juan");
    expect(screen.getByLabelText("Last name")).toHaveValue("DELA CRUZ");
    expect(screen.getByText(/no dates found in experience/)).toBeInTheDocument();
    expect(screen.getByText("JD")).toBeInTheDocument(); // the photo is not kept: initials again
    expect(banner()).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1); // the first parse only: restoring sends nothing

    api.post.mockResolvedValueOnce({ applicantId: "a1" });
    await completeAddress(user);
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    const declaration = await screen.findByRole("dialog", { name: "Declaration" }); // decision 49 still asks
    expect(api.post).toHaveBeenCalledTimes(1);
    await user.click(within(declaration).getByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(within(declaration).getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith("/applicant/profile/confirm", expect.objectContaining({ firstName: "Juan", declarationAccepted: true })));
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
    expect(api.put).not.toHaveBeenCalled(); // no photo upload
  });

  it("a reload on the Capture check returns to the Capture check", async () => {
    const capture = {
      fileName: "resume-photo.png", fileSizeBytes: 300_000, mimeType: "image/png", source: "ocr", pageCount: 1, text: "JUAN DELA CRUZ",
      ocr: { meanConfidence: 74, lowConfidenceWords: [] }, found: { personalInfo: true, education: true, experience: true, skills: false },
    };
    writeDraft(KEY, { ...STORED, parsed: { ...PARSED, capture } });
    const user = userEvent.setup();
    renderSetup({ userId: "u1" });
    await user.click(within(banner()).getByRole("button", { name: "Restore" }));
    expect(await screen.findByRole("heading", { name: "Check your file" })).toBeInTheDocument();
    expect(screen.getByText("resume-photo.png")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review extracted details" }));
    expect(await screen.findByLabelText("First name")).toHaveValue("JUAN");
    await waitFor(() => expect(readDraft(KEY).checked).toBe(true));
  });

  it("the reviewed skills and jobs come back with it and go with Confirm", async () => {
    const read = [{ jobTitle: "Cashier", employer: "Test Store", startMonth: "2022-01", endMonth: "2023-06", reasonForLeaving: null, reasonDetail: null, duties: null }];
    const reviewed = [{ ...read[0], jobTitle: "Senior cashier" }];
    writeDraft(KEY, { ...STORED, parsed: { ...PARSED, skills: ["Cash handling"], jobs: read }, skills: ["Cash handling", "Inventory"], jobs: reviewed });
    const user = userEvent.setup();
    renderSetup({ userId: "u1" });
    await user.click(within(banner()).getByRole("button", { name: "Restore" }));
    await screen.findByLabelText("First name");
    expect(within(screen.getByRole("list", { name: "Skills" })).getByText("Inventory")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Work history" })).toBeInTheDocument();
    expect(screen.getAllByText(/Senior cashier/).length).toBeGreaterThan(0);

    api.post.mockResolvedValueOnce({ applicantId: "a1" });
    await completeAddress(user);
    await confirmWithDeclaration(user);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/applicant/profile/confirm", expect.objectContaining({ skills: ["Cash handling", "Inventory"], jobs: reviewed })));
  });

  it("Discard removes it and stays on the upload", async () => {
    writeDraft(KEY, STORED);
    const user = userEvent.setup();
    renderSetup({ userId: "u1" });
    await user.click(within(banner()).getByRole("button", { name: "Discard" }));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(banner()).not.toBeInTheDocument();
    expect(screen.getByLabelText("Choose your resume file")).toBeInTheDocument();
  });

  it("a new upload replaces the old draft (it described the replaced resume) and closes the banner", async () => {
    writeDraft(KEY, { ...STORED, parsed: { ...PARSED, profile: { ...PARSED.profile, firstName: "OLDER" } } });
    api.post.mockResolvedValueOnce(PARSED);
    const user = userEvent.setup();
    renderSetup({ userId: "u1" });
    expect(banner()).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Choose your resume file"), resumePdf());
    expect(await screen.findByLabelText("First name")).toHaveValue("JUAN");
    expect(banner()).not.toBeInTheDocument();
    await waitFor(() => expect(readDraft(KEY).parsed.profile.firstName).toBe("JUAN"));
  });

  it("Upload a different resume removes it", async () => {
    writeDraft(KEY, STORED);
    const user = userEvent.setup();
    renderSetup({ userId: "u1" });
    await user.click(within(banner()).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(readDraft(KEY)).not.toBeNull());
    await user.click(await screen.findByRole("button", { name: "Upload a different resume" }));
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
  });

  it("422 UPLOAD_AGAIN (no uploaded resume waiting): the draft is deleted, back to the upload with a plain message", async () => {
    writeDraft(KEY, STORED);
    // item 87: the API's code decides (was 422 BUSINESS_RULE "Upload your resume first.", matched by its text)
    api.post.mockRejectedValueOnce(new ApiError(422, "UPLOAD_AGAIN", "Please upload your resume again."));
    const user = userEvent.setup();
    const { router } = renderSetup({ userId: "u1" });
    await user.click(within(banner()).getByRole("button", { name: "Restore" }));
    await screen.findByLabelText("First name");
    await completeAddress(user);
    await confirmWithDeclaration(user);

    expect(await screen.findByText(RESUME_NOT_FOUND)).toBeInTheDocument();
    expect(RESUME_NOT_FOUND).toBe("Please upload your resume again."); // item 87, owner (was "We could not find the resume you uploaded. …")
    expect(screen.getByLabelText("Choose your resume file")).toBeInTheDocument();
    expect(screen.queryByLabelText("First name")).not.toBeInTheDocument();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(router.state.location.pathname).toBe("/applicant/setup");
    await new Promise((resolve) => setTimeout(resolve, 700)); // no late write brings it back
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ["another 422", new ApiError(422, "BUSINESS_RULE", "Something else is not allowed.")],
    ["a 400", new ApiError(400, "VALIDATION_ERROR", "Some fields are invalid")],
  ])("%s keeps the draft and the review, with the API's message", async (_label, error) => {
    writeDraft(KEY, STORED);
    api.post.mockRejectedValueOnce(error);
    const user = userEvent.setup();
    renderSetup({ userId: "u1" });
    await user.click(within(banner()).getByRole("button", { name: "Restore" }));
    await screen.findByLabelText("First name");
    await completeAddress(user);
    await confirmWithDeclaration(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(error.message);
    expect(screen.getByLabelText("First name")).toHaveValue("JUAN");
    expect(screen.queryByText(RESUME_NOT_FOUND)).not.toBeInTheDocument();
    expect(readDraft(KEY)).not.toBeNull();
  });

  it.each([
    ["bad JSON", "{\"v\":1,"],
    ["another format version", JSON.stringify({ v: 2, data: STORED })],
  ])("%s: no banner, the value is deleted", (_label, raw) => {
    sessionStorage.setItem(KEY, raw);
    renderSetup({ userId: "u1" });
    expect(banner()).not.toBeInTheDocument();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("another user's draft is never read or touched", () => {
    const other = draftKey("u2", DRAFT_FORMS.setup, "profile");
    writeDraft(other, STORED);
    renderSetup({ userId: "u1" });
    expect(banner()).not.toBeInTheDocument();
    expect(readDraft(other)).toEqual(STORED);
  });
});
