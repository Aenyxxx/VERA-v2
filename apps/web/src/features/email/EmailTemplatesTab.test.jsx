// Decision 55 remainder: System Settings → Email templates (A14 HR and admin). The list, Off / On with its confirm and
// the pending count, the editor (inline errors from emailTemplateErrors, placeholder chips, the server preview), Save
// and Restore default asking first. Item 65: the preview follows the draft (as sent, footer included), the {message}
// helper, the Off note, no stale confirm error, spaces alone are no change; the footer card and its editor (inline
// errors from emailFooterErrors, preview with the draft footer, Save and Restore default asking first). Decision 73:
// the type's own placeholders (chips, description, inline errors); without {message} a warning, repeated in the confirm.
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
const { AuthContext } = await import("@/hooks/authContext");
const { DRAFT_FORMS, draftKey, readDraft, writeDraft } = await import("@/lib/formDrafts");

const TEMPLATES = [
  { templateKey: "application_submitted", label: "Application received", ...DEFAULT_EMAIL_TEMPLATE, isActive: true, isDefault: true, updatedAt: "2026-12-02T01:00:00.000Z", updatedByName: null },
  {
    templateKey: "interview_scheduled", label: "Interview scheduled", subject: "VERA: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}",
    isActive: true, isDefault: false, updatedAt: "2026-12-05T02:30:00.000Z", updatedByName: "Ana Reyes",
  },
  { templateKey: "hired", label: "Deployed", ...DEFAULT_EMAIL_TEMPLATE, isActive: false, isDefault: true, updatedAt: "2026-12-04T01:00:00.000Z", updatedByName: "Ana Reyes" },
];
const PREVIEW = { subject: "VERA: Interview scheduled: Cashier", text: `Hi Juan,\n\nYour online interview…\n\nhttp://localhost:5173/applicant\n\n--\n${EMAIL_FOOTER}\n` };
const DEFAULT_FOOTER = { footer: EMAIL_FOOTER, isDefault: true, updatedAt: null, updatedByName: null };
// Decision 73: the owner's exact warning text (a template without {message}).
const NO_MESSAGE_WARNING = "This email will not include the notice details (job, time, link). Applicants still see them in VERA.";
const SAVED_FOOTER = { footer: "Confiable Manpower Solutions Inc.\nBulacan office", isDefault: false, updatedAt: "2026-12-06T03:00:00.000Z", updatedByName: "Ana Reyes" };
let footer;

beforeEach(() => {
  vi.clearAllMocks();
  footer = DEFAULT_FOOTER;
  api.get.mockImplementation(async (path) => {
    if (path === "/admin/email-templates") return TEMPLATES;
    if (path === "/admin/email-footer") return footer;
    throw new Error(`unexpected GET ${path}`);
  });
  api.post.mockImplementation(async (path) => {
    if (path.endsWith("/preview")) return PREVIEW;
    if (path === "/admin/email-footer/reset") return { ...DEFAULT_FOOTER, changed: true };
    if (path.endsWith("/reset")) return { ...TEMPLATES[1], ...DEFAULT_EMAIL_TEMPLATE, changed: true };
    throw new Error(`unexpected POST ${path}`);
  });
  api.put.mockImplementation(async (path, body) =>
    path === "/admin/email-footer" ? { ...SAVED_FOOTER, footer: body.footer, changed: true } : { ...TEMPLATES[1], ...body, changed: true },
  );
  api.patch.mockImplementation(async (_path, body) => ({ ...TEMPLATES[1], ...body, changed: true, pendingNotSent: body.isActive ? 0 : 2 }));
});

