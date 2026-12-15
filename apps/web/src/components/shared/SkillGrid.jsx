import { cn } from "@/lib/utils";

// Item 77: how many columns a skill list gets. "wide" for a full page or a large dialog, "narrow" for a card, a half
// column or a small dialog.
const COLUMNS = {
  wide: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  narrow: "grid-cols-1 sm:grid-cols-2",
};

/**
 * Item 77: a list of skills in tidy columns (1 on a phone, 2 from sm, 3 from lg; `columns="narrow"` stops at 2). Every
 * item is shown in the given order, nothing is cut: a long name wraps inside its cell, and the chip, pill or button
 * `renderItem` returns fills the cell so the columns line up. A grouping (Matched / Missing, a category) is one grid per
 * group, each under its own heading. `ordered` = an `ol` (the order matching reads); `className` adds e.g.
 * `print:grid-cols-3`.
 */
export function SkillGrid({
  items,
  renderItem = (item) => item,
  getKey = (item, index) => `${index}-${item}`,
  label,
  ordered = false,
  columns = "wide",
  className,
}) {
  const List = ordered ? "ol" : "ul";
  return (
    <List aria-label={label} className={cn("grid gap-2", COLUMNS[columns], className)}>
      {items.map((item, index) => (
        <li key={getKey(item, index)} className="min-w-0 wrap-anywhere *:w-full">
          {renderItem(item, index)}
        </li>
      ))}
    </List>
  );
}
