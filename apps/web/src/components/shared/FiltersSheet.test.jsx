// Decision 61 (p15): FiltersSheet, the phone Filters button and bottom sheet. The trigger names the active-filter count;
// the sheet is a dialog named "Filters" with the page's fields; Clear all calls onClear (disabled at 0); the result
// button, Escape and × close it and the focus goes back to the trigger.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FiltersSheet } from "./FiltersSheet";

function renderSheet(props = {}) {
  const onClear = vi.fn();
  render(
    <FiltersSheet activeCount={2} resultLabel="Show 5 vacancies" onClear={onClear} {...props}>
      <label>
        Province
        <select defaultValue="">
          <option value="">All provinces</option>
        </select>
      </label>
    </FiltersSheet>,
  );
  return { onClear, user: userEvent.setup() };
}

describe("FiltersSheet (decision 61)", () => {
  it("the trigger names the active count, shows it, and is 44 px; closed at first", () => {
    renderSheet();
    const trigger = screen.getByRole("button", { name: "Filters, 2 active" });
    expect(trigger).toHaveTextContent("Filters2");
    expect(trigger).toHaveClass("min-h-11");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("with no active filter: the name says 0 and no count is shown", () => {
    renderSheet({ activeCount: 0 });
    expect(screen.getByRole("button", { name: "Filters, 0 active" })).toHaveTextContent(/^Filters$/);
  });

  it("opens a bottom sheet named Filters with the page's fields, Clear all and the result button", async () => {
    const { user } = renderSheet();
    await user.click(screen.getByRole("button", { name: "Filters, 2 active" }));
    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    expect(sheet).toHaveAttribute("data-side", "bottom");
    expect(within(sheet).getByLabelText("Province")).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Clear all" })).toHaveClass("min-h-11");
    expect(within(sheet).getByRole("button", { name: "Show 5 vacancies" })).toHaveClass("min-h-11");
    // the page behind the modal sheet is hidden from assistive technology while it is open
    expect(screen.getByRole("button", { name: "Filters, 2 active", hidden: true })).toHaveAttribute("aria-expanded", "true");
  });

  it("Clear all calls onClear and the sheet stays open; disabled when nothing is active", async () => {
    const { user, onClear } = renderSheet();
    await user.click(screen.getByRole("button", { name: "Filters, 2 active" }));
    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    await user.click(within(sheet).getByRole("button", { name: "Clear all" }));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
  });

  it("Clear all is disabled when no filter is active", async () => {
    const { user, onClear } = renderSheet({ activeCount: 0 });
    await user.click(screen.getByRole("button", { name: "Filters, 0 active" }));
    const clear = within(await screen.findByRole("dialog", { name: "Filters" })).getByRole("button", { name: "Clear all" });
    expect(clear).toBeDisabled();
    await user.click(clear);
    expect(onClear).not.toHaveBeenCalled();
  });

  it("the result button closes the sheet and the focus returns to the trigger", async () => {
    const { user, onClear } = renderSheet();
    const trigger = screen.getByRole("button", { name: "Filters, 2 active" });
    await user.click(trigger);
    await user.click(within(await screen.findByRole("dialog", { name: "Filters" })).getByRole("button", { name: "Show 5 vacancies" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(onClear).not.toHaveBeenCalled();
  });

  it("Escape and × close it too", async () => {
    const { user } = renderSheet();
    await user.click(screen.getByRole("button", { name: "Filters, 2 active" }));
    await screen.findByRole("dialog", { name: "Filters" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Filters, 2 active" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Filters" })).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
