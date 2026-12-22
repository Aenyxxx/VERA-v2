import { EMPLOYMENT_LIMITS as L, LEAVING_REASONS, REASON_FOR_LEAVING_LABELS } from "@vera/shared";
import { Pencil } from "lucide-react";
import { useWatch } from "react-hook-form";

import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { FieldLabel } from "@/components/shared/FieldLabel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { periodText } from "./period";

function Field({ id, label, required = false, error, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      {children}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/**
 * One job of the Employment history (decision 45, p4): "From your resume" for a job read from a resume, the period and
 * the reason. Decision 66: the job itself is read-only (it changes only with a new resume); Edit (previous jobs only)
 * opens the reason for leaving (one of the 7, owner) and "Tell us more". A current job is always "Still employed here".
 * Item 88: no "Current job / Previous job" title (a current job reads "Present" and "Still employed here"); `entry` =
 * the card's name and the words after "Edit" (entryNames: the job, or "work history 2"). The reason for leaving is
 * required here, so it shows "(Required)" and aria-required.
 */
export function JobCard({ index, entry, control, register, errors = {}, editing, onEdit }) {
  const job = useWatch({ control, name: `jobs.${index}` });
  const id = (field) => `jobs-${index}-${field}`;
  const field = (name, required = false) => ({
    id: id(name),
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${id(name)}-error` : undefined,
    "aria-required": required || undefined,
    ...register(`jobs.${index}.${name}`),
  });
  const name = [job.jobTitle, job.employer].filter(Boolean).join(" · ") || entry.label;
  const reason = job.current ? REASON_FOR_LEAVING_LABELS.still_employed : REASON_FOR_LEAVING_LABELS[job.reasonForLeaving];
  const open = editing && !job.current;

  return (
    <li aria-label={entry.label} className="flex flex-col gap-3 rounded-xl bg-surface-subtle/60 p-4 ring-1 ring-border">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          {job.source === "resume" && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">From your resume</Badge>
            </div>
          )}
          <p className="font-semibold text-heading">{name}</p>
          <p className="text-body-sm text-muted-foreground">{periodText({ startMonth: job.startMonth, endMonth: job.current ? null : job.endMonth })}</p>
          {!open && (
            <p className="text-body-sm">
              <span className="text-muted-foreground">Reason for leaving: </span>
              {reason ? (
                <span className="text-heading">{reason}</span>
              ) : (
                <span className="font-semibold text-warning">Missing</span>
              )}
              {!job.current && job.reasonDetail && <span className="text-muted-foreground"> — {job.reasonDetail}</span>}
            </p>
          )}
        </div>
        {!job.current && !open && (
          <Button type="button" variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${entry.action}`}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
        )}
      </div>

      {open && (
        <div className="grid grid-cols-1 gap-4">
          <Field id={id("reasonForLeaving")} label="Reason for leaving" required error={errors.reasonForLeaving?.message}>
            <select className={SELECT_CLASS} {...field("reasonForLeaving", true)}>
              <option value="">Choose a reason</option>
              {LEAVING_REASONS.map((key) => (
                <option key={key} value={key}>
                  {REASON_FOR_LEAVING_LABELS[key]}
                </option>
              ))}
            </select>
          </Field>
          <Field id={id("reasonDetail")} label="Tell us more (optional)" error={errors.reasonDetail?.message}>
            <Textarea rows={2} maxLength={L.reasonDetail} {...field("reasonDetail")} />
            <span className="self-end text-body-sm text-muted-foreground">
              {(job.reasonDetail ?? "").length}/{L.reasonDetail}
            </span>
          </Field>
        </div>
      )}
    </li>
  );
}
