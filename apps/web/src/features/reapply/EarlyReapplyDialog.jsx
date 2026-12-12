import { useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FieldError } from "@/components/shared/FieldError";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { useApplicantReapply, useGrantEarlyReapply } from "./api";

const day = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });

/**
 * Decision 52: "Allow early reapply" (Applicant Pool rows; decision 74: the board's card menu and Not applied list, which
 * replaced Applicant Management; HR and admin). Lists the clients
 * the applicant applied to before, with the date the client's rule lets them apply again (RANK-06) and whether the
 * rule allows an early reapply. HR picks an allowed client without a waiting exception, writes the reason (5–500) and
 * confirms. One use: the applicant's next application to that client uses it. The applicant is not told (rule 4).
 * `applicant` = { applicantId, applicantName }.
 */
export function EarlyReapplyDialog({ applicant, onClose }) {
  const clients = useApplicantReapply(applicant.applicantId);
  const grant = useGrantEarlyReapply(applicant.applicantId);
  const [companyId, setCompanyId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const sent = useRef(false); // a fast double click on Confirm posts once
  const trimmed = reason.trim();
  const reasonError = reason && (trimmed.length < 5 || trimmed.length > 500) ? "Write 5 to 500 characters." : null;

  function confirm() {
    if (sent.current) return;
    sent.current = true;
    setError("");
    grant.mutate(
      { companyId, reason: trimmed },
      {
        onSuccess: () => {
          const client = clients.data.companies.find((c) => c.companyId === companyId);
          toast.success(`Early reapply allowed for ${applicant.applicantName} at ${client.companyName}`);
          onClose();
        },
        onError: (err) => {
          sent.current = false;
          setError(err.message);
        },
      },
    );
  }

  const list = clients.data?.companies ?? [];
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Allow early reapply for ${applicant.applicantName}?`}
      description="Choose the client and write why. The applicant can apply to that client's vacancies once before the wait ends; their next application there uses it. The applicant is not told."
      confirmLabel="Allow early reapply"
      pending={grant.isPending}
      confirmDisabled={!companyId || trimmed.length < 5 || trimmed.length > 500}
      error={error}
      onConfirm={confirm}
    >
      {clients.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : clients.isError ? (
        <p role="alert" className="text-body-sm text-error">
          The clients could not be loaded. {clients.error.message}
        </p>
      ) : list.length === 0 ? (
        <p className="text-body text-muted-foreground">This applicant has no earlier application at any client.</p>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body font-semibold text-heading">Client</legend>
          {list.map((c) => {
            const choosable = c.allowEarly && !c.pending;
            return (
              <label
                key={c.companyId}
                className={cn(
                  "flex items-start gap-3 rounded-lg px-3 py-2 ring-1 ring-border",
                  choosable ? "cursor-pointer hover:ring-primary" : "opacity-70",
                )}
              >
                <input
                  type="radio"
                  name="early-reapply-client"
                  className="mt-1"
                  value={c.companyId}
                  checked={companyId === c.companyId}
                  disabled={!choosable}
                  onChange={() => setCompanyId(c.companyId)}
                />
                <span className="flex flex-col">
                  <span className="font-semibold text-heading">{c.companyName}</span>
                  <span className="text-body-sm text-muted-foreground">
                    {c.opensOn ? `Can apply again on ${day.format(new Date(c.opensOn))}` : "Can apply now"} ·{" "}
                    {c.allowEarly ? "early reapply allowed by the client rule" : "early reapply not allowed by the client rule"}
                  </span>
                  {c.pending && <span className="text-body-sm text-warning">An early reapply is already waiting: {c.pending.reason}</span>}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="early-reapply-reason">Reason</Label>
        <Textarea
          id="early-reapply-reason"
          maxLength={500}
          value={reason}
          aria-invalid={Boolean(reasonError)}
          onChange={(event) => setReason(event.target.value)}
        />
        <FieldError id="early-reapply-reason-error" message={reasonError} />
      </div>
    </ConfirmDialog>
  );
}
