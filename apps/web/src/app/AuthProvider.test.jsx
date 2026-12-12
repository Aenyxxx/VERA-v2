// Item 72: every sign-out path removes the form drafts — Log out, the refused account (RequireAuth) and a SIGNED_OUT
// event (refresh rejected, another tab signed out). A reload or a token refresh never wipes them. (The API's 401 path
// is in lib/apiClient.test.js.)
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn() } },
}));
vi.mock("@/lib/apiClient", async (importOriginal) => ({ ...(await importOriginal()), api: { get: vi.fn() } }));
vi.mock("sonner", async (importOriginal) => ({ ...(await importOriginal()), toast: { error: vi.fn() } }));

const { supabase } = await import("@/lib/supabase");
const { api, ApiError } = await import("@/lib/apiClient");
const { AuthProvider } = await import("./AuthProvider");
const { LogoutDialog } = await import("@/layouts/LogoutDialog");
const { RequireAuth } = await import("@/routes/RequireAuth");
const { DRAFT_FORMS, draftKey, writeDraft } = await import("@/lib/formDrafts");

const SESSION = { user: { id: "u1" }, access_token: "tok" };

// Every form's real key, for the signed-in user and another user who used this tab before.
const KEYS = [
  draftKey("u1", DRAFT_FORMS.vacancy, "new"),
  draftKey("u1", DRAFT_FORMS.vacancy, "v1"),
  draftKey("u1", DRAFT_FORMS.company, "new"),
  draftKey("u1", DRAFT_FORMS.company, "c1"),
  draftKey("u1", DRAFT_FORMS.emailTemplate, "application_submitted"),
  draftKey("u1", DRAFT_FORMS.emailFooter, "email_footer"),
  draftKey("u1", DRAFT_FORMS.setup, "profile"),
  draftKey("u2", DRAFT_FORMS.setup, "profile"),
];
const stored = () => KEYS.filter((key) => sessionStorage.getItem(key) !== null);

let listener;
let queryClient;

function renderWith(ui) {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{ui}</AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
  supabase.auth.getSession.mockResolvedValue({ data: { session: SESSION } });
  supabase.auth.onAuthStateChange.mockImplementation((callback) => {
    listener = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  supabase.auth.signOut.mockResolvedValue({ error: null });
  KEYS.forEach((key) => writeDraft(key, { typed: key }));
  sessionStorage.setItem("sb-session", "token");
});

describe("item 72: sign-out removes every form draft", () => {
  it("Log out (the confirm's Log out button) removes them before the sign-out request", async () => {
    let atRequest = null;
    supabase.auth.signOut.mockImplementation(async () => {
      atRequest = stored();
      return { error: null };
    });
    const user = userEvent.setup();
    renderWith(<LogoutDialog open onOpenChange={vi.fn()} />);

    expect(stored()).toEqual(KEYS);
    await user.click(await screen.findByRole("button", { name: "Log out" }));

    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalledOnce());
    expect(atRequest).toEqual([]);
    expect(stored()).toEqual([]);
    expect(sessionStorage.getItem("sb-session")).toBe("token"); // only the drafts
  });

  it("a refused account (GET /api/me 403, RequireAuth signs out) removes them", async () => {
    api.get.mockRejectedValue(new ApiError(403, "FORBIDDEN", "Your account is deactivated."));
    const router = createMemoryRouter(
      [
        { element: <RequireAuth />, children: [{ path: "/", element: <p>Home</p> }] },
        { path: "/login", element: <p>Login</p> },
      ],
      { initialEntries: ["/"] },
    );
    renderWith(<RouterProvider router={router} />);

    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalled());
    expect(stored()).toEqual([]);
  });

  it("SIGNED_OUT (refresh rejected, another tab signed out) removes them", async () => {
    renderWith(<p>App</p>);
    await waitFor(() => expect(listener).toBeTypeOf("function"));

    act(() => listener("SIGNED_OUT", null));
    expect(stored()).toEqual([]);
    expect(sessionStorage.getItem("sb-session")).toBe("token");
  });

  it.each([
    ["INITIAL_SESSION with a session (a reload)", "INITIAL_SESSION", SESSION],
    ["INITIAL_SESSION with no session (nothing ended in this tab)", "INITIAL_SESSION", null],
    ["TOKEN_REFRESHED", "TOKEN_REFRESHED", SESSION],
    ["USER_UPDATED", "USER_UPDATED", SESSION],
    ["SIGNED_IN", "SIGNED_IN", SESSION],
  ])("%s keeps every draft", async (_label, event, session) => {
    renderWith(<p>App</p>);
    await waitFor(() => expect(listener).toBeTypeOf("function"));

    act(() => listener(event, session));
    expect(stored()).toEqual(KEYS);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("the query cache is still cleared on any event without a session (unchanged)", async () => {
    renderWith(<p>App</p>);
    await waitFor(() => expect(listener).toBeTypeOf("function"));
    queryClient.setQueryData(["me", "u1"], { role: "hr" });

    act(() => listener("INITIAL_SESSION", null));
    expect(queryClient.getQueryData(["me", "u1"])).toBeUndefined();
    expect(stored()).toEqual(KEYS); // the drafts stay: only SIGNED_OUT removes them
  });
});
