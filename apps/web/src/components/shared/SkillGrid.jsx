import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

// Item 77: how many columns a skill list gets. "wide" for a full page or a large dialog, "narrow" for a card, a half
// column or a small dialog.
const COLUMNS = {
  wide: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  narrow: "grid-cols-1 sm:grid-cols-2",
};

/**
 * Item 86: a skills list scrolls inside its own box, so a long list never pushes the page down. At most 16rem high
 * (about 8–10 rows); a short list keeps its natural height. While there is more below, the bottom edge fades (a mask,
 * so it works on any background) and the box can be focused with Tab (arrow keys scroll it); at the end the fade goes,
 * so the last row is never covered. On paper the box opens up and nothing fades: every skill prints.
 * "Overflows" is measured after every render (a skill added or removed, labels arriving), when the box or its content
 * changes size (window, columns, wrapped names) and on scroll.
 */
export function SkillScrollBox({ label = "Skills list", children }) {
  const boxRef = useRef(null);
  const contentRef = useRef(null);
  const [overflows, setOverflows] = useState(false);
  const [atEnd, setAtEnd] = useState(true);

  const measure = useCallback(() => {
    const box = boxRef.current;
    if (!box) return;
    setOverflows(box.scrollHeight > box.clientHeight + 1);
    setAtEnd(box.scrollTop + box.clientHeight >= box.scrollHeight - 1);
  }, []);

  useLayoutEffect(() => measure()); // every render; React skips the update when nothing changed

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => measure());
    observer.observe(boxRef.current);
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [measure]);

  return (
    // the focus ring sits on this wrapper: the fade's mask would hide a ring drawn on the box itself
    <div className="-m-1 rounded-md has-[>:focus-visible]:ring-3 has-[>:focus-visible]:ring-ring/40">
      <div
        ref={boxRef}
        role="group"
        aria-label={label}
        tabIndex={overflows ? 0 : undefined}
        data-slot="skill-scroll"
        onScroll={measure}
        className={cn(
          // p-1 (undone by the wrapper's -m-1) keeps the chips' own focus rings inside the box
          "max-h-64 overflow-x-hidden overflow-y-auto p-1 outline-none",
          "print:max-h-none print:overflow-visible print:mask-none",
          overflows && !atEnd && "[mask-image:linear-gradient(to_bottom,#000_calc(100%_-_2rem),transparent)]",
        )}
      >
        <div ref={contentRef}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Item 77: a list of skills in tidy columns (1 on a phone, 2 from sm, 3 from lg; `columns="narrow"` stops at 2). Every
 * item is shown in the given order, nothing is cut: a long name wraps inside its cell, and the chip, pill or button
 * `renderItem` returns fills the cell so the columns line up. A grouping (Matched / Missing, a category) is one grid per
 * group, each under its own heading. `ordered` = an `ol` (the order matching reads); `className` adds e.g.
 * `print:grid-cols-3`.
 * Item 86: the list sits in a SkillScrollBox (its label = the list's label); `scroll={false}` gives the bare grid, for
 * grids already inside one box (the picker's bank). `revealAdded` (pickers): a skill added at the end is scrolled into
 * view.
 */
export function SkillGrid({
  items,
  renderItem = (item) => item,
  getKey = (item, index) => `${index}-${item}`,
  label,
  ordered = false,
  columns = "wide",
  className,
  scroll = true,
  revealAdded = false,
}) {
  const List = ordered ? "ol" : "ul";
  const listRef = useRef(null);
  const shown = useRef(items.length);

  useEffect(() => {
    // every add appends, so the new skill is the last item; never on the first render, a removal or a new search
    if (revealAdded && items.length > shown.current) listRef.current?.lastElementChild?.scrollIntoView?.({ block: "nearest" });
    shown.current = items.length;
  }, [items.length, revealAdded]);

  const list = (
    <List ref={listRef} aria-label={label} className={cn("grid gap-2", COLUMNS[columns], className)}>
      {items.map((item, index) => (
        <li key={getKey(item, index)} className="min-w-0 wrap-anywhere *:w-full">
          {renderItem(item, index)}
        </li>
      ))}
    </List>
  );
  return scroll ? <SkillScrollBox label={label}>{list}</SkillScrollBox> : list;
}
