// Item 89: item 86's scroll box as a shared ScrollBox (SkillGrid's SkillScrollBox and the board's columns use it). The
// item 86 behaviour itself is tested through SkillGrid.test.jsx, unchanged; here: the caller's size, frame and name.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ScrollBox } from "./ScrollBox";

describe("ScrollBox", () => {
  it("the caller's className sizes the box, frameClassName places its frame, slot names it; the base pattern stays", () => {
    render(
      <ScrollBox label="For training cards" slot="board-scroll" className="min-h-0" frameClassName="flex min-h-0 flex-col">
        <p>Hana Uy</p>
      </ScrollBox>,
    );
    const box = screen.getByRole("group", { name: "For training cards" });
    expect(box).toHaveAttribute("data-slot", "board-scroll");
    expect(box).toHaveClass("min-h-0", "overflow-y-auto", "overflow-x-hidden", "p-1", "outline-none", "print:max-h-none", "print:overflow-visible", "print:mask-none");
    expect(box).toHaveClass("relative"); // sr-only (absolute) content is clipped by the box, never makes the page taller
    expect(box.parentElement).toHaveClass("flex", "min-h-0", "flex-col", "-m-1", "has-[>:focus-visible]:ring-3");
    expect(box).toHaveTextContent("Hana Uy");
    expect(box).not.toHaveAttribute("tabindex");
  });

  it("no size given: no max height of its own (the caller decides); Tab and the fade only while it overflows", () => {
    render(
      <ScrollBox label="List">
        <p>One</p>
      </ScrollBox>,
    );
    const box = screen.getByRole("group", { name: "List" });
    expect(box.className).not.toMatch(/(^| )max-h-(?!none)/);
    expect(box).not.toHaveAttribute("data-slot");
    for (const [key, value] of Object.entries({ scrollHeight: 600, clientHeight: 200, scrollTop: 0 })) {
      Object.defineProperty(box, key, { configurable: true, value });
    }
    fireEvent.scroll(box);
    expect(box).toHaveAttribute("tabindex", "0");
    expect(box.className).toMatch(/mask-image/);
  });
});