// Item 72: `userId` signs a user in (form drafts need one); without it the tab runs as before.
function renderTab({ userId } = {}) {
  const user = userEvent.setup({ delay: null });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/admin/settings", element: <Settings /> }], { initialEntries: ["/admin/settings?tab=email-templates"] });
  const page = (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  render(userId ? <AuthContext.Provider value={{ session: { user: { id: userId } }, loading: false }}>{page}</AuthContext.Provider> : page);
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
  it("opens with the saved text, the {message} helper, and the saved text's preview as sent (no click), footer included", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    expect(within(dialog).getByLabelText("Subject")).toHaveValue("VERA: {title}");
    expect(within(dialog).getByLabelText("Body")).toHaveValue("Hi {first_name},\n\n{message}\n\n{link}");
    expect(within(dialog).getByLabelText("Body")).toHaveAccessibleDescription(
      "{message} is the system notice (job, schedule, link). VERA writes it, and the in-app notice shows the same text, so it cannot be edited here.",
    );
    expect(within(dialog).queryByLabelText("Fixed footer")).not.toBeInTheDocument(); // the footer is edited on the tab now
    expect(within(dialog).queryByRole("button", { name: "Preview" })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled/preview", { subject: "VERA: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}" }),
    );
    expect(within(dialog).getByRole("heading", { name: "Preview (as sent, with sample values)" })).toBeInTheDocument();
    expect(await within(dialog).findByLabelText("Preview subject")).toHaveTextContent("VERA: Interview scheduled: Cashier");
    expect(within(dialog).getByLabelText("Preview message")).toHaveTextContent("Hi Juan,");
    expect(within(dialog).getByLabelText("Preview message").textContent).toBe(PREVIEW.text); // exactly the server's text, footer included
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled(); // nothing changed yet
    expect(within(dialog).queryByText(/This email is off/)).not.toBeInTheDocument();
  });

  it("an Off email says so in the editor", async () => {
    const user = renderTab();
    const dialog = await openEditor(user, "Deployed");
    expect(within(dialog).getByText("This email is off: applicants get only the notice in VERA until it is turned on.")).toBeInTheDocument();
  });

  it("inline errors: an unknown placeholder (the type's names listed), {client_name}; a body without {message} is no error (decision 73); Save stays disabled", async () => {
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
    expect(
      within(dialog).getByText(
        "Unknown placeholder {date}. Use {title}, {message}, {first_name}, {link}, {job_title}, {interview_time}, {meeting_link} or {interviewer}.",
        { selector: "#email-body-error" },
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/The body must contain \{message\}/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    // no preview of text that cannot be sent; the old preview is not left on screen
    expect(within(dialog).getByText("Fix the text above to see the preview.")).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Preview message")).not.toBeInTheDocument();
  });

  it("decision 73: the description and the chips list this type's placeholders (the 4 of every type, then its details)", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    const chips = within(within(dialog).getByRole("group", { name: "Insert a placeholder" })).getAllByRole("button");
    expect(chips.map((chip) => chip.textContent)).toEqual([
      "{title}", "{message}", "{first_name}", "{link}", "{job_title}", "{interview_time}", "{meeting_link}", "{interviewer}",
    ]);
    expect(dialog).toHaveAccessibleDescription(
      "Write the email applicants get. Keep {message} to include the notice VERA shows in the app. Placeholders: {title} the notice title; " +
        "{message} the notice (job, time, link); {first_name} the applicant's first name; {link} the link to VERA; {job_title} the job title; " +
        "{interview_time} the interview date and time (Philippine time); {meeting_link} the meeting link; {interviewer} the interviewer's name.",
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    const deployed = await openEditor(user, "Deployed");
    const deployedChips = within(within(deployed).getByRole("group", { name: "Insert a placeholder" })).getAllByRole("button");
    expect(deployedChips.map((chip) => chip.textContent)).toEqual(["{title}", "{message}", "{first_name}", "{link}", "{job_title}"]);
    expect(within(deployed).queryByRole("button", { name: "{interview_time}" })).not.toBeInTheDocument();
  });

  it("decision 73: a detail placeholder of another type is an inline error; Save stays disabled, no preview", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    const body = within(dialog).getByLabelText("Body");
    await user.clear(body);
    await user.type(body, "{{message} Bring your {{document_name}.");
    expect(within(dialog).getByText("{document_name} is not available in this email.")).toBeInTheDocument();
    expect(body).toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    expect(within(dialog).getByText("Fix the text above to see the preview.")).toBeInTheDocument();
  });

  it("decision 73: without {message} a warning shows (not an error), Save stays enabled, the confirm repeats it, and the draft is saved", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    expect(within(dialog).queryByText(NO_MESSAGE_WARNING)).not.toBeInTheDocument(); // the saved text keeps {message}
    const body = within(dialog).getByLabelText("Body");
    await user.clear(body);
    await user.type(body, "Hi {{first_name}, your {{job_title} interview is on {{interview_time}: {{meeting_link}");
    expect(within(dialog).getByText(NO_MESSAGE_WARNING)).toHaveClass("bg-warning-soft", "text-warning"); // the "This email is off" style
    expect(body).not.toHaveAttribute("aria-invalid");
    expect(body).toHaveAccessibleDescription(
      `${NO_MESSAGE_WARNING} {message} is the system notice (job, schedule, link). VERA writes it, and the in-app notice shows the same text, so it cannot be edited here.`,
    );
    const sent = { subject: "VERA: {title}", body: "Hi {first_name}, your {job_title} interview is on {interview_time}: {meeting_link}" };
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith("/admin/email-templates/interview_scheduled/preview", sent));
    expect(await within(dialog).findByLabelText("Preview message")).toBeInTheDocument();
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeEnabled();
    await user.click(save);
    const confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    expect(confirm).toHaveTextContent(`Emails of this type not sent yet, and new ones, use this text. Emails already sent do not change. ${NO_MESSAGE_WARNING}`);
    await user.click(within(confirm).getByRole("button", { name: "Save email" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled", sent));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Email template saved"));
  });

  it("decision 73: {message} in the subject alone is enough (no warning); putting it back removes the warning; the confirm has no warning", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    const subject = within(dialog).getByLabelText("Subject");
    const body = within(dialog).getByLabelText("Body");
    await user.clear(body);
    await user.type(body, "Hi {{first_name}");
    expect(within(dialog).getByText(NO_MESSAGE_WARNING)).toBeInTheDocument();
    await user.clear(subject);
    await user.type(subject, "{{message}");
    expect(within(dialog).queryByText(NO_MESSAGE_WARNING)).not.toBeInTheDocument();
    await user.clear(subject);
    await user.type(subject, "VERA: {{title}");
    expect(within(dialog).getByText(NO_MESSAGE_WARNING)).toBeInTheDocument();
    await user.type(body, " {{message}");
    expect(within(dialog).queryByText(NO_MESSAGE_WARNING)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    expect(confirm).not.toHaveTextContent("This email will not include the notice details");
  });

  it("spaces alone are not a change: Save stays disabled", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    await user.type(within(dialog).getByLabelText("Subject"), "   ");
    await user.type(within(dialog).getByLabelText("Body"), "\n\n");
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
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

  it("the preview follows the draft by itself; Save asks first (emails not sent yet change too) and PUTs the draft; then a toast", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    const subject = within(dialog).getByLabelText("Subject");
    await user.clear(subject);
    await user.type(subject, "Update: {{title}");
    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith("/admin/email-templates/interview_scheduled/preview", { subject: "Update: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}" }),
    );
    // only the finished draft is asked for (the 400 ms pause), never each keystroke
    const previews = api.post.mock.calls.filter(([path]) => path.endsWith("/preview"));
    expect(previews.length).toBeLessThanOrEqual(3);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    expect(confirm).toHaveTextContent("Emails of this type not sent yet, and new ones, use this text. Emails already sent do not change.");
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

  it("a failed Save's error is gone when the confirm opens again", async () => {
    api.put.mockRejectedValueOnce(new ApiError(400, "VALIDATION_ERROR", "Unknown placeholder {x}. Use {title}, {message}, {first_name} or {link}."));
    const user = renderTab();
    const dialog = await openEditor(user);
    await user.type(within(dialog).getByLabelText("Subject"), "!");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    let confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    await user.click(within(confirm).getByRole("button", { name: "Save email" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("Unknown placeholder {x}.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: 'Save the email for "Interview scheduled"?' })).not.toBeInTheDocument());
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    expect(within(confirm).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("the API answering 'no change' says so instead of 'saved'", async () => {
    api.put.mockResolvedValueOnce({ ...TEMPLATES[1], changed: false });
    const user = renderTab();
    const dialog = await openEditor(user);
    await user.type(within(dialog).getByLabelText("Subject"), "!");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await user.click(within(await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' })).getByRole("button", { name: "Save email" }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("No changes to save."));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Restore default asks first, then POSTs the reset; it is disabled on a template already at the default", async () => {
    const user = renderTab();
    const dialog = await openEditor(user);
    await user.click(within(dialog).getByRole("button", { name: "Restore default" }));
    const confirm = await screen.findByRole("dialog", { name: 'Restore the default text of "Interview scheduled"?' });
    expect(confirm).toHaveTextContent(
      'Subject "{title}"; the body greets the applicant, then the notice and the link to VERA. Emails not sent yet use it too; emails already sent do not change.',
    );
    expect(api.post).not.toHaveBeenCalledWith("/admin/email-templates/interview_scheduled/reset", {});
    await user.click(within(confirm).getByRole("button", { name: "Restore default" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled/reset", {}));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Email template restored to the default text"));

    const defaultDialog = await openEditor(user, "Application received");
    expect(within(defaultDialog).getByRole("button", { name: "Restore default" })).toBeDisabled();
  });
});

// ---------------------------------------------------------------- item 65: the footer

const footerCard = () => screen.findByRole("region", { name: "Footer (under every email)" });
async function openFooter(user) {
  const card = await footerCard();
  await within(card).findByLabelText("Current footer"); // Edit footer is enabled once the footer is loaded
  await user.click(within(card).getByRole("button", { name: "Edit footer" }));
  return screen.findByRole("dialog", { name: "Edit the email footer" });
}

describe("Email templates tab: the footer", () => {
  it("the card shows the footer in use: the default text", async () => {
    renderTab();
    const card = await footerCard();
    expect(await within(card).findByLabelText("Current footer")).toHaveTextContent(
      "This is an automated message. Please do not reply to this email. Confiable Manpower Solutions Inc.",
    );
    expect(within(card).getByText("Default text")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/admin/email-footer");
  });

  it("the card shows a saved footer with who saved it", async () => {
    footer = SAVED_FOOTER;
    renderTab();
    const card = await footerCard();
    expect((await within(card).findByLabelText("Current footer")).textContent).toBe("Confiable Manpower Solutions Inc.\nBulacan office");
    expect(within(card).getByText(/^Last edited .* · Ana Reyes$/)).toBeInTheDocument();
  });

  it("the editor: inline errors from the footer rule; Save disabled; no preview of a refused footer", async () => {
    const user = renderTab();
    const dialog = await openFooter(user);
    const field = within(dialog).getByLabelText("Footer");
    expect(field).toHaveValue(EMAIL_FOOTER);
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled(); // nothing changed yet

    await user.clear(field);
    expect(within(dialog).getByText("Enter the footer, or use Restore default.")).toBeInTheDocument();
    await user.type(field, "For {{client_name} at {{link}");
    expect(
      within(dialog).getByText("Emails never name the client company ({client_name}). The footer is plain text: remove {link}."),
    ).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    expect(within(dialog).getByText("Fix the text above to see the preview.")).toBeInTheDocument();

    await user.clear(field);
    await user.click(field);
    await user.paste("x".repeat(501));
    expect(within(dialog).getByText("Use at most 500 characters in the footer.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("the preview uses the draft footer under the Application received email; Save asks first, PUTs, toast", async () => {
    const user = renderTab();
    const dialog = await openFooter(user);
    const field = within(dialog).getByLabelText("Footer");
    await user.clear(field);
    await user.type(field, "Confiable Manpower Solutions Inc.{Enter}Bulacan office");
    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith("/admin/email-templates/application_submitted/preview", {
        ...DEFAULT_EMAIL_TEMPLATE,
        footer: "Confiable Manpower Solutions Inc.\nBulacan office",
      }),
    );
    expect(api.put).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("dialog", { name: "Save the email footer?" });
    expect(confirm).toHaveTextContent("Every email not sent yet, and every new one, ends with this text. Emails already sent do not change.");
    expect(api.put).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Save footer" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/admin/email-footer", { footer: "Confiable Manpower Solutions Inc.\nBulacan office" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Email footer saved"));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit the email footer" })).not.toBeInTheDocument());
  });

  it("a 400 from the API is shown in the confirm (nothing closes)", async () => {
    api.put.mockRejectedValueOnce(new ApiError(400, "VALIDATION_ERROR", "Emails never name the client company ({client_name})."));
    const user = renderTab();
    const dialog = await openFooter(user);
    await user.type(within(dialog).getByLabelText("Footer"), " Thank you.");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("dialog", { name: "Save the email footer?" });
    await user.click(within(confirm).getByRole("button", { name: "Save footer" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("Emails never name the client company ({client_name}).");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Restore default is disabled while the footer is the default", async () => {
    const user = renderTab();
    const dialog = await openFooter(user);
    expect(within(dialog).getByRole("button", { name: "Restore default" })).toBeDisabled();
  });

  it("Restore default on a saved footer asks first, then POSTs the reset", async () => {
    footer = SAVED_FOOTER;
    const user = renderTab();
    const dialog = await openFooter(user);
    expect(within(dialog).getByLabelText("Footer")).toHaveValue("Confiable Manpower Solutions Inc.\nBulacan office");
    await user.click(within(dialog).getByRole("button", { name: "Restore default" }));
    const confirm = await screen.findByRole("dialog", { name: "Restore the default footer?" });
    expect(confirm).toHaveTextContent(
      'The footer goes back to: "This is an automated message. Please do not reply to this email. / Confiable Manpower Solutions Inc.". Emails not sent yet use it too; emails already sent do not change.',
    );
    expect(api.post).not.toHaveBeenCalledWith("/admin/email-footer/reset", {});
    await user.click(within(confirm).getByRole("button", { name: "Restore default" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/email-footer/reset", {}));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Email footer restored to the default text"));
  });
});

// ---------------------------------------------------------------- item 72: drafts of the editor and the footer

describe("item 72: email template draft", () => {
  const KEY = draftKey("u1", DRAFT_FORMS.emailTemplate, "interview_scheduled");
  const SAVED = { subject: "VERA: {title}", body: "Hi {first_name},\n\n{message}\n\n{link}" };
  const TYPED = { subject: "Update: {title}", body: "Hello {first_name},\n\n{message}\n\n{link}" };
  const bannerIn = (dialog) => within(dialog).queryByRole("region", { name: "Restore draft?" });

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it("typing writes the subject and body under this template's key after the delay", async () => {
    const user = renderTab({ userId: "u1" });
    const dialog = await openEditor(user);
    await user.type(within(dialog).getByLabelText("Subject"), "!");
    await waitFor(() => expect(readDraft(KEY)).toEqual({ ...SAVED, subject: "VERA: {title}!" }));
    expect(sessionStorage.getItem(draftKey("u1", DRAFT_FORMS.emailFooter, "email_footer"))).toBeNull();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("Cancel keeps it; reopening offers it; Restore fills the fields and the preview; Save still asks, then the draft is removed", async () => {
    writeDraft(KEY, TYPED);
    const user = renderTab({ userId: "u1" });
    let dialog = await openEditor(user);
    expect(within(dialog).getByLabelText("Subject")).toHaveValue(SAVED.subject);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit email: Interview scheduled" })).not.toBeInTheDocument());
    expect(readDraft(KEY)).toEqual(TYPED);

    dialog = await openEditor(user);
    await user.click(within(bannerIn(dialog)).getByRole("button", { name: "Restore" }));
    expect(within(dialog).getByLabelText("Subject")).toHaveValue(TYPED.subject);
    expect(within(dialog).getByLabelText("Body")).toHaveValue(TYPED.body);
    expect(bannerIn(dialog)).not.toBeInTheDocument();
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith("/admin/email-templates/interview_scheduled/preview", TYPED));
    expect(api.put).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    expect(api.put).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Save email" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled", TYPED));
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
  });

  it("Discard removes it and keeps the saved text", async () => {
    writeDraft(KEY, TYPED);
    const user = renderTab({ userId: "u1" });
    const dialog = await openEditor(user);
    await user.click(within(bannerIn(dialog)).getByRole("button", { name: "Discard" }));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(within(dialog).getByLabelText("Subject")).toHaveValue(SAVED.subject);
  });

  it("a failed Save keeps it; Restore default removes it", async () => {
    api.put.mockRejectedValueOnce(new ApiError(400, "VALIDATION_ERROR", "Unknown placeholder {x}. Use {title}, {message}, {first_name} or {link}."));
    writeDraft(KEY, TYPED);
    const user = renderTab({ userId: "u1" });
    const dialog = await openEditor(user);
    await user.click(within(bannerIn(dialog)).getByRole("button", { name: "Restore" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    let confirm = await screen.findByRole("dialog", { name: 'Save the email for "Interview scheduled"?' });
    await user.click(within(confirm).getByRole("button", { name: "Save email" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("Unknown placeholder {x}.");
    expect(readDraft(KEY)).toEqual(TYPED);
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));

    await user.click(within(dialog).getByRole("button", { name: "Restore default" }));
    confirm = await screen.findByRole("dialog", { name: 'Restore the default text of "Interview scheduled"?' });
    await user.click(within(confirm).getByRole("button", { name: "Restore default" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/email-templates/interview_scheduled/reset", {}));
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
  });

  it("back to the saved text → the draft is removed", async () => {
    const user = renderTab({ userId: "u1" });
    const dialog = await openEditor(user);
    const subject = within(dialog).getByLabelText("Subject");
    await user.type(subject, "!");
    await waitFor(() => expect(readDraft(KEY)).not.toBeNull());
    await user.type(subject, "{Backspace}");
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
  });

  it.each([
    ["bad JSON", "{"],
    ["another format version", JSON.stringify({ v: 0, data: TYPED })],
  ])("%s: no banner, the value is deleted", async (_label, raw) => {
    sessionStorage.setItem(KEY, raw);
    const user = renderTab({ userId: "u1" });
    const dialog = await openEditor(user);
    expect(bannerIn(dialog)).not.toBeInTheDocument();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("another user's draft is never read or touched", async () => {
    const other = draftKey("u2", DRAFT_FORMS.emailTemplate, "interview_scheduled");
    writeDraft(other, TYPED);
    const user = renderTab({ userId: "u1" });
    const dialog = await openEditor(user);
    expect(bannerIn(dialog)).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Subject")).toHaveValue(SAVED.subject);
    expect(readDraft(other)).toEqual(TYPED);
  });
});

describe("item 72: email footer draft", () => {
  const KEY = draftKey("u1", DRAFT_FORMS.emailFooter, "email_footer");
  const TYPED = { footer: "Confiable Manpower Solutions Inc.\nMain office" };
  const bannerIn = (dialog) => within(dialog).queryByRole("region", { name: "Restore draft?" });

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it("typing writes the footer after the delay", async () => {
    const user = renderTab({ userId: "u1" });
    const dialog = await openFooter(user);
    await user.type(within(dialog).getByLabelText("Footer"), "!");
    await waitFor(() => expect(readDraft(KEY)).toEqual({ footer: `${EMAIL_FOOTER}!` }));
    expect(api.put).not.toHaveBeenCalled();
  });

  it("Cancel keeps it; reopening offers it; Restore fills it; Save still asks, then the draft is removed", async () => {
    writeDraft(KEY, TYPED);
    const user = renderTab({ userId: "u1" });
    let dialog = await openFooter(user);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit the email footer" })).not.toBeInTheDocument());
    expect(readDraft(KEY)).toEqual(TYPED);

    dialog = await openFooter(user);
    expect(within(dialog).getByLabelText("Footer")).toHaveValue(EMAIL_FOOTER);
    await user.click(within(bannerIn(dialog)).getByRole("button", { name: "Restore" }));
    expect(within(dialog).getByLabelText("Footer")).toHaveValue(TYPED.footer);
    expect(api.put).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("dialog", { name: "Save the email footer?" });
    expect(api.put).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole("button", { name: "Save footer" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/admin/email-footer", { footer: TYPED.footer }));
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
  });

  it("Discard removes it and keeps the saved footer", async () => {
    writeDraft(KEY, TYPED);
    const user = renderTab({ userId: "u1" });
    const dialog = await openFooter(user);
    await user.click(within(bannerIn(dialog)).getByRole("button", { name: "Discard" }));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(within(dialog).getByLabelText("Footer")).toHaveValue(EMAIL_FOOTER);
  });

  it("a failed Save keeps it; Restore default removes it", async () => {
    footer = SAVED_FOOTER;
    api.put.mockRejectedValueOnce(new ApiError(400, "VALIDATION_ERROR", "The footer cannot name the client company."));
    writeDraft(KEY, TYPED);
    const user = renderTab({ userId: "u1" });
    const dialog = await openFooter(user);
    await user.click(within(bannerIn(dialog)).getByRole("button", { name: "Restore" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    let confirm = await screen.findByRole("dialog", { name: "Save the email footer?" });
    await user.click(within(confirm).getByRole("button", { name: "Save footer" }));
    expect(await within(confirm).findByRole("alert")).toHaveTextContent("The footer cannot name the client company.");
    expect(readDraft(KEY)).toEqual(TYPED);
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));

    await user.click(within(dialog).getByRole("button", { name: "Restore default" }));
    confirm = await screen.findByRole("dialog", { name: "Restore the default footer?" });
    await user.click(within(confirm).getByRole("button", { name: "Restore default" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/admin/email-footer/reset", {}));
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
  });

  it.each([
    ["bad JSON", "]["],
    ["another format version", JSON.stringify({ v: 3, data: TYPED })],
  ])("%s: no banner, the value is deleted", async (_label, raw) => {
    sessionStorage.setItem(KEY, raw);
    const user = renderTab({ userId: "u1" });
    const dialog = await openFooter(user);
    expect(bannerIn(dialog)).not.toBeInTheDocument();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("another user's draft is never read or touched", async () => {
    const other = draftKey("u2", DRAFT_FORMS.emailFooter, "email_footer");
    writeDraft(other, TYPED);
    const user = renderTab({ userId: "u1" });
    const dialog = await openFooter(user);
    expect(bannerIn(dialog)).not.toBeInTheDocument();
    expect(readDraft(other)).toEqual(TYPED);
  });
});
