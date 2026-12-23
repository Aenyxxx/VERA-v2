// Items 93 + 94 (owner, Dec 24, 2026): Forgot password. Email → 6-digit code (expires in 5 minutes, Resend 60 s) → new
// password (the sign-up rule) → /login with "Password changed. …". Every step is an API call; the browser makes no
// Supabase Auth call, keeps the ticket only in React state, and a bad connection never signs anyone out.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
      setSession: vi.fn(),
      verifyOtp: vi.fn(),
      resend: vi.fn(),
      resetPasswordForEmail: vi.fn(),
      updateUser: vi.fn(),
    },
  },
  setRememberMe: vi.fn(),
}));
vi.mock("@/lib/apiClient", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { ...actual.api, post: vi.fn() }, realPost: actual.api.post };
});

const { supabase } = await import("@/lib/supabase");
const { api, ApiError, realPost } = await import("@/lib/apiClient");
const { ForgotPasswordForm } = await import("./ForgotPasswordForm");
const { default: Login } = await import("@/pages/auth/Login");

const EMAIL = "admin@vera.test";
const CODE = "482913";
const TICKET = "tkt_9f3e1c0d7b6a5948372615a4b3c2d1e0f9e8d7c6b5a";
const PASSWORD = "NewPass2026";
const MESSAGES = {
  noAccount: "No account uses this email.",
  adminManaged: "Your password is managed by the admin. Please contact the admin.",
  contactAdmin: "Please contact the admin.",
  wrongCode: "The code is wrong or has expired. Check it, or send a new code.",
  expired: "This reset has expired. Please start again.",
  network: "Can't reach VERA right now. Check your connection and try again.",
  connection: "Connection problem. Please try again.",
};

/** api.post answers per step; an Error is thrown. */
function answer({ request = { sent: true }, verify = { ticket: TICKET }, save = { passwordChanged: true } } = {}) {
  api.post.mockImplementation(async (path) => {
    const value = { request, verify, save }[path.split("/").pop()];
    if (value instanceof Error) throw value;
    return value;
  });
}

const calls = (step) => api.post.mock.calls.filter(([path]) => path === `/auth/password-reset/${step}`);

