import { APPLICANT_TYPE_LABELS } from "@vera/shared";
import { CalendarClock, FileText, MessageSquare, Printer } from "lucide-react";
import { Link } from "react-router-dom";

import { EmptyState } from "@/components/shared/EmptyState";
import { PhotoDisc } from "@/components/shared/PhotoDisc";
import { ScoreChip } from "@/components/shared/ScoreChip";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";

import { StageTracker } from "./StageTracker";

const OUTCOME_LOOK = {
  pending: { label: "Waiting for the client", tone: "warning" },
  hired: { label: "Deployed", tone: "success" },
  not_hired: { label: "Not hired", tone: "error" },
};

/** The client's decision on one endorsed applicant (pending = Waiting for the client). */
export function OutcomeBadge({ outcome }) {
  const look = OUTCOME_LOOK[outcome] ?? OUTCOME_LOOK.pending;
  return <Badge className={TONE_CLASSES[look.tone]}>{look.label}</Badge>;
}

/**
 * Item 85: an ARCHIVED vacancy's endorsements, read-only (the board lists published vacancies only, and archive is
 * refused while anyone is with the client, so nothing is left to move). Each batch with its Printable page; each
 * applicant with rank, type, final score, status, outcome, the stage tracker (decision 37C) and the final interview,
 * instructions and remarks. Was the List view's OutcomesTab without its buttons.
 */
export function OutcomesHistory({ data }) {
  const { vacancy, endorsements } = data;

  if (endorsements.length === 0) {
    return <EmptyState title="No endorsement yet" />;
  }

  return (
    <div className="flex flex-col gap-6">
      {endorsements.map((e) => (
        <section
          key={e.endorsementId}
          aria-label={`Endorsement sent ${formatDateTime(e.sentAt)}`}
          className="overflow-hidden rounded-xl bg-card shadow-card ring-1 ring-border/80"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-surface-subtle px-4 py-3 sm:px-6">
            <h2 className="font-heading text-card-title font-bold text-heading">Endorsement sent {formatDateTime(e.sentAt)}</h2>
            <Link to={`/admin/endorsements/${vacancy.vacancyId}/print/${e.endorsementId}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
              <Printer aria-hidden="true" />
              Printable page
            </Link>
          </div>
          {e.items.length === 0 ? (
            <p className="px-4 py-4 text-body-sm text-muted-foreground sm:px-6">No applicant from this endorsement is still with the client.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {e.items.map((item) => {
                const hasInfo = item.outcomeRemarks || item.clientInterviewAt || item.finalInterviewDetails;
                return (
                  <li key={item.itemId} className="flex min-w-0 gap-3 px-4 py-4 sm:px-6">
                    {/* decorative photo / initials disc (designs 28/29, decision 48) */}
                    <PhotoDisc
                      name={item.applicantName}
                      photoUrl={item.photoUrl}
                      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-label-sm font-semibold text-primary-foreground"
                    />
                    <div className="flex min-w-0 flex-col gap-2">
                      <p className="font-heading text-body font-bold text-heading">
                        <span className="tabular">#{item.rank}</span> {item.applicantName}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-body-sm text-muted-foreground">{APPLICANT_TYPE_LABELS[item.applicantType]}</span>
                        <ScoreChip kind="final" value={item.finalScore} />
                        <StatusBadge kind="application" value={item.status} />
                        <OutcomeBadge outcome={item.outcome} />
                      </div>
                      <div className="rounded-lg bg-surface-blue px-3 py-2.5 ring-1 ring-border">
                        <StageTracker status={item.status} />
                      </div>
                      {hasInfo && <ItemInfo item={item} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

/** The final interview (Philippine time), the instructions and HR's remarks of one endorsed applicant. */
export function ItemInfo({ item }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg bg-primary-soft/60 px-3 py-2.5">
      {item.outcomeRemarks && (
        <p className="flex gap-2 text-body-sm text-text">
          <MessageSquare className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          Remarks: {item.outcomeRemarks}
        </p>
      )}
      {item.clientInterviewAt && (
        <p className="flex gap-2 text-body-sm text-text">
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          Final interview {formatDateTime(item.clientInterviewAt)} (Philippine time)
        </p>
      )}
      {item.finalInterviewDetails && (
        <p className="flex gap-2 text-body-sm text-text">
          <FileText className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          Instructions: {item.finalInterviewDetails}
        </p>
      )}
    </div>
  );
}
