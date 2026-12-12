import { BOARD_COLUMN as C, BOARD_COLUMN_LABELS, BOARD_COLUMNS, boardColumnOf } from "@vera/shared";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Kanban, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/EmptyState";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { boardAnnouncements, SCREEN_READER_INSTRUCTIONS } from "@/features/board/announcements";
import { boardKey, useBoard } from "@/features/board/api";
import { PhoneCard } from "@/features/board/BoardCard";
import { BoardColumn } from "@/features/board/BoardColumn";
import { BoardMoveDialog } from "@/features/board/BoardMoveDialogs";
import { stageCoordinates } from "@/features/board/keyboard";
import { closingActionsFor, pagePath, resolveMove } from "@/features/board/moves";
import { MoveToSheet } from "@/features/board/MoveToSheet";
import { usePendingMove } from "@/features/board/usePendingMove";
import { BELOW_MD_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";

/**
 * Application board (decision 58, panel p13 / p15; A4, A18, A24): one vacancy's applications by stage. Desktop: drag a
 * card (pointer or keyboard) or use its "Move to…" button; phones: stage chips, a list, tap a card → "Move to…".
 * Every move goes through moves.js (the allowlist of existing HR actions): a simple step waits 6 s behind Undo before
 * the existing /advance request is sent; a move with consequences opens its existing dialog or page; a refused move
 * stays put with its reason. Filters (vacancy, client, city) live in the URL; the applicant search is local.
 * Decision 71: the Board view of Endorsement Management (the page holds the heading and the tabs; leaving the view
 * sends a waiting move, as leaving the page did).
 */
export function BoardView() {
  const [params, setParams] = useSearchParams();
  const filters = { vacancyId: params.get("vacancyId") ?? "", companyId: params.get("companyId") ?? "", cityCode: params.get("cityCode") ?? "" };
  const board = useBoard(filters);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const pendingMove = usePendingMove();
  const phone = useMediaQuery(BELOW_MD_QUERY); // below md: stage chips + list + "Move to…" (p15), no dragging
  const [search, setSearch] = useState("");
  const [moveTo, setMoveTo] = useState(null); // card
  const [dialog, setDialog] = useState(null); // { card, action }
  const [dragging, setDragging] = useState(null); // card
  const [overTarget, setOverTarget] = useState(null);
  const [phoneColumn, setPhoneColumn] = useState(C.SHORTLISTED);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: stageCoordinates }),
  );

  const data = board.data;
  const vacancy = data?.vacancy ?? null;
  const context = { vacancy, now: new Date() };

  // the cards by column, with a waiting simple move drawn in its target column, and the local name search
  const columns = useMemo(() => {
    if (!data?.vacancy) return [];
    const needle = search.trim().toLowerCase();
    const all = data.columns.flatMap((column) => column.cards);
    const placed = (card) => (pendingMove.pending?.applicationId === card.applicationId ? pendingMove.pending.toColumn : boardColumnOf(card.status));
    return BOARD_COLUMNS.map((column) => ({
      ...column,
      cards: all.filter((card) => placed(card) === column.id && (!needle || card.applicantName.toLowerCase().includes(needle))),
    }));
  }, [data, search, pendingMove.pending]);

  function setFilter(changes) {
    pendingMove.flush(); // a waiting move is sent before the view changes
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  }

  /** Runs what resolveMove decided (a drop or a "Move to…" choice). */
  function run(card, result) {
    if (result.type === "none") return;
    if (result.type === "refused") {
      toast.info(result.reason);
      return;
    }
    if (result.type === "simple") {
      pendingMove.start(card, result.action, vacancy.vacancyId);
      return;
    }
    pendingMove.flush(); // one pending move at a time: send it before a dialog or page
    if (result.type === "page") navigate(pagePath(result.action, card, vacancy.vacancyId));
    else setDialog({ card, action: result.action });
  }

  function closeDialog() {
    setDialog(null);
    queryClient.invalidateQueries({ queryKey: boardKey });
  }

  const cardOf = (event) => event.active.data.current?.card;
  const announcements = boardAnnouncements(() => ({ vacancy, now: new Date() }));

  // decision 71: no heading of its own (the page's is Endorsement Management); the search stays above the filters
  const header = (
    <div className="mb-4 flex justify-end">
      <div className="relative w-full sm:w-72">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-primary" aria-hidden="true" />
        <Input aria-label="Search applicant" placeholder="Search applicant" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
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
  if (board.isError) {
    return (
      <>
        {header}
        <EmptyState
          icon={AlertCircle}
          title="The board could not be loaded"
          description={board.error.message}
          action={<Button onClick={() => board.refetch()}>Try again</Button>}
        />
      </>
    );
  }

  const filterBar = (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <div className="flex w-full flex-col gap-1.5 sm:w-72">
        <Label htmlFor="board-vacancy">Vacancy</Label>
        <select
          id="board-vacancy"
          className={SELECT_CLASS}
          value={vacancy?.vacancyId ?? ""}
          onChange={(e) => setFilter({ vacancyId: e.target.value })}
          disabled={data.vacancies.length === 0}
        >
          {data.vacancies.length === 0 && <option value="">No vacancy</option>}
          {vacancy && !data.vacancies.some((v) => v.vacancyId === vacancy.vacancyId) && (
            <option value={vacancy.vacancyId}>
              {vacancy.jobTitle} · {vacancy.companyName}
            </option>
          )}
          {data.vacancies.map((v) => (
            <option key={v.vacancyId} value={v.vacancyId}>
              {v.jobTitle} · {v.companyName}
            </option>
          ))}
        </select>
      </div>
      <div className="flex w-full flex-col gap-1.5 sm:w-56">
        <Label htmlFor="board-client">Client</Label>
        <select id="board-client" className={SELECT_CLASS} value={filters.companyId} onChange={(e) => setFilter({ companyId: e.target.value, vacancyId: "" })}>
          <option value="">All clients</option>
          {data.clients.map((c) => (
            <option key={c.companyId} value={c.companyId}>
              {c.companyName}
            </option>
          ))}
        </select>
      </div>
      <div className="flex w-full flex-col gap-1.5 sm:w-56">
        <Label htmlFor="board-city">City / Municipality</Label>
        <select id="board-city" className={SELECT_CLASS} value={filters.cityCode} onChange={(e) => setFilter({ cityCode: e.target.value })}>
          <option value="">All</option>
          {data.cities.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {vacancy && (
        <p className="pb-2 text-body-sm text-muted-foreground tabular">
          {data.applicantCount} applicant{data.applicantCount === 1 ? "" : "s"} · {vacancy.slotsNeeded} slot{vacancy.slotsNeeded === 1 ? "" : "s"}
        </p>
      )}
    </div>
  );

  if (!vacancy) {
    return (
      <>
        {header}
        {filterBar}
        <EmptyState icon={Kanban} title="No published vacancy yet" />
      </>
    );
  }

  const pendingId = pendingMove.pending?.applicationId;
  const overResult = dragging && overTarget ? resolveMove(dragging, overTarget, context) : null;

  return (
    <>
      {header}
      {filterBar}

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
                <PhoneCard key={card.applicationId} card={card} jobTitle={vacancy.jobTitle} pending={pendingId === card.applicationId} onMoveTo={setMoveTo} />
              ))}
          </ul>
          {columns.find((column) => column.id === phoneColumn).cards.length === 0 && <p className="text-body-sm text-muted-foreground">No applicants</p>}
          <p className="text-body-sm text-muted-foreground">Tap a card to move it to another stage. The applicant is notified.</p>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
          onDragStart={(event) => {
            pendingMove.flush(); // one pending move at a time
            setDragging(cardOf(event));
          }}
          onDragOver={(event) => setOverTarget(event.over ? String(event.over.id) : null)}
          onDragCancel={() => {
            setDragging(null);
            setOverTarget(null);
          }}
          onDragEnd={(event) => {
            const card = cardOf(event);
            setDragging(null);
            setOverTarget(null);
            if (card && event.over) run(card, resolveMove(card, String(event.over.id), { vacancy, now: new Date() }));
          }}
        >
          <div className="flex gap-4 overflow-x-auto pb-3">
            {columns.map((column) => (
              <BoardColumn
                key={column.id}
                column={column}
                cards={column.cards}
                jobTitle={vacancy.jobTitle}
                pendingId={pendingId}
                onMoveTo={setMoveTo}
                over={overResult}
                overTarget={overTarget}
                closingActions={column.id === C.CLOSED && dragging ? closingActionsFor(dragging) : null}
              />
            ))}
          </div>
        </DndContext>
      )}

      {moveTo && (
        <MoveToSheet
          card={moveTo}
          vacancy={vacancy}
          onClose={() => setMoveTo(null)}
          onChoose={(card, result) => {
            setMoveTo(null);
            run(card, result);
          }}
        />
      )}
      {dialog && <BoardMoveDialog move={dialog} vacancy={vacancy} onClose={closeDialog} />}
    </>
  );
}
