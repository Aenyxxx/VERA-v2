import { BOARD_COLUMN as C } from "@vera/shared";
import { useDroppable } from "@dnd-kit/core";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { ScrollBox } from "@/components/shared/ScrollBox";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { DraggableCard } from "./BoardCard";
import { targetOf } from "./moves";

/** Drop feedback while a card is over a target: blue = allowed, red with the reason = refused. */
function OverNote({ over }) {
  if (!over || over.type === "none") return null;
  return (
    <p className={cn("rounded-md px-2 py-1 text-caption", over.type === "refused" ? "bg-error-soft text-error" : "bg-primary-soft text-info")}>
      {over.type === "refused" ? over.reason : over.action.label}
    </p>
  );
}

const ringFor = (over) => (!over || over.type === "none" ? "" : over.type === "refused" ? "ring-2 ring-error" : "ring-2 ring-primary");

/**
 * One Closed drop zone (decision 58): shown only while a card that has this closing action is dragged. Item 85:
 * `disabled` = the dragged card may not go there now (it looks disabled; a drop still explains why).
 */
function ClosedZone({ action, over, disabled }) {
  const target = `${C.CLOSED}:${action.id}`;
  const { setNodeRef } = useDroppable({ id: target });
  return (
    <li
      ref={setNodeRef}
      data-board-target={target}
      aria-disabled={disabled || undefined}
      className={cn("rounded-lg border-2 border-dashed border-border bg-card p-3 text-body-sm font-semibold text-heading", ringFor(over), disabled && "opacity-50")}
    >
      {action.label}
      <OverNote over={over} />
    </li>
  );
}

/**
 * A desktop column (p13): header with the count, its cards, and the drop feedback. The Closed column is collapsed
 * (count only; Show lists its cards read-only); while a card is dragged it shows that card's closing actions as drop
 * zones (Not hired, Remove, Training failed), or itself as one target when the card has none (so the refusal is
 * explained). Decision 74: onAccount / onEarly open the card menu's account dialogs.
 * Item 85: while a card is dragged, `allowed` = its allowed targets (moves.js allowedTargets) and `fromColumn` = its
 * column: every other column or zone that is not allowed is marked aria-disabled and dimmed. It stays a drop target,
 * so a drop there (or a keyboard arrow onto it) still shows the reason. `items` = the endorsement rows by item id.
 * Item 89: the column is at most the board's height (`--board-h`, set by BoardView) and its cards scroll inside a
 * ScrollBox (item 86: natural height when short, Tab only while it overflows, no scroll trap, every card on paper);
 * the header with the count, the drop note and the Closed zones stay above the box. The drop target is the whole
 * column (this section: header, cards and the empty space below), whatever the box's scroll position.
 */
export function BoardColumn({ column, cards, jobTitle, items, pendingId, onMoveTo, onAccount, onEarly, onDetails, over, overTarget, closingActions, allowed, fromColumn }) {
  const closed = column.id === C.CLOSED;
  const zones = closed && closingActions?.length > 0;
  const { setNodeRef } = useDroppable({ id: column.id, disabled: zones });
  const [open, setOpen] = useState(false);
  const showCards = !closed || open;
  const off = (target) => Boolean(allowed) && !allowed.has(target);
  const disabled =
    Boolean(allowed) && column.id !== fromColumn && (zones ? closingActions.every((action) => off(targetOf(action))) : off(column.id));

  return (
    <section
      ref={setNodeRef}
      aria-label={`${column.label}, ${cards.length}`}
      aria-disabled={disabled || undefined}
      data-board-target={column.id}
      className={cn(
        "flex max-h-(--board-h) w-72 shrink-0 flex-col gap-3 rounded-xl bg-surface-subtle p-3 print:max-h-none",
        !zones && overTarget === column.id && ringFor(over),
        disabled && "opacity-50",
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b-2 border-primary/60 pb-2">
        <h2 className="font-heading text-body font-bold text-heading">{column.label}</h2>
        <div className="flex items-center gap-1">
          <span className="rounded-full bg-card px-2 py-0.5 text-label-sm font-semibold tabular">{cards.length}</span>
          {closed && (
            <Button type="button" size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
              {open ? "Hide" : "Show"}
            </Button>
          )}
        </div>
      </header>
      {!zones && overTarget === column.id && <OverNote over={over} />}
      {zones && (
        <ul className="flex shrink-0 flex-col gap-2" aria-label="Close the application">
          {closingActions.map((action) => (
            <ClosedZone
              key={action.id}
              action={action}
              over={overTarget === targetOf(action) ? over : null}
              disabled={off(targetOf(action))}
            />
          ))}
        </ul>
      )}
      {showCards && (
        <ScrollBox label={`${column.label} cards`} slot="board-scroll" className="min-h-0" frameClassName="flex min-h-0 flex-col">
          {cards.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {cards.map((card) => (
                <DraggableCard
                  key={card.applicationId}
                  card={card}
                  jobTitle={jobTitle}
                  item={items?.get(card.itemId) ?? null}
                  pending={pendingId === card.applicationId}
                  onMoveTo={onMoveTo}
                  onAccount={onAccount}
                  onEarly={onEarly}
                  onDetails={onDetails}
                />
              ))}
            </ul>
          ) : (
            <p className="px-1 text-body-sm text-muted-foreground">No applicants</p>
          )}
        </ScrollBox>
      )}
    </section>
  );
}
