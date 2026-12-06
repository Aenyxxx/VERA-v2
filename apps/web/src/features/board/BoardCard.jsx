import { BOARD_COLUMN as C, boardColumnOf } from "@vera/shared";
import { useDraggable } from "@dnd-kit/core";
import { GripVertical, MoveRight } from "lucide-react";

import { PhotoDisc } from "@/components/shared/PhotoDisc";
import { ScoreChip } from "@/components/shared/ScoreChip";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { lockedReason } from "./moves";

/** The card badges (p13), in this order; the API sends each one as a boolean (board.service.js). */
const BADGES = [
  ["belowThreshold", "Below threshold", "error"],
  ["prescreenFailed", "Prescreen failed", "neutral"],
  ["newResumeToVerify", "New resume, needs verification", "warning"],
  ["changedAfterInterview", "Changed after interview scheduled", "warning"],
  ["docsVerified", "Docs verified", "success"],
  ["docsRequested", "Docs requested", "warning"],
  ["inviteSent", "Invite sent", "info"],
  ["awaitingClient", "Awaiting client", "warning"],
];

const FINAL_COLUMNS = [C.EVALUATED, C.ENDORSED, C.TRAINING, C.REQUIREMENTS, C.ORIENTATION, C.DEPLOYED, C.CLOSED];

/** The card's body: photo or initials, name, job, date (the interview time on interview cards), score, badges. */
function CardBody({ card, jobTitle }) {
  const column = boardColumnOf(card.status);
  const showFinal = FINAL_COLUMNS.includes(column) && card.finalScore !== null && card.finalScore !== undefined;
  const when = column === C.INTERVIEW && card.interview ? formatDateTime(card.interview.scheduledAt) : formatDate(card.appliedAt);
  const badges = BADGES.filter(([key]) => card.badges?.[key]);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex min-w-0 items-center gap-3">
        <PhotoDisc
          name={card.applicantName}
          photoUrl={card.photoUrl}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-nav text-label-sm font-semibold text-white"
        />
        <div className="min-w-0">
          <p className="truncate font-heading text-body font-bold text-heading">{card.applicantName}</p>
          <p className="truncate text-body-sm text-muted-foreground">{jobTitle}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-body-sm text-muted-foreground tabular">{when}</span>
        {showFinal ? <ScoreChip kind="final" value={card.finalScore} /> : <ScoreChip kind="resume" value={card.matchingScore} />}
      </div>
      {(badges.length > 0 || column === C.CLOSED) && (
        <div className="flex flex-wrap gap-1.5">
          {column === C.CLOSED && <StatusBadge kind="application" value={card.status} />}
          {badges.map(([key, label, tone]) => (
            <Badge key={key} className={TONE_CLASSES[tone]}>
              {label}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

const cardClass = "flex gap-2 rounded-lg bg-card p-3 shadow-card ring-1 ring-border/80";

/**
 * A board card on desktop (decision 58, p13). A movable card has a drag handle (dnd-kit: pointer and keyboard) and a
 * "Move to…" button (the same choices without dragging); a locked card (not shortlisted, Deployed, Closed) has neither.
 * `pending`: a simple move waits for its Undo window (or is being sent).
 */
export function DraggableCard({ card, jobTitle, pending, onMoveTo }) {
  const movable = !lockedReason(card);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({
    id: card.applicationId,
    data: { card },
    disabled: !movable,
  });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;
  return (
    <li
      ref={setNodeRef}
      style={style}
      data-board-card={card.applicationId}
      className={cn(cardClass, isDragging && "relative z-20 shadow-raised ring-2 ring-primary", pending && "opacity-70 ring-2 ring-primary/60")}
    >
      <CardBody card={card} jobTitle={jobTitle} />
      {movable && (
        <div className="flex shrink-0 flex-col items-center gap-1">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Drag ${card.applicantName}`}
            className="flex size-8 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring"
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </button>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${card.applicantName} to…`} onClick={() => onMoveTo(card)}>
            <MoveRight aria-hidden="true" />
          </Button>
        </div>
      )}
      {pending && <span className="sr-only">Sending soon</span>}
    </li>
  );
}

/** A card on phones (p15): the whole card opens "Move to…" when it can move; a locked card is plain. */
export function PhoneCard({ card, jobTitle, pending, onMoveTo }) {
  const movable = !lockedReason(card);
  if (!movable) {
    return (
      <li className={cardClass}>
        <CardBody card={card} jobTitle={jobTitle} />
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        onClick={() => onMoveTo(card)}
        className={cn(cardClass, "min-h-11 w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", pending && "opacity-70 ring-2 ring-primary/60")}
      >
        <CardBody card={card} jobTitle={jobTitle} />
        <span className="sr-only">Move to…</span>
      </button>
    </li>
  );
}
