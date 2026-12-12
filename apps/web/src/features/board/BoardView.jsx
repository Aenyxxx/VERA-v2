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
import { AccountDialog } from "@/features/applicants/AccountDialog";
import { boardAnnouncements, SCREEN_READER_INSTRUCTIONS } from "@/features/board/announcements";
import { boardKey, useBoard } from "@/features/board/api";
import { PhoneCard } from "@/features/board/BoardCard";
import { BoardColumn } from "@/features/board/BoardColumn";
import { BoardMoveDialog } from "@/features/board/BoardMoveDialogs";
import { stageCoordinates } from "@/features/board/keyboard";
import { closingActionsFor, pagePath, resolveMove } from "@/features/board/moves";
import { MoveToSheet } from "@/features/board/MoveToSheet";
import { NotAppliedList } from "@/features/board/NotAppliedList";
import { OtherJobs } from "@/features/board/OtherJobs";
import { usePendingMove } from "@/features/board/usePendingMove";
import { EarlyReapplyDialog } from "@/features/reapply/EarlyReapplyDialog";
import { useDebounce } from "@/hooks/useDebounce";
import { BELOW_MD_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";

/** Decision 74: the Vacancy picker's extra choice (in the address: list=notApplied). */
const NOT_APPLIED = "notApplied";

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
 * Application board (decision 58, panel p13 / p15; A4, A18, A24): one vacancy's applications by stage. Desktop: drag a
 * card (pointer or keyboard) or use its "Move to…" button; phones: stage chips, a list, tap a card → "Move to…".
 * Every move goes through moves.js (the allowlist of existing HR actions): a simple step waits 6 s behind Undo before
 * the existing /advance request is sent; a move with consequences opens its existing dialog or page; a refused move
 * stays put with its reason. Filters (vacancy, client, city) live in the URL; the applicant search is local.
 * Decision 71: the Board view of Endorsement Management (the page holds the heading and the tabs; leaving the view
 * sends a waiting move, as leaving the page did).
 * Decision 74 (Applicant Management moved here): the search matches name or email and lives in the address (search);
 * from 2 characters "Other jobs" lists matches on other vacancies; the Vacancy picker's "Not applied to a job" shows the
 * applicants with no listed application; every card's menu holds Deactivate / Activate and Early reapply.
 */
export function BoardView() {
  const [params, setParams] = useSearchParams();
  const notApplied = params.get("list") === NOT_APPLIED;
  const filters = { vacancyId: params.get("vacancyId") ?? "", companyId: params.get("companyId") ?? "", cityCode: params.get("cityCode") ?? "" };
  const board = useBoard(filters);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const pendingMove = usePendingMove();
  const phone = useMediaQuery(BELOW_MD_QUERY); // below md: stage chips + list + "Move to…" (p15), no dragging
  const search = params.get("search") ?? "";
  const serverSearch = useDebounce(search.trim()); // the Not applied list searches on the server
  const [account, setAccount] = useState(null); // decision 74: AccountDialog row
  const [early, setEarly] = useState(null); // decision 74: EarlyReapplyDialog applicant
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

  // the cards by column, with a waiting simple move drawn in its target column, and the local name or email search
  const columns = useMemo(() => {
    if (!data?.vacancy) return [];
    const needle = search.trim().toLowerCase();
    const matches = (card) => !needle || card.applicantName.toLowerCase().includes(needle) || (card.email ?? "").toLowerCase().includes(needle);
    const all = data.columns.flatMap((column) => column.cards);
    const placed = (card) => (pendingMove.pending?.applicationId === card.applicationId ? pendingMove.pending.toColumn : boardColumnOf(card.status));
    return BOARD_COLUMNS.map((column) => ({
      ...column,
      cards: all.filter((card) => placed(card) === column.id && matches(card)),
    }));
  }, [data, search, pendingMove.pending]);

  /** Decision 74: the search is in the address (replace), so an Other jobs link can keep it. */
  function setSearch(value) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set("search", value);
        else next.delete("search");
        return next;
      },
      { replace: true },
    );
  }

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
          value={notApplied ? NOT_APPLIED : (vacancy?.vacancyId ?? "")}
          // decision 74: "Not applied to a job" is a list of its own (list=notApplied); a vacancy clears it
          onChange={(e) => setFilter(e.target.value === NOT_APPLIED ? { list: NOT_APPLIED, vacancyId: "" } : { vacancyId: e.target.value, list: "" })}
        >
          {data.vacancies.length === 0 && !vacancy && <option value="">No vacancy</option>}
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
          <option value={NOT_APPLIED}>Not applied to a job</option>
        </select>
      </div>
      {!notApplied && (
        <>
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
        </>
      )}
      {vacancy && !notApplied && (
        <p className="pb-2 text-body-sm text-muted-foreground tabular">
          {data.applicantCount} applicant{data.applicantCount === 1 ? "" : "s"} · {vacancy.slotsNeeded} slot{vacancy.slotsNeeded === 1 ? "" : "s"}
        </p>
      )}
    </div>
  );

  // decision 74: the search across every job, and the account dialogs (from a card menu or the Not applied list)
  const otherJobs = (
    <OtherJobs search={search} currentVacancyId={vacancy?.vacancyId ?? null} notApplied={notApplied} onOpen={() => pendingMove.flush()} />
  );
  const accountDialogs = (
    <>
      {account && <AccountDialog key={account.applicantId} row={account} onClose={() => setAccount(null)} />}
      {early && <EarlyReapplyDialog key={early.applicantId} applicant={early} onClose={() => setEarly(null)} />}
    </>
  );
  const onCardAccount = (card) => setAccount(accountRowOf(card));

  if (notApplied) {
    return (
      <>
        {header}
        {filterBar}
        {otherJobs}
        <NotAppliedList key={serverSearch} search={serverSearch} onAccount={setAccount} onEarly={setEarly} />
        {accountDialogs}
      </>
    );
  }

  if (!vacancy) {
    return (
      <>
        {header}
        {filterBar}
        {otherJobs}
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
      {otherJobs}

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
                  pending={pendingId === card.applicationId}
                  onMoveTo={setMoveTo}
                  onAccount={onCardAccount}
                  onEarly={setEarly}
                />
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
                onAccount={onCardAccount}
                onEarly={setEarly}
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
      {accountDialogs}
    </>
  );
}
