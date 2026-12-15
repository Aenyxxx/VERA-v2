// Decision 48 (p3): the profile photo card on My Profile. Choose or drop a JPG or PNG (≤ 2 MB, ≥ 400 × 400 px), preview,
// Upload photo (confirm) → PUT /api/applicant/profile/photo; Remove (confirm) → DELETE. Cancel sends nothing.
// Item 78: browse, a drop and a file reaching the input directly all show the Photo requirements card first.
import { PHOTO_ERRORS } from "@vera/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
// jsdom cannot decode images or draw on a canvas, so the browser-side preparation is mocked
vi.mock("./photo", async (importOriginal) => ({ ...(await importOriginal()), preparePhoto: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api } = await import("@/lib/apiClient");
const { preparePhoto } = await import("./photo");
const { toast } = await import("sonner");
const { ProfilePhotoCard } = await import("./ProfilePhotoCard");

const PROFILE = { applicantId: "a1", firstName: "Juan", lastName: "Dela Cruz", email: "juan@vera.test" };
const STORED = "https://storage.test/photos/a1/old.jpg";
const PREPARED = { blob: new Blob(["jpg"], { type: "image/jpeg" }), previewUrl: "blob:photo-preview" };
const photoFile = (bytes = 300, type = "image/jpeg") => new File([new Uint8Array(bytes)], "me.jpg", { type });

let storedUrl;
function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ProfilePhotoCard />
    </QueryClientProvider>,
  );
}

const requirementsCard = () => screen.findByRole("dialog", { name: "Photo requirements" });
const cardClosed = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Photo requirements" })).not.toBeInTheDocument());

// Item 78: browse → the card → Choose photo (opens the hidden input) → the file is picked.
async function chooseThroughCard(user, file) {
  await user.click(await screen.findByRole("button", { name: "browse" }));
  await user.click(within(await requirementsCard()).getByRole("button", { name: "Choose photo" }));
  await cardClosed();
  const input = screen.getByLabelText("Choose a profile photo");
  await user.upload(input, file);
  return input;
}

beforeEach(() => {
  vi.clearAllMocks();
  storedUrl = null;
  URL.createObjectURL = vi.fn(() => "blob:unused");
  URL.revokeObjectURL = vi.fn();
  preparePhoto.mockResolvedValue(PREPARED);
  api.get.mockImplementation(async (path) => (path === "/applicant/profile/photo/url" ? { url: storedUrl } : PROFILE));
  api.put.mockResolvedValue({ url: "https://storage.test/photos/a1/new.jpg", updatedAt: "2026-12-02T06:00:00Z" });
  api.delete.mockResolvedValue({ url: null });
});

