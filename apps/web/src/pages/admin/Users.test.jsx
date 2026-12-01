// User Management (decision 19, Phase 4; TC-08/09, TC-110): admin-only nav item and route, staff table, Add HR
// account (validation, body, API error), Deactivate / Activate with a confirm, no action on your own row.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/hooks/useMe", () => ({ useMe: vi.fn() }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { useMe } = await import("@/hooks/useMe");
const { RequireRole } = await import("@/routes/RequireRole");
const { ADMIN_NAV, navFor } = await import("@/layouts/navigation");
const { default: Users } = await import("./Users");

const ME = { userId: "u-admin", role: "admin", email: "admin@vera.test", fullName: "VERA Admin", hasProfile: false };
const ROWS = [
  { userId: "u-admin", email: "admin@vera.test", fullName: "VERA Admin", role: "admin", accountStatus: "active", lastSignInAt: "2030-10-18T00:30:00.000Z", isSelf: true },
  { userId: "u-hr", email: "hr@vera.test", fullName: "Rosa Dela Cruz", role: "hr", accountStatus: "active", lastSignInAt: null, isSelf: false },
  { userId: "u-old", email: "old@vera.test", fullName: "Ben Old", role: "hr", accountStatus: "inactive", lastSignInAt: null, isSelf: false },
];

function renderAt(path = "/admin/users") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin", element: <p>HR home</p> },
      { element: <RequireRole roles={["admin"]} />, children: [{ path: "/admin/users", element: <Users /> }] },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

// The table shows skeleton rows while loading: wait for the data before picking a row.
async function rowsLoaded() {
  await screen.findByText("Rosa Dela Cruz");
  return screen.getAllByRole("row");
}

beforeEach(() => {
  vi.clearAllMocks();
  useMe.mockReturnValue({ data: ME });
  api.get.mockResolvedValue(ROWS);
});

