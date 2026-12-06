import {
  APPROVAL_EVENT_ACTION as EVENT,
  APPROVAL_EVENT_LABELS,
  CLIENT_APPROVAL_STATUS as CA,
  VACANCY_STATUS,
  WITHDRAW_REASON_LABELS,
} from "@vera/shared";
import { Send, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";

import { useSendForApproval } from "./api";

/** One history line: "Sent to the client", "Changes requested: …", "Taken back (edited)". */
function eventText(event) {
  const label = APPROVAL_EVENT_LABELS[event.action] ?? event.action;
  if (event.action === EVENT.WITHDRAWN) return `${label} (${WITHDRAW_REASON_LABELS[event.withdrawReason] ?? event.withdrawReason})`;
  if (event.comment) return `${label}: ${event.comment}`;
  return label;
}

/**
 * Client approval on the vacancy page (decision 59; HR and admin). Shown when the company requires client approval or
 * the vacancy has an approval history. The state badge; **Send for approval** on a draft that is not sent yet or was
 * sent back (asks first; the API's 409 shows in the dialog); the client's latest comment; the history, newest first.
 * @param {{ vacancy: object }} props the GET /api/admin/vacancies/:id detail (with clientApproval)
 */
export function ClientApprovalCard({ vacancy }) {
  const send = useSendForApproval(vacancy.vacancyId);
  const [asking, setAsking] = useState(false);
  const approval = vacancy.clientApproval;
  if (!approval || (!approval.required && approval.history.length === 0)) return null;

  const canSend =
    approval.required &&
    vacancy.status === VACANCY_STATUS.DRAFT &&
    (approval.status === CA.NOT_SENT || approval.status === CA.CHANGES_REQUESTED);
  const latestComment = approval.history.find((e) => e.comment)?.comment;

  function confirm() {
    send.mutate(undefined, {
      onSuccess: () => {
        toast.success(`${vacancy.jobTitle} was sent to ${vacancy.companyName} for approval.`);
        setAsking(false);
      },
    });
  }

  return (
    <section aria-labelledby="client-approval-title" className="mb-6 overflow-hidden rounded-xl bg-card shadow-card ring-1 ring-border/80">
      <div className="flex flex-col gap-3 bg-surface-subtle px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <h2 id="client-approval-title" className="flex items-center gap-2 font-heading text-body font-bold text-heading">
          <ShieldCheck className="size-5 shrink-0 text-primary" aria-hidden="true" />
          Client approval
          <StatusBadge kind="clientApproval" value={approval.status} />
        </h2>
        {canSend && (
          <Button
            onClick={() => {
              send.reset();
              setAsking(true);
            }}
          >
            <Send aria-hidden="true" />
            Send for approval
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-4 p-4 sm:p-6">
        {!approval.required && (
          <p className="text-body text-muted-foreground">{vacancy.companyName} no longer approves vacancies in VERA. The history stays as a record.</p>
        )}
        {latestComment && (
          <div className="flex flex-col gap-0.5">
            <p className="text-label-sm text-muted-foreground">Latest client comment</p>
            <p className="text-body whitespace-pre-line text-heading">{latestComment}</p>
          </div>
        )}
        {approval.history.length > 0 ? (
          <ol aria-label="Approval history" className="flex flex-col gap-2">
            {approval.history.map((event, i) => (
              <li key={i} className="flex flex-col gap-0.5 text-body sm:flex-row sm:justify-between sm:gap-4">
                <span className="wrap-anywhere text-heading">{eventText(event)}</span>
                <span className="shrink-0 text-body-sm text-muted-foreground">
                  {formatDateTime(event.createdAt)}
                  {event.actorName && ` · ${event.actorName}`}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-body text-muted-foreground">Not sent to the client yet. Send it for approval before publishing.</p>
        )}
      </div>
      {asking && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setAsking(false)}
          title={`Send ${vacancy.jobTitle} to ${vacancy.companyName} for approval?`}
          description="The client sees the job details (no applicants or settings) and approves it or asks for changes. You can publish only after the approval."
          confirmLabel="Send for approval"
          pending={send.isPending}
          error={send.error?.message}
          onConfirm={confirm}
        />
      )}
    </section>
  );
}
