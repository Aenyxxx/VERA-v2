import { BOARD_COLUMN as C } from "@vera/shared";
import { useDroppable } from "@dnd-kit/core";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { DraggableCard } from "./BoardCard";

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

/** One Closed drop zone (decision 58): shown only while a card that has this closing action is dragged. */
function ClosedZone({ action, over }) {
  const target = `${C.CLOSED}:${action.id}`;
  const { setNodeRef } = useDroppable({ id: target });
  return (
    <li ref={setNodeRef} data-board-target={target} className={cn("rounded-lg border-2 border-dashed border-border bg-card p-3 text-body-sm font-semibold text-heading", ringFor(over))}>
      {action.label}
      <OverNote over={over} />
    </li>
  );
}

/**
 * A desktop column (p13): header with the count, its cards, and the drop feedback. The Closed column is collapsed
 * (count only; Show lists its cards read-only); while a card is dragged it shows that card's closing actions as drop
 * zones (Not hired, Remove, Drop, …), or itself as one target when the card has none (so the refusal is explained).
 * Decision 74: onAccount / onEarly open the card menu's account dialogs.
 */
export function BoardColumn({ column, cards, jobTitle, pendingId, onMoveTo, onAccount, onEarly, over, overTarget, closingActions }) {
  const closed = column.id === C.CLOSED;
  const zones = closed && closingActions?.length > 0;
  const { setNodeRef } = useDroppable({ id: column.id, disabled: zones });
  const [open, setOpen] = useState(false);
  const showCards = !closed || open;

  return (
    <section
      ref={setNodeRef}
      aria-label={`${column.label}, ${cards.length}`}
      data-board-target={column.id}
      className={cn("flex w-72 shrink-0 flex-col gap-3 rounded-xl bg-surface-subtle p-3", !zones && overTarget === column.id && ringFor(over))}
    >
      <header className="flex items-center justify-between gap-2 border-b-2 border-primary/60 pb-2">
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
        <ul className="flex flex-col gap-2" aria-label="Close the application">
          {closingActions.map((action) => (
            <ClosedZone key={action.id} action={action} over={overTarget === `${C.CLOSED}:${action.id}` ? over : null} />
          ))}
        </ul>
      )}
      {showCards && cards.length > 0 && (
        <ul className="flex flex-col gap-2">
          {cards.map((card) => (
            <DraggableCard
              key={card.applicationId}
              card={card}
              jobTitle={jobTitle}
              pending={pendingId === card.applicationId}
              onMoveTo={onMoveTo}
              onAccount={onAccount}
              onEarly={onEarly}
            />
          ))}
        </ul>
      )}
      {showCards && cards.length === 0 && <p className="px-1 text-body-sm text-muted-foreground">No applicants</p>}
    </section>
  );
}