function renderForm() {
  const router = createMemoryRouter(
    [
      { path: "/forgot-password", element: <ForgotPasswordForm /> },
      { path: "/login", element: <Login /> },
    ],
    { initialEntries: ["/forgot-password"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const boxes = () => screen.getAllByRole("textbox", { name: /^Digit \d of 6$/ });
const pasteCode = (code = CODE) => fireEvent.paste(boxes()[0], { clipboardData: { getData: () => code } });

async function sendCode(user, email = EMAIL) {
  await user.type(screen.getByLabelText("Email address"), email);
  await user.click(screen.getByRole("button", { name: "Send code" }));
}

async function toPasswordStep(user) {
  await sendCode(user);
  await screen.findByRole("heading", { name: "Check your email" });
  pasteCode();
  await user.click(screen.getByRole("button", { name: "Verify" }));
  await screen.findByRole("heading", { name: "Choose a new password" });
}

async function typePasswords(user, password = PASSWORD, confirm = password) {
  await user.type(screen.getByLabelText("New password"), password);
  await user.type(screen.getByLabelText("Confirm password"), confirm);
}

const anyAuthCall = () => Object.values(supabase.auth).some((fn) => fn.mock.calls.length > 0);

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  answer();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ForgotPasswordForm, step 1: the email", () => {
  it("Send code → the API gets the trimmed email; the code step says 'We sent a code to {email}.' and that it expires in 5 minutes", async () => {
    const user = userEvent.setup();
    renderForm();
    await sendCode(user, `  ${EMAIL} `);
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/auth/password-reset/request", { email: EMAIL });
    expect(screen.getByText(/We sent a code to/).textContent).toContain(`We sent a code to ${EMAIL}.`);
    expect(screen.getByText("The code expires in 5 minutes.")).toBeInTheDocument();
    expect(boxes()).toHaveLength(6);
  });

  it.each([
    ["an unknown email", new ApiError(404, "NOT_FOUND", MESSAGES.noAccount), MESSAGES.noAccount],
    ["an HR or client account", new ApiError(403, "ADMIN_MANAGED", MESSAGES.adminManaged), MESSAGES.adminManaged],
    ["a deactivated account or an unfinished sign-up", new ApiError(403, "CONTACT_ADMIN", MESSAGES.contactAdmin), MESSAGES.contactAdmin],
  ])("%s: the API's message, still on the email step", async (_label, error, message) => {
    answer({ request: error });
    const user = userEvent.setup();
    renderForm();
    await sendCode(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("Email address")).toHaveValue(EMAIL);
    expect(screen.queryByRole("heading", { name: "Check your email" })).not.toBeInTheDocument();
  });

  it.each([
    ["", "Enter your email address"],
    ["not-an-email", "Enter a valid email address"],
  ])("email %j → %s; nothing is sent", async (email, message) => {
    const user = userEvent.setup();
    renderForm();
    if (email) await user.type(screen.getByLabelText("Email address"), email);
    await user.click(screen.getByRole("button", { name: "Send code" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe("ForgotPasswordForm, step 2: the code", () => {
  it("Verify sends the email and code to the API, then the new password fields show", async () => {
    const user = userEvent.setup();
    renderForm();
    await toPasswordStep(user);
    expect(calls("verify")).toEqual([["/auth/password-reset/verify", { email: EMAIL, code: CODE }]]);
    expect(screen.getByLabelText("New password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm password")).toBeInTheDocument();
  });

  it.each([["a wrong code"], ["an expired code"]])("%s: the sign-up message style, still on the code step", async () => {
    answer({ verify: new ApiError(400, "WRONG_CODE", MESSAGES.wrongCode) });
    const user = userEvent.setup();
    renderForm();
    await sendCode(user);
    await screen.findByRole("heading", { name: "Check your email" });
    pasteCode("000000");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(MESSAGES.wrongCode);
    expect(boxes()[0]).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });

  it("Resend waits 60 s after each send, then asks the API for a new code", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    renderForm();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: EMAIL } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    });
    expect(screen.getByRole("button", { name: "Resend code in 60 s" })).toBeDisabled();
    for (let i = 0; i < 60; i += 1) await act(async () => vi.advanceTimersByTime(1000));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
    });
    expect(calls("request")).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent(`We sent a new code to ${EMAIL}.`);
    expect(screen.getByRole("button", { name: "Resend code in 60 s" })).toBeDisabled();
  });

  it("a refused resend (e.g. the account was deactivated) shows the API's message", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    renderForm();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: EMAIL } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    });
    answer({ request: new ApiError(403, "CONTACT_ADMIN", MESSAGES.contactAdmin) });
    for (let i = 0; i < 60; i += 1) await act(async () => vi.advanceTimersByTime(1000));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(MESSAGES.contactAdmin);
  });

  it("Wrong email? Start over goes back to the email, still filled in", async () => {
    const user = userEvent.setup();
    renderForm();
    await sendCode(user);
    await user.click(await screen.findByRole("button", { name: "Wrong email? Start over" }));
    expect(screen.getByLabelText("Email address")).toHaveValue(EMAIL);
  });
});

