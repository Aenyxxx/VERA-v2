import { zodResolver } from "@hookform/resolvers/zod";
import { EMPLOYMENT_LIMITS as L, employmentSummary, formatExperience, formatYearMonth, manilaYearMonth } from "@vera/shared";
import { BriefcaseBusiness, Info, Loader2, Plus, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DeclarationDialog } from "@/components/shared/DeclarationDialog";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

import { useEmployment, useSaveEmployment } from "./api";
import { JobCard } from "./JobCard";
import { emptyJob, employmentSchema, gapKey, summaryJobs, toFormJobs, toPayload } from "./schemas";

const notesOf = (gapNotes = []) => Object.fromEntries(gapNotes.map((n) => [`${n.gapStart}|${n.gapEnd}`, n.note]));

function Tile({ label, value }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg bg-surface-blue px-4 py-3 ring-1 ring-border">
      <span className="text-body-sm text-muted-foreground">{label}</span>
      <span className="font-heading text-card-title font-bold text-heading">{value}</span>
    </div>
  );
}

/** The editable history: the job cards, the summary, the gap cards, and Save (declaration first, decision 49). */
function EmploymentForm({ saved }) {
  const save = useSaveEmployment();
  const [notes, setNotes] = useState(() => notesOf(saved.gapNotes));
  const [editing, setEditing] = useState(() => new Set());
  const [removing, setRemoving] = useState(null); // { index, name }
  const {
    control,
    register,
    setValue,
    setError,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(employmentSchema), defaultValues: { jobs: toFormJobs(saved.jobs) } });
  const { fields, prepend, remove } = useFieldArray({ control, name: "jobs", keyName: "key" });
  const jobs = useWatch({ control, name: "jobs" });
  const summary = useMemo(() => employmentSummary(summaryJobs(jobs), manilaYearMonth()), [jobs]);
  const notesChanged = JSON.stringify(notes) !== JSON.stringify(notesOf(saved.gapNotes));
  const changed = isDirty || notesChanged;

  const declaration = useConfirmedSubmit((values) =>
    save.mutate(toPayload(values.jobs, summary.gaps, notes), {
      onSuccess: (data) => {
        toast.success("Employment history saved.");
        reset({ jobs: toFormJobs(data.jobs) });
        setNotes(notesOf(data.gapNotes));
        setEditing(new Set());
      },
      onError: (error) => {
        // field errors from the API (e.g. "jobs.0.reasonForLeaving") go under their fields
        for (const detail of error.details ?? []) {
          if (detail.path?.startsWith("jobs.")) setError(detail.path, { message: detail.message });
        }
      },
    }),
  );

  // a job with errors opens for editing, so its messages can be seen
  const openInvalid = (formErrors) => {
    const withErrors = (formErrors.jobs ?? []).map((e, i) => (e ? i : null)).filter((i) => i !== null);
    setEditing((current) => new Set([...current, ...withErrors.map((i) => fields[i]?.key)]));
  };

  return (
    <form noValidate onSubmit={handleSubmit(declaration.ask, openInvalid)} className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3">
        <Tile label="Total experience" value={formatExperience(summary.totalMonths)} />
        <Tile label="Jobs listed" value={summary.jobCount} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <h3 className="text-body font-semibold text-heading">Your jobs</h3>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={fields.length >= L.jobs}
          onClick={() => prepend(emptyJob())}
        >
          <Plus aria-hidden="true" />
          Add a job
        </Button>
      </div>

      {fields.length === 0 ? (
        <p className="rounded-lg bg-surface-subtle px-4 py-3 text-body text-muted-foreground">
          No jobs yet. Add your work history, or leave it empty if this is your first job.
        </p>
      ) : (
        <ul aria-label="Jobs" className="flex flex-col gap-3">
          {fields.map((item, index) => (
            <JobCard
              key={item.key}
              index={index}
              control={control}
              register={register}
              setValue={setValue}
              errors={errors.jobs?.[index]}
              editing={!item.employmentId || editing.has(item.key)} // a job not saved yet is always open
              onEdit={() => setEditing((current) => new Set([...current, item.key]))}
              onRemove={() => setRemoving({ index, name: [jobs[index]?.jobTitle, jobs[index]?.employer].filter(Boolean).join(" at ") })}
            />
          ))}
        </ul>
      )}
      {errors.jobs?.root?.message && <p className="text-body-sm text-error">{errors.jobs.root.message}</p>}

      {summary.gaps.map((gap) => {
        const key = gapKey(gap);
        const id = `gap-${key}`;
        return (
          <section key={key} aria-label="Gap in your history" className="flex flex-col gap-2 rounded-xl bg-warning-soft/60 p-4 ring-1 ring-warning/20">
            <div className="flex flex-wrap items-center gap-2">
              <TriangleAlert className="size-4 text-warning" aria-hidden="true" />
              <span className="font-semibold text-heading">Gap in your history</span>
              <span className="rounded-full bg-card px-2 py-0.5 text-label-sm font-semibold text-warning ring-1 ring-warning/30">Needs a note</span>
            </div>
            <p className="text-body-sm text-text">
              {formatYearMonth(gap.start)} – {formatYearMonth(gap.end)} · {gap.months} months
            </p>
            <Label htmlFor={id} className="font-semibold text-heading">
              What were you doing in this period? (optional)
            </Label>
            <Textarea
              id={id}
              rows={2}
              maxLength={L.gapNote}
              value={notes[key] ?? ""}
              onChange={(event) => setNotes((current) => ({ ...current, [key]: event.target.value }))}
            />
          </section>
        );
      })}

      <p className="flex gap-2 rounded-lg bg-info-soft px-4 py-3 text-body-sm text-info">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>Why we ask:</strong> reasons for leaving help HR understand your work history during screening. Only HR can see them.
        </span>
      </p>

      {save.error && !save.error.details && (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
          {save.error.message}
        </p>
      )}

      {changed && (
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            disabled={save.isPending}
            onClick={() => {
              reset({ jobs: toFormJobs(saved.jobs) });
              setNotes(notesOf(saved.gapNotes));
              setEditing(new Set());
              save.reset();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
            Save employment history
          </Button>
        </div>
      )}

      <DeclarationDialog {...declaration.confirmProps} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this job?"
        description={`${removing?.name || "This job"} is removed from your employment history when you save.`}
        confirmLabel="Remove job"
        onConfirm={() => {
          remove(removing.index);
          setRemoving(null);
        }}
      />
    </form>
  );
}

/**
 * Employment history on My Profile (decision 45, p4): one card per job (Current job / Previous job, "From your resume",
 * Edit), the reason for leaving (A11) + "Tell us more", Add a job, Remove a job (asks first), the summary (Total
 * experience = merged months, overlaps once; Jobs listed), a "Gap in your history" card for 2+ months between jobs
 * with an optional note, and "Why we ask". Save asks for the declaration (49) and saves the whole list at once.
 */
export function EmploymentHistoryCard() {
  const employment = useEmployment();

  return (
    <section aria-labelledby="employment-title" className="rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <div className="mb-4 flex items-center gap-3 border-b border-border pb-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
          <BriefcaseBusiness className="size-5" aria-hidden="true" />
        </span>
        <h2 id="employment-title" className="text-card-title font-bold">
          Employment history
        </h2>
      </div>
      {employment.isPending ? (
        <div className="flex flex-col gap-3" aria-label="Loading employment history">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : employment.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-body text-error">Your employment history could not be loaded.</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => employment.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <EmploymentForm saved={employment.data} />
      )}
    </section>
  );
}
