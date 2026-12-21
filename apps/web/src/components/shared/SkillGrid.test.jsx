// Item 77: the shared skill grid: columns per breakpoint, order kept, long names wrap (never cut), one grid per group.
// Item 86: the list scrolls inside its own box (16rem, fade and Tab focus only while it overflows, everything on paper).
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SkillGrid, SkillScrollBox } from "./SkillGrid";

const items = (list) => within(list).getAllByRole("listitem");

describe("SkillGrid", () => {
  it("wide (default): 1 column on a phone, 2 from sm, 3 from lg; a ul with its label", () => {
    render(<SkillGrid label="Skills" items={["Cash handling", "POS system"]} />);
    const list = screen.getByRole("list", { name: "Skills" });
    expect(list.tagName).toBe("UL");
    expect(list).toHaveClass("grid", "gap-2", "grid-cols-1", "sm:grid-cols-2", "lg:grid-cols-3");
  });

  it("narrow: 1 column on a phone, 2 from sm, never 3", () => {
    render(<SkillGrid label="Skills" columns="narrow" items={["Cash handling"]} />);
    const list = screen.getByRole("list", { name: "Skills" });
    expect(list).toHaveClass("grid", "grid-cols-1", "sm:grid-cols-2");
    expect(list).not.toHaveClass("lg:grid-cols-3");
  });

  it("an extra className is added (e.g. print:grid-cols-3)", () => {
    render(<SkillGrid label="Matched skills" items={["Cash handling"]} className="print:grid-cols-3" />);
    expect(screen.getByRole("list", { name: "Matched skills" })).toHaveClass("grid", "sm:grid-cols-2", "lg:grid-cols-3", "print:grid-cols-3");
  });

  it("ordered: an ol (the order matching reads)", () => {
    render(<SkillGrid label="Chosen skills" ordered items={["POS system", "Cash handling"]} />);
    expect(screen.getByRole("list", { name: "Chosen skills" }).tagName).toBe("OL");
  });

  it("keeps the given order and shows every item (no truncation, no '+N more')", () => {
    const skills = Array.from({ length: 30 }, (_, i) => `Skill ${30 - i}`);
    render(<SkillGrid label="Skills" items={skills} />);
    expect(items(screen.getByRole("list", { name: "Skills" })).map((li) => li.textContent)).toEqual(skills);
    expect(screen.queryByText(/more/)).not.toBeInTheDocument();
  });

  it("a long name is shown whole and wraps inside its cell; the cell's content fills the cell", () => {
    const long = `Point-of-sale-${"x".repeat(106)}`; // 120 characters, no spaces
    render(<SkillGrid label="Skills" items={["Cash handling", long]} />);
    const cells = items(screen.getByRole("list", { name: "Skills" }));
    expect(cells[1].textContent).toBe(long);
    expect(long).toHaveLength(120);
    for (const cell of cells) expect(cell).toHaveClass("min-w-0", "wrap-anywhere", "*:w-full");
  });

  it("renderItem draws each item and getKey keys it; the order stays", () => {
    const skills = [
      { skillId: "s2", name: "POS system" },
      { skillId: "s1", name: "Cash handling" },
    ];
    render(
      <SkillGrid
        label="Required skills"
        items={skills}
        getKey={(s) => s.skillId}
        renderItem={(s, i) => (
          <span data-testid={`chip-${s.skillId}`}>
            {i + 1}. {s.name}
          </span>
        )}
      />,
    );
    expect(items(screen.getByRole("list", { name: "Required skills" })).map((li) => li.textContent)).toEqual(["1. POS system", "2. Cash handling"]);
    expect(screen.getByTestId("chip-s1")).toHaveTextContent("Cash handling");
  });

  it("groups stay apart: one grid per group, each under its own heading", () => {
    render(
      <>
        <h4>Matched:</h4>
        <SkillGrid label="Matched" items={["Cash handling"]} />
        <h4>Missing:</h4>
        <SkillGrid label="Missing" items={["Inventory", "Bagging"]} />
      </>,
    );
    expect(items(screen.getByRole("list", { name: "Matched" })).map((li) => li.textContent)).toEqual(["Cash handling"]);
    expect(items(screen.getByRole("list", { name: "Missing" })).map((li) => li.textContent)).toEqual(["Inventory", "Bagging"]);
    expect(screen.getAllByRole("list")).toHaveLength(2);
  });

  it("an empty list renders no items", () => {
    render(<SkillGrid label="Skills" items={[]} />);
    expect(within(screen.getByRole("list", { name: "Skills" })).queryAllByRole("listitem")).toHaveLength(0);
  });
});

// jsdom has no layout: a test sets the box's sizes, then a scroll or a re-render measures again.
function setSize(box, { scrollHeight, clientHeight, scrollTop = 0 }) {
  for (const [key, value] of Object.entries({ scrollHeight, clientHeight, scrollTop })) {
    Object.defineProperty(box, key, { configurable: true, value });
  }
}
const FADE = "[mask-image:linear-gradient(to_bottom,#000_calc(100%_-_2rem),transparent)]";
const many = Array.from({ length: 30 }, (_, i) => `Skill ${i + 1}`);

