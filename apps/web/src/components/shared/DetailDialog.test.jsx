// Decision 62: a detail panel is a large centered dialog from sm up and full screen on phones; the header and the
// close button stay fixed and only the body scrolls (thin scrollbar).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PHONE_QUERY } from "@/lib/useMediaQuery";

import { DetailDialog } from "./DetailDialog";

const changed = vi.fn();

function Harness({ startOpen = false }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open Kabayan Mart
      </button>
      <DetailDialog
        open={open}
        onOpenChange={(next) => {
          changed(next);
          setOpen(next);
        }}
        className="bg-background"
        header={
          <SheetHeader>
            <SheetTitle>Kabayan Mart</SheetTitle>
            <SheetDescription>Retail · Baliuag</SheetDescription>
          </SheetHeader>
        }
      >
        <p>Contact person</p>
        <button type="button">Edit company</button>
      </DetailDialog>
    </>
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

describe("DetailDialog (decision 62)", () => {
  it("desktop: a centered dialog named by its title, max-w-4xl and 90dvh, never a side drawer", async () => {
    render(<Harness startOpen />);
    const dialog = await screen.findByRole("dialog", { name: "Kabayan Mart" });
    expect(dialog).toHaveAttribute("data-slot", "detail-dialog");
    expect(dialog).toHaveAttribute("data-layout", "centered");
    expect(dialog).not.toHaveAttribute("data-side");
    expect(dialog).toHaveClass("top-1/2", "left-1/2", "max-w-4xl", "max-h-[90dvh]", "rounded-xl", "overflow-hidden", "bg-background");
    expect(dialog.className).not.toMatch(/right-0|inset-y-0|100vh/);
    expect(dialog).toHaveAccessibleDescription("Retail · Baliuag");
  });

  it("from sm up (matchMedia says not a phone): still centered", async () => {
    stubPhone(false);
    render(<Harness startOpen />);
    expect(await screen.findByRole("dialog", { name: "Kabayan Mart" })).toHaveAttribute("data-layout", "centered");
    expect(window.matchMedia).toHaveBeenCalledWith(PHONE_QUERY);
  });

  it("on a phone: full screen with the same name, content and close button", async () => {
    stubPhone(true);
    render(<Harness startOpen />);
    const dialog = await screen.findByRole("dialog", { name: "Kabayan Mart" });
    expect(dialog).toHaveAttribute("data-layout", "fullscreen");
    expect(dialog).toHaveClass("inset-0", "h-dvh", "w-full");
    expect(dialog).not.toHaveClass("max-w-4xl", "rounded-xl", "top-1/2");
    expect(dialog.querySelector('[data-slot="detail-dialog-body"]')).toHaveClass("pb-[env(safe-area-inset-bottom)]");
    expect(within(dialog).getByText("Contact person")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("the header and Close stay outside the scrolling body; only the body scrolls, with a thin scrollbar", async () => {
    render(<Harness startOpen />);
    const dialog = await screen.findByRole("dialog", { name: "Kabayan Mart" });
    const header = dialog.querySelector('[data-slot="detail-dialog-header"]');
    const body = dialog.querySelector('[data-slot="detail-dialog-body"]');
    expect(header).toHaveClass("shrink-0");
    expect(header).toContainElement(screen.getByText("Kabayan Mart"));
    expect(header).toContainElement(within(dialog).getByRole("button", { name: "Close" }));
    expect(body).not.toContainElement(screen.getByText("Kabayan Mart"));
    expect(body).toContainElement(screen.getByText("Contact person"));
    expect(body).toHaveClass("min-h-0", "flex-1", "overflow-y-auto", "[scrollbar-width:thin]");
    expect(header).not.toHaveClass("overflow-y-auto");
  });

  it("Close closes it, reports false once, and returns focus to the opener", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open Kabayan Mart" });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "Kabayan Mart" });
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledWith(false);
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("Escape closes it and returns focus to the opener", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open Kabayan Mart" });
    await user.click(opener);
    await screen.findByRole("dialog", { name: "Kabayan Mart" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(changed).toHaveBeenCalledWith(false);
    await waitFor(() => expect(opener).toHaveFocus());
  });
});
