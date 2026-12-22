import { useQueryClient } from "@tanstack/react-query";
import { FileCheck2, Info, Loader2, TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FileDropzone } from "@/components/shared/FileDropzone";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { employmentKey, useEmployment } from "@/features/employment/api";
import { JobsEditor } from "@/features/employment/JobsEditor";
import { jobName, jobsNotCarried } from "@/features/employment/schemas";
import { extractedKey } from "@/features/extracted/api";
import { SkillChips } from "@/features/extracted/SkillChips";
import { useParseResume } from "@/features/profile/api";
import { checkReview, INVALID_FIELDS_MESSAGE, issueLabel } from "@/features/profile/fields";
import { CaptureCheck } from "@/features/resume/CaptureCheck";
import { ApiError } from "@/lib/apiClient";
import { RESUME_UPLOAD } from "@/lib/files";

import { useReplaceResume, useResume } from "./api";

const plural = (n) => `${n} ${n === 1 ? "job" : "jobs"}`;

// Item 87: the API's codes (resumes.service.js), never its message texts.
export const UPLOAD_AGAIN_TEXT = "Please upload your resume again.";
export const SAVED_AFTER_ALL = "Your new resume is saved. Please check your details.";
export const CHECK_CURRENT_RESUME = "Please check your current resume before uploading again.";
// The current resume was not loaded when the press was made (e.g. on bad Wi-Fi): nothing to compare with.
const UNKNOWN = Symbol("unknown resume before the press");
const hasCode = (error, code) => error instanceof ApiError && error.code === code;
const answerLost = (error) => error instanceof ApiError && (error.status === 0 || error.status === 503);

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
 * Item 87: a failed press keeps the review as it is and shows the API's message ("Connection problem…"); nothing is
 * sent again by itself. The codes UPLOAD_AGAIN and NO_DRAFT are handled in onReplaceError.
 */
export function ReplaceResumeDialog({ open, onOpenChange }) {
  const queryClient = useQueryClient();
  const parse = useParseResume();
  const replace = useReplaceResume();
  const currentResume = useResume(); // item 87: compared after a lost answer
  const [notice, setNotice] = useState(""); // item 87: shown on the upload step (the uploaded resume is gone)
  const lastPressLost = useRef(false); // item 87: the previous press ended in 503 / no answer (it may have saved)
  const resumeBefore = useRef(undefined); // item 87: the current resume's id before the first of those presses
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
    setNotice("");
    lastPressLost.current = false;
    resumeBefore.current = undefined;
  }

  function backToUpload() {
    startOver();
    setNotice(UPLOAD_AGAIN_TEXT);
  }

  /** The resume, the applications, the employment history and the skills are read again (as after a success). */
  function refreshAll() {
    for (const queryKey of [["applicant", "applications"], employmentKey, extractedKey]) queryClient.invalidateQueries({ queryKey });
  }

  /**
   * Item 87: UPLOAD_AGAIN → back to the upload step with the owner's text. NO_DRAFT right after a press that got no
   * answer (503 / no connection) → that press may have saved: the current resume is read again and compared with the
   * one before it. Changed → saved (refreshed like a success, "check your details"); the same → back to the upload
   * step. The resume before the press was never loaded → nothing to compare: refreshed, closed, "check your current
   * resume" (never "saved"). The read failing too → the message stays (never "saved" when that is not known).
   */
  async function onReplaceError(error) {
    const previousLost = lastPressLost.current;
    lastPressLost.current = answerLost(error);
    if (hasCode(error, "UPLOAD_AGAIN")) return backToUpload();
    if (!hasCode(error, "NO_DRAFT") || !previousLost) return;
    if (resumeBefore.current === UNKNOWN) {
      await currentResume.refetch();
      refreshAll();
      toast.info(CHECK_CURRENT_RESUME);
      onOpenChange(false);
      return;
    }
    const result = await currentResume.refetch();
    if (result.isError) return;
    if (result.data && result.data.resumeId !== resumeBefore.current) {
      refreshAll();
      toast.success(SAVED_AFTER_ALL);
      onOpenChange(false);
      return;
    }
    backToUpload();
  }

  function confirmReplace() {
    // an older parse answer has no skills or jobs: then nothing is sent and the API reads the file as it is
    const reviewedSkills = skills ?? parsed?.skills;
    const reviewedJobs = jobs ?? parsed?.jobs;
    const body = { ...(reviewedSkills ? { skills: reviewedSkills } : {}), ...(reviewedJobs ? { jobs: reviewedJobs } : {}) };
    if (!lastPressLost.current) resumeBefore.current = currentResume.data?.resumeId ?? UNKNOWN; // a real id, or unknown
    replace.mutate(body, {
      onSuccess: () => {
        toast.success("Resume replaced. The agency will check it again.");
        onOpenChange(false);
      },
      onError: (error) => onReplaceError(error),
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
            error={parse.error?.message ?? (notice || undefined)}
            onFile={(file) => {
              replace.reset();
              setNotice("");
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
