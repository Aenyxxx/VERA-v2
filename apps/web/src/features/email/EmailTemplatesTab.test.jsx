// Decision 55 remainder: System Settings → Email templates (A14 HR and admin). The list, Off / On with its confirm and
// the pending count, the editor (inline errors from emailTemplateErrors, placeholder chips, the fixed footer, the server
// preview), Save and Reset to default asking first.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { list: vi.fn(), get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useMe", () => ({ useMe: () => ({ data: { userId: "u1", role: "hr" }, isLoading: false }) }));

const { DEFAULT_EMAIL_TEMPLATE, EMAIL_FOOTER } = await import("@vera/shared");
const { api, ApiError } = await import("@/lib/apiClient");
const { toast } = await import("sonner");
const { default: Settings } = await import("@/pages/admin/Settings");
const { turnedOffMessage } = await import("./messages");

const TEMPLATES = [
  { templateKey: "application_submitted", label: "Application received", ...DEFAULT_EMAIL_TEMPLATE, isActive: true, isDefault: true, updatedAt: "2026-12-02T01:00:00.000Z", updatedByName: null },
  {
    templateKey: "interview_scheduled", label: "Interview scheduled", subject: "VERA: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}",
    isActive: true, isDefault: false, updatedAt: "2026-12-05T02:30:00.000Z", updatedByName: "Ana Reyes",
  },
  { templateKey: "hired", label: "Deployed", ...DEFAULT_EMAIL_TEMPLATE, isActive: false, isDefault: true, updatedAt: "2026-12-04T01:00:00.000Z", updatedByName: "Ana Reyes" },
];
const PREVIEW = { subject: "VERA: Interview scheduled: Cashier", text: `Hi Juan,\n\nYour online interview…\n\nhttp://localhost:5173/applicant\n\n--\n${EMAIL_FOOTER}\n` };

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/email-templates") return TEMPLATES;
    throw new Error(`unexpected GET ${path}`);
  });
  api.post.mockImplementation(async (path) => {
    if (path.endsWith("/preview")) return PREVIEW;
    if (path.endsWith("/reset")) return { ...TEMPLATES[1], ...DEFAULT_EMAIL_TEMPLATE, changed: true };
    throw new Error(`unexpected POST ${path}`);
  });
  api.put.mockImplementation(async (_path, body) => ({ ...TEMPLATES[1], ...body, changed: true }));
  api.patch.mockImplementation(async (_path, body) => ({ ...TEMPLATES[1], ...body, changed: true, pendingNotSent: body.isActive ? 0 : 2 }));
});

function renderTab() {
  const user = userEvent.setup({ delay: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/admin/settings", element: <Settings /> }], { initialEntries: ["/admin/settings?tab=email-templates"] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return user;
}
const rowOf = async (label) => (await screen.findByRole("cell", { name: label })).closest("tr");
async function openEditor(user, label = "Interview scheduled") {
  await user.click(within(await rowOf(label)).getByRole("button", { name: `Edit the ${label} email` }));
  return screen.findByRole("dialog", { name: `Edit email: ${label}` });
}

describe("Email templates tab: the list", () => {
  it("one row per notice: label, subject, Active / Off, last edited (or Default text)", async () => {
    renderTab();
    const first = await rowOf("Application received");
    expect(first).toHaveTextContent("{title}");
    expect(first).toHaveTextContent("Active");
    expect(first).toHaveTextContent("Default text");
    const edited = await rowOf("Interview scheduled");
    expect(edited).toHaveTextContent("VERA: {title}");
    expect(edited).toHaveTextContent("Ana Reyes");
    expect(await rowOf("Deployed")).toHaveTextContent("Off");
    expect(api.get).toHaveBeenCalledWith("/admin/email-templates");
  });
});

describe("Email templates tab: turning an email off / on", () => {
  it("Off asks first (the notice stays; pending emails will not be sent), then says how many will not be sent", async () => {
    const user = renderTab();
    await user.click(within(await rowOf("Interview scheduled")).getByRole("button", { name: "Turn off the Interview scheduled email" }));
    const dialog = await screen.findByRole("dialog", { name: 'Turn off the "Interview scheduled" email?' });
    expect(dialog).toHaveTextContent("Applicants stop getting this email; the notice in VERA stays. Emails of this type still waiting to be sent will not be sent.");
    expect(api.patch).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled/status", { isActive: false }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Email turned off. 2 pending emails of this type will not be sent."));
  });

  it("On asks first too; Cancel sends nothing", async () => {
    const user = renderTab();
    await user.click(within(await rowOf("Deployed")).getByRole("button", { name: "Turn on the Deployed email" }));
    const dialog = await screen.findByRole("dialog", { name: 'Turn on the "Deployed" email?' });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.patch).not.toHaveBeenCalled();
    await user.click(within(await rowOf("Deployed")).getByRole("button", { name: "Turn on the Deployed email" }));
    await user.click(within(await screen.findByRole("dialog", { name: 'Turn on the "Deployed" email?' })).getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/admin/email-templates/hired/status", { isActive: true }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Email turned on."));
  });

  it("the toast text for 0, 1 and n pending emails", () => {
    expect(turnedOffMessage(0)).toBe("Email turned off.");
    expect(turnedOffMessage(1)).toBe("Email turned off. 1 pending email of this type will not be sent.");
    expect(turnedOffMessage(5)).toBe("Email turned off. 5 pending emails of this type will not be sent.");
  });
});

