import { FileCheck2, Info, Loader2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FileDropzone } from "@/components/shared/FileDropzone";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEmployment } from "@/features/employment/api";
import { JobsEditor } from "@/features/employment/JobsEditor";
import { jobName, jobsNotCarried } from "@/features/employment/schemas";
import { SkillChips } from "@/features/extracted/SkillChips";
import { useParseResume } from "@/features/profile/api";
import { checkReview, INVALID_FIELDS_MESSAGE, issueLabel } from "@/features/profile/fields";
import { CaptureCheck } from "@/features/resume/CaptureCheck";
import { RESUME_UPLOAD } from "@/lib/files";

import { useReplaceResume } from "./api";

const plural = (n) => `${n} ${n === 1 ? "job" : "jobs"}`;

/**
 * Decision 66 (owner): when the reviewed list has fewer jobs than the saved Employment history, say so before
 * Use this resume, with the saved jobs that are not carried over (they are removed by the replace).
 */
function FewerJobsWarning({ reviewed }) {
  const employment = useEmployment();
  const saved = employment.data?.jobs ?? [];
  if (reviewed.length >= saved.length) return null;
  const removed = jobsNotCarried(saved, reviewed);
  return (
    <div aria-live="polite" className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-body text-warning">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="flex flex-col gap-1">
        <p>
          Your new resume shows {plural(reviewed.length)}; your Employment history has {saved.length}. Jobs not in this list will be
          removed.
        </p>
        {removed.length > 0 && (
          <ul aria-label="Jobs that will be removed" className="list-disc pl-5">
            {removed.map((job) => (
              <li key={job.employmentId ?? jobName(job)}>{jobName(job) || "A job without a title"}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Replace resume (decision 16; PRD FR-PROF-06/07): choose a file → it is read (svc /extract, saved as a draft) →
 * the file name and any reading notes, with the Capture check (decision 43, p2: what VERA read, the checklist, Replace
 * file) → Use this resume. Decision 43: PDF, Word (DOCX), JPG or PNG. The profile is not changed. The API refuses
 * while a job offer or invitation is pending (409) or without a draft (422); the message is shown here.
 * Decision 66: after the Capture check, a review step: the new file's skills (chips) and jobs (JobsEditor, with the
 * reasons for leaving carried over) are corrected here, because this is the only place they change after Setup. The
 * reviewed jobs replace the Employment history; "Use this resume" sends { skills, jobs } once.
 * Item 90: a job VERA read with a blank (or future) month or title is listed by name first, as Setup's Confirm does
 * ("Some fields are invalid: Work history 1: Start month"), and nothing is sent until it is fixed.
 * Decision 49: Use this resume asks first. The parent remounts the dialog (key) each time it opens.
 */
export function ReplaceResumeDialog({ open, onOpenChange }) {
  const parse = useParseResume();
  const replace = useReplaceResume();
  const busy = parse.isPending || replace.isPending;
  const parsed = parse.data;
  const [checked, setChecked] = useState(false); // the Capture check was passed
  const [skills, setSkills] = useState(null); // the chips as corrected (null = as read)
  const [jobs, setJobs] = useState(null); // the jobs as reviewed (null = as read)
  const [showIssues, setShowIssues] = useState(false); // item 90: Use this resume was pressed with fields to fix
  const reviewing = Boolean(parsed) && (checked || !parsed.capture); // an older API answer has no capture
  const confirm = useConfirmedSubmit(confirmReplace);
  // item 90: the browser's check of the reviewed jobs and skills (the API's rules, fields.js), names only
  const issues = reviewing ? checkReview({ jobs: jobs ?? parsed.jobs, skills: skills ?? parsed.skills }) : [];

  function startOver() {
    replace.reset();
    parse.reset();
    setChecked(false);
    setSkills(null);
    setJobs(null);
    setShowIssues(false);
  }

  function confirmReplace() {
    // an older parse answer has no skills or jobs: then nothing is sent and the API reads the file as it is
    const reviewedSkills = skills ?? parsed?.skills;
    const reviewedJobs = jobs ?? parsed?.jobs;
    const body = { ...(reviewedSkills ? { skills: reviewedSkills } : {}), ...(reviewedJobs ? { jobs: reviewedJobs } : {}) };
    replace.mutate(body, {
      onSuccess: () => {
        toast.success("Resume replaced. The agency will check it again.");
        onOpenChange(false);
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent showCloseButton={!busy} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Replace resume</DialogTitle>
          <DialogDescription>
            Applications you already sent keep their resume. New applications use this one, and the agency checks it
            again. Your profile does not change; edit it in My Profile if needed.
          </DialogDescription>
        </DialogHeader>

        {!parsed && (
          <FileDropzone
            {...RESUME_UPLOAD}
            title="Upload your new resume"
            description="Your resume in English. A scan or a phone photo works too."
            busy={parse.isPending}
            busyText="Reading your resume…"
            error={parse.error?.message}
            onFile={(file) => {
              replace.reset();
              parse.mutate(file);
            }}
          />
        )}

        {parsed && (
          <div role="status" className="flex flex-col gap-2 rounded-xl bg-surface-blue p-4 ring-1 ring-border">
            <p className="flex items-center gap-2 text-body font-semibold text-heading">
              <FileCheck2 className="size-4 shrink-0 text-success" aria-hidden="true" />
              {parsed.fileName} is ready
            </p>
            {parsed.warnings.length > 0 && (
              <ul aria-label="Reading notes" className="flex flex-col gap-1 text-body-sm text-muted-foreground">
                {parsed.warnings.map((warning) => (
                  <li key={warning} className="flex gap-2">
                    <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {warning}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {parsed && !reviewing && (
          <CaptureCheck
            capture={parsed.capture}
            disabled={busy}
            onReplace={startOver}
            onContinue={() => setChecked(true)}
            continueLabel="Check skills and jobs"
          />
        )}

        {reviewing && (parsed.skills || parsed.jobs) && (
          // decision 66: the only place the skills and jobs change after Setup
          <div className="flex flex-col gap-5">
            {parsed.skills && (
              <section aria-labelledby="replace-skills-title" className="flex flex-col gap-3">
                <h3 id="replace-skills-title" className="font-heading text-card-title font-bold text-heading">
                  Skills
                </h3>
                <p className="text-body-sm text-muted-foreground">Remove what is wrong and add what is missing.</p>
                <SkillChips
                  skills={skills ?? parsed.skills}
                  onChange={setSkills}
                  lowConfidenceWords={(parsed.capture?.ocr?.lowConfidenceWords ?? []).map((w) => w.text)}
                  disabled={busy}
                  columns="narrow"
                />
              </section>
            )}
            {parsed.jobs && (
              <section aria-labelledby="replace-jobs-title" className="flex flex-col gap-3">
                <h3 id="replace-jobs-title" className="font-heading text-card-title font-bold text-heading">
                  Work history
                </h3>
                <p role="note" className="flex gap-2 rounded-md bg-info-soft px-3 py-2 text-body-sm text-info">
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  This list replaces your Employment history.
                </p>
                <JobsEditor jobs={jobs ?? parsed.jobs} onChange={setJobs} disabled={busy} />
                <FewerJobsWarning reviewed={jobs ?? parsed.jobs} />
              </section>
            )}
          </div>
        )}

        {showIssues && issues.length > 0 && (
          <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
            {INVALID_FIELDS_MESSAGE}: {issues.map(issueLabel).join(", ")}
          </p>
        )}

        {replace.error && (
          <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
            {replace.error.message}
          </p>
        )}

        <DialogFooter>
          {parsed && reviewing && parsed.capture && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setChecked(false)}>
              Back to the check
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!reviewing || busy}
            onClick={() => (issues.length > 0 ? setShowIssues(true) : confirm.ask(parsed))}
          >
            {replace.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
            Use this resume
          </Button>
        </DialogFooter>

        <ConfirmDialog
          {...confirm.confirmProps}
          title="Replace your resume?"
          description={`${confirm.values?.fileName ?? "This file"} becomes your current resume. Applications you already sent keep their resume; new applications use this one, and the agency checks it again.`}
          confirmLabel="Replace resume"
        />
      </DialogContent>
    </Dialog>
  );
}
