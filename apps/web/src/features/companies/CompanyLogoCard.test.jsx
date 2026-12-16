// Item 82: the Company logo card in the company window (HR and admin). Upload / Replace / Remove, each confirmed
// (decision 49); the browser checks the file first with the shared LOGO_ERRORS messages and sends nothing on a
// problem; the API's message is shown on a server error; { url: null } is a success. Nothing renders for other roles.
import { COMPANY_LOGO, LOGO_ERRORS } from "@vera/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { AuthContext } = await import("@/hooks/authContext");
const { CompanyLogoCard } = await import("./CompanyLogoCard");

const COMPANY = { companyId: "co-1", companyName: "Kabayan Mart" };
const STORED = "https://storage.test/logos/co-1/a.png?token=t";

// jsdom cannot decode images: a stand-in Image "decodes" to `decoded` ({ width, height }) or fails (null).
let decoded;
class FakeImage {
  set src(_url) {
    queueMicrotask(() => {
      if (!decoded) return this.onerror?.();
      this.naturalWidth = decoded.width;
      this.naturalHeight = decoded.height;
      return this.onload?.();
    });
  }
}
const file = (type, bytes = 300, name = "logo.png") => new File([new Uint8Array(bytes)], name, { type });

let logos;
function renderCard(role = "hr") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(["me", "u1"], { userId: "u1", role });
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={{ session: { user: { id: "u1" } }, loading: false, signOut: vi.fn() }}>
        <CompanyLogoCard company={COMPANY} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return container;
}

const input = () => screen.getByLabelText("Choose a company logo");
const logoRequests = () => api.get.mock.calls.filter(([path]) => path === "/admin/companies/logos").length;

beforeEach(() => {
  vi.clearAllMocks();
  logos = {};
  decoded = { width: 200, height: 200 };
  globalThis.Image = FakeImage;
  URL.createObjectURL = vi.fn(() => "blob:chosen-logo");
  URL.revokeObjectURL = vi.fn();
  api.get.mockImplementation(async () => logos);
  api.put.mockResolvedValue({ url: "https://storage.test/logos/co-1/new.png?token=t" });
  api.delete.mockResolvedValue({ url: null });
});

describe("CompanyLogoCard (item 82)", () => {
  it("no logo: the rules, Upload logo, no Remove; the picker takes PNG, JPG and WebP", async () => {
    renderCard();
    expect(await screen.findByRole("heading", { name: "Company logo" })).toBeInTheDocument();
    await waitFor(() => expect(logoRequests()).toBe(1));
    expect(screen.getByText("PNG, JPG or WebP · up to 1 MB · at least 64 × 64 px")).toBeInTheDocument();
    expect(screen.getByText("Shown to agency staff and to this company's client account. Applicants never see it.")).toBeInTheDocument();
    expect(input()).toHaveAttribute("accept", "image/png,image/jpeg,image/webp");
    expect(screen.getByRole("button", { name: "Upload logo" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Remove logo" })).not.toBeInTheDocument();
  });

  it("with a logo: Replace logo and Remove logo", async () => {
    logos = { "co-1": STORED };
    renderCard();
    expect(await screen.findByRole("button", { name: "Replace logo" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remove logo" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Upload logo" })).not.toBeInTheDocument();
  });

  it.each([
    ["an SVG → TYPE", () => file("image/svg+xml", 300, "logo.svg"), LOGO_ERRORS.TYPE],
    ["a PNG of 1 MB + 1 byte → SIZE", () => file("image/png", COMPANY_LOGO.MAX_BYTES + 1), LOGO_ERRORS.SIZE],
    ["a PNG the browser cannot read → UNREADABLE", () => ((decoded = null), file("image/png")), LOGO_ERRORS.UNREADABLE],
    ["a PNG of 63 × 64 px → SMALL", () => ((decoded = { width: 63, height: 64 }), file("image/png")), LOGO_ERRORS.SMALL],
  ])("%s: the shared message, no confirm, nothing sent", async (_label, makeFile, message) => {
    const user = userEvent.setup({ applyAccept: false });
    renderCard();
    await screen.findByRole("button", { name: "Upload logo" });

    await user.upload(input(), makeFile());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(input()).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("upload: a good file opens the confirm with its preview; Save logo sends it in field `logo` and says Logo saved", async () => {
    const user = userEvent.setup();
    renderCard();
    await screen.findByRole("button", { name: "Upload logo" });
    const chosen = file("image/png", 300, "kabayan.png");

    await user.upload(input(), chosen);
    const dialog = await screen.findByRole("dialog", { name: "Save this logo for Kabayan Mart?" });
    expect(within(dialog).getByRole("img", { name: "Chosen logo preview" })).toHaveAttribute("src", "blob:chosen-logo");
    expect(api.put).not.toHaveBeenCalled(); // nothing is sent before the confirm
    const before = logoRequests();
    await user.click(within(dialog).getByRole("button", { name: "Save logo" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Logo saved"));
    const [path, form] = api.put.mock.calls[0];
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(path).toBe("/admin/companies/co-1/logo");
    expect([...form.keys()]).toEqual(["logo"]);
    const sent = form.get("logo");
    expect([sent.name, sent.size, sent.type]).toEqual(["kabayan.png", chosen.size, "image/png"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(logoRequests()).toBe(before + 1)); // the logos map is fetched again
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:chosen-logo");
  });

  it("a 200 { url: null } is a success: Logo saved, the dialog closes, the refetch brings the link", async () => {
    api.put.mockResolvedValue({ url: null });
    const user = userEvent.setup();
    renderCard();
    await screen.findByRole("button", { name: "Upload logo" });

    await user.upload(input(), file("image/webp", 300, "logo.webp"));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save logo" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Logo saved"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a server error: the API's message in the dialog, which stays open; no success toast", async () => {
    api.put.mockRejectedValue(new ApiError(400, "VALIDATION_ERROR", LOGO_ERRORS.TYPE));
    const user = userEvent.setup();
    renderCard();
    await screen.findByRole("button", { name: "Upload logo" });

    await user.upload(input(), file("image/png"));
    const dialog = await screen.findByRole("dialog", { name: "Save this logo for Kabayan Mart?" });
    await user.click(within(dialog).getByRole("button", { name: "Save logo" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(LOGO_ERRORS.TYPE);
    expect(screen.getByRole("dialog", { name: "Save this logo for Kabayan Mart?" })).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Cancel on the upload confirm sends nothing and drops the chosen file", async () => {
    const user = userEvent.setup();
    renderCard();
    await screen.findByRole("button", { name: "Upload logo" });

    await user.upload(input(), file("image/png"));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.put).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:chosen-logo");
  });

  it("Remove logo asks first; confirming sends DELETE and says Logo removed", async () => {
    logos = { "co-1": STORED };
    const user = userEvent.setup();
    renderCard();

    await user.click(await screen.findByRole("button", { name: "Remove logo" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove the logo of Kabayan Mart?" });
    expect(within(dialog).getByText("The company's initials are shown instead. You can upload a logo again at any time.")).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Remove logo" }));

    await waitFor(() => expect(api.delete.mock.calls).toEqual([["/admin/companies/co-1/logo"]]));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Logo removed"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("Cancel on the remove confirm sends nothing", async () => {
    logos = { "co-1": STORED };
    const user = userEvent.setup();
    renderCard();

    await user.click(await screen.findByRole("button", { name: "Remove logo" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.delete).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each(["client", "applicant"])("%s: nothing renders and nothing is requested", async (role) => {
    const container = renderCard(role);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container).toBeEmptyDOMElement();
    expect(api.get).not.toHaveBeenCalled();
  });
});
