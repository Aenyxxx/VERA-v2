// Decision 49 (mockup p3): the declaration before a profile save or an application. Confirm stays disabled until the
// box is ticked; Go back sends nothing; the box starts unticked every time the dialog opens.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PHONE_QUERY } from "@/lib/useMediaQuery";

import { DECLARATION } from "@vera/shared";

import { DECLARATION_AGREE, DeclarationDialog } from "./DeclarationDialog";

const DECLARATION_TEXT = DECLARATION.text; // decision 49 Part B: the text lives in @vera/shared (versioned, hashed)

const confirmed = vi.fn();

function Harness({ children, ...props }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <DeclarationDialog
        open={open}
        onOpenChange={setOpen}
        onConfirm={() => {
          confirmed();
          setOpen(false);
        }}
        {...props}
      >
        {children}
      </DeclarationDialog>
    </>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("DeclarationDialog (decision 49)", () => {
  it("shows the p3 declaration and the checkbox; Confirm and save is disabled until it is ticked", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog", { name: "Declaration" });
    expect(dialog).toHaveTextContent("Please confirm before we save your details.");
    expect(dialog).toHaveTextContent(DECLARATION_TEXT);
    expect(DECLARATION_TEXT).toMatch(/^I hereby declare that all the information I have provided is true, complete and correct/);
    expect(DECLARATION_TEXT).toMatch(/I authorize Confiable Manpower Solutions Inc\. to verify the information and documents I submit\.$/);

    const box = screen.getByRole("checkbox", { name: DECLARATION_AGREE });
    expect(box).toHaveAttribute("aria-checked", "false");
    const confirm = screen.getByRole("button", { name: "Confirm and save" });
    expect(confirm).toBeDisabled();
    expect(screen.getByRole("button", { name: "Go back" })).toBeEnabled();

    await user.click(box);
    expect(box).toHaveAttribute("aria-checked", "true");
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(confirmed).toHaveBeenCalledTimes(1);
  });

  it("Go back closes it and sends nothing, even with the box ticked", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(await screen.findByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(screen.getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(confirmed).not.toHaveBeenCalled();
  });

  it("starts unticked every time it opens", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(await screen.findByRole("checkbox", { name: DECLARATION_AGREE }));
    await user.click(screen.getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(await screen.findByRole("checkbox", { name: DECLARATION_AGREE })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("button", { name: "Confirm and save" })).toBeDisabled();
  });

  it("decision 61: on a phone it is a bottom sheet; Confirm and save still waits for the box", async () => {
    window.matchMedia = vi.fn((query) => ({ matches: query === PHONE_QUERY, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      const user = userEvent.setup();
      render(<Harness />);
      await user.click(screen.getByRole("button", { name: "Open" }));
      const sheet = await screen.findByRole("dialog", { name: "Declaration" });
      expect(sheet).toHaveAttribute("data-slot", "sheet-content");
      expect(sheet).toHaveAttribute("data-side", "bottom");
      expect(sheet).toHaveTextContent(DECLARATION_TEXT);
      const confirm = within(sheet).getByRole("button", { name: "Confirm and save" });
      expect(confirm).toBeDisabled();
      await user.click(within(sheet).getByRole("checkbox", { name: DECLARATION_AGREE }));
      await user.click(confirm);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(confirmed).toHaveBeenCalledTimes(1);
    } finally {
      delete window.matchMedia;
    }
  });

  it("takes its own title, labels and extra content", async () => {
    const user = userEvent.setup();
    render(
      <Harness title="Submit your application?" description="Cashier" confirmLabel="Yes, submit application">
        <p>Your saved profile</p>
      </Harness>,
    );
    await user.click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog", { name: "Submit your application?" });
    expect(dialog).toHaveTextContent("Your saved profile");
    expect(dialog).toHaveTextContent(DECLARATION_TEXT);
    expect(screen.getByRole("button", { name: "Yes, submit application" })).toBeDisabled();
  });
});
