import { AlertCircle, History, UserCheck, UserX, UsersRound } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/shared/EmptyState";
import { PhotoDisc } from "@/components/shared/PhotoDisc";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useApplicants } from "@/features/applicants/api";

const PAGE_SIZE = 20;

/**
 * Decision 74: the board's "Not applied to a job" choice — applicants with a confirmed profile and no application on a
 * vacancy the board lists (never applied, or only on archived vacancies; GET /api/admin/applicants?notApplied=true). A
 * simple list, no columns: photo, name, email, account (Active / Inactive with HR's reason), Deactivate / Activate and
 * Early reapply (moved from Applicant Management). `search` is the board's search (server-side here); the parent keys
 * this list by it, so a new search starts again at page 1.
 */
export function NotAppliedList({ search, onAccount, onEarly }) {
  const [page, setPage] = useState(1);
  const list = useApplicants({ search, notApplied: true, page, pageSize: PAGE_SIZE });
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  if (list.isPending) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full rounded-lg" />
        ))}
      </div>
    );
  }
  if (list.isError) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="This list could not be loaded"
        description={list.error.message}
        action={<Button onClick={() => list.refetch()}>Try again</Button>}
      />
    );
  }
  if (rows.length === 0) {
    return search ? (
      <EmptyState icon={UsersRound} title="No matches" description="No applicant without a job application matches this search." />
    ) : (
      <EmptyState icon={UsersRound} title="Everyone has applied to a job" description="Applicants with a confirmed profile and no application appear here." />
    );
  }

  const first = (meta.page - 1) * meta.pageSize + 1;
  const last = first + rows.length - 1;
  return (
    <section aria-label="Not applied to a job" className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {rows.map((r) => {
          const inactive = r.accountStatus === "inactive";
          return (
            <li key={r.applicantId} className="flex flex-wrap items-center gap-3 rounded-lg bg-card p-3 shadow-card ring-1 ring-border/80">
              <PhotoDisc
                as="span"
                name={r.applicantName}
                photoUrl={r.photoUrl}
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-nav text-label-sm font-semibold text-white"
              />
              <div className="flex min-w-0 flex-1 basis-48 flex-col">
                <span className="font-semibold text-heading">{r.applicantName}</span>
                <span className="text-body-sm break-all text-muted-foreground">{r.email}</span>
              </div>
              <div className="flex min-w-0 basis-48 flex-col items-start gap-1">
                <Badge className={TONE_CLASSES[inactive ? "neutral" : "success"]}>{inactive ? "Inactive" : "Active"}</Badge>
                {inactive && r.deactivationReason && <span className="text-body-sm break-words text-muted-foreground">Reason: {r.deactivationReason}</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={inactive ? "secondary" : "destructive"}
                  className="min-h-11"
                  aria-label={`${inactive ? "Activate" : "Deactivate"} ${r.applicantName}'s account`}
                  onClick={() => onAccount(r)}
                >
                  {inactive ? <UserCheck aria-hidden="true" /> : <UserX aria-hidden="true" />}
                  {inactive ? "Activate" : "Deactivate"}
                </Button>
                <Button variant="ghost" className="min-h-11" aria-label={`Early reapply for ${r.applicantName}`} onClick={() => onEarly(r)}>
                  <History aria-hidden="true" />
                  Early reapply
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
        <span className="tabular">
          Showing {first}–{last} of {meta.total}
        </span>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={page <= 1 || list.isPlaceholderData} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Button variant="secondary" size="sm" disabled={last >= meta.total || list.isPlaceholderData} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      </div>
    </section>
  );
}
