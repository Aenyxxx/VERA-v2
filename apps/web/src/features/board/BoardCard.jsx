import { BOARD_COLUMN as C, boardColumnOf } from "@vera/shared";
import { useDraggable } from "@dnd-kit/core";
import { GripVertical, Info, MoveRight } from "lucide-react";

import { PhotoDisc } from "@/components/shared/PhotoDisc";
import { ScoreChip } from "@/components/shared/ScoreChip";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AccountActionsMenu } from "@/features/applicants/AccountActionsMenu";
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

/** Item 85: the date line: the final interview on an Endorsed card (when on file), the interview time on interview cards. */
function whenOf(card, column, item) {
  if (column === C.ENDORSED && item?.clientInterviewAt) return `Final interview ${formatDateTime(item.clientInterviewAt)}`;
  return column === C.INTERVIEW && card.interview ? formatDateTime(card.interview.scheduledAt) : formatDate(card.appliedAt);
}

/**
 * The card's body: photo or initials, name, email (decision 74), job, date (the interview time on interview cards; item
 * 85: the final interview on Endorsed cards), score, the last update (decision 74), badges (Inactive first while the
 * account is inactive, decision 74). `item` = the card's endorsement row (GET /admin/endorsements/:vacancyId) or null.
 */
function CardBody({ card, jobTitle, item }) {
  const column = boardColumnOf(card.status);
  const showFinal = FINAL_COLUMNS.includes(column) && card.finalScore !== null && card.finalScore !== undefined;
  const when = whenOf(card, column, item);
  const badges = BADGES.filter(([key]) => card.badges?.[key]);
  const inactive = card.accountStatus === "inactive";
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
          {card.email && <p className="truncate text-caption text-muted-foreground">{card.email}</p>}
          <p className="truncate text-body-sm text-muted-foreground">{jobTitle}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-body-sm text-muted-foreground tabular">{when}</span>
        {showFinal ? <ScoreChip kind="final" value={card.finalScore} /> : <ScoreChip kind="resume" value={card.matchingScore} />}
      </div>
      {card.lastUpdate && <p className="text-caption text-muted-foreground tabular">Updated {formatDateTime(card.lastUpdate)}</p>}
      {(badges.length > 0 || column === C.CLOSED || inactive) && (
        <div className="flex flex-wrap gap-1.5">
          {inactive && <Badge className={TONE_CLASSES.neutral}>Inactive</Badge>}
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

// Decision 74: every card has the applicant's account menu. Item 80: it lives in features/applicants/AccountActionsMenu
// (was CardMenu here), shared with User Management → Applicant accounts.

/** Item 85: the card's Details button (the List view's per-applicant information and final interview actions). */
function DetailsButton({ card, onDetails, className }) {
  return (
    <Button type="button" size="icon-sm" variant="ghost" className={className} aria-label={`Endorsement details for ${card.applicantName}`} onClick={() => onDetails(card)}>
      <Info aria-hidden="true" />
    </Button>
  );
}

/**
 * A board card on desktop (decision 58, p13). A movable card has a drag handle (dnd-kit: pointer and keyboard) and a
 * "Move to…" button (the same choices without dragging); a locked card (Deployed, Closed) has neither.
 * `pending`: its move waits for HR's confirmation (item 85; the card is drawn in the target column meanwhile).
 * Decision 74: every card has the account menu. Item 85: a card with an endorsement item has Details; the handle
 * carries `data-board-focus` (focus comes back to it after a cancelled move).
 * Item 89: while it is dragged the card stays in its column, dimmed; what moves is its CardPreview in the board's
 * DragOverlay (drawn above the page, so a scrolling column never clips it).
 */
export function DraggableCard({ card, jobTitle, item, pending, onMoveTo, onAccount, onEarly, onDetails }) {
  const movable = !lockedReason(card);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: card.applicationId,
    data: { card },
    disabled: !movable,
  });
  return (
    <li
      ref={setNodeRef}
      data-board-card={card.applicationId}
      className={cn(cardClass, isDragging && "opacity-50", pending && "opacity-70 ring-2 ring-primary/60")}
    >
      <CardBody card={card} jobTitle={jobTitle} item={item} />
      <div className="flex shrink-0 flex-col items-center gap-1">
        <AccountActionsMenu card={card} onAccount={onAccount} onEarly={onEarly} />
        {card.itemId && <DetailsButton card={card} onDetails={onDetails} />}
        {movable && (
          <>
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              data-board-focus={card.applicationId}
              aria-label={`Drag ${card.applicantName}`}
              className="flex size-8 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GripVertical className="size-4" aria-hidden="true" />
            </button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${card.applicantName} to…`} onClick={() => onMoveTo(card)}>
              <MoveRight aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
      {pending && <span className="sr-only">Waiting for your confirmation</span>}
    </li>
  );
}

/**
 * Item 89: the dragged card as the DragOverlay draws it: the card's body in its frame, lifted. A picture only (hidden
 * from screen readers; dnd-kit's live region says what is moving), with the data attribute the board's tests use.
 */
export function CardPreview({ card, jobTitle, item }) {
  return (
    <div aria-hidden="true" data-board-overlay={card.applicationId} className={cn(cardClass, "cursor-grabbing shadow-raised ring-2 ring-primary")}>
      <CardBody card={card} jobTitle={jobTitle} item={item} />
    </div>
  );
}

/**
 * A card on phones (p15): the whole card opens "Move to…" when it can move; a locked card is plain. Decision 74: the
 * account menu sits beside the card (never inside the card's button), 44 px, on every card. Item 85: Details beside it
 * too (44 px) when the card has an endorsement item.
 */
export function PhoneCard({ card, jobTitle, item, pending, onMoveTo, onAccount, onEarly, onDetails }) {
  const movable = !lockedReason(card);
  const side = (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <AccountActionsMenu card={card} onAccount={onAccount} onEarly={onEarly} className="size-11 shrink-0" />
      {card.itemId && <DetailsButton card={card} onDetails={onDetails} className="size-11 shrink-0" />}
    </div>
  );
  if (!movable) {
    return (
      <li className={cardClass}>
        <CardBody card={card} jobTitle={jobTitle} item={item} />
        {side}
      </li>
    );
  }
  return (
    <li className="flex items-start gap-1">
      <button
        type="button"
        data-board-focus={card.applicationId}
        onClick={() => onMoveTo(card)}
        className={cn(cardClass, "min-h-11 min-w-0 flex-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", pending && "opacity-70 ring-2 ring-primary/60")}
      >
        <CardBody card={card} jobTitle={jobTitle} item={item} />
        <span className="sr-only">Move to…</span>
      </button>
      {side}
    </li>
  );
}
