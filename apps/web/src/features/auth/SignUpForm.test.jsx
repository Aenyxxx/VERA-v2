// Applicant sign-up (decisions 41 and 42, mockup p1; FR-AUTH-02; TC-03). Owner changes (Dec 2, 2026): one form with
// email and password only → Create account opens the "Data Privacy Notice and Consent" pop-up (the decision 49
// confirmation) → Agree and continue sends the consent evidence as Supabase metadata (no names or mobile), with no
// confirmation link (a 6-digit code instead).
import { PRIVACY_NOTICE, TERMS } from "@vera/shared";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signUp: vi.fn(), verifyOtp: vi.fn(), resend: vi.fn() } } }));

const { supabase } = await import("@/lib/supabase");
const { SignUpForm } = await import("./SignUpForm");
const { PRIVACY_CONSENT, TALENT_POOL_CONSENT, TERMS_CONSENT } = await import("./signUp");

const DETAILS = { email: "ana@example.com", password: "Secret123", confirmPassword: "Secret123" };
const POPUP = "Data Privacy Notice and Consent";
const TALENT_POOL_BOX = new RegExp(TALENT_POOL_CONSENT.replace(".", "\\."));

function setup() {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <SignUpForm />
    </MemoryRouter>,
  );
  return user;
}

async function fillDetails(user, values = {}) {
  const v = { ...DETAILS, ...values };
  const type = async (label, value) => value && (await user.type(screen.getByLabelText(label), value));
  await type("Email address", v.email);
  await type("Password", v.password);
  await type("Confirm password", v.confirmPassword);
  await user.click(screen.getByRole("button", { name: "Create account" }));
}

/** Fill the form, press Create account, and return the consent pop-up. */
async function openPopup(user, values) {
  await fillDetails(user, values);
  return screen.findByRole("dialog", { name: POPUP });
}

beforeEach(() => vi.clearAllMocks());

