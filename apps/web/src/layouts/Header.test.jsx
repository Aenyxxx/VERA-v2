// The top bar per role (decision 59): the bell opens the role's own notifications page; a client account shows its
// company name and "Client".
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ signOut: vi.fn() }) }));
vi.mock("@/hooks/useMe", () => ({ useMe: vi.fn() }));

const { api } = await import("@/lib/apiClient");
const { useMe } = await import("@/hooks/useMe");
const { Header } = await import("./Header");
const { profilePhotoKey, useRemoveProfilePhoto, useUploadProfilePhoto } = await import("@/features/profile/api");

const PHOTO_URL_PATH = "/applicant/profile/photo/url";

// Item 75: buttons that save or remove the photo the way My Profile and Setup do (the same hooks), beside the header.
function PhotoActions() {
  const upload = useUploadProfilePhoto();
  const remove = useRemoveProfilePhoto();
  return (
    <>
      <button type="button" onClick={() => upload.mutate(new Blob(["jpg"], { type: "image/jpeg" }))}>
        Save photo
      </button>
      <button type="button" onClick={() => remove.mutate()}>
        Remove photo
      </button>
    </>
  );
}

function renderHeader(me, { withActions = false, avatarUrl } = {}) {
  useMe.mockReturnValue({ data: me });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Header items={[]} onMenuClick={() => {}} avatarUrl={avatarUrl} />
        {withActions && <PhotoActions />}
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

const headerPhoto = () => screen.getByRole("banner").querySelector('[data-slot="photo-disc"] img');
const photoLookups = () => api.get.mock.calls.filter(([path]) => path === PHOTO_URL_PATH).length;

beforeEach(() => {
  vi.clearAllMocks();
  api.list.mockResolvedValue({ data: [], meta: { unreadCount: 0 } });
});

describe("Header", () => {
  it.each([
    ["admin", "/admin/notifications"],
    ["hr", "/admin/notifications"],
    ["applicant", "/applicant/notifications"],
    ["client", "/client/notifications"],
  ])("%s: the bell opens %s", (role, path) => {
    renderHeader({ userId: "u1", role, email: "someone@vera.test", fullName: "Some One", company: null });
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute("href", path);
  });

  it("a client shows its company name, its initials and the role Client (mockup)", () => {
    renderHeader({
      userId: "c1",
      role: "client",
      email: "ana@kabayan.test",
      fullName: "Ana Santos",
      company: { companyId: "co-1", companyName: "Kabayan Mart" },
    });
    expect(screen.getByText("Kabayan Mart")).toBeInTheDocument();
    expect(screen.getByText("KM")).toBeInTheDocument();
    expect(screen.getByText("Client")).toBeInTheDocument();
    expect(screen.queryByText("Ana Santos")).not.toBeInTheDocument();
  });

  it("a client without its company row falls back to the account's own name", () => {
    renderHeader({ userId: "c1", role: "client", email: "ana@kabayan.test", fullName: "Ana Santos", company: null });
    expect(screen.getByText("Ana Santos")).toBeInTheDocument();
    expect(screen.getByText("Client")).toBeInTheDocument();
  });

  it("staff keep their own name (unchanged)", () => {
    renderHeader({ userId: "u1", role: "hr", email: "hr@vera.test", fullName: "Rosa Dela Cruz", company: null });
    expect(screen.getByText("Rosa Dela Cruz")).toBeInTheDocument();
    expect(screen.getByText("HR")).toBeInTheDocument();
  });
});

describe("item 75: the header avatar shows the applicant's own photo and follows every change at once", () => {
  const APPLICANT = { userId: "a1", role: "applicant", email: "ana@vera.test", fullName: "Ana Reyes", hasProfile: true, company: null };

  it("an applicant with a profile sees their photo (one lookup of the own-photo route)", async () => {
    api.get.mockResolvedValue({ url: "https://storage.test/photos/a1/old.jpg" });
    renderHeader(APPLICANT);
    await waitFor(() => expect(headerPhoto()).toHaveAttribute("src", "https://storage.test/photos/a1/old.jpg"));
    expect(api.get).toHaveBeenCalledWith(PHOTO_URL_PATH);
    expect(photoLookups()).toBe(1);
    expect(screen.queryByText("AR")).not.toBeInTheDocument();
  });

  it("without a photo: the initials", async () => {
    api.get.mockResolvedValue({ url: null });
    renderHeader(APPLICANT);
    await waitFor(() => expect(photoLookups()).toBe(1));
    expect(await screen.findByText("AR")).toBeInTheDocument();
    expect(headerPhoto()).toBeNull();
  });

  it("upload: the header shows the new photo as soon as it is saved, with no second lookup and no reload", async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ url: "https://storage.test/photos/a1/old.jpg" });
    api.put.mockResolvedValue({ url: "https://storage.test/photos/a1/new.jpg", updatedAt: "2026-12-15T01:00:00Z" });
    renderHeader(APPLICANT, { withActions: true });
    await waitFor(() => expect(headerPhoto()).toHaveAttribute("src", "https://storage.test/photos/a1/old.jpg"));

    await user.click(screen.getByRole("button", { name: "Save photo" }));
    await waitFor(() => expect(headerPhoto()).toHaveAttribute("src", "https://storage.test/photos/a1/new.jpg"));
    expect(api.put).toHaveBeenCalledWith("/applicant/profile/photo", expect.any(FormData));
    expect(photoLookups()).toBe(1);
  });

  it("first photo: initials before, the photo right after the upload", async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ url: null });
    api.put.mockResolvedValue({ url: "https://storage.test/photos/a1/first.jpg", updatedAt: "2026-12-15T01:00:00Z" });
    renderHeader(APPLICANT, { withActions: true });
    expect(await screen.findByText("AR")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save photo" }));
    await waitFor(() => expect(headerPhoto()).toHaveAttribute("src", "https://storage.test/photos/a1/first.jpg"));
    expect(screen.queryByText("AR")).not.toBeInTheDocument();
    expect(photoLookups()).toBe(1);
  });

  it("remove: the photo goes and the initials come back at once, with no second lookup", async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ url: "https://storage.test/photos/a1/old.jpg" });
    api.delete.mockResolvedValue({ url: null });
    renderHeader(APPLICANT, { withActions: true });
    await waitFor(() => expect(headerPhoto()).not.toBeNull());

    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(await screen.findByText("AR")).toBeInTheDocument();
    expect(headerPhoto()).toBeNull();
    expect(api.delete).toHaveBeenCalledWith("/applicant/profile/photo");
    expect(photoLookups()).toBe(1);
  });

  it("Setup: a lookup that started before the upload and answers after it never brings back the old answer", async () => {
    const user = userEvent.setup();
    let answerLookup;
    api.get.mockReturnValue(new Promise((resolve) => (answerLookup = resolve)));
    api.put.mockResolvedValue({ url: "https://storage.test/photos/a1/setup.jpg", updatedAt: "2026-12-15T01:00:00Z" });
    const queryClient = renderHeader(APPLICANT, { withActions: true });
    await waitFor(() => expect(photoLookups()).toBe(1)); // started when Confirm set hasProfile, still on its way

    await user.click(screen.getByRole("button", { name: "Save photo" }));
    await waitFor(() => expect(headerPhoto()).toHaveAttribute("src", "https://storage.test/photos/a1/setup.jpg"));
    await act(async () => {
      answerLookup({ url: null }); // the late answer from before the upload
      await Promise.resolve();
    });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0)); // that lookup has settled (or was cancelled)
    expect(queryClient.getQueryData(profilePhotoKey)).toEqual({ url: "https://storage.test/photos/a1/setup.jpg" });
    expect(photoLookups()).toBe(1);
    expect(headerPhoto()).toHaveAttribute("src", "https://storage.test/photos/a1/setup.jpg");
    expect(screen.queryByText("AR")).not.toBeInTheDocument();
  });

  it("a photo link that fails to load (expired) shows the initials", async () => {
    api.get.mockResolvedValue({ url: "https://storage.test/photos/a1/expired.jpg" });
    renderHeader(APPLICANT);
    await waitFor(() => expect(headerPhoto()).not.toBeNull());
    fireEvent.error(headerPhoto());
    expect(await screen.findByText("AR")).toBeInTheDocument();
    expect(headerPhoto()).toBeNull();
  });

  it.each([
    ["an applicant in Setup (no profile yet)", { ...APPLICANT, hasProfile: false }, "AR"],
    ["HR", { userId: "u1", role: "hr", email: "hr@vera.test", fullName: "Rosa Dela Cruz", hasProfile: false, company: null }, "RD"],
    ["the admin", { userId: "u2", role: "admin", email: "admin@vera.test", fullName: "Lito Garcia", hasProfile: false, company: null }, "LG"],
    [
      "a client",
      { userId: "c1", role: "client", email: "ana@kabayan.test", fullName: "Ana Santos", company: { companyId: "co-1", companyName: "Kabayan Mart" } },
      "KM",
    ],
  ])("%s: the own-photo route is never called; the initials stay", async (_who, me, initials) => {
    renderHeader(me);
    expect(await screen.findByText(initials)).toBeInTheDocument();
    await waitFor(() => expect(api.list).toHaveBeenCalled()); // the header's other query has run
    expect(api.get).not.toHaveBeenCalled();
    expect(headerPhoto()).toBeNull();
  });
});

describe("item 82: avatarUrl (given only by the client layout) is shown in the avatar", () => {
  const CLIENT = { userId: "c1", role: "client", email: "ana@kabayan.test", fullName: "Ana Santos", company: { companyId: "co-1", companyName: "Kabayan Mart" } };
  const LOGO = "https://storage.test/logos/co-1/a.png?token=t";

  it("a picture: shown in the avatar; the header itself requests nothing for it", async () => {
    renderHeader(CLIENT, { avatarUrl: LOGO });
    expect(headerPhoto()).toHaveAttribute("src", LOGO);
    expect(screen.queryByText("KM")).not.toBeInTheDocument();
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    expect(api.get).not.toHaveBeenCalled();
  });

  it("null: the initials", () => {
    renderHeader(CLIENT, { avatarUrl: null });
    expect(headerPhoto()).toBeNull();
    expect(screen.getByText("KM")).toBeInTheDocument();
  });

  it("a picture that fails to load: the initials", async () => {
    renderHeader(CLIENT, { avatarUrl: LOGO });
    fireEvent.error(headerPhoto());
    expect(await screen.findByText("KM")).toBeInTheDocument();
    expect(headerPhoto()).toBeNull();
  });
});