describe("Email templates tab: the editor", () => {
  it("opens with the saved text, the fixed footer read-only, and a preview of the saved text from the server", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    expect(within(dialog).getByLabelText("Subject")).toHaveValue("VERA: {title}");
    expect(within(dialog).getByLabelText("Body")).toHaveValue("Hi {first_name},\n\n{message}\n\n{link}");
    expect(within(dialog).getByLabelText("Fixed footer")).toHaveTextContent("This is an automated message. Please do not reply to this email.");
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled/preview", { subject: "VERA: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}" }),
    );
    expect(await within(dialog).findByLabelText("Preview subject")).toHaveTextContent("VERA: Interview scheduled: Cashier");
    expect(within(dialog).getByLabelText("Preview message")).toHaveTextContent("Hi Juan,");
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled(); // nothing changed yet
  });

  it("inline errors: an unknown placeholder, {client_name}, a body without {message}; Save stays disabled", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    const subject = within(dialog).getByLabelText("Subject");
    await user.clear(subject);
    await user.type(subject, "{{title}} at {{client_name}");
    expect(within(dialog).getByText("Emails never name the client company ({client_name}).")).toBeInTheDocument();
    expect(subject).toHaveAttribute("aria-invalid", "true");
    const body = within(dialog).getByLabelText("Body");
    await user.clear(body);
    await user.type(body, "Hello {{date}");
    expect(within(dialog).getByText("Unknown placeholder {date}. Use {title}, {message}, {first_name} or {link}. The body must contain {message}, the notice itself.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Preview" })).toBeDisabled();
  });

  it("a placeholder chip inserts at the cursor of the last field used (the body by default)", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    const body = within(dialog).getByLabelText("Body");
    await user.clear(body);
    await user.type(body, "Hi ");
    await user.click(within(within(dialog).getByRole("group", { name: "Insert a placeholder" })).getByRole("button", { name: "{message}" }));
    expect(body).toHaveValue("Hi {message}");
  });

  it("Preview sends the draft; Save asks first and PUTs the draft; then a toast", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    const subject = within(dialog).getByLabelText("Subject");
    await user.clear(subject);
    await user.type(subject, "Update: {{title}");
    await user.click(within(dialog).getByRole("button", { name: "Preview" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith("/admin/email-templates/interview_scheduled/preview", { subject: "Update: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}" }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    expect(confirm).toHaveTextContent("New emails of this type use this text. Emails already sent do not change.");
    expect(api.put).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Save email" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled", { subject: "Update: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Email template saved"));
  });

  it("a 400 from the API is shown in the confirm (nothing closes)", async () => {
    api.put.mockRejectedValueOnce(new ApiError(400, "VALIDATION_ERROR", "Unknown placeholder {x}. Use {title}, {message}, {first_name} or {link}."));
    const user = renderTab();
    const dialog = await openEditor(user);
    await user.type(within(dialog).getByLabelText("Subject"), "!");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    await user.click(within(confirm).getByRole("button", { name: "Save email" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("Unknown placeholder {x}.");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Reset to default asks first, then POSTs the reset; it is disabled on a template already at the default", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    await user.click(within(dialog).getByRole("button", { name: "Reset to default" }));
    const confirm = await screen.findByRole("dialog", { name: 'Reset "Interview scheduled" to the default text?' });
    expect(api.post).not.toHaveBeenCalledWith("/admin/email-templates/interview_scheduled/reset", {});
    await user.click(within(confirm).getByRole("button", { name: "Reset to default" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled/reset", {}));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Email template reset to the default text"));

    const defaultDialog = await openEditor(user, "Application received");
    expect(within(defaultDialog).getByRole("button", { name: "Reset to default" })).toBeDisabled();
  });
});
