// Decision 41: the 6-digit email code (Supabase verifyOtp, type "signup"), resend with a 60 s cooldown, wrong / expired
// code message. AuthCallback stays for old confirmation links (its own test is unchanged).
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: { auth: { verifyOtp: vi.fn(), resend: vi.fn() } } }));

const { supabase } = await import("@/lib/supabase");
const { CODE_EXPIRY_NOTE, VerifyCodeStep, WRONG_CODE } = await import("./VerifyCodeStep");

const onStartOver = vi.fn();

function renderStep() {
  const router = createMemoryRouter(
    [
      { path: "/signup", element: <VerifyCodeStep email="ana@example.com" onStartOver={onStartOver} /> },
      { path: "/applicant", element: <p>Applicant home</p> },
    ],
    { initialEntries: ["/signup"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const boxes = () => screen.getAllByRole("textbox", { name: /^Digit \d of 6$/ });
// The countdown re-arms a 1 s timer after each render, so time moves one second at a time.
async function seconds(n) {
  for (let i = 0; i < n; i += 1) await act(async () => vi.advanceTimersByTime(1000));
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe("VerifyCodeStep (decision 41)", () => {
  it("6 boxes; typing moves on; Verify stays off until all 6 are filled; then verifyOtp(type signup) and on to /applicant", async () => {
    supabase.auth.verifyOtp.mockResolvedValue({ data: { session: {} }, error: null });
    const user = userEvent.setup();
    const router = renderStep();
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    expect(boxes()).toHaveLength(6);
    expect(boxes()[0]).toHaveAttribute("autocomplete", "one-time-code");
    expect(boxes()[0]).toHaveAttribute("inputmode", "numeric");
    const verify = screen.getByRole("button", { name: "Verify" });
    expect(verify).toBeDisabled();

    await user.click(boxes()[0]);
    await user.keyboard("12345");
    expect(boxes()[4]).toHaveValue("5");
    expect(boxes()[5]).toHaveFocus();
    expect(verify).toBeDisabled();
    await user.keyboard("6");
    expect(verify).toBeEnabled();
    await user.click(verify);

    await waitFor(() => expect(router.state.location.pathname).toBe("/applicant"));
    expect(supabase.auth.verifyOtp).toHaveBeenCalledOnce();
    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({ email: "ana@example.com", token: "123456", type: "signup" });
  });

  it("pasting the code fills all six boxes (non-digits ignored)", async () => {
    renderStep();
    fireEvent.paste(boxes()[2], { clipboardData: { getData: () => "98 76-54" } });
    expect(boxes().map((box) => box.value).join("")).toBe("987654");
    expect(screen.getByRole("button", { name: "Verify" })).toBeEnabled();
  });

  it("a wrong or expired code shows the message and stays on the step", async () => {
    supabase.auth.verifyOtp.mockResolvedValue({ data: {}, error: { status: 403, code: "otp_expired", message: "Token has expired or is invalid" } });
    const user = userEvent.setup();
    const router = renderStep();
    fireEvent.paste(boxes()[0], { clipboardData: { getData: () => "000000" } });
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(WRONG_CODE);
    expect(WRONG_CODE).toBe("The code is wrong or has expired. Check it, or send a new code.");
    expect(router.state.location.pathname).toBe("/signup");
    expect(boxes()[0]).toHaveAttribute("aria-invalid", "true");
  });

  it("too many tries (429) has its own message", async () => {
    supabase.auth.verifyOtp.mockResolvedValue({ data: {}, error: { status: 429, message: "rate limit" } });
    const user = userEvent.setup();
    renderStep();
    fireEvent.paste(boxes()[0], { clipboardData: { getData: () => "000000" } });
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many tries. Wait a few minutes and try again.");
  });

  it("Resend waits 60 s (a code was just sent), then resends and waits 60 s again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    supabase.auth.resend.mockResolvedValue({ data: {}, error: null });
    renderStep();

    expect(screen.getByRole("button", { name: "Resend code in 60 s" })).toBeDisabled();
    await seconds(59);
    expect(screen.getByRole("button", { name: "Resend code in 1 s" })).toBeDisabled();
    await seconds(1);
    const resend = screen.getByRole("button", { name: "Resend code" });
    expect(resend).toBeEnabled();

    // fireEvent + act (no userEvent / findBy* under fake timers: they wait on timers that never run)
    await act(async () => {
      fireEvent.click(resend);
    });
    expect(supabase.auth.resend).toHaveBeenCalledOnce();
    expect(supabase.auth.resend).toHaveBeenCalledWith({ type: "signup", email: "ana@example.com" });
    expect(screen.getByRole("status")).toHaveTextContent("We sent a new code to ana@example.com.");
    expect(screen.getByRole("button", { name: "Resend code in 60 s" })).toBeDisabled();
    await seconds(60);
    expect(screen.getByRole("button", { name: "Resend code" })).toBeEnabled();
    expect(supabase.auth.resend).toHaveBeenCalledOnce();
  });

  it("item 94: the step says the code expires in 5 minutes", () => {
    renderStep();
    expect(CODE_EXPIRY_NOTE).toBe("The code expires in 5 minutes.");
    expect(screen.getByText("The code expires in 5 minutes.")).toBeInTheDocument();
  });

  it("Wrong email? Start over goes back to the details", async () => {
    const user = userEvent.setup();
    renderStep();
    await user.click(screen.getByRole("button", { name: "Wrong email? Start over" }));
    expect(onStartOver).toHaveBeenCalledOnce();
  });
});
