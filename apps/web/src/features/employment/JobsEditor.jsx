import { zodResolver } from "@hookform/resolvers/zod";
import { EMPLOYMENT_LIMITS as L, LEAVING_REASONS, REASON_FOR_LEAVING_LABELS } from "@vera/shared";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { periodText } from "./period";
import { fromReviewForm, jobName, reviewJobSchema, toReviewForm } from "./schemas";

function Field({ id, label, error, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id} className="font-semibold text-heading">
        {label}
      </Label>
      {children}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/** Add or edit one job (decision 66): the fields, checked by reviewJobSchema; Save job hands the job back. */
function JobDialog({ job, adding, onSave, onClose }) {
  const {
    control,
    register,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(reviewJobSchema), defaultValues: toReviewForm(job) });
  const current = useWatch({ control, name: "current" });
  const reasonDetail = useWatch({ control, name: "reasonDetail" });
  const field = (name) => ({
    id: `job-${name}`,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `job-${name}-error` : undefined,
    ...register(name),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{adding ? "Add a job" : "Edit job"}</DialogTitle>
          <DialogDescription>As it should be matched to jobs. The reason for leaving is optional here.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(event) => {
            event.stopPropagation(); // never submits a form around the editor (Setup's profile form)
            handleSubmit((values) => onSave(fromReviewForm(values)))(event);
          }}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        >
          <Field id="job-jobTitle" label="Job title" error={errors.jobTitle?.message}>
            <Input {...field("jobTitle")} />
          </Field>
          <Field id="job-employer" label="Employer (optional)" error={errors.employer?.message}>
            <Input {...field("employer")} />
          </Field>
          <Field id="job-startMonth" label="Start month" error={errors.startMonth?.message}>
            <Input type="month" {...field("startMonth")} />
          </Field>
          <Field id="job-endMonth" label="End month" error={errors.endMonth?.message}>
            <Input type="month" disabled={current} {...field("endMonth")} />
          </Field>
          <Label className="items-center gap-3 font-normal text-text sm:col-span-2">
            <Checkbox
              checked={current}
              onCheckedChange={(checked) => {
                setValue("current", checked === true);
                if (checked === true) {
                  setValue("endMonth", "");
                  setValue("reasonForLeaving", "");
                }
              }}
            />
            I still work here
          </Label>
          {current ? (
            <p className="text-body-sm text-muted-foreground sm:col-span-2">Reason for leaving: {REASON_FOR_LEAVING_LABELS.still_employed}</p>
          ) : (
            <>
              <Field id="job-reasonForLeaving" label="Reason for leaving (optional)" error={errors.reasonForLeaving?.message} className="sm:col-span-2">
                <select className={SELECT_CLASS} {...field("reasonForLeaving")}>
                  <option value="">Add it later</option>
                  {LEAVING_REASONS.map((key) => (
                    <option key={key} value={key}>
                      {REASON_FOR_LEAVING_LABELS[key]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="job-reasonDetail" label="Tell us more (optional)" error={errors.reasonDetail?.message} className="sm:col-span-2">
                <Textarea rows={2} maxLength={L.reasonDetail} {...field("reasonDetail")} />
                <span className="self-end text-body-sm text-muted-foreground">
                  {(reasonDetail ?? "").length}/{L.reasonDetail}
                </span>
              </Field>
            </>
          )}
          <Field id="job-duties" label="Duties (optional)" error={errors.duties?.message} className="sm:col-span-2">
            <Textarea rows={3} maxLength={L.duties} {...field("duties")} />
          </Field>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save job</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The jobs read from a resume, reviewed right after the upload (decision 66; Setup step 3 and the Replace resume
 * review): one card per job (Current job / Previous job, the period, the reason), Edit (a dialog), Remove (asks first),
 * Add a job (at most 30). Controlled: `jobs` are the API's job objects, `onChange(jobs)` gets the new list. An
 * unchanged job is sent back exactly as it came, so matching keeps reading the resume's own text (byte for byte).
 */
export function JobsEditor({ jobs, onChange, disabled = false }) {
  const [editing, setEditing] = useState(null); // { index } (null index = a new job)
  const [removing, setRemoving] = useState(null); // index

  function save(job) {
    onChange(editing.index === null ? [...jobs, job] : jobs.map((j, i) => (i === editing.index ? job : j)));
    setEditing(null);
  }

  return (
    <div className="flex flex-col gap-3">
      {jobs.length === 0 ? (
        <p className="rounded-lg bg-surface-subtle px-4 py-3 text-body text-muted-foreground">
          No jobs found. Add your work history, or leave it empty if this is your first job.
        </p>
      ) : (
        <ul aria-label="Jobs" className="flex flex-col gap-3">
          {jobs.map((job, index) => {
            const heading = job.endMonth === null ? "Current job" : "Previous job";
            const name = [job.jobTitle, job.employer].filter(Boolean).join(" · ");
            const reason = REASON_FOR_LEAVING_LABELS[job.reasonForLeaving];
            return (
              <li
                key={`${index}-${name}`}
                aria-label={`${heading}: ${name}`}
                className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-surface-subtle/60 p-4 ring-1 ring-border"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-label-sm font-semibold uppercase tracking-wide text-muted-foreground">{heading}</span>
                  <p className="font-semibold text-heading">{name}</p>
                  <p className="text-body-sm text-muted-foreground">{periodText(job)}</p>
                  <p className="text-body-sm">
                    <span className="text-muted-foreground">Reason for leaving: </span>
                    {reason ? <span className="text-heading">{reason}</span> : <span className="text-muted-foreground">Not given yet</span>}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setEditing({ index })} aria-label={`Edit ${name}`}>
                    <Pencil aria-hidden="true" />
                    Edit
                  </Button>
                  <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setRemoving(index)} aria-label={`Remove ${name}`}>
                    <Trash2 aria-hidden="true" />
                    Remove
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div>
        <Button type="button" variant="secondary" size="sm" disabled={disabled || jobs.length >= L.jobs} onClick={() => setEditing({ index: null })}>
          <Plus aria-hidden="true" />
          Add a job
        </Button>
      </div>

      {editing && (
        <JobDialog
          key={editing.index ?? "new"}
          job={editing.index === null ? null : jobs[editing.index]}
          adding={editing.index === null}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this job?"
        description={`${removing !== null ? jobName(jobs[removing]) || "This job" : "This job"} is not saved with this resume.`}
        confirmLabel="Remove job"
        onConfirm={() => {
          onChange(jobs.filter((_, i) => i !== removing));
          setRemoving(null);
        }}
      />
    </div>
  );
}
