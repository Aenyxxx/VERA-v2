// Applicant sign-up wizard (decisions 41 and 42, mockup p1; FR-AUTH-02; TC-03): 1 Your details · 2 Privacy notice and
// consent · 3 Verify your email. Create account asks first (decision 49) and sends the details + consent evidence as
// Supabase metadata, with no confirmation link (a 6-digit code instead).
import { PRIVACY_NOTICE, TERMS } from "@vera/shared";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signUp: vi.fn(), verifyOtp: vi.fn(), resend: vi.fn() } } }));

const { supabase } = await import("@/lib/supabase");
const { SignUpForm } = await import("./SignUpForm");
const { PRIVACY_CONSENT, TALENT_POOL_CONSENT, TERMS_CONSENT } = await import("./signUp");

const DETAILS = {
  firstName: "Ana",
  lastName: "Cruz",
  email: "ana@example.com",
  mobile: "0917 123 4567",
  password: "Secret123",
  confirmPassword: "Secret123",
};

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
  await type("First name", v.firstName);
  await type("Last name", v.lastName);
  await type("Email address", v.email);
  await type("Mobile number", v.mobile);
  await type("Password", v.password);
  await type("Confirm password", v.confirmPassword);
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

const step = (name) => screen.getByRole("listitem", { current: "step" }).textContent.includes(name);

beforeEach(() => vi.clearAllMocks());

describe("SignUpForm — step 1, Your details", () => {
  it("rejects a password without the required length, letter, and number (TC-03)", async () => {
    const user = setup();
    await fillDetails(user, { password: "short", confirmPassword: "short" });
    expect(await screen.findByText("At least 8 characters with a letter and a number")).toBeInTheDocument();
    expect(step("Your details")).toBe(true);
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it("rejects a mismatched confirmation (TC-03)", async () => {
    const user = setup();
    await fillDetails(user, { confirmPassword: "Secret124" });
    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it("requires first name, last name and the mobile number (owner: required); Continue sends nothing", async () => {
    const user = setup();
    await fillDetails(user, { firstName: "", lastName: "", mobile: "" });
    expect(await screen.findByText("Enter your first name")).toBeInTheDocument();
    expect(screen.getByText("Enter your last name")).toBeInTheDocument();
    expect(screen.getByText("Enter your mobile number")).toBeInTheDocument();
    expect(step("Your details")).toBe(true);
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it("a malformed mobile number is refused", async () => {
    const user = setup();
    await fillDetails(user, { mobile: "call me" });
    expect(await screen.findByText("Enter a valid mobile number")).toBeInTheDocument();
  });

  it("valid details → step 2 (nothing sent yet); Back keeps what was typed", async () => {
    const user = setup();
    await fillDetails(user);
    expect(await screen.findByRole("tab", { name: "Data Privacy Notice" })).toBeInTheDocument();
    expect(step("Privacy notice and consent")).toBe(true);
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("First name")).toHaveValue("Ana");
    expect(screen.getByLabelText("Mobile number")).toHaveValue("0917 123 4567");
  });
});

describe("SignUpForm — step 2, Privacy notice and consent", () => {
  it("shows the p1 notice and the terms, each with its version", async () => {
    const user = setup();
    await fillDetails(user);
    const notice = await screen.findByRole("region", { name: "Data Privacy Notice" });
    expect(notice).toHaveTextContent("1. Information we collect");
    expect(notice).toHaveTextContent("5. Your rights");
    expect(notice).toHaveTextContent("Version 1.0 · Updated Nov 2026");
    await user.click(screen.getByRole("tab", { name: "Terms and Conditions" }));
    expect(await screen.findByRole("region", { name: "Terms and Conditions" })).toHaveTextContent("1. Your account");
  });

  it("the privacy and terms boxes are required; the talent pool is optional; nothing is sent without them", async () => {
    const user = setup();
    await fillDetails(user);
    await user.click(await screen.findByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Agree to the Data Privacy Notice to continue")).toBeInTheDocument();
    expect(screen.getByText("Agree to the Terms and Conditions to continue")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
  });

  it.each([
    ["without", false],
    ["with", true],
  ])("Create account asks first; confirming signs up ONCE with the exact metadata, %s the talent-pool opt-in, no link", async (_label, optIn) => {
    supabase.auth.signUp.mockResolvedValue({ data: { user: { id: "u1" }, session: null }, error: null });
    const user = setup();
    await fillDetails(user, { firstName: " Ana ", email: " ana@example.com " });
    await user.click(await screen.findByRole("checkbox", { name: PRIVACY_CONSENT }));
    await user.click(screen.getByRole("checkbox", { name: TERMS_CONSENT }));
    if (optIn) await user.click(screen.getByRole("checkbox", { name: new RegExp(TALENT_POOL_CONSENT.replace(".", "\\.")) }));
    await user.click(screen.getByRole("button", { name: "Create account" }));

    // decision 49: the confirm; Cancel sends nothing
    let confirm = await screen.findByRole("dialog", { name: "Create your account?" });
    expect(confirm).toHaveTextContent("We send a 6-digit code to ana@example.com.");
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(supabase.auth.signUp).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Create account" }));
    confirm = await screen.findByRole("dialog", { name: "Create your account?" });
    await user.click(within(confirm).getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(supabase.auth.signUp).toHaveBeenCalledOnce());
    expect(supabase.auth.signUp).toHaveBeenCalledWith({
      email: "ana@example.com",
      password: "Secret123",
      options: {
        data: {
          full_name: "Ana Cruz", // owner change: user_account.full_name comes from this
          first_name: "Ana",
          last_name: "Cruz",
          mobile: "0917 123 4567",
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
    expect(supabase.auth.signUp.mock.calls[0][0].options).not.toHaveProperty("emailRedirectTo"); // decision 41: a code
    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    expect(step("Verify your email")).toBe(true);
  });

  it("shows a readable message when Supabase refuses and stays on step 2", async () => {
    supabase.auth.signUp.mockResolvedValue({ data: {}, error: { status: 429, message: "email rate limit exceeded" } });
    const user = setup();
    await fillDetails(user);
    await user.click(await screen.findByRole("checkbox", { name: PRIVACY_CONSENT }));
    await user.click(screen.getByRole("checkbox", { name: TERMS_CONSENT }));
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Create your account?" })).getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many sign-up attempts");
    expect(step("Privacy notice and consent")).toBe(true);
  });
});
