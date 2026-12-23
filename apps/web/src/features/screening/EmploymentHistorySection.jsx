import { REASON_FOR_LEAVING_LABELS, formatExperience, formatYearMonth } from "@vera/shared";

import { periodText } from "@/features/employment/period";

/**
 * HR's view of the applicant's Employment history on the review sheet (decision 45; HR only; item 92: the packet is
 * removed, and the score sheet PDF HR sends to the client shows the jobs of the data version at the first interview):
 * each job with its period and reason for leaving (+ detail), the total experience (merged months), the jobs listed,
 * and every gap of 2+ months between jobs with the applicant's note.
 */
export function EmploymentHistorySection({ history }) {
  if (!history || history.jobs.length === 0) {
    return <p className="text-body-sm text-muted-foreground">No employment history on file.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-0.5">
          <dt className="text-label-sm font-semibold text-muted-foreground uppercase">Total experience</dt>
          <dd className="font-heading text-body font-bold text-heading">{formatExperience(history.totalMonths)}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-label-sm font-semibold text-muted-foreground uppercase">Jobs listed</dt>
          <dd className="font-heading text-body font-bold text-heading">{history.jobCount}</dd>
        </div>
      </dl>
      <ul aria-label="Employment history" className="flex flex-col gap-2">
        {history.jobs.map((job) => (
          <li key={job.employmentId} className="rounded-lg bg-surface-subtle/60 p-3 ring-1 ring-border">
            <p className="font-semibold text-heading">
              {job.jobTitle || "Job title missing"}
              {job.employer && <span className="font-normal text-muted-foreground"> · {job.employer}</span>}
            </p>
            <p className="text-body-sm text-muted-foreground">{periodText(job)}</p>
            <p className="text-body-sm">
              <span className="text-muted-foreground">Reason for leaving: </span>
              {REASON_FOR_LEAVING_LABELS[job.reasonForLeaving] ?? <span className="text-warning">Not given</span>}
              {job.reasonDetail && <span className="text-muted-foreground"> — {job.reasonDetail}</span>}
            </p>
          </li>
        ))}
      </ul>
      {history.gaps.map((gap) => (
        <p key={`${gap.start}|${gap.end}`} className="rounded-lg bg-warning-soft/60 px-3 py-2 text-body-sm text-text">
          <span className="font-semibold text-heading">
            Gap: {formatYearMonth(gap.start)} – {formatYearMonth(gap.end)} ({gap.months} months).
          </span>{" "}
          {gap.note ? gap.note : <span className="text-muted-foreground">No note</span>}
        </p>
      ))}
    </div>
  );
}
