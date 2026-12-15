// User Management (decision 19, Phase 4; TC-08/09, TC-110): staff table, Add HR account (validation, body, API error),
// Deactivate / Activate with a confirm, no action on your own row. Decision 59 (TC-195 onward): HR and admin; the admin
// has Staff accounts | Client accounts tabs under one heading, HR only the client accounts (never GET /admin/users).
// Item 80: both roles also get an Applicant accounts tab (its own tests: features/users/ApplicantAccountsTab.test.jsx).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn(), post: vi.fn(), patch: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/hooks/useMe", () => ({ useMe: vi.fn() }));

const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { useMe } = await import("@/hooks/useMe");
const { RequireRole } = await import("@/routes/RequireRole");
const { ADMIN_NAV, navFor } = await import("@/layouts/navigation");
const { default: Users } = await import("./Users");
const { default: Companies } = await import("./Companies"); // decision 70: Add company → Yes → this page

const ME = { userId: "u-admin", role: "admin", email: "admin@vera.test", fullName: "VERA Admin", hasProfile: false };
const ROWS = [
  { userId: "u-admin", email: "admin@vera.test", fullName: "VERA Admin", role: "admin", accountStatus: "active", lastSignInAt: "2030-10-18T00:30:00.000Z", isSelf: true },
  { userId: "u-hr", email: "hr@vera.test", fullName: "Rosa Dela Cruz", role: "hr", accountStatus: "active", lastSignInAt: null, isSelf: false },
  { userId: "u-old", email: "old@vera.test", fullName: "Ben Old", role: "hr", accountStatus: "inactive", lastSignInAt: null, isSelf: false },
];
// Decision 59: client accounts (GET /api/admin/client-accounts).
const CLIENT_ROWS = [
  { userId: "c-1", email: "ana@kabayan.test", fullName: "Ana Santos", companyId: "co-1", companyName: "Kabayan Mart", accountStatus: "active", createdAt: "2026-12-01T00:00:00.000Z", lastSignInAt: null },
  { userId: "c-2", email: "ben@claygo.test", fullName: "Ben Cruz", companyId: "co-2", companyName: "ClayGo", accountStatus: "inactive", createdAt: "2026-12-01T00:00:00.000Z", lastSignInAt: "2030-10-18T00:30:00.000Z" },
];
const company = (i) => ({ companyId: `co-${String(i).padStart(3, "0")}`, companyName: `Company ${String(i).padStart(3, "0")}` });

function renderAt(path = "/admin/users", entries = [path]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: "/admin", element: <p>HR home</p> },
      // decision 59: the route is in the staff branch (HR and admin), as in app/routes.jsx
      { element: <RequireRole roles={["admin", "hr"]} />, children: [{ path: "/admin/users", element: <Users /> }] },
    ],
    { initialEntries: entries, initialIndex: entries.length - 1 },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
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

