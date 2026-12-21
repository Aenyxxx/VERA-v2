import { BOARD_COLUMN as C, BOARD_COLUMN_LABELS, BOARD_COLUMNS, boardColumnOf } from "@vera/shared";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, Printer, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AccountDialog } from "@/features/applicants/AccountDialog";
import { boardAnnouncements, SCREEN_READER_INSTRUCTIONS } from "@/features/board/announcements";
import { boardKey, useBoard } from "@/features/board/api";
import { PhoneCard } from "@/features/board/BoardCard";
import { BoardColumn } from "@/features/board/BoardColumn";
import { BoardMoveDialog } from "@/features/board/BoardMoveDialogs";
import { EndorsementDetailsDialog } from "@/features/board/EndorsementDetailsDialog";
import { stageCoordinates } from "@/features/board/keyboard";
import { allowedTargets, closingActionsFor, resolveMove } from "@/features/board/moves";
import { MoveToSheet } from "@/features/board/MoveToSheet";
import { EarlyReapplyDialog } from "@/features/reapply/EarlyReapplyDialog";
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

/** Item 85: the endorsement rows (GET /admin/endorsements/:vacancyId) by item id, each with its batch. */
function itemsById(endorsements) {
  return new Map(
    (endorsements ?? []).flatMap((batch) =>
      batch.items.map((item) => [item.itemId, { ...item, batch: { endorsementId: batch.endorsementId, sentAt: batch.sentAt } }]),
    ),
  );
}

/** Item 85: the List view's Printable page of every batch (an empty batch too), in one header menu. */
function PrintableMenu({ vacancyId, endorsements }) {
  if (!endorsements?.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="secondary" />}>
        <Printer aria-hidden="true" />
        Printable pages
        <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        {endorsements.map((batch) => (
          <DropdownMenuItem key={batch.endorsementId} render={<Link to={`/admin/endorsements/${vacancyId}/print/${batch.endorsementId}`} />}>
            Endorsement sent {formatDateTime(batch.sentAt)}
          </DropdownMenuItem>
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
  // itself (phones) gets the focus again
  useEffect(() => {
    if (!refocus.current || pending) return;
    document.querySelector(`[data-board-focus="${refocus.current}"]`)?.focus();
    refocus.current = null;
  }, [pending, columns]);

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
      <PrintableMenu vacancyId={vacancyId} endorsements={endorsements} />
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
          <div className="flex gap-4 overflow-x-auto pb-3">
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
