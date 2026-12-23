// Items 93 + 94: the Login page's Forgot password? link and the note after a reset. LoginForm is unchanged (its own test).
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: { auth: { signInWithPassword: vi.fn() } }, setRememberMe: vi.fn() }));

const { default: Login } = await import("./Login");

function renderLogin(entry = "/login") {
  const router = createMemoryRouter(
    [
      { path: "/login", element: <Login /> },
      { path: "/forgot-password", element: <p>Forgot password page</p> },
    ],
    { initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe("Login page (items 93 + 94)", () => {
  it("Forgot password? opens /forgot-password", async () => {
    const user = userEvent.setup();
    const router = renderLogin();
    const link = screen.getByRole("link", { name: "Forgot password?" });
    expect(link).toHaveAttribute("href", "/forgot-password");
    await user.click(link);
    expect(router.state.location.pathname).toBe("/forgot-password");
  });

  it("no note on a plain visit", () => {
    renderLogin();
    expect(screen.queryByText("Password changed. Please sign in with your new password.")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("after a reset (state.passwordChanged) it says so", () => {
    renderLogin({ pathname: "/login", state: { passwordChanged: true } });
    expect(screen.getByRole("status")).toHaveTextContent("Password changed. Please sign in with your new password.");
  });
});
