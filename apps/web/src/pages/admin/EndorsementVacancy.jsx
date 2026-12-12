import { VACANCY_STATUS } from "@vera/shared";
import { AlertCircle, ArrowLeft, Kanban } from "lucide-react";
import { Link, useParams } from "react-router-dom";

import { EmptyState } from "@/components/shared/EmptyState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CompanyAvatar } from "@/features/companies/CompanyAvatar";
import { useEndorsementVacancy } from "@/features/endorsements/api";
import { OutcomesTab } from "@/features/endorsements/OutcomesTab";

/**
 * Endorsement Management for one vacancy (APP_FLOW §4.5, S16). Decision 39-3: Outcomes only (no Candidates tab, no
 * Create endorsement): each Notify batch from the Ranking tab is one endorsement with its printable page.
 * Decision 71: Back returns to the Outcomes view; "View on the board" opens this vacancy on the Board view (not for an
 * archived vacancy: the board lists published vacancies only).
 */
export default function EndorsementVacancy() {
  const { vacancyId } = useParams();
  const view = useEndorsementVacancy(vacancyId);
  const back = (
    <Link
      to="/admin/endorsements?view=outcomes"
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
  return (
    <>
      {back}
      {/* design 22's header card: company initials tile, job title, status, and the slots line */}
      <div className="mb-6 flex items-start gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
        <CompanyAvatar name={vacancy.companyName} className="size-12 text-body sm:size-14" />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-heading text-page-title font-extrabold tracking-tight break-words">{vacancy.jobTitle}</h1>
            <StatusBadge kind="vacancy" value={vacancy.status} />
          </div>
          <p className="text-body text-muted-foreground">
            {vacancy.companyName} · {vacancy.hiredCount} of {vacancy.slotsNeeded} slots filled
          </p>
          {vacancy.status !== VACANCY_STATUS.ARCHIVED && (
            <Link
              to={`/admin/endorsements?view=board&vacancyId=${vacancy.vacancyId}`}
              className={`${buttonVariants({ variant: "secondary", size: "sm" })} mt-2 self-start`}
            >
              <Kanban aria-hidden="true" />
              View on the board
            </Link>
          )}
        </div>
      </div>
      <OutcomesTab data={data} />
    </>
  );
}
