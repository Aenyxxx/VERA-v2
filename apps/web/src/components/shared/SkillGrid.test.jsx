// Item 77: the shared skill grid: columns per breakpoint, order kept, long names wrap (never cut), one grid per group.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SkillGrid } from "./SkillGrid";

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