describe("ForgotPasswordForm, step 3: the new password", () => {
  it("end to end: Save password → the API saves; /login says 'Password changed. …'; no Supabase Auth call; the ticket is never stored", async () => {
    const user = userEvent.setup();
    const router = renderForm();
    await toPasswordStep(user);
    expect(screen.getByText("At least 8 characters with a letter and a number.")).toBeInTheDocument();
    await typePasswords(user);
    await user.click(screen.getByRole("button", { name: "Save password" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(calls("save")).toEqual([["/auth/password-reset/save", { ticket: TICKET, password: PASSWORD, confirmPassword: PASSWORD }]]);
    expect(await screen.findByRole("status")).toHaveTextContent("Password changed. Please sign in with your new password.");
    expect(anyAuthCall()).toBe(false); // never signed in: no verifyOtp, setSession, signIn or signOut in the browser
    const stored = JSON.stringify({ ...localStorage, ...sessionStorage });
    expect(stored).not.toContain(TICKET);
    expect(router.state.location.search).toBe("");
    expect(router.state.location.hash).toBe("");
  });

  it("stopping after the code leaves nobody signed in: no Supabase Auth call, nothing stored", async () => {
    const user = userEvent.setup();
    renderForm();
    await toPasswordStep(user);
    expect(anyAuthCall()).toBe(false);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it("passwords that do not match → 'Passwords do not match'; nothing is sent", async () => {
    const user = userEvent.setup();
    renderForm();
    await toPasswordStep(user);
    await typePasswords(user, PASSWORD, "NewPass2027");
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
    expect(calls("save")).toEqual([]);
  });

  it.each([
    ["too short", "abc123"],
    ["no number", "abcdefgh"],
    ["no letter", "12345678"],
  ])("a password %s → the sign-up rule's message; nothing is sent", async (_label, password) => {
    const user = userEvent.setup();
    renderForm();
    await toPasswordStep(user);
    await typePasswords(user, password);
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByText("At least 8 characters with a letter and a number")).toBeInTheDocument();
    expect(calls("save")).toEqual([]);
  });

  it("the API's field message (e.g. over 72 characters) shows under the field", async () => {
    answer({ save: new ApiError(400, "VALIDATION_ERROR", "Some fields are invalid", [{ path: "password", message: "Use at most 72 characters" }]) });
    const user = userEvent.setup();
    renderForm();
    await toPasswordStep(user);
    await typePasswords(user);
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByText("Use at most 72 characters")).toBeInTheDocument();
  });

  it("an expired reset → the message and Start again, back to the email step", async () => {
    answer({ save: new ApiError(400, "RESET_EXPIRED", MESSAGES.expired) });
    const user = userEvent.setup();
    renderForm();
    await toPasswordStep(user);
    await typePasswords(user);
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(MESSAGES.expired);
    await user.click(screen.getByRole("button", { name: "Start again" }));
    expect(screen.getByLabelText("Email address")).toHaveValue(EMAIL);
  });

  it("an account refused at the save (HR, client, deactivated) → the API's message, nothing else", async () => {
    answer({ save: new ApiError(403, "ADMIN_MANAGED", MESSAGES.adminManaged) });
    const user = userEvent.setup();
    const router = renderForm();
    await toPasswordStep(user);
    await typePasswords(user);
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(MESSAGES.adminManaged);
    expect(router.state.location.pathname).toBe("/forgot-password");
  });
});

describe("item 87: a bad connection (the real apiClient)", () => {
  beforeEach(() => {
    api.post.mockImplementation(realPost);
    supabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  });

  it("a lost network at Send code → the connection message; still on the email step; nobody signed out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const user = userEvent.setup();
    renderForm();
    await sendCode(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(MESSAGES.network);
    expect(screen.getByLabelText("Email address")).toHaveValue(EMAIL);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("a 503 CONNECTION at Save password → its message; the step and the typed passwords stay; pressing Save again works", async () => {
    const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ sent: true }))
      .mockResolvedValueOnce(ok({ ticket: TICKET }))
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: { code: "CONNECTION", message: MESSAGES.connection } }) })
      .mockResolvedValueOnce(ok({ passwordChanged: true }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    const router = renderForm();
    await toPasswordStep(user);
    await typePasswords(user);
    await user.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(MESSAGES.connection);
    expect(screen.getByLabelText("New password")).toHaveValue(PASSWORD);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save password" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls.every(([, init]) => init.headers.Authorization === undefined)).toBe(true); // nobody is signed in
  });
});
