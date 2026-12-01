// Decision 61: ConfirmDialog is a centred dialog from sm up and a bottom sheet on phones (below sm), with the same
// title, description, buttons and behaviour; both fit the visible screen (100dvh) and scroll inside themselves.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PHONE_QUERY } from "@/lib/useMediaQuery";

import { ConfirmDialog } from "./ConfirmDialog";

const confirmed = vi.fn();

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title="Publish Cashier?"
      description="Applicants can see it and apply."
      confirmLabel="Save and publish"
      onConfirm={() => {
        confirmed();
        setOpen(false);
      }}
    />
  );
}

function stubPhone(isPhone) {
  window.matchMedia = vi.fn((query) => ({
    matches: isPhone && query === PHONE_QUERY,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

afterEach(() => {
  delete window.matchMedia;
  vi.clearAllMocks();
});

describe("ConfirmDialog layout (decision 61)", () => {
  it("without matchMedia (desktop): a centred dialog sized to 100dvh", async () => {
    render(<Harness />);
    const dialog = await screen.findByRole("dialog", { name: "Publish Cashier?" });
    expect(dialog).toHaveAttribute("data-slot", "dialog-content");
    expect(dialog).toHaveClass("max-h-[calc(100dvh-2rem)]", "overflow-y-auto");
    expect(dialog.className).not.toMatch(/100vh/);
  });

  it("from sm up (matchMedia says not a phone): still the centred dialog", async () => {
    stubPhone(false);
    render(<Harness />);
    expect(await screen.findByRole("dialog", { name: "Publish Cashier?" })).toHaveAttribute("data-slot", "dialog-content");
    expect(window.matchMedia).toHaveBeenCalledWith(PHONE_QUERY);
  });

  it("on a phone: a bottom sheet with the same title, text and buttons; Confirm sends once", async () => {
    stubPhone(true);
    const user = userEvent.setup();
    render(<Harness />);
    const sheet = await screen.findByRole("dialog", { name: "Publish Cashier?" });
    expect(sheet).toHaveAttribute("data-slot", "sheet-content");
    expect(sheet).toHaveAttribute("data-side", "bottom");
    expect(sheet).toHaveClass("rounded-t-xl", "max-h-[calc(100dvh-2rem)]", "overflow-y-auto", "pb-[calc(1.5rem+env(safe-area-inset-bottom))]");
    expect(sheet).toHaveTextContent("Applicants can see it and apply.");
    expect(within(sheet).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Save and publish", "Close"]);

    await user.click(within(sheet).getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(confirmed).toHaveBeenCalledTimes(1);
  });

  it("on a phone: Cancel closes the sheet and confirms nothing", async () => {
    stubPhone(true);
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(within(await screen.findByRole("dialog", { name: "Publish Cashier?" })).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(confirmed).not.toHaveBeenCalled();
  });
});
