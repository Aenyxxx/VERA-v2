import { APPLICATION_STATUS } from "@vera/shared";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FieldError } from "@/components/shared/FieldError";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { rematchMessage } from "@/features/rematch/labels";
import { useCloseOutPreview } from "@/features/vacancies/api";
import { manilaIso, manilaParts } from "@/lib/manilaTime";

import { useRecordOutcome, useRemoveFromEndorsement, useScheduleFinalInterview, useTrainingFailed } from "./api";

// Item 85: the client-step dialogs of Endorsement Management, moved unchanged from OutcomesTab.jsx (the List view is
// gone): the board opens them (BoardMoveDialogs.jsx, EndorsementDetailsDialog.jsx). `note` = the board's confirmation
// sentence ("Move … ? This can't be moved back on the board."), shown first in the dialog; the dialog stays one dialog.

const A = APPLICATION_STATUS;

/** What "not hired" means at each step with the client (decision 15 + 37C; PRD FR-END-07). */
const NOT_HIRED_MEANING = {
  [A.ENDORSED]: "declined before the final interview",
  [A.FINAL_INTERVIEW_SCHEDULED]: "did not continue after the final interview",
  [A.FOR_TRAINING]: "decided not to hire during training",
  [A.FOR_REQUIREMENTS]: "decided not to hire at the requirements step",
  [A.FOR_ORIENTATION]: "decided not to hire at orientation",
  [A.FOR_HIRING]: "decided not to hire",
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Item 85: the board's confirmation sentence at the top of a dialog (none when opened without it). */
function Note({ note }) {
  return note ? <p className="font-semibold text-heading">{note}</p> : null;
}

/** What a deployment does to the vacancy: fills it (with the close-out counts) or leaves it open for the others. */
function HireConsequence({ vacancy, preview, fills }) {
  const after = vacancy.hiredCount + 1;
  if (!fills) {
    return <p>After this, {after} of {vacancy.slotsNeeded} slots are filled; the vacancy stays open for the others.</p>;
  }
  if (preview.isPending) return <p>This fills the vacancy. Counting who the close-out moves…</p>;
  if (preview.isError) {
    return (
      <p>
        This fills the vacancy ({vacancy.slotsNeeded} of {vacancy.slotsNeeded} deployed): it closes, and everyone still in the process moves to
        Not selected or Standby.
      </p>
    );
  }
  const { notSelected, standby, endorsed } = preview.counts;
  const waitingEndorsed = Math.max(endorsed - 1, 0); // the applicant being deployed is with the client too
  return (
    <>
      <p className="font-semibold">
        This fills {vacancy.jobTitle} ({vacancy.slotsNeeded} of {vacancy.slotsNeeded} deployed): the vacancy closes.
      </p>
      <ul className="flex flex-col gap-1">
        <li>
          <span className="font-semibold tabular">{plural(notSelected, "applicant", "applicants")}</span> in the waiting pool, screening, or
          interview → <span className="font-semibold">Not selected</span>
        </li>
        <li>
          <span className="font-semibold tabular">{plural(standby + waitingEndorsed, "applicant", "applicants")}</span> (passed, notified,
          or still with the client) → <span className="font-semibold">Standby</span>
        </li>
      </ul>
      <p>Everyone moved is notified and kept in the applicant pool.</p>
    </>
  );
}

/** Mark as deployed (only at For orientation) / not hired, with the consequence and optional remarks (decision 58 board). */
export function OutcomeDialog({ item, outcome, vacancy, note, onClose }) {
  const record = useRecordOutcome();
  const hiring = outcome === "hired";
  const fills = hiring && vacancy.hiredCount + 1 >= vacancy.slotsNeeded;
  const preview = useCloseOutPreview(vacancy.vacancyId, fills);
  const [remarks, setRemarks] = useState("");

  function confirm() {
    record.mutate(
      { itemId: item.itemId, outcome, remarks: remarks.trim() || null },
      {
        onSuccess: (result) => {
          if (result.rematch) {
            // S17: not hired starts the automatic rematch; the response says what it did.
            const text = `Marked ${item.applicantName} as not hired. ${rematchMessage(result.rematch)}`;
            if (result.rematch.status === "failed") toast.error(text);
            else toast.success(text);
          } else {
            toast.success(
              result.vacancyStatus === "filled" && result.closeOut
                ? `Marked as deployed. ${vacancy.jobTitle} is now filled: ${result.closeOut.notSelected} not selected, ${result.closeOut.standby} moved to standby.`
                : hiring
                  ? `Marked ${item.applicantName} as deployed.`
                  : `Marked ${item.applicantName} as not hired.`,
            );
          }
          onClose();
        },
      },
    );
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={hiring ? `Mark ${item.applicantName} as deployed?` : `Mark ${item.applicantName} as not hired?`}
      description={
        hiring
          ? `${vacancy.companyName} hired ${item.applicantName}, who completed orientation. They are told they are deployed (never the company name) and cannot apply to other jobs while deployed.`
          : `${vacancy.companyName} ${NOT_HIRED_MEANING[item.status] ?? "did not hire the applicant"}: ${item.applicantName} joins the applicant pool and can no longer apply to ${vacancy.companyName}'s jobs for 1 year; they can apply to other jobs, and VERA looks for another job for them.`
      }
      confirmLabel={hiring ? "Mark as deployed" : "Mark as not hired"}
      destructive={!hiring}
      pending={record.isPending}
      error={record.error?.message}
      onConfirm={confirm}
    >
      <div className="flex flex-col gap-4">
        <Note note={note} />
        {hiring && (
          <div className="flex flex-col gap-1.5 rounded-lg bg-surface-blue p-3 text-body-sm text-text ring-1 ring-border">
            <HireConsequence vacancy={vacancy} preview={preview} fills={fills} />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="outcome-remarks">Remarks (HR only, optional)</Label>
          <Textarea id="outcome-remarks" value={remarks} maxLength={500} onChange={(e) => setRemarks(e.target.value)} />
        </div>
      </div>
    </ConfirmDialog>
  );
}

/**
 * Decision 14: HR encodes the client's final interview (Philippine time) and optional instructions; VERA sends them
 * to the applicant (never the company: the API refuses details that name it). Also used to change the time.
 */
export function FinalInterviewDialog({ item, onClose }) {
  const schedule = useScheduleFinalInterview();
  const rescheduling = item.status === A.FINAL_INTERVIEW_SCHEDULED;
  const current = item.clientInterviewAt ? manilaParts(item.clientInterviewAt) : { date: "", time: "" };
  const [date, setDate] = useState(rescheduling ? current.date : "");
  const [time, setTime] = useState(rescheduling ? current.time : "");
  const [details, setDetails] = useState(rescheduling ? (item.finalInterviewDetails ?? "") : "");
  const [error, setError] = useState("");

  function confirm() {
    const scheduledAt = manilaIso(date, time);
    if (!scheduledAt) {
      setError("Enter the date and the time.");
      return;
    }
    schedule.mutate(
      { itemId: item.itemId, scheduledAt, details: details.trim() || null },
      {
        onSuccess: () => {
          toast.success(
            rescheduling
              ? `Final interview time changed. ${item.applicantName} was notified.`
              : `Final interview scheduled. ${item.applicantName} was notified.`,
          );
          onClose();
        },
      },
    );
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={rescheduling ? `Change ${item.applicantName}'s final interview` : `Schedule ${item.applicantName}'s final interview`}
      description="Enter the time the client gave. The applicant is notified with the job title, this time, and your instructions, never the company name."
      confirmLabel={rescheduling ? "Save and notify" : "Schedule and notify"}
      pending={schedule.isPending}
      error={schedule.error?.message}
      onConfirm={confirm}
    >
      <div className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-body font-semibold text-heading">Final interview (Philippine time)</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="final-interview-date">Date</Label>
              <Input id="final-interview-date" type="date" value={date} onChange={(e) => { setDate(e.target.value); setError(""); }} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="final-interview-time">Time</Label>
              <Input id="final-interview-time" type="time" value={time} onChange={(e) => { setTime(e.target.value); setError(""); }} />
            </div>
          </div>
          <FieldError id="final-interview-error" message={error} />
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="final-interview-details">Instructions for the applicant (optional, no company name)</Label>
          <Textarea id="final-interview-details" value={details} maxLength={500} onChange={(e) => setDetails(e.target.value)} />
        </div>
      </div>
    </ConfirmDialog>
  );
}

/**
 * Decision 39-3 (moved from the Candidates tab, decision 37B): Remove only at the final interview, when the applicant
 * told the agency they will not continue. A reason is required (HR only, never shown to the applicant); the applicant
 * gets a neutral notice; no pool entry and no company block; the place counts again for Notify.
 */
export function RemoveDialog({ item, vacancy, note, onClose }) {
  const remove = useRemoveFromEndorsement();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(null);

  function submit() {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      setReasonError("Write at least 5 characters.");
      return;
    }
    remove.mutate(
      { itemId: item.itemId, reason: trimmed },
      {
        onSuccess: () => {
          toast.success(`${item.applicantName} was removed from the endorsement.`);
          onClose();
        },
      },
    );
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Remove ${item.applicantName} from the endorsement?`}
      description={`${item.applicantName} will not continue with ${vacancy.companyName} for ${vacancy.jobTitle}. The application is closed (neutral: no applicant pool entry, no company block) and the place can be given to another passed applicant. The applicant is told only that the application is closed.`}
      confirmLabel="Remove from endorsement"
      destructive
      pending={remove.isPending}
      error={remove.error?.message}
      onConfirm={submit}
    >
      <div className="flex flex-col gap-2">
        <Note note={note} />
        <Label htmlFor="remove-reason">Reason</Label>
        <Textarea
          id="remove-reason"
          value={reason}
          maxLength={500}
          aria-invalid={Boolean(reasonError)}
          aria-describedby={reasonError ? "remove-reason-error" : undefined}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonError(null);
          }}
        />
        <FieldError id="remove-reason-error" message={reasonError} />
      </div>
    </ConfirmDialog>
  );
}

/** Decision 37C: Training failed only at For training (before Deployed). */
export function TrainingFailedDialog({ item, vacancy, note, onClose }) {
  const trainingFailed = useTrainingFailed();
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Mark ${item.applicantName}'s training as failed?`}
      description={`${item.applicantName} does not continue: they join the applicant pool (Returned by Client) and can no longer apply to ${vacancy.companyName}'s jobs; they can apply to other jobs.`}
      confirmLabel="Mark training failed"
      destructive
      pending={trainingFailed.isPending}
      error={trainingFailed.error?.message}
      onConfirm={() =>
        trainingFailed.mutate(item.itemId, {
          onSuccess: () => {
            toast.success(`Marked ${item.applicantName}'s training as failed.`);
            onClose();
          },
        })
      }
    >
      <Note note={note} />
    </ConfirmDialog>
  );
}