describe("SignUpForm — the form", () => {
  it("rejects a password without the required length, letter, and number (TC-03)", async () => {
    const user = setup();
    await fillDetails(user, { password: "short", confirmPassword: "short" });
    expect(await screen.findByText("At least 8 characters with a letter and a number")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it("rejects a mismatched confirmation (TC-03)", async () => {
    const user = setup();
    await fillDetails(user, { confirmPassword: "Secret124" });
    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it("an empty or malformed email is refused; Create account opens nothing", async () => {
    const user = setup();
    await fillDetails(user, { email: "" });
    expect(await screen.findByText("Enter your email address")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email address"), "not-an-email");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Enter a valid email address")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it("owner change 2: only Email address, Password and Confirm password (no names or mobile), one Create account button", () => {
    setup();
    expect(screen.getAllByRole("textbox")).toHaveLength(1); // the email (the passwords are not textboxes)
    expect(screen.getByLabelText("Email address")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm password")).toBeInTheDocument();
    for (const label of ["First name", "Last name", "Mobile number"]) expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    expect(screen.queryByText("Used only for application updates.")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Sign-up steps" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
  });
});

describe("SignUpForm — the Data Privacy Notice and Consent pop-up", () => {
  it("opens after a valid form (nothing sent yet) with the p1 notice and the terms, each with its version", async () => {
    const user = setup();
    const popup = await openPopup(user);
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
    expect(popup).toHaveTextContent("When you agree, we send a 6-digit code to ana@example.com to verify it.");
    const notice = within(popup).getByRole("region", { name: "Data Privacy Notice" });
    expect(notice).toHaveTextContent("1. Information we collect");
    expect(notice).toHaveTextContent("5. Your rights");
    expect(notice).toHaveTextContent("Version 1.0 · Updated Nov 2026");
    await user.click(within(popup).getByRole("tab", { name: "Terms and Conditions" }));
    expect(await within(popup).findByRole("region", { name: "Terms and Conditions" })).toHaveTextContent("1. Your account");
  });

  it("Agree and continue stays disabled until BOTH required boxes are ticked; the talent pool is optional", async () => {
    const user = setup();
    const popup = await openPopup(user);
    const agree = within(popup).getByRole("button", { name: "Agree and continue" });
    const privacy = within(popup).getByRole("checkbox", { name: PRIVACY_CONSENT });
    const terms = within(popup).getByRole("checkbox", { name: TERMS_CONSENT });

    expect(agree).toBeDisabled();
    await user.click(within(popup).getByRole("checkbox", { name: TALENT_POOL_BOX }));
    expect(agree).toBeDisabled(); // the optional box alone does not enable it
    await user.click(privacy);
    expect(agree).toBeDisabled(); // privacy only
    await user.click(privacy);
    await user.click(terms);
    expect(agree).toBeDisabled(); // terms only
    await user.click(privacy);
    expect(agree).toBeEnabled(); // both
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it("Cancel sends nothing, closes the pop-up, keeps the form filled, and the boxes start unticked again", async () => {
    const user = setup();
    let popup = await openPopup(user);
    await user.click(within(popup).getByRole("checkbox", { name: PRIVACY_CONSENT }));
    await user.click(within(popup).getByRole("checkbox", { name: TERMS_CONSENT }));
    await user.click(within(popup).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Email address")).toHaveValue("ana@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("Secret123");
    expect(screen.getByLabelText("Confirm password")).toHaveValue("Secret123");

    await user.click(screen.getByRole("button", { name: "Create account" }));
    popup = await screen.findByRole("dialog", { name: POPUP });
    expect(within(popup).getByRole("checkbox", { name: PRIVACY_CONSENT })).not.toBeChecked();
    expect(within(popup).getByRole("checkbox", { name: TERMS_CONSENT })).not.toBeChecked();
    expect(within(popup).getByRole("button", { name: "Agree and continue" })).toBeDisabled();
  });

  it.each([
    ["without", false],
    ["with", true],
  ])("Agree and continue signs up ONCE with the exact metadata, %s the talent-pool opt-in, no link; then the code screen", async (_label, optIn) => {
    supabase.auth.signUp.mockResolvedValue({ data: { user: { id: "u1" }, session: null }, error: null });
    const user = setup();
    const popup = await openPopup(user, { email: " ana@example.com " });
    await user.click(within(popup).getByRole("checkbox", { name: PRIVACY_CONSENT }));
    await user.click(within(popup).getByRole("checkbox", { name: TERMS_CONSENT }));
    if (optIn) await user.click(within(popup).getByRole("checkbox", { name: TALENT_POOL_BOX }));
    await user.click(within(popup).getByRole("button", { name: "Agree and continue" }));

    await waitFor(() => expect(supabase.auth.signUp).toHaveBeenCalledOnce());
    expect(supabase.auth.signUp).toHaveBeenCalledWith({
      email: "ana@example.com",
      password: "Secret123",
      options: {
        data: {
          // owner change 2: only the consent evidence (no full_name, first_name, last_name or mobile)
          consent: {
            privacy_accepted: true,
            terms_accepted: true,
            privacy_version: "1.0",
            privacy_hash: PRIVACY_NOTICE.hash,
            terms_version: "1.0",
            terms_hash: TERMS.hash,
            talent_pool_opt_in: optIn,
            user_agent: navigator.userAgent.slice(0, 500),
          },
        },
      },
    });
    const { options } = supabase.auth.signUp.mock.calls[0][0];
    expect(options).not.toHaveProperty("emailRedirectTo"); // decision 41: a code
    for (const key of ["full_name", "first_name", "last_name", "mobile"]) expect(options.data).not.toHaveProperty(key);
    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument(); // the form is gone
  });

  it("shows a readable message inside the pop-up when Supabase refuses; the pop-up stays open, no code screen", async () => {
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: { status: 429, message: "email rate limit exceeded" } });
    const user = setup();
    const popup = await openPopup(user);
    await user.click(within(popup).getByRole("checkbox", { name: PRIVACY_CONSENT }));
    await user.click(within(popup).getByRole("checkbox", { name: TERMS_CONSENT }));
    await user.click(within(popup).getByRole("button", { name: "Agree and continue" }));

    expect(await within(popup).findByRole("alert")).toHaveTextContent("Too many sign-up attempts");
    expect(screen.getByRole("dialog", { name: POPUP })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Verify your email" })).not.toBeInTheDocument();
  });

  it("Wrong email? Start over on the code screen returns to the form with the details still filled", async () => {
    supabase.auth.signUp.mockResolvedValue({ data: { user: { id: "u1" }, session: null }, error: null });
    const user = setup();
    const popup = await openPopup(user);
    await user.click(within(popup).getByRole("checkbox", { name: PRIVACY_CONSENT }));
    await user.click(within(popup).getByRole("checkbox", { name: TERMS_CONSENT }));
    await user.click(within(popup).getByRole("button", { name: "Agree and continue" }));
    await screen.findByRole("heading", { name: "Verify your email" });

    await user.click(screen.getByRole("button", { name: /Wrong email\? Start over/ }));
    expect(await screen.findByLabelText("Email address")).toHaveValue("ana@example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("Secret123");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