describe("who sees what (decision 59)", () => {
  it("the nav item is shown to admin and to HR, once each; nothing else is hidden from HR", () => {
    for (const role of ["admin", "hr"]) {
      const nav = navFor(ADMIN_NAV, role);
      expect(nav.filter((i) => i.label === "User Management")).toEqual([expect.objectContaining({ to: "/admin/users" })]);
      expect(nav).toHaveLength(ADMIN_NAV.length);
    }
    expect(ADMIN_NAV.some((i) => i.roles)).toBe(false);
  });

  for (const path of ["/admin/users", "/admin/users?tab=staff"]) {
    it(`HR at ${path}: one heading, tabs Client accounts (selected) and Applicant accounts (item 80), no Staff accounts, GET /admin/users never called`, async () => {
      useMe.mockReturnValue({ data: { ...ME, userId: "u-hr", role: "hr" } });
      api.get.mockImplementation(async (p) => (p === "/admin/client-accounts" ? CLIENT_ROWS : ROWS));
      renderAt(path);
      expect(await screen.findByText("Ana Santos")).toBeInTheDocument();
      expect(screen.getAllByRole("heading", { name: "User Management" })).toHaveLength(1);
      // item 80: HR now has tabs (was: no tablist); Staff accounts is still never offered to HR
      const tablist = screen.getByRole("tablist", { name: "Account type" });
      expect(within(tablist).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Client accounts", "Applicant accounts"]);
      expect(screen.getByRole("tab", { name: "Client accounts" })).toHaveAttribute("aria-selected", "true");
      expect(api.list).not.toHaveBeenCalled(); // the Applicant accounts tab is not mounted until chosen
      expect(screen.queryByRole("tab", { name: "Staff accounts" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Add HR account" })).not.toBeInTheDocument();
      expect(screen.queryByText("Rosa Dela Cruz")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Add client account" })).toBeInTheDocument();
      expect(api.get.mock.calls.map(([p]) => p)).toEqual(["/admin/client-accounts"]);
      expect(api.get).not.toHaveBeenCalledWith("/admin/users");
    });
  }

  it("admin: one heading, the tabs under it, Staff accounts first; Client accounts in the URL", async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(async (p) => (p === "/admin/client-accounts" ? CLIENT_ROWS : ROWS));
    const router = renderAt();
    await rowsLoaded();
    const headings = screen.getAllByRole("heading", { name: "User Management" });
    expect(headings).toHaveLength(1);
    const tablist = screen.getByRole("tablist", { name: "Account type" });
    // the tab list follows the heading in document order
    expect(headings[0].compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(tablist).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Staff accounts", "Client accounts", "Applicant accounts"]); // item 80
    expect(screen.getByRole("tab", { name: "Staff accounts" })).toHaveAttribute("aria-selected", "true");
    expect(api.get).not.toHaveBeenCalledWith("/admin/client-accounts");

    await user.click(screen.getByRole("tab", { name: "Client accounts" }));
    expect(await screen.findByText("Ana Santos")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?tab=clients");
    expect(screen.getAllByRole("heading", { name: "User Management" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Add HR account" })).not.toBeInTheDocument();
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

// Decision 59: the Client accounts tab (HR and admin).
describe("Client accounts", () => {
  const asHr = () => {
    useMe.mockReturnValue({ data: { ...ME, userId: "u-hr", role: "hr" } });
    api.get.mockImplementation(async (p) => (p === "/admin/client-accounts" ? CLIENT_ROWS : ROWS));
  };
  async function clientRows() {
    await screen.findByText("Ana Santos");
    return screen.getAllByRole("row");
  }

  it("lists name / email, company, status, last sign-in, Edit and Deactivate / Activate", async () => {
    asHr();
    renderAt();
    const [header, ana, ben] = await clientRows();
    expect(within(header).getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "Name", "Company", "Status", "Last sign-in", "Actions",
    ]);
    expect(within(ana).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      "ASAna Santosana@kabayan.test", "Kabayan Mart", "Active", "Never", "EditDeactivate",
    ]);
    expect(within(ben).getAllByRole("cell")[2]).toHaveTextContent("Inactive");
    expect(within(ben).getAllByRole("cell")[3]).toHaveTextContent("Oct 18, 2030, 8:30 AM");
    expect(within(ben).getByRole("button", { name: "Activate" })).toBeInTheDocument();
    expect(screen.getByText("Client accounts approve their own company's job vacancies. They see nothing else in VERA.")).toBeInTheDocument();
  });

  it("shows an empty state with Add client account", async () => {
    asHr();
    api.get.mockResolvedValue([]);
    renderAt();
    expect(await screen.findByText("No client accounts")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Add client account" })).toHaveLength(2);
  });

  it("shows an error state with Try again", async () => {
    asHr();
    api.get.mockRejectedValue(new ApiError(500, "INTERNAL", "boom"));
    renderAt();
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("Add client account: every company in the select (105 over two pages), validation, asks first, one password sent", async () => {
    const user = userEvent.setup();
    asHr();
    const all = Array.from({ length: 105 }, (_, i) => company(i + 1));
    api.list.mockImplementation(async (p) => {
      const page = Number(new URLSearchParams(p.split("?")[1]).get("page"));
      return { data: all.slice((page - 1) * 100, page * 100), meta: { page, pageSize: 100, total: 105 } };
    });
    api.post.mockResolvedValue({ ...CLIENT_ROWS[0], userId: "c-new", fullName: "Cora Reyes" });
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Add client account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add client account" });
    const select = within(dialog).getByLabelText("Company");
    await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(106)); // + "Choose the company"
    expect(api.list.mock.calls.map(([p]) => p)).toEqual([
      "/admin/companies?search=&page=1&pageSize=100",
      "/admin/companies?search=&page=2&pageSize=100",
    ]);
    expect(within(select).getAllByRole("option").at(-1)).toHaveTextContent("Company 105");

    await user.click(within(dialog).getByRole("button", { name: "Create client account" }));
    expect(await within(dialog).findByText("Choose the company", { selector: "p" })).toBeInTheDocument();
    expect(within(dialog).getByText("Enter the full name")).toBeInTheDocument();
    expect(within(dialog).getByText("Enter the email address")).toBeInTheDocument();
    expect(within(dialog).getByText("Confirm the password")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await user.selectOptions(select, "co-105");
    await user.type(within(dialog).getByLabelText("Full name"), "Cora Reyes");
    await user.type(within(dialog).getByLabelText("Email"), "cora@company105.test");
    await user.type(within(dialog).getByLabelText("Password"), "Client123");
    await user.type(within(dialog).getByLabelText("Confirm password"), "Client124");
    await user.click(within(dialog).getByRole("button", { name: "Create client account" }));
    expect(await within(dialog).findByText("Passwords do not match")).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Confirm password"));
    await user.type(within(dialog).getByLabelText("Confirm password"), "Client123");
    await user.click(within(dialog).getByRole("button", { name: "Create client account" }));

    // decision 49: asks first, naming the company; Cancel sends nothing
    const confirm = await screen.findByRole("dialog", { name: "Create the client account for Cora Reyes?" });
    expect(confirm).toHaveTextContent("approve the job vacancies of Company 105");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Create the client account for Cora Reyes?" })).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Create client account" }));
    await confirmIn(user, "Create the client account for Cora Reyes?", "Create client account");
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/client-accounts", {
        companyId: "co-105",
        fullName: "Cora Reyes",
        email: "cora@company105.test",
        password: "Client123",
      }),
    );
    expect(api.post).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith("Client account created for Cora Reyes");
  });

  it("a 409 (email taken) is shown in the dialog", async () => {
    const user = userEvent.setup();
    asHr();
    api.list.mockResolvedValue({ data: [company(1)], meta: { page: 1, pageSize: 100, total: 1 } });
    api.post.mockRejectedValue(new ApiError(409, "CONFLICT", "An account with this email already exists."));
    renderAt();
    await user.click(await screen.findByRole("button", { name: "Add client account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add client account" });
    await waitFor(() => expect(within(within(dialog).getByLabelText("Company")).getAllByRole("option")).toHaveLength(2));
    await user.selectOptions(within(dialog).getByLabelText("Company"), "co-001");
    await user.type(within(dialog).getByLabelText("Full name"), "Cora Reyes");
    await user.type(within(dialog).getByLabelText("Email"), "ana@kabayan.test");
    await user.type(within(dialog).getByLabelText("Password"), "Client123");
    await user.type(within(dialog).getByLabelText("Confirm password"), "Client123");
    await user.click(within(dialog).getByRole("button", { name: "Create client account" }));
    await confirmIn(user, "Create the client account for Cora Reyes?", "Create client account");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("An account with this email already exists.");
  });

  it("Edit sends only the changed fields to the client-accounts route (asks first)", async () => {
    const user = userEvent.setup();
    asHr();
    api.patch.mockResolvedValue({ ...CLIENT_ROWS[0], fullName: "Ana M. Santos", passwordChanged: true });
    renderAt();
    await user.click(within((await clientRows())[1]).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Ana Santos" });
    expect(within(dialog).getByText("Share a new password with the client.")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Email")).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Company")).not.toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Full name"));
    await user.type(within(dialog).getByLabelText("Full name"), "Ana M. Santos");
    await user.type(within(dialog).getByLabelText("New password"), "Client999");
    await user.type(within(dialog).getByLabelText("Confirm new password"), "Client999");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await confirmIn(user, "Save the changes for Ana Santos?", "Save changes");
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/admin/client-accounts/c-1", { fullName: "Ana M. Santos", password: "Client999" }),
    );
    expect(api.patch).toHaveBeenCalledOnce();
  });

  it("Deactivate and Activate confirm first, then patch the client-accounts status route", async () => {
    const user = userEvent.setup();
    asHr();
    api.patch.mockResolvedValueOnce({ userId: "c-1", accountStatus: "inactive", signInBlocked: true });
    renderAt();
    await user.click(within((await clientRows())[1]).getByRole("button", { name: "Deactivate" }));
    const dialog = await screen.findByRole("dialog", { name: "Deactivate Ana Santos?" });
    expect(within(dialog).getByText("Ana Santos can no longer sign in. Their past work stays in VERA.")).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/client-accounts/c-1/status", { accountStatus: "inactive" }));
    expect(toast.success).toHaveBeenCalledWith("Ana Santos can no longer sign in");

    api.patch.mockResolvedValueOnce({ userId: "c-2", accountStatus: "active", signInBlocked: false });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Deactivate Ana Santos?" })).not.toBeInTheDocument());
    await user.click(within(screen.getAllByRole("row")[2]).getByRole("button", { name: "Activate" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Activate Ben Cruz?" })).getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/client-accounts/c-2/status", { accountStatus: "active" }));
    expect(api.patch.mock.calls.every(([p]) => p.startsWith("/admin/client-accounts/"))).toBe(true);
  });
});

// Decision 70: ?tab=clients&addFor=<companyId> (after Add company, or the company window's link) opens Add client account
// once with that company chosen; the param is removed from the address (replace).
describe("decision 70: addFor", () => {
  const COMPANIES = [company(1), company(2), company(3)];
  const DIALOG = "Add client account";

  beforeEach(() => {
    useMe.mockReturnValue({ data: { ...ME, userId: "u-hr", role: "hr" } });
    api.get.mockImplementation(async (p) => (p === "/admin/client-accounts" ? CLIENT_ROWS : ROWS));
    api.list.mockResolvedValue({ data: COMPANIES, meta: { page: 1, pageSize: 100, total: COMPANIES.length } });
    api.post.mockResolvedValue({ ...CLIENT_ROWS[0], userId: "c-new", fullName: "Cora Reyes" });
  });

  async function openDialog() {
    const dialog = await screen.findByRole("dialog", { name: DIALOG });
    const select = within(dialog).getByLabelText("Company");
    await waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(4)); // + "Choose the company"
    return { dialog, select };
  }

  // Fills the form and presses Create client account; returns the "Create the client account for …?" confirm (still open).
  async function fillAndCreate(user, dialog) {
    await user.type(within(dialog).getByLabelText("Full name"), "Cora Reyes");
    await user.type(within(dialog).getByLabelText("Email"), "cora@company.test");
    await user.type(within(dialog).getByLabelText("Password"), "Client123");
    await user.type(within(dialog).getByLabelText("Confirm password"), "Client123");
    await user.click(within(dialog).getByRole("button", { name: "Create client account" }));
    return screen.findByRole("dialog", { name: "Create the client account for Cora Reyes?" });
  }

  it("HR: opens Add client account with the company chosen, clears the param (replace), and sends that company", async () => {
    const user = userEvent.setup();
    const router = renderAt("/admin/users?tab=clients&addFor=co-002", ["/admin", "/admin/users?tab=clients&addFor=co-002"]);
    const { dialog, select } = await openDialog();
    await waitFor(() => expect(select).toHaveValue("co-002"));
    expect(within(select).getByRole("option", { name: "Company 002" }).selected).toBe(true);
    await waitFor(() => expect(router.state.location.search).toBe("?tab=clients"));
    expect(router.state.historyAction).toBe("REPLACE");

    const confirm = await fillAndCreate(user, dialog);
    expect(confirm).toHaveTextContent("approve the job vacancies of Company 002");
    await user.click(within(confirm).getByRole("button", { name: "Create client account" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/client-accounts", {
        companyId: "co-002",
        fullName: "Cora Reyes",
        email: "cora@company.test",
        password: "Client123",
      }),
    );
    expect(api.post).toHaveBeenCalledOnce();
  });

  it("the company can be changed; Back / Forward do not reopen it; the page's own Add starts with no company", async () => {
    const user = userEvent.setup();
    const router = renderAt("/admin/users?tab=clients&addFor=co-002", ["/admin", "/admin/users?tab=clients&addFor=co-002"]);
    const { dialog, select } = await openDialog();
    await waitFor(() => expect(select).toHaveValue("co-002"));
    await user.selectOptions(select, "co-001");
    expect(select).toHaveValue("co-001");
    const confirm = await fillAndCreate(user, dialog);
    expect(confirm).toHaveTextContent("approve the job vacancies of Company 001");
    await user.click(within(confirm).getByRole("button", { name: "Create client account" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/client-accounts", expect.objectContaining({ companyId: "co-001" })));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: DIALOG })).not.toBeInTheDocument());

    await router.navigate(-1);
    expect(await screen.findByText("HR home")).toBeInTheDocument();
    await router.navigate(1);
    expect(await screen.findByText("Ana Santos")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?tab=clients");
    expect(screen.queryByRole("dialog", { name: DIALOG })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add client account" }));
    const again = await openDialog();
    expect(again.select).toHaveValue("");
  });

  for (const [label, addFor] of [
    ["an unknown id", "co-999"],
    ["a malformed id", "not-a-uuid%3Cx%3E"],
    ["an empty id", ""],
  ]) {
    it(`${label}: the dialog opens with no company chosen, no error, and the id is never sent`, async () => {
      const router = renderAt(`/admin/users?tab=clients&addFor=${addFor}`);
      const { dialog, select } = await openDialog();
      expect(select).toHaveValue("");
      expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
      await waitFor(() => expect(router.state.location.search).toBe("?tab=clients"));
      expect(await screen.findByText("Ana Santos")).toBeInTheDocument(); // the page itself renders normally
      expect(api.get.mock.calls.map(([p]) => p)).toEqual(["/admin/client-accounts"]);
      expect(api.list.mock.calls.map(([p]) => p)).toEqual(["/admin/companies?search=&page=1&pageSize=100"]);
      expect(api.post).not.toHaveBeenCalled();
    });
  }

  it("without addFor the dialog stays closed and the address is unchanged", async () => {
    const router = renderAt("/admin/users?tab=clients");
    expect(await screen.findByText("Ana Santos")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(router.state.location.search).toBe("?tab=clients");
    expect(api.list).not.toHaveBeenCalled();
  });

  it("a stale all-companies cache without the new company: Add company → Yes still ends with the new company chosen", async () => {
    const user = userEvent.setup();
    const NEW = { companyId: "co-new", companyName: "New Mart" };
    // the server already has the new company; the browser's cached list (earlier in the session) does not
    api.list.mockImplementation(async (p) =>
      p.includes("page=")
        ? { data: [...COMPANIES, NEW], meta: { page: 1, pageSize: 100, total: 4 } }
        : { data: COMPANIES, meta: { page: 1, pageSize: 100, total: 3 } },
    );
    api.post.mockImplementation(async (p) => (p === "/admin/companies" ? { ...NEW, industry: "Retail" } : CLIENT_ROWS[0]));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    queryClient.setQueryData(["companies", "all"], COMPANIES); // useAllCompanies' key, filled before the create
    const router = createMemoryRouter(
      [
        {
          element: <RequireRole roles={["admin", "hr"]} />,
          children: [
            { path: "/admin/companies", element: <Companies /> },
            { path: "/admin/users", element: <Users /> },
          ],
        },
      ],
      { initialEntries: ["/admin/companies"] },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await user.click((await screen.findAllByRole("button", { name: "Add company" }))[0]);
    for (const [label, value] of [["Company name", "New Mart"], ["Industry", "Retail"], ["Name", "Liza Santos"], ["Email", "liza@newmart.test"]]) {
      await user.click(screen.getByLabelText(label));
      await user.paste(value);
    }
    await user.click(screen.getByRole("button", { name: "Save company" }));
    await confirmIn(user, "Add New Mart?", "Save company");
    const offer = await screen.findByRole("dialog", { name: "Create a client account for New Mart?" });
    // the create marked the cached list stale (useCreateCompany invalidates ["companies"], which covers ["companies", "all"])
    expect(queryClient.getQueryData(["companies", "all"])).toEqual(COMPANIES);
    expect(queryClient.getQueryState(["companies", "all"]).isInvalidated).toBe(true);
    expect(api.list.mock.calls.some(([p]) => p.includes("page="))).toBe(false); // nothing refetched it yet

    await user.click(within(offer).getByRole("button", { name: "Yes" }));
    const dialog = await screen.findByRole("dialog", { name: DIALOG });
    const select = within(dialog).getByLabelText("Company");
    await waitFor(() => expect(select).toHaveValue("co-new"));
    expect(within(select).getByRole("option", { name: "New Mart" }).selected).toBe(true);
    expect(api.list).toHaveBeenCalledWith("/admin/companies?search=&page=1&pageSize=100"); // refetched on mount
    expect(router.state.location.search).toBe("?tab=clients");
  });

  it("admin: the Client accounts tab is selected and the dialog opens with the company chosen", async () => {
    useMe.mockReturnValue({ data: ME });
    const router = renderAt("/admin/users?tab=clients&addFor=co-003");
    const { select } = await openDialog();
    await waitFor(() => expect(select).toHaveValue("co-003"));
    // the page behind the modal dialog is hidden from the accessibility tree
    expect(screen.getByRole("tab", { name: "Client accounts", hidden: true })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Staff accounts", hidden: true })).toHaveAttribute("aria-selected", "false");
    await waitFor(() => expect(router.state.location.search).toBe("?tab=clients"));
    expect(api.get).not.toHaveBeenCalledWith("/admin/users");
  });
});