describe("item 86: SkillGrid scrolls inside its own box", () => {
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => {
    delete Element.prototype.scrollIntoView;
    scrollIntoView.mockClear();
  });

  it("the list sits in a box: at most 16rem, scrolls up and down only, a group named as the list", () => {
    render(<SkillGrid label="Required skills" items={many} />);
    const box = screen.getByRole("group", { name: "Required skills" });
    expect(box).toHaveAttribute("data-slot", "skill-scroll");
    expect(box).toHaveClass("max-h-64", "overflow-y-auto", "overflow-x-hidden");
    expect(box).toContainElement(screen.getByRole("list", { name: "Required skills" }));
    expect(box.className).not.toMatch(/scrollbar-none|overscroll/); // the scrollbar shows; the page scrolls on at the end
  });

  it("a short list: natural height (no fixed height), no fade, not in the Tab order", () => {
    render(<SkillGrid label="Skills" items={["Cash handling", "POS system"]} />);
    const box = screen.getByRole("group", { name: "Skills" });
    expect(box.className.split(" ").filter((c) => /^h-|^min-h-/.test(c))).toEqual([]);
    expect(box.style.height).toBe("");
    expect(box).toHaveClass("max-h-64");
    expect(box).not.toHaveAttribute("tabindex");
    expect(box).not.toHaveClass(FADE);
  });

  it("a long list: the fade shows and the box can be focused with Tab", () => {
    render(<SkillGrid label="Skills" items={many} />);
    const box = screen.getByRole("group", { name: "Skills" });
    setSize(box, { scrollHeight: 600, clientHeight: 256 });
    fireEvent.scroll(box);
    expect(box).toHaveAttribute("tabindex", "0");
    expect(box).toHaveClass(FADE);
  });

  it("scrolled to the end: the fade goes (the last row is never covered); the box stays focusable", () => {
    render(<SkillGrid label="Skills" items={many} />);
    const box = screen.getByRole("group", { name: "Skills" });
    setSize(box, { scrollHeight: 600, clientHeight: 256, scrollTop: 120 });
    fireEvent.scroll(box);
    expect(box).toHaveClass(FADE);
    setSize(box, { scrollHeight: 600, clientHeight: 256, scrollTop: 344 });
    fireEvent.scroll(box);
    expect(box).not.toHaveClass(FADE);
    expect(box).toHaveAttribute("tabindex", "0");
  });

  it("removing skills until the list fits: no fade, out of the Tab order again (measured on re-render)", () => {
    const { rerender } = render(<SkillGrid label="Skills" items={many} />);
    const box = screen.getByRole("group", { name: "Skills" });
    setSize(box, { scrollHeight: 600, clientHeight: 256 });
    fireEvent.scroll(box);
    expect(box).toHaveAttribute("tabindex", "0");
    setSize(box, { scrollHeight: 120, clientHeight: 120 });
    rerender(<SkillGrid label="Skills" items={many.slice(0, 4)} />);
    expect(box).not.toHaveAttribute("tabindex");
    expect(box).not.toHaveClass(FADE);
  });

  it("print: the box opens up and nothing fades, so every skill prints", () => {
    render(<SkillGrid label="Matched skills" items={many} className="print:grid-cols-3" />);
    const box = screen.getByRole("group", { name: "Matched skills" });
    expect(box).toHaveClass("print:max-h-none", "print:overflow-visible", "print:mask-none");
    expect(within(box).getAllByRole("listitem")).toHaveLength(30);
  });

  it("a visible focus ring around the box when it is focused (on the wrapper, outside the fade)", () => {
    render(<SkillGrid label="Skills" items={many} />);
    const box = screen.getByRole("group", { name: "Skills" });
    expect(box).toHaveClass("outline-none");
    expect(box.parentElement).toHaveClass("has-[>:focus-visible]:ring-3", "has-[>:focus-visible]:ring-ring/40");
  });

  it("revealAdded: a skill added at the end is scrolled into view; not on the first render or a removal", () => {
    const { rerender } = render(<SkillGrid label="Skills" items={["Cash handling", "POS system"]} revealAdded />);
    expect(scrollIntoView).not.toHaveBeenCalled();
    rerender(<SkillGrid label="Skills" items={["Cash handling", "POS system", "Inventory"]} revealAdded />);
    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(scrollIntoView.mock.contexts[0]).toHaveTextContent("Inventory");
    rerender(<SkillGrid label="Skills" items={["Cash handling", "Inventory"]} revealAdded />);
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });

  it("without revealAdded nothing scrolls when the items change (a display list, a search)", () => {
    const { rerender } = render(<SkillGrid label="Skills" items={["Cash handling"]} />);
    rerender(<SkillGrid label="Skills" items={["Cash handling", "Inventory"]} />);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scroll={false}: the bare grid, no box (for grids already inside one box)", () => {
    render(
      <SkillScrollBox label="Skills in the bank">
        <SkillGrid items={["Cash handling"]} scroll={false} />
        <SkillGrid items={["POS system"]} scroll={false} />
      </SkillScrollBox>,
    );
    expect(screen.getAllByRole("group")).toHaveLength(1);
    expect(screen.getByRole("group", { name: "Skills in the bank" })).toHaveAttribute("data-slot", "skill-scroll");
    expect(screen.getAllByRole("list")).toHaveLength(2);
    expect(document.querySelectorAll('[data-slot="skill-scroll"]')).toHaveLength(1);
  });
});
