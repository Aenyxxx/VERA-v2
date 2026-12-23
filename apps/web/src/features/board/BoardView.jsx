import { BOARD_COLUMN as C, BOARD_COLUMN_LABELS, BOARD_COLUMNS, boardColumnOf } from "@vera/shared";
import { closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, Download, Loader2, Printer, Search } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AccountDialog } from "@/features/applicants/AccountDialog";
import { boardAnnouncements, SCREEN_READER_INSTRUCTIONS } from "@/features/board/announcements";
import { boardKey, useBoard } from "@/features/board/api";
import { CardPreview, PhoneCard } from "@/features/board/BoardCard";
import { BoardColumn } from "@/features/board/BoardColumn";
import { BoardMoveDialog } from "@/features/board/BoardMoveDialogs";
import { EndorsementDetailsDialog } from "@/features/board/EndorsementDetailsDialog";
import { stageCoordinates } from "@/features/board/keyboard";
import { allowedTargets, closingActionsFor, resolveMove } from "@/features/board/moves";
import { MoveToSheet } from "@/features/board/MoveToSheet";
import { EarlyReapplyDialog } from "@/features/reapply/EarlyReapplyDialog";
import { saveScoreSheet } from "@/features/score-sheet/api";
import { formatDateTime } from "@/lib/format";
import { BELOW_MD_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";

/**
 * Item 81: the endorsement stages only (Endorsed / Final interview … Deployed, Closed). The earlier stages stay in
 * Resume Screening and Interview Assessment.
 */
const ENDORSEMENT_COLUMNS = BOARD_COLUMNS.slice(BOARD_COLUMNS.findIndex((column) => column.id === C.ENDORSED));
const ENDORSEMENT_COLUMN_IDS = ENDORSEMENT_COLUMNS.map((column) => column.id);

/**
 * Item 81: a card is on this board when its stage is an endorsement stage; a Closed card only when the application was
 * endorsed (it has an endorsement item), never a prescreen, screening or interview closure.
 */
const onEndorsementBoard = (card, column) => ENDORSEMENT_COLUMN_IDS.includes(column) && (column !== C.CLOSED || Boolean(card.itemId));

/**
 * Decision 74: the AccountDialog row of a board card — its current application (ongoing or Deployed, maybe on another
 * vacancy) drives the dialog's warning, not the card's own application.
 */
const accountRowOf = (card) => ({
  applicantId: card.applicantId,
  applicantName: card.applicantName,
  accountStatus: card.accountStatus,
  status: card.currentApplication?.status ?? null,
  jobTitle: card.currentApplication?.jobTitle ?? null,
});

/**
 * Item 89: the desktop board is as tall as the window below its top (at least 24rem for short windows), so the page
 * does not grow with the cards; 36px = the page's bottom padding (24) + the row's own (12, under the scrollbar). The
 * row's real horizontal scrollbar (about 15px on Windows, 0 with overlay scrollbars) is measured and taken off too.
 */
export const BOARD_MIN_PX = 384;
const BOARD_GAP_PX = 36;

/**
 * Item 89: brings a card into view inside its column's box by scrolling that box only (never the page, never another
 * column). Item 86's scrollIntoView would also scroll the page, so the box's scrollTop moves by the rect difference.
 */
function revealInBox(box, element) {
  const boxRect = box.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  if (rect.top < boxRect.top) box.scrollTop -= boxRect.top - rect.top;
  else if (rect.bottom > boxRect.bottom) box.scrollTop += Math.min(rect.bottom - boxRect.bottom, rect.top - boxRect.top);
}

/** Item 85: the endorsement rows (GET /admin/endorsements/:vacancyId) by item id, each with its batch. */
function itemsById(endorsements) {
  return new Map(
    (endorsements ?? []).flatMap((batch) =>
      batch.items.map((item) => [item.itemId, { ...item, batch: { endorsementId: batch.endorsementId, sentAt: batch.sentAt } }]),
    ),
  );
}

/**
 * Item 85: one header menu for every batch (an empty batch too). Item 92 (owner, Dec 24): each batch lists its
 * applicants' score sheet PDFs (the sheet, then the resume) instead of the batch's printable page, which stays in a
 * card's Details and in the archived view. The entries are the batch items this page lists: everyone still with the
 * client or deployed (not hired, training failed and removed applicants leave the page, decisions 37C / 39-3); each
 * was evaluated before Notify, so each PDF downloads. One download at a time.
 */
function PrintableMenu({ endorsements }) {
  const [busy, setBusy] = useState(false);
  if (!endorsements?.length) return null;

  async function download(applicationId) {
    if (busy) return;
    setBusy(true);
    try {
      await saveScoreSheet(applicationId); // its own toasts
    } finally {
      setBusy(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="secondary" aria-busy={busy || undefined} />}>
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Printer aria-hidden="true" />}
        Printable pages
        <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        {endorsements.map((batch) => (
          <DropdownMenuGroup key={batch.endorsementId}>
            <DropdownMenuLabel>Endorsement sent {formatDateTime(batch.sentAt)}</DropdownMenuLabel>
            {batch.items.length === 0 && <DropdownMenuItem disabled>No applicants left in this batch</DropdownMenuItem>}
            {batch.items.map((item) => (
              <DropdownMenuItem key={item.itemId} disabled={busy} onClick={() => download(item.applicationId)}>
                <Download aria-hidden="true" />
                Score sheet PDF: {item.applicantName}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Application board (decision 58, panel p13 / p15; A18, A24). Desktop: drag a card (pointer or keyboard) or use its
 * "Move to…" button; phones: stage chips, a list, tap a card → "Move to…". Every move goes through moves.js (the
 * allowlist of existing HR actions); a refused move stays put with its reason.
 * Item 81 (adviser revision): ONE vacancy's endorsement page (`vacancyId`; the page holds the header). Only the endorsed
 * applications, by endorsement stage. No vacancy, client or city pickers, no "Not applied to a job", no "Other jobs"
 * (item 80: User Management → Applicant accounts); the name or email search is local. Decision 74: every card's menu
 * holds Deactivate / Activate and Early reapply.
 * Item 85 (owner): the board is the page's only view (no List). Cards move FORWARD only; every allowed move asks first
 * (the stage steps: the Move confirm; the others: their existing dialog with the same sentence), replacing item 81's
 * 6 s Undo. While the confirmation is open the card is drawn in its target column; Cancel, Escape or an error puts it
 * back and focus returns to it. While a card is dragged, the targets it may not reach look disabled. `endorsements` =
 * the page's batches: the Printable pages menu and each card's Details (rank, final interview, Change time, …).
 * Item 89 (desktop): the board fits the window (`--board-h`, measured on load, on a window resize and whenever the page
 * above changes height) and each column scrolls its own cards (BoardColumn). The dragged card is drawn in a DragOverlay
 * above the page, so no column clips it. Only the column row auto-scrolls during a drag (sideways, to reach a stage off
 * screen): never the page, and never a column, since a drop needs only the column and the whole visible column is the
 * target. After a move's confirmation closes, the card is brought into view inside its own column only. Phones keep
 * one stage at a time in the page flow (no box, so no nested scrolling).
 */
export function BoardView({ vacancyId, endorsements }) {
  const board = useBoard(vacancyId);
  const queryClient = useQueryClient();
  const phone = useMediaQuery(BELOW_MD_QUERY); // below md: stage chips + list + "Move to…" (p15), no dragging
  const [search, setSearch] = useState("");
  const [account, setAccount] = useState(null); // decision 74: AccountDialog row
  const [early, setEarly] = useState(null); // decision 74: EarlyReapplyDialog applicant
  const [moveTo, setMoveTo] = useState(null); // card
  const [dialog, setDialog] = useState(null); // { card, action }
  const [pending, setPending] = useState(null); // item 85: { applicationId, toColumn } while its confirmation is open
  const refocus = useRef(null); // item 85: the card whose handle gets the focus back
  const [details, setDetails] = useState(null); // item 85: card
  const [dragging, setDragging] = useState(null); // card
  const [overTarget, setOverTarget] = useState(null);
  const [phoneColumn, setPhoneColumn] = useState(C.ENDORSED);
  const rowRef = useRef(null); // item 89: the desktop column row
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: stageCoordinates }),
  );

  const data = board.data;
  const vacancy = data?.vacancy ?? null;
  const items = useMemo(() => itemsById(endorsements), [endorsements]);

  // the endorsed cards by column, with a card waiting for its confirmation drawn in its target column, and the search
  const columns = useMemo(() => {
    if (!data?.vacancy) return [];
    const needle = search.trim().toLowerCase();
    const matches = (card) => !needle || card.applicantName.toLowerCase().includes(needle) || (card.email ?? "").toLowerCase().includes(needle);
    const all = data.columns.flatMap((column) => column.cards).filter((card) => onEndorsementBoard(card, boardColumnOf(card.status)));
    const placed = (card) => (pending?.applicationId === card.applicationId ? pending.toColumn : boardColumnOf(card.status));
    return ENDORSEMENT_COLUMNS.map((column) => ({
      ...column,
      cards: all.filter((card) => placed(card) === column.id && matches(card)),
    }));
  }, [data, search, pending]);

  // item 85: after a cancelled (or failed) move the card is back in its column; its handle (desktop) or the card
  // itself (phones) gets the focus again. Item 89: on desktop the card (moved or returned) is brought into view inside
  // its own column only, and the focus moves without scrolling anything else.
  useEffect(() => {
    if (!refocus.current || pending) return;
    const id = refocus.current;
    refocus.current = null;
    const handle = document.querySelector(`[data-board-focus="${id}"]`);
    const card = document.querySelector(`[data-board-card="${id}"]`);
    const box = card?.closest('[data-slot="board-scroll"]');
    if (!box) {
      handle?.focus(); // phones: the card in the page's list
      return;
    }
    revealInBox(box, card);
    handle?.focus({ preventScroll: true });
  }, [pending, columns]);

  // item 89: the desktop board's height = the window below the row's top, less the row's own scrollbar; again on a
  // window resize and whenever the row's parent or any element above it up to <body> changes size (a notice above
  // appearing or going, a wrapped title, late data; the body alone may not resize when it is held at window height).
  // Written as a CSS variable: no re-render.
  const loaded = Boolean(data?.vacancy);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    const fit = () => {
      const top = row.getBoundingClientRect().top + window.scrollY;
      const scrollbar = row.offsetHeight - row.clientHeight; // the horizontal scrollbar under the columns
      row.style.setProperty("--board-h", `${Math.max(BOARD_MIN_PX, Math.floor(window.innerHeight - top - BOARD_GAP_PX - scrollbar))}px`);
    };
    fit();
    window.addEventListener("resize", fit);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    for (let element = row.parentElement; observer && element; element = element.parentElement) {
      observer.observe(element);
      if (element === document.body) break;
    }
    return () => {
      window.removeEventListener("resize", fit);
      observer?.disconnect();
    };
  }, [phone, loaded]);

  /** Runs what resolveMove decided (a drop or a "Move to…" choice). */
  function run(card, result) {
    if (result.type === "none") return;
    if (result.type === "refused") {
      toast.info(result.reason);
      return;
    }
    setPending({ applicationId: card.applicationId, toColumn: result.action.toColumn });
    setDialog({ card, action: result.action });
  }

  /** Cancel, Escape, an error or a success: the board refetches, then the card is drawn where the server has it. */
  function closeDialog() {
    const id = dialog?.card.applicationId;
    setDialog(null);
    queryClient.invalidateQueries({ queryKey: boardKey }).finally(() => {
      refocus.current = id;
      setPending(null);
    });
  }

  function closeDetails() {
    setDetails(null);
    queryClient.invalidateQueries({ queryKey: boardKey });
  }

  const cardOf = (event) => event.active.data.current?.card;
  const announcements = boardAnnouncements();

  const header = (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <PrintableMenu endorsements={endorsements} />
      <div className="relative w-full sm:ml-auto sm:w-72">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-primary" aria-hidden="true" />
        <Input
          type="search"
          aria-label="Search name or email"
          placeholder="Search name or email"
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
    </div>
  );

  if (board.isPending) {
    return (
      <>
        {header}
        <div className="flex gap-4" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-64 w-72 shrink-0 rounded-xl" />
          ))}
        </div>
      </>
    );
  }
  if (board.isError || !vacancy) {
    return (
      <>
        {header}
        <EmptyState
          icon={AlertCircle}
          title="The board could not be loaded"
          description={board.error?.message}
          action={<Button onClick={() => board.refetch()}>Try again</Button>}
        />
      </>
    );
  }

  const pendingId = pending?.applicationId;
  const overResult = dragging && overTarget ? resolveMove(dragging, overTarget) : null;
  const allowed = dragging ? allowedTargets(dragging) : null;
  const onCardAccount = (card) => setAccount(accountRowOf(card));
  const itemOf = (card) => items.get(card.itemId) ?? null;

  return (
    <>
      {header}

      {phone ? (
        <div className="flex flex-col gap-3">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Stages">
            {columns.map((column) => (
              <button
                key={column.id}
                type="button"
                aria-pressed={phoneColumn === column.id}
                onClick={() => setPhoneColumn(column.id)}
                className={cn(
                  "min-h-11 shrink-0 rounded-full px-3 text-body-sm font-semibold ring-1 ring-border",
                  phoneColumn === column.id ? "bg-primary text-primary-foreground" : "bg-card text-heading",
                )}
              >
                {column.label} {column.cards.length}
              </button>
            ))}
          </div>
          <ul className="flex flex-col gap-2" aria-label={BOARD_COLUMN_LABELS[phoneColumn]}>
            {columns
              .find((column) => column.id === phoneColumn)
              .cards.map((card) => (
                <PhoneCard
                  key={card.applicationId}
                  card={card}
                  jobTitle={vacancy.jobTitle}
                  item={itemOf(card)}
                  pending={pendingId === card.applicationId}
                  onMoveTo={setMoveTo}
                  onAccount={onCardAccount}
                  onEarly={setEarly}
                  onDetails={setDetails}
                />
              ))}
          </ul>
          {columns.find((column) => column.id === phoneColumn).cards.length === 0 && <p className="text-body-sm text-muted-foreground">No applicants</p>}
          <p className="text-body-sm text-muted-foreground">Tap a card to move it to a later stage. You confirm first; the applicant is notified.</p>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
          // item 89: only the column row auto-scrolls (sideways); not the page, not a column (nor, with the pointer over
          // no column, the dragged card's own column, which dnd-kit would otherwise fall back to)
          autoScroll={{ canScroll: (element) => element === rowRef.current }}
          onDragStart={(event) => setDragging(cardOf(event))}
          onDragOver={(event) => setOverTarget(event.over ? String(event.over.id) : null)}
          onDragCancel={() => {
            setDragging(null);
            setOverTarget(null);
          }}
          onDragEnd={(event) => {
            const card = cardOf(event);
            setDragging(null);
            setOverTarget(null);
            if (card && event.over) run(card, resolveMove(card, String(event.over.id)));
          }}
        >
          <div ref={rowRef} data-board-row="" className="flex gap-4 overflow-x-auto pb-3 print:flex-wrap print:overflow-visible">
            {columns.map((column) => (
              <BoardColumn
                key={column.id}
                column={column}
                cards={column.cards}
                jobTitle={vacancy.jobTitle}
                items={items}
                pendingId={pendingId}
                onMoveTo={setMoveTo}
                onAccount={onCardAccount}
                onEarly={setEarly}
                onDetails={setDetails}
                over={overResult}
                overTarget={overTarget}
                closingActions={column.id === C.CLOSED && dragging ? closingActionsFor(dragging) : null}
                allowed={allowed}
                fromColumn={dragging ? boardColumnOf(dragging.status) : null}
              />
            ))}
          </div>
          {/* item 89: the dragged card is drawn above the page, so a scrolling column never clips it */}
          {createPortal(
            <DragOverlay dropAnimation={null}>
              {dragging ? <CardPreview card={dragging} jobTitle={vacancy.jobTitle} item={itemOf(dragging)} /> : null}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      )}

      {moveTo && (
        <MoveToSheet
          card={moveTo}
          onClose={() => setMoveTo(null)}
          onChoose={(card, result) => {
            setMoveTo(null);
            run(card, result);
          }}
        />
      )}
      {dialog && <BoardMoveDialog move={dialog} vacancy={vacancy} onClose={closeDialog} />}
      {details && (
        <EndorsementDetailsDialog
          key={details.applicationId}
          card={details}
          item={itemOf(details)}
          batch={itemOf(details)?.batch ?? null}
          vacancyId={vacancy.vacancyId}
          onClose={closeDetails}
        />
      )}
      {account && <AccountDialog key={account.applicantId} row={account} onClose={() => setAccount(null)} />}
      {early && <EarlyReapplyDialog key={early.applicantId} applicant={early} onClose={() => setEarly(null)} />}
    </>
  );
}