describe("ProfilePhotoCard (decision 48)", () => {
  it("shows the p3 text and rules; initials without a photo; Upload photo off until a photo is chosen; no Remove", async () => {
    renderCard();
    expect(await screen.findByRole("heading", { name: "Profile photo" })).toBeInTheDocument();
    expect(screen.getByText("A clear, front-facing photo with a plain background. It appears on your endorsement form.")).toBeInTheDocument();
    expect(screen.getByText("JPG or PNG · up to 2 MB · at least 400 × 400 px")).toBeInTheDocument();
    expect(screen.getByText("JD")).toBeInTheDocument();
    expect(screen.getByLabelText("Choose a profile photo")).toHaveAttribute("accept", "image/jpeg,image/png");
    expect(screen.getByRole("button", { name: "Upload photo" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("shows the saved photo and offers Remove", async () => {
    storedUrl = STORED;
    renderCard();
    expect(await screen.findByRole("img", { name: "Your profile photo" })).toHaveAttribute("src", STORED);
    expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
  });

  it.each([
    ["a GIF", photoFile(300, "image/gif"), PHOTO_ERRORS.TYPE],
    ["a PDF", photoFile(300, "application/pdf"), PHOTO_ERRORS.TYPE],
    ["over 2 MB", photoFile(2 * 1024 * 1024 + 1), PHOTO_ERRORS.SIZE],
  ])("%s → the message, nothing prepared or sent", async (_label, file, message) => {
    const user = userEvent.setup({ applyAccept: false });
    renderCard();
    const input = await chooseThroughCard(user, file);

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Upload photo" })).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("a photo under 400 × 400 px (found while preparing) → the message, nothing sent", async () => {
    preparePhoto.mockRejectedValueOnce(new Error(PHOTO_ERRORS.SMALL));
    const user = userEvent.setup();
    renderCard();
    await chooseThroughCard(user, photoFile());

    expect(await screen.findByRole("alert")).toHaveTextContent("The photo must be at least 400 × 400 pixels.");
    expect(screen.getByRole("button", { name: "Upload photo" })).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("a valid photo is previewed; Upload photo asks first; Cancel sends nothing; confirming sends PUT with the prepared photo", async () => {
    const user = userEvent.setup();
    renderCard();
    const file = photoFile();
    await chooseThroughCard(user, file);

    expect(preparePhoto).toHaveBeenCalledWith(file);
    expect(await screen.findByRole("img", { name: "Chosen photo preview" })).toHaveAttribute("src", "blob:photo-preview");
    await user.click(screen.getByRole("button", { name: "Upload photo" }));
    let dialog = await screen.findByRole("dialog", { name: "Upload this photo?" });
    expect(within(dialog).getByText("It replaces your current photo and appears on your endorsement form.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.put).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Upload photo" }));
    dialog = await screen.findByRole("dialog", { name: "Upload this photo?" });
    await user.click(within(dialog).getByRole("button", { name: "Upload photo" }));

    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const [path, form] = api.put.mock.calls[0];
    expect(path).toBe("/applicant/profile/photo");
    expect(form.get("photo")).toBeInstanceOf(Blob);
    expect(form.get("photo").name).toBe("photo.jpg");
    expect(toast.success).toHaveBeenCalledWith("Photo saved");
    // the saved photo replaces the preview
    expect(await screen.findByRole("img", { name: "Your profile photo" })).toHaveAttribute("src", "https://storage.test/photos/a1/new.jpg");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-preview");
  });

  it("a dropped photo is handled like a chosen one, only after Use this photo (item 78); then the upload confirm", async () => {
    const user = userEvent.setup();
    renderCard();
    const zone = (await screen.findByText(/Drop a photo here or/)).parentElement;
    const file = photoFile();
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    const card = await requirementsCard();
    expect(within(card).queryByRole("button", { name: "Choose photo" })).not.toBeInTheDocument();
    expect(preparePhoto).not.toHaveBeenCalled(); // held, not read yet
    expect(screen.queryByRole("img", { name: "Chosen photo preview" })).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Use this photo" }));

    expect(await screen.findByRole("img", { name: "Chosen photo preview" })).toBeInTheDocument();
    expect(preparePhoto).toHaveBeenCalledWith(file);
    await cardClosed();
    await user.click(screen.getByRole("button", { name: "Upload photo" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload this photo?" });
    await user.click(within(dialog).getByRole("button", { name: "Upload photo" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
  });

  it("a dropped GIF still gets the type message after Use this photo", async () => {
    const user = userEvent.setup();
    renderCard();
    const zone = (await screen.findByText(/Drop a photo here or/)).parentElement;
    fireEvent.drop(zone, { dataTransfer: { files: [photoFile(300, "image/gif")] } });
    await user.click(within(await requirementsCard()).getByRole("button", { name: "Use this photo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(PHOTO_ERRORS.TYPE);
    expect(preparePhoto).not.toHaveBeenCalled();
  });

  it.each([
    ["Cancel", (user, card) => user.click(within(card).getByRole("button", { name: "Cancel" }))],
    ["Escape", (user) => user.keyboard("{Escape}")],
  ])("a dropped photo, then %s: the photo is dropped, nothing changes", async (_label, act) => {
    const user = userEvent.setup();
    renderCard();
    const zone = (await screen.findByText(/Drop a photo here or/)).parentElement;
    fireEvent.drop(zone, { dataTransfer: { files: [photoFile()] } });
    await act(user, await requirementsCard());
    await cardClosed();
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "Chosen photo preview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload photo" })).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("browse opens the card first; nothing is read before Choose photo (item 78)", async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(await screen.findByRole("button", { name: "browse" }));
    const card = await requirementsCard();
    expect(card).toHaveTextContent("Your photo goes on your endorsement to employers. Use a formal, ID-style photo.");
    expect(within(card).getAllByRole("listitem")).toHaveLength(9);
    expect(within(card).getAllByRole("listitem").at(-1)).toHaveTextContent("JPG or PNG · up to 2 MB · at least 400 × 400 px");
    expect(within(card).queryByRole("button", { name: "Use this photo" })).not.toBeInTheDocument();
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "Chosen photo preview" })).not.toBeInTheDocument();
  });

  it.each([["{Enter}"], [" "]])("browse with the keyboard (%s) opens the card and moves the focus into it", async (key) => {
    const user = userEvent.setup();
    renderCard();
    (await screen.findByRole("button", { name: "browse" })).focus();
    await user.keyboard(key);
    const card = await requirementsCard();
    await waitFor(() => expect(card).toContainElement(document.activeElement));
    expect(preparePhoto).not.toHaveBeenCalled();
  });

  it("Choose photo opens the file input during its own click, before the card closes", async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(await screen.findByRole("button", { name: "browse" }));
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
  });

  it.each([
    ["Cancel", (user, card) => user.click(within(card).getByRole("button", { name: "Cancel" }))],
    ["Escape", (user) => user.keyboard("{Escape}")],
  ])("browse → %s: no file picker, nothing changes, the focus is back on browse", async (_label, act) => {
    const user = userEvent.setup();
    renderCard();
    const browse = await screen.findByRole("button", { name: "browse" });
    const input = screen.getByLabelText("Choose a profile photo");
    const inputClicked = vi.fn();
    input.addEventListener("click", inputClicked);
    await user.click(browse);
    await act(user, await requirementsCard());

    await cardClosed();
    await waitFor(() => expect(browse).toHaveFocus());
    expect(inputClicked).not.toHaveBeenCalled();
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "Chosen photo preview" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload photo" })).toBeDisabled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("the hidden input is out of the Tab order", async () => {
    renderCard();
    expect(await screen.findByLabelText("Choose a profile photo")).toHaveAttribute("tabindex", "-1");
  });

  it("a file reaching the input without the card opens the card holding it; Use this photo → the checks and preview", async () => {
    const user = userEvent.setup();
    renderCard();
    const input = await screen.findByLabelText("Choose a profile photo");
    const file = photoFile();
    await user.upload(input, file);

    const card = await requirementsCard();
    expect(input).toHaveValue(""); // reset at once
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "Chosen photo preview" })).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Use this photo" }));

    expect(await screen.findByRole("img", { name: "Chosen photo preview" })).toBeInTheDocument();
    expect(preparePhoto).toHaveBeenCalledWith(file);
  });

  it("a file reaching the input without the card, then Cancel: nothing changes", async () => {
    const user = userEvent.setup();
    renderCard();
    await user.upload(await screen.findByLabelText("Choose a profile photo"), photoFile());
    await user.click(within(await requirementsCard()).getByRole("button", { name: "Cancel" }));
    await cardClosed();
    expect(preparePhoto).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "Chosen photo preview" })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("the input is cleared after every change, so the same photo can be chosen again", async () => {
    const user = userEvent.setup();
    renderCard();
    const file = photoFile();
    const input = await chooseThroughCard(user, file);
    await screen.findByRole("img", { name: "Chosen photo preview" });
    expect(input).toHaveValue("");

    await chooseThroughCard(user, file);
    await waitFor(() => expect(preparePhoto).toHaveBeenCalledTimes(2));
    expect(preparePhoto).toHaveBeenLastCalledWith(file);
    expect(input).toHaveValue("");
  });

  it("the server's message is shown in the confirm (e.g. a too-small photo sent another way)", async () => {
    const { ApiError } = await import("@/lib/apiClient");
    api.put.mockRejectedValueOnce(new ApiError(400, "VALIDATION_ERROR", PHOTO_ERRORS.SMALL));
    const user = userEvent.setup();
    renderCard();
    await chooseThroughCard(user, photoFile());
    await screen.findByRole("img", { name: "Chosen photo preview" });
    await user.click(await screen.findByRole("button", { name: "Upload photo" }));
    const dialog = await screen.findByRole("dialog", { name: "Upload this photo?" });
    await user.click(within(dialog).getByRole("button", { name: "Upload photo" }));
    expect(await within(dialog).findByText(PHOTO_ERRORS.SMALL)).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Remove asks first; Cancel sends nothing; confirming sends DELETE and brings the initials back", async () => {
    storedUrl = STORED;
    const user = userEvent.setup();
    renderCard();
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    let dialog = await screen.findByRole("dialog", { name: "Remove your photo?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.delete).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Remove" }));
    dialog = await screen.findByRole("dialog", { name: "Remove your photo?" });
    await user.click(within(dialog).getByRole("button", { name: "Remove photo" }));

    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/applicant/profile/photo"));
    expect(toast.success).toHaveBeenCalledWith("Photo removed");
    expect(await screen.findByText("JD")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });
});
