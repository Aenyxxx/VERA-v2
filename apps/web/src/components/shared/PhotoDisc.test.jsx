// Decision 48: the HR applicant disc shows the photo (signed URL) or the initials; it stays decorative.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PhotoDisc } from "./PhotoDisc";

describe("PhotoDisc (decision 48)", () => {
  it("initials without a photo, hidden from screen readers, with the screen's classes", () => {
    const { container } = render(<PhotoDisc as="span" name="Ana Cruz" photoUrl={null} className="size-9 bg-nav" />);
    const disc = container.firstChild;
    expect(disc.tagName).toBe("SPAN");
    expect(disc).toHaveAttribute("aria-hidden", "true");
    expect(disc).toHaveClass("size-9", "bg-nav", "overflow-hidden");
    expect(disc).toHaveTextContent("AC");
    expect(container.querySelector("img")).toBeNull();
  });

  it("the photo (decorative, empty alt) instead of the initials", () => {
    const { container } = render(<PhotoDisc name="Ana Cruz" photoUrl="https://storage.test/photos/p1/a.jpg" />);
    const img = container.querySelector("img");
    expect(img).toHaveAttribute("src", "https://storage.test/photos/p1/a.jpg");
    expect(img).toHaveAttribute("alt", "");
    expect(container.firstChild.tagName).toBe("DIV");
    expect(screen.queryByText("AC")).not.toBeInTheDocument();
  });

  it("falls back to the initials when the photo fails to load (expired link, file gone)", () => {
    const { container, rerender } = render(<PhotoDisc name="Ana Cruz" photoUrl="https://storage.test/old" />);
    fireEvent.error(container.querySelector("img"));
    expect(container.querySelector("img")).toBeNull();
    expect(container.firstChild).toHaveTextContent("AC");

    // a new link (the list refreshed) is tried again
    rerender(<PhotoDisc name="Ana Cruz" photoUrl="https://storage.test/new" />);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://storage.test/new");
  });
});
