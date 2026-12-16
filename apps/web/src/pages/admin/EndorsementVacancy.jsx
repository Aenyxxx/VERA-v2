import { VACANCY_STATUS } from "@vera/shared";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { EmptyState } from "@/components/shared/EmptyState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BoardView } from "@/features/board/BoardView";
import { CompanyAvatar } from "@/features/companies/CompanyAvatar";
import { useEndorsementVacancy } from "@/features/endorsements/api";
import { OutcomesTab } from "@/features/endorsements/OutcomesTab";

// Item 81: the two views of a vacancy's endorsement tracking (List first, the default).
const VIEWS = [
  { value: "list", label: "List" },
  { value: "board", label: "Board" },
];

/**
 * Endorsement Management for one vacancy (APP_FLOW §4.5, S16). Decision 39-3: Outcomes only (no Candidates tab, no
 * Create endorsement): each Notify batch from the Ranking tab is one endorsement with its printable page.
 * Item 81 (adviser revision): a **List | Board** switch under the header card, in the address as `?view=board` (absent
 * = List; replace). List = the batches with their steppers (unchanged); Board = the Kanban of this vacancy's endorsed
 * applications (BoardView). Switching to List unmounts the board, which sends a waiting move. An archived vacancy has
 * no switch (the board lists published vacancies only): `?view=board` there shows the List. Back opens the list.
 */
export default function EndorsementVacancy() {
  const { vacancyId } = useParams();
  const [params, setParams] = useSearchParams();
  const view = useEndorsementVacancy(vacancyId);
  const back = (
    <Link
      to="/admin/endorsements"
      className="mb-3 inline-flex min-h-11 items-center gap-1.5 rounded-md text-body font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Endorsement Management
    </Link>
  );

  if (view.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (view.isError) {
    return (
      <>
        {back}
        <EmptyState
          icon={AlertCircle}
          title={view.error.status === 404 ? "Vacancy not found" : "The endorsements could not be loaded"}
          description={view.error.message}
          action={view.error.status !== 404 && <Button onClick={() => view.refetch()}>Try again</Button>}
        />
      </>
    );
  }

  const data = view.data;
  const { vacancy } = data;
  const canBoard = vacancy.status !== VACANCY_STATUS.ARCHIVED;
  const shown = canBoard && params.get("view") === "board" ? "board" : "list";
  return (
    <>
      {back}
      {/* design 22's header card: company initials tile, job title, status, and the slots line */}
      <div className="mb-6 flex items-start gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
        <CompanyAvatar name={vacancy.companyName} companyId={vacancy.companyId} className="size-12 text-body sm:size-14" />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-heading text-page-title font-extrabold tracking-tight break-words">{vacancy.jobTitle}</h1>
            <StatusBadge kind="vacancy" value={vacancy.status} />
          </div>
          <p className="text-body text-muted-foreground">
            {vacancy.companyName} · {vacancy.hiredCount} of {vacancy.slotsNeeded} slots filled
          </p>
        </div>
      </div>
      {canBoard && (
        <Tabs value={shown} onValueChange={(value) => setParams(value === "board" ? { view: "board" } : {}, { replace: true })} className="mb-6">
          <TabsList aria-label="View">
            {VIEWS.map((v) => (
              <TabsTrigger key={v.value} value={v.value}>
                {v.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {shown === "board" ? <BoardView vacancyId={vacancy.vacancyId} /> : <OutcomesTab data={data} />}
    </>
  );
}
