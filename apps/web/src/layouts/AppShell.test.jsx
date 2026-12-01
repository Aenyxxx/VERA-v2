// Decision 60: the shell has no 1440px content cap; main and the footer use the full width beside the sidebar
// (UI_REDESIGN §6). Page padding stays 16px / 24px.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", async (importOriginal) => ({
  ...(await importOriginal()),
  api: { get: vi.fn(), list: vi.fn() },
}));
const auth = { session: { user: { id: "u1" } }, loading: false, signOut: vi.fn() };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));

const { api } = await import("@/lib/apiClient");
const { AppShell } = await import("./AppShell");

function renderShell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/", element: <AppShell items={[]} />, children: [{ index: true, element: <p>Page content</p> }] },
  ]);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ userId: "u1", email: "ana@vera.test", role: "hr", fullName: "Ana Cruz" });
  api.list.mockResolvedValue({ data: [], meta: { unreadCount: 0 } });
});

describe("decision 60: full-width shell", () => {
  it("main holds the page at full width with the usual padding and no 1440px cap", async () => {
    renderShell();
    const main = screen.getByRole("main");
    expect(within(main).getByText("Page content")).toBeInTheDocument();
    expect(main).toHaveClass("w-full", "flex-1", "p-4", "md:p-6");
    expect(main).not.toHaveClass("max-w-content");
    expect(main).not.toHaveClass("mx-auto");
    expect(main.className).not.toMatch(/max-w-/);
  });

  it("the footer spans the same full width and keeps both texts", async () => {
    renderShell();
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByText("Virtual Employment and Recruitment Assistant")).toBeInTheDocument();
    expect(within(footer).getByText("© 2026 Confiable Manpower Solutions Inc.")).toBeInTheDocument();
    expect(footer).toHaveClass("w-full", "px-4", "md:px-6");
    expect(footer).not.toHaveClass("max-w-content");
    expect(footer).not.toHaveClass("mx-auto");
    expect(footer.className).not.toMatch(/max-w-/);
  });
});
