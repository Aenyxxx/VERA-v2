import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Item 86 (moved here from SkillGrid by item 89, unchanged): a list that scrolls inside its own box, so a long list
 * never pushes the page down. A short list keeps its natural height (the caller sets only a max height). While there is
 * more below, the bottom edge fades (a mask, so it works on any background) and the box can be focused with Tab (arrow
 * keys scroll it); at the end the fade goes, so the last row is never covered. On paper the box opens up and nothing
 * fades: everything prints. No overscroll rule, so the page scrolls on at the end (no scroll trap).
 * "Overflows" is measured after every render, when the box or its content changes size and on scroll.
 * `className` sizes the box (e.g. max-h-64), `frameClassName` places its frame (the focus-ring wrapper), `slot` names it
 * (data-slot), `label` names the group.
 */
export function ScrollBox({ label, slot, className, frameClassName, children }) {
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
    <div className={cn("-m-1 rounded-md has-[>:focus-visible]:ring-3 has-[>:focus-visible]:ring-ring/40", frameClassName)}>
      <div
        ref={boxRef}
        role="group"
        aria-label={label}
        tabIndex={overflows ? 0 : undefined}
        data-slot={slot}
        onScroll={measure}
        className={cn(
          // p-1 (undone by the wrapper's -m-1) keeps the items' own focus rings inside the box; `relative` so absolutely
          // placed content (sr-only text) is clipped by the box and never makes the page taller
          "relative overflow-x-hidden overflow-y-auto p-1 outline-none",
          "print:max-h-none print:overflow-visible print:mask-none",
          overflows && !atEnd && "[mask-image:linear-gradient(to_bottom,#000_calc(100%_-_2rem),transparent)]",
          className,
        )}
      >
        <div ref={contentRef}>{children}</div>
      </div>
    </div>
  );
}
