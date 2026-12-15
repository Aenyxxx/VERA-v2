// Item 78: the "Photo requirements" card shown before every profile photo (Setup and My Profile).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PHONE_QUERY } from "@/lib/useMediaQuery";

import { PHOTO_RULES } from "./photo";
import { PhotoRequirementsDialog } from "./PhotoRequirementsDialog";

const LINES = [
  "Taken within the last 6 months",
  "Plain white background",
  "Formal attire (collared shirt, blouse or blazer)",
  "Face the camera, head and shoulders visible and centered",
  "Neutral expression, eyes open",
  "No hats, sunglasses or filters (religious head coverings are fine)",
  "Clear and well lit, not blurry, not edited",
  "Only you in the photo (no group photos or cropped selfies)",
  "JPG or PNG · up to 2 MB · at least 400 × 400 px",
];

const onContinue = vi.fn();
const onCancel = vi.fn();

function renderCard(holdsFile = false) {
  render(<PhotoRequirementsDialog open holdsFile={holdsFile} onContinue={onContinue} onCancel={onCancel} />);
  return screen.findByRole("dialog", { name: "Photo requirements" });
}

afterEach(() => {
  delete window.matchMedia;
  vi.clearAllMocks();
});

describe("PhotoRequirementsDialog (item 78)", () => {
  it("shows the title, the intro and the 9 lines in order; the last is the file line from the limits", async () => {
    const card = await renderCard();
    expect(card).toHaveTextContent("Your photo goes on your endorsement to employers. Use a formal, ID-style photo.");
    const list = within(card).getByRole("list", { name: "Photo requirements" });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(LINES);
    expect(LINES.at(-1)).toBe(PHOTO_RULES);
  });

  it("without a held file: Choose photo and Cancel; Choose photo continues, nothing cancelled", async () => {
    const user = userEvent.setup();
    const card = await renderCard();
    expect(within(card).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Use this photo" })).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Choose photo" }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("with a held file (a drop): Use this photo instead of Choose photo", async () => {
    const user = userEvent.setup();
    const card = await renderCard(true);
    expect(within(card).queryByRole("button", { name: "Choose photo" })).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Use this photo" }));
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it.each([
    ["Cancel", (user, card) => user.click(within(card).getByRole("button", { name: "Cancel" }))],
    ["Escape", (user) => user.keyboard("{Escape}")],
    ["×", (user, card) => user.click(within(card).getByRole("button", { name: "Close" }))],
  ])("%s cancels and never continues", async (_label, act) => {
    const user = userEvent.setup();
    const card = await renderCard(true);
    await act(user, card);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("moves the focus into the card", async () => {
    const card = await renderCard();
    expect(card).toContainElement(document.activeElement);
  });

  it("on a phone it is a bottom sheet with every line and both buttons (decision 61)", async () => {
    window.matchMedia = vi.fn((query) => ({
      matches: query === PHONE_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const sheet = await renderCard();
    expect(sheet).toHaveAttribute("data-slot", "sheet-content");
    expect(sheet).toHaveAttribute("data-side", "bottom");
    expect(within(sheet).getAllByRole("listitem")).toHaveLength(9);
    expect(within(sheet).getByRole("button", { name: "Choose photo" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});
