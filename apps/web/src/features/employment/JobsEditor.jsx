import { zodResolver } from "@hookform/resolvers/zod";
import { EMPLOYMENT_LIMITS as L, LEAVING_REASONS, REASON_FOR_LEAVING_LABELS } from "@vera/shared";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { FieldLabel } from "@/components/shared/FieldLabel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { reviewPeriodText } from "./period";
import { entryNames, fromReviewForm, jobName, reviewJobSchema, toReviewForm } from "./schemas";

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
 * Add or edit one job (decision 66): the fields, checked by reviewJobSchema; Save job hands the job back.
 * Item 88: Job title and Start month show "(Required)" (and aria-required); End month only while "I still work here"
 * is unticked. `focusField` (opened from the invalid-fields list) = the field that gets the focus, checked at once so
 * its message shows; `returnFocus={false}` leaves the focus to JobsEditor when the dialog closes.
 */
function JobDialog({ job, adding, focusField = null, returnFocus = true, onSave, onClose }) {
  const {
    control,
    register,
    setValue,
    trigger,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(reviewJobSchema), defaultValues: toReviewForm(job) });
  const current = useWatch({ control, name: "current" });
  const reasonDetail = useWatch({ control, name: "reasonDetail" });
  const required = { jobTitle: true, startMonth: true, endMonth: !current };
  const field = (name) => ({
    id: `job-${name}`,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `job-${name}-error` : undefined,
    "aria-required": required[name] || undefined,
    ...register(name),
  });

  useEffect(() => {
    if (focusField) trigger();
  }, [focusField, trigger]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
        initialFocus={focusField ? () => document.getElementById(`job-${focusField}`) : undefined}
        finalFocus={returnFocus ? undefined : false}
      >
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
          <Field id="job-jobTitle" label="Job title" required={required.jobTitle} error={errors.jobTitle?.message}>
            <Input {...field("jobTitle")} />
          </Field>
          <Field id="job-employer" label="Employer (optional)" error={errors.employer?.message}>
            <Input {...field("employer")} />
          </Field>
          <Field id="job-startMonth" label="Start month" required={required.startMonth} error={errors.startMonth?.message}>
            <Input type="month" {...field("startMonth")} />
          </Field>
          <Field id="job-endMonth" label="End month" required={required.endMonth} error={errors.endMonth?.message}>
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
 * review): one card per job (the period, the reason), Edit (a dialog), Remove (asks first), Add a job (at most 30).
 * Controlled: `jobs` are the API's job objects, `onChange(jobs)` gets the new list. An unchanged job is sent back
 * exactly as it came, so matching keeps reading the resume's own text (byte for byte).
 * Item 88: no "Current job / Previous job" title (a current job still reads "Present" and "Still employed here"); a
 * card and its buttons are named by the job ("Edit Barista · Kape Co."), or "Work history 2" when it has no name
 * (entryNames). `ref.edit(index, field)` (Setup's invalid-fields list) opens that job with the field focused; when the
 * dialog closes, the focus goes back to the list button, or to the job's Edit button when that list entry has gone.
 */
export function JobsEditor({ jobs, onChange, disabled = false, ref }) {
  const [editing, setEditing] = useState(null); // { index, focus?, fromList?, trigger? } (null index = a new job)
  const [removing, setRemoving] = useState(null); // index
  const rootRef = useRef(null);
  const refocus = useRef(null); // { index, trigger } after a dialog opened from the list closes
  const names = entryNames(jobs);

  useImperativeHandle(ref, () => ({
    edit(index, field) {
      // Safari does not focus a button on click, so the focus may still be on <body>: then there is no list button to
      // return to, and the focus goes to the job's Edit button when the dialog closes
      const active = document.activeElement;
      const trigger = active && active !== document.body ? active : null;
      setEditing({ index, focus: field ?? null, fromList: true, trigger });
    },
  }));

  useEffect(() => {
    const pending = refocus.current;
    if (!pending) return;
    refocus.current = null;
    const target = pending.trigger?.isConnected ? pending.trigger : rootRef.current?.querySelector(`[data-job-edit="${pending.index}"]`);
    target?.focus();
  });

  function close() {
    if (editing?.fromList) refocus.current = { index: editing.index, trigger: editing.trigger };
    setEditing(null);
  }

  function save(job) {
    onChange(editing.index === null ? [...jobs, job] : jobs.map((j, i) => (i === editing.index ? job : j)));
    close();
  }

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      {jobs.length === 0 ? (
        <p className="rounded-lg bg-surface-subtle px-4 py-3 text-body text-muted-foreground">
          No jobs found. Add your work history, or leave it empty if this is your first job.
        </p>
      ) : (
        <ul aria-label="Jobs" className="flex flex-col gap-3">
          {jobs.map((job, index) => {
            const name = [job.jobTitle, job.employer].filter(Boolean).join(" · ");
            const reason = REASON_FOR_LEAVING_LABELS[job.reasonForLeaving];
            return (
              <li
                key={`${index}-${name}`}
                aria-label={names[index].label}
                className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-surface-subtle/60 p-4 ring-1 ring-border"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="font-semibold text-heading">{name || names[index].label}</p>
                  <p className="text-body-sm text-muted-foreground">{reviewPeriodText(job)}</p>
                  <p className="text-body-sm">
                    <span className="text-muted-foreground">Reason for leaving: </span>
                    {reason ? <span className="text-heading">{reason}</span> : <span className="text-muted-foreground">Not given yet</span>}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => setEditing({ index })}
                    aria-label={`Edit ${names[index].action}`}
                    data-job-edit={index}
                  >
                    <Pencil aria-hidden="true" />
                    Edit
                  </Button>
                  <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setRemoving(index)} aria-label={`Remove ${names[index].action}`}>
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
          focusField={editing.focus ?? null}
          returnFocus={!editing.fromList}
          onSave={save}
          onClose={close}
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