describe("admin only", () => {
  it("the nav item is shown to admin and never to HR", () => {
    expect(navFor(ADMIN_NAV, "admin").map((i) => i.label)).toContain("User Management");
    const hrNav = navFor(ADMIN_NAV, "hr").map((i) => i.label);
    expect(hrNav).toContain("Applicant Pool");
    expect(hrNav).not.toContain("User Management");
    expect(hrNav).toHaveLength(ADMIN_NAV.length - 1);
  });

  it("HR opening /admin/users is sent home and nothing is loaded", async () => {
    useMe.mockReturnValue({ data: { ...ME, role: "hr" } });
    renderAt();
    expect(await screen.findByText("HR home")).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe("staff table", () => {
  it("lists staff with role, status, last sign-in; your own row has Edit only (no Deactivate)", async () => {
    renderAt();
    expect(await screen.findByText("Rosa Dela Cruz")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/admin/users");
    const [, admin, hr, old] = screen.getAllByRole("row");
    expect(within(admin).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      "VAVERA Admin(you)admin@vera.test", "Admin", "Active", "Oct 18, 2030, 8:30 AM", "Edit",
    ]);
    expect(within(admin).getAllByRole("button").map((b) => b.textContent)).toEqual(["Edit"]);
    expect(within(hr).getAllByRole("button").map((b) => b.textContent)).toEqual(["Edit", "Deactivate"]);
    expect(within(hr).getByRole("button", { name: "Deactivate" })).toBeInTheDocument();
    expect(within(hr).getAllByRole("cell")[3]).toHaveTextContent("Never");
    expect(within(old).getAllByRole("cell")[2]).toHaveTextContent("Inactive");
    expect(within(old).getByRole("button", { name: "Activate" })).toBeInTheDocument();
    // decision 36: the page header has no description
    const heading = screen.getByRole("heading", { name: "User Management", level: 1 });
    expect(heading.nextElementSibling).toBeNull();
    expect(screen.queryByText(/HR staff cannot register by themselves/)).not.toBeInTheDocument();
  });

  it("shows an error state with Try again", async () => {
    api.get.mockRejectedValue(new ApiError(500, "INTERNAL", "boom"));
    renderAt();
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
  });
});

// Decision 49: Create HR account and Edit's Save changes ask first; confirm inside that dialog.
async function confirmIn(user, title, label) {
  const confirm = await screen.findByRole("dialog", { name: title });
  await user.click(within(confirm).getByRole("button", { name: label }));
  return confirm;
}

describe("Add HR account", () => {
  it("validates, then posts email, name, and one password (the confirm field is never sent)", async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValue({ userId: "u-new", email: "new@vera.test", fullName: "New HR", role: "hr", accountStatus: "active" });
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Add HR account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add HR account" });
    expect(within(dialog).queryByLabelText("Temporary password")).not.toBeInTheDocument();
    // decision 36: no description under the title, and the dialog is not described by anything
    expect(within(dialog).getByRole("heading", { name: "Add HR account" }).nextElementSibling).toBeNull();
    expect(within(dialog).queryByText(/can sign in right away/)).not.toBeInTheDocument();
    expect(dialog).not.toHaveAttribute("aria-describedby");

    await user.type(within(dialog).getByLabelText("Password"), "abcdefgh");
    await user.click(within(dialog).getByRole("button", { name: "Create HR account" }));
    expect(await within(dialog).findByText("Enter the email address")).toBeInTheDocument();
    expect(within(dialog).getByText("Enter the full name")).toBeInTheDocument();
    expect(within(dialog).getAllByText(/At least 8 characters with a letter and a number/)).toHaveLength(2); // hint + error
    expect(within(dialog).getByText("Confirm the password")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText("Email"), "new@vera.test");
    await user.type(within(dialog).getByLabelText("Full name"), "New HR");
    await user.clear(within(dialog).getByLabelText("Password"));
    await user.type(within(dialog).getByLabelText("Password"), "Temp1234");
    await user.type(within(dialog).getByLabelText("Confirm password"), "Temp1234");
    await user.click(within(dialog).getByRole("button", { name: "Create HR account" }));
    await confirmIn(user, "Create the HR account for New HR?", "Create HR account");
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/users", { email: "new@vera.test", fullName: "New HR", temporaryPassword: "Temp1234" }),
    );
    expect(toast.success).toHaveBeenCalledWith("HR account created for New HR");
  });

  it("decision 49: Create HR account asks first; Cancel sends nothing; confirming sends once", async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValue({ userId: "u-new", email: "new@vera.test", fullName: "New HR", role: "hr", accountStatus: "active" });
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Add HR account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add HR account" });
    await user.type(within(dialog).getByLabelText("Email"), "new@vera.test");
    await user.type(within(dialog).getByLabelText("Full name"), "New HR");
    await user.type(within(dialog).getByLabelText("Password"), "Temp1234");
    await user.type(within(dialog).getByLabelText("Confirm password"), "Temp1234");
    await user.click(within(dialog).getByRole("button", { name: "Create HR account" }));

    const confirm = await screen.findByRole("dialog", { name: "Create the HR account for New HR?" });
    expect(confirm).toHaveTextContent("new@vera.test can sign in with this password right away. Share it with them; VERA sends no email.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Create the HR account for New HR?" })).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();
    expect(within(dialog).getByLabelText("Email")).toHaveValue("new@vera.test");

    await user.click(within(dialog).getByRole("button", { name: "Create HR account" }));
    await confirmIn(user, "Create the HR account for New HR?", "Create HR account");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("HR account created for New HR"));
    expect(api.post).toHaveBeenCalledOnce();
  });

  it("decision 40-1: Password and Confirm password each have their own show / hide button", async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Add HR account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add HR account" });
    const password = within(dialog).getByLabelText("Password");
    const confirm = within(dialog).getByLabelText("Confirm password");
    const [showPassword, showConfirm] = within(dialog).getAllByRole("button", { name: "Show password" });
    expect(showPassword).toHaveAttribute("aria-controls", "temporaryPassword");
    expect(showConfirm).toHaveAttribute("aria-controls", "confirmPassword");

    await user.type(password, "Temp1234");
    await user.click(showPassword);
    expect(password).toHaveAttribute("type", "text");
    expect(password).toHaveValue("Temp1234");
    expect(showPassword).toHaveAccessibleName("Hide password");
    expect(confirm).toHaveAttribute("type", "password");
    await user.click(showConfirm);
    expect(confirm).toHaveAttribute("type", "text");
    expect(api.post).not.toHaveBeenCalled(); // the toggles never submit the form
  });

  it("a confirm password that does not match → error in the dialog, nothing posted", async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Add HR account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add HR account" });
    await user.type(within(dialog).getByLabelText("Email"), "new@vera.test");
    await user.type(within(dialog).getByLabelText("Full name"), "New HR");
    await user.type(within(dialog).getByLabelText("Password"), "Temp1234");
    await user.type(within(dialog).getByLabelText("Confirm password"), "Temp12345");
    await user.click(within(dialog).getByRole("button", { name: "Create HR account" }));
    expect(await within(dialog).findByText("Passwords do not match")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /^Create the HR account/ })).not.toBeInTheDocument(); // decision 49: no confirm when invalid
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a 409 (email taken) is shown in the dialog", async () => {
    const user = userEvent.setup();
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "An account with this email already exists."));
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Add HR account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add HR account" });
    await user.type(within(dialog).getByLabelText("Email"), "hr@vera.test");
    await user.type(within(dialog).getByLabelText("Full name"), "Dup");
    await user.type(within(dialog).getByLabelText("Password"), "Temp1234");
    await user.type(within(dialog).getByLabelText("Confirm password"), "Temp1234");
    await user.click(within(dialog).getByRole("button", { name: "Create HR account" }));
    await confirmIn(user, "Create the HR account for Dup?", "Create HR account");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("An account with this email already exists.");
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Edit (full name / password, Oct 19 change 1b)", () => {
  async function openEdit(user, rowIndex, title) {
    renderAt();
    await user.click(within((await rowsLoaded())[rowIndex]).getByRole("button", { name: "Edit" }));
    return screen.findByRole("dialog", { name: title });
  }

  it("prefills the name, keeps the email non-editable, and sends only a changed name", async () => {
    const user = userEvent.setup();
    api.patch.mockResolvedValue({ ...ROWS[1], fullName: "Rosa M. Dela Cruz", passwordChanged: false });
    const dialog = await openEdit(user, 2, "Edit Rosa Dela Cruz");
    expect(within(dialog).getByLabelText("Full name")).toHaveValue("Rosa Dela Cruz");
    // decision 40-1: the description is one sentence; no "Email: … (cannot be changed)" and no "VERA sends no email"
    const description = within(dialog).getByText("Share a new password with the staff member.");
    expect(description.textContent).toBe("Share a new password with the staff member.");
    expect(within(dialog).queryByText(/cannot be changed/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/VERA sends no email/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/hr@vera\.test/)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Email")).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole("textbox").map((t) => t.id)).toEqual(["fullName"]); // the only text input

    await user.clear(within(dialog).getByLabelText("Full name"));
    await user.type(within(dialog).getByLabelText("Full name"), "Rosa M. Dela Cruz");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    // decision 49: asks first, naming the change; Cancel sends nothing
    const confirm = await screen.findByRole("dialog", { name: "Save the changes for Rosa Dela Cruz?" });
    expect(confirm).toHaveTextContent("Full name: Rosa M. Dela Cruz");
    expect(confirm).not.toHaveTextContent("A new password");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Save the changes for Rosa Dela Cruz?" })).not.toBeInTheDocument());
    expect(api.patch).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await confirmIn(user, "Save the changes for Rosa Dela Cruz?", "Save changes");
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/users/u-hr", { fullName: "Rosa M. Dela Cruz" }));
    expect(api.patch).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith("Saved the changes for Rosa M. Dela Cruz");
  });

  it("decision 40-1: New password and Confirm new password each have their own show / hide button", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit(user, 2, "Edit Rosa Dela Cruz");
    const password = within(dialog).getByLabelText("New password");
    const confirm = within(dialog).getByLabelText("Confirm new password");
    const [showPassword, showConfirm] = within(dialog).getAllByRole("button", { name: "Show password" });
    expect(showPassword).toHaveAttribute("aria-controls", "password");
    expect(showConfirm).toHaveAttribute("aria-controls", "confirmPassword");
    expect(password).toHaveAttribute("type", "password");
    expect(confirm).toHaveAttribute("type", "password");

    await user.click(showPassword);
    expect(password).toHaveAttribute("type", "text");
    expect(showPassword).toHaveAccessibleName("Hide password");
    expect(showPassword).toHaveAttribute("aria-pressed", "true");
    expect(confirm).toHaveAttribute("type", "password"); // the other field is unchanged

    await user.click(showConfirm);
    expect(confirm).toHaveAttribute("type", "text");
    await user.click(within(dialog).getAllByRole("button", { name: "Hide password" })[0]);
    expect(password).toHaveAttribute("type", "password");
    expect(api.patch).not.toHaveBeenCalled(); // the toggles never submit the form
  });

  it("a new password with a matching confirm sends only the password (your own row too)", async () => {
    const user = userEvent.setup();
    api.patch.mockResolvedValue({ ...ROWS[0], passwordChanged: true });
    const dialog = await openEdit(user, 1, "Edit VERA Admin");
    await user.type(within(dialog).getByLabelText("New password"), "NewPass123");
    await user.type(within(dialog).getByLabelText("Confirm new password"), "NewPass123");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    const confirm = await screen.findByRole("dialog", { name: "Save the changes for VERA Admin?" });
    expect(confirm).toHaveTextContent("A new password (share it with them)");
    expect(confirm).not.toHaveTextContent("NewPass123"); // the password itself is never shown
    await user.click(within(confirm).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/users/u-admin", { password: "NewPass123" }));
  });

  it("a mismatched confirm, a weak password, or no change → message, nothing sent", async () => {
    const user = userEvent.setup();
    const dialog = await openEdit(user, 2, "Edit Rosa Dela Cruz");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByText("Nothing to change.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /^Save the changes for/ })).not.toBeInTheDocument(); // decision 49: no confirm

    await user.type(within(dialog).getByLabelText("New password"), "NewPass123");
    await user.type(within(dialog).getByLabelText("Confirm new password"), "NewPass124");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByText("Passwords do not match")).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText("New password"));
    await user.type(within(dialog).getByLabelText("New password"), "abcdefgh");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findAllByText(/At least 8 characters with a letter and a number/)).toHaveLength(2); // hint + error
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("an API error is shown in the dialog", async () => {
    const user = userEvent.setup();
    api.patch.mockRejectedValue(new ApiError(502, "AUTH_PROVIDER", "Could not update the account. Try again."));
    const dialog = await openEdit(user, 3, "Edit Ben Old");
    await user.type(within(dialog).getByLabelText("New password"), "NewPass123");
    await user.type(within(dialog).getByLabelText("Confirm new password"), "NewPass123");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await confirmIn(user, "Save the changes for Ben Old?", "Save changes");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Could not update the account. Try again.");
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Deactivate / Activate", () => {
  it("deactivate confirms with the consequence, then patches", async () => {
    const user = userEvent.setup();
    api.patch.mockResolvedValue({ userId: "u-hr", accountStatus: "inactive", signInBlocked: true });
    renderAt();
    await user.click(within((await rowsLoaded())[2]).getByRole("button", { name: "Deactivate" }));
    const dialog = await screen.findByRole("dialog", { name: "Deactivate Rosa Dela Cruz?" });
    expect(within(dialog).getByText("Rosa Dela Cruz can no longer sign in. Their past work stays in VERA.")).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/users/u-hr/status", { accountStatus: "inactive" }));
    expect(toast.success).toHaveBeenCalledWith("Rosa Dela Cruz can no longer sign in");
  });

  it("a failed Supabase ban warns to press Deactivate again", async () => {
    const user = userEvent.setup();
    api.patch.mockResolvedValue({ userId: "u-hr", accountStatus: "inactive", signInBlocked: false });
    renderAt();
    await user.click(within((await rowsLoaded())[2]).getByRole("button", { name: "Deactivate" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Deactivate" }));
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith("Rosa Dela Cruz is deactivated in VERA, but the sign-in block failed. Press Deactivate again."),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("activate patches active; a 409 is shown in the dialog", async () => {
    const user = userEvent.setup();
    api.patch.mockRejectedValueOnce(new ApiError(409, "CONFLICT", "Keep at least one active admin."));
    renderAt();
    await user.click(within((await rowsLoaded())[3]).getByRole("button", { name: "Activate" }));
    const dialog = await screen.findByRole("dialog", { name: "Activate Ben Old?" });
    await user.click(within(dialog).getByRole("button", { name: "Activate" }));
    expect(api.patch).toHaveBeenCalledWith("/admin/users/u-old/status", { accountStatus: "active" });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Keep at least one active admin.");
  });
});
