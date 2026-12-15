import {
  APPLICATION_STATUS,
  DOCUMENT_TYPE_LABELS,
  DROP_REASON_LABELS,
  EDUCATION_LEVEL_LABELS,
  REQUEST_STATUS,
  REQUEST_STATUS_LABELS,
  REQUESTABLE_DOCUMENT_TYPES,
  VERIFICATION_STATUS,
} from "@vera/shared";
import { AlertCircle, CalendarClock, CheckCircle2, Eye, FilePlus2, FileText, History, Lock, Upload, XCircle } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DetailDialog } from "@/components/shared/DetailDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { PhotoDisc } from "@/components/shared/PhotoDisc";
import { ScoreBar } from "@/components/shared/ScoreBar";
import { ScoreChip } from "@/components/shared/ScoreChip";
import { SkillGrid } from "@/components/shared/SkillGrid";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useApplicantPhotoUrl } from "@/features/applicants/api";
import { openSignedUrl } from "@/features/documents/api";
import { useReuseRatings } from "@/features/evaluations/api";
import { formatBytes, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useDropApplication, useRequestDocument, useReviewApplication, useVerify, useWithdrawRequest } from "./api";
import { EmploymentHistorySection } from "./EmploymentHistorySection";

const fullName = (a) => [a.firstName, a.middleName, a.lastName, a.suffix].filter(Boolean).join(" ");
const typeLabel = (doc) => (doc.label ? `${DOCUMENT_TYPE_LABELS[doc.documentType]} (${doc.label})` : DOCUMENT_TYPE_LABELS[doc.documentType]);

function Section({ title, children, action }) {
  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-heading text-card-title font-bold text-heading">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Fact({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-label-sm text-muted-foreground">{label}</dt>
      <dd className="text-body text-heading">{children || "—"}</dd>
    </div>
  );
}

/** One stored section score of the matching result (skills or experience) with its bar. */
function SectionScore({ label, value }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-label-sm font-semibold text-muted-foreground uppercase">{label}</dt>
      <dd className="flex flex-col gap-1.5">
        <span className="font-heading text-body font-bold text-heading tabular">{value}%</span>
        <ScoreBar value={value} className="w-full" />
      </dd>
    </div>
  );
}

/**
 * Matched or missing skill names as pills in tidy columns (item 77; long names wrap inside their cell, so they never
 * widen the sheet); "none" when empty.
 */
function SkillPills({ label, skills, tone }) {
  return (
    <div className="flex flex-col gap-1.5 text-body-sm">
      <span className="font-semibold text-heading">{label}</span>
      {skills.length === 0 ? (
        <span className="text-muted-foreground">none</span>
      ) : (
        <SkillGrid
          label={label.replace(/:$/, "")}
          items={skills}
          renderItem={(skill) => <span className={cn("block rounded-md px-2 py-0.5 font-medium", TONE_CLASSES[tone])}>{skill}</span>}
        />
      )}
    </div>
  );
}

/** "New upload to verify": re-uploaded or sent for a request, still pending (why fullyVerified went false). */
function NewUploadMarker() {
  return (
    <Badge className={cn("gap-1", TONE_CLASSES.warning)}>
      <Upload aria-hidden="true" />
      New upload to verify
    </Badge>
  );
}

/**
 * One file (resume or supporting document) with View and the verification actions. Actions only while the
 * application is in screening. Reject opens the remarks dialog; it never drops by itself (HR then requests or drops).
 */
function FileRow({ title, file, onView, actionsEnabled, onVerify, onReject, onRequestCopy, busy }) {
  const verified = file.verificationStatus === VERIFICATION_STATUS.VERIFIED;
  const rejected = file.verificationStatus === VERIFICATION_STATUS.REJECTED;
  return (
    <li className="flex flex-col gap-3 rounded-xl bg-card p-3 ring-1 ring-border/80 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {/* decorative file disc (designs 16/17) */}
          <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <FileText className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-body font-semibold text-heading">{title}</p>
            <p className="truncate text-body-sm text-muted-foreground">
              {file.fileName} · {formatBytes(file.fileSizeBytes)} · uploaded {formatDateTime(file.uploadedAt)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge kind="verification" value={file.verificationStatus} />
          {file.newUpload && <NewUploadMarker />}
          {/* Decision 16: sent with this application by the applicant (information only). */}
          {file.attachedWhenApplying && <Badge className={TONE_CLASSES.info}>Attached when applying</Badge>}
        </div>
      </div>
      {file.verificationRemarks && <p className="text-body-sm text-text">Remarks: {file.verificationRemarks}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={onView}>
          <Eye aria-hidden="true" />
          View
        </Button>
        {actionsEnabled && !verified && (
          <Button size="sm" onClick={onVerify} disabled={busy}>
            <CheckCircle2 aria-hidden="true" />
            Mark as verified
          </Button>
        )}
        {actionsEnabled && !rejected && (
          <Button variant="destructive" size="sm" onClick={onReject} disabled={busy}>
            <XCircle aria-hidden="true" />
            Reject
          </Button>
        )}
        {actionsEnabled && onRequestCopy && (
          <Button variant="secondary" size="sm" onClick={onRequestCopy} disabled={busy}>
            <FilePlus2 aria-hidden="true" />
            Request new copy
          </Button>
        )}
      </div>
    </li>
  );
}

function RejectDialog({ target, onClose, onConfirm, pending }) {
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Reject ${target.title}?`}
      description="The applicant's application stays in screening. Next, request a new copy or drop the application."
      confirmLabel="Reject"
      pending={pending}
      onConfirm={() => {
        if (!remarks.trim()) {
          setError("Say why the document is rejected.");
          return;
        }
        onConfirm(remarks.trim());
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reject-remarks">Remarks</Label>
        <Textarea
          id="reject-remarks"
          value={remarks}
          maxLength={500}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "reject-remarks-error" : undefined}
          onChange={(event) => {
            setRemarks(event.target.value);
            setError("");
          }}
        />
        <FieldError id="reject-remarks-error" message={error} />
      </div>
    </ConfirmDialog>
  );
}

function RequestDialog({ preset, documents, onClose, onConfirm, pending }) {
  const [documentType, setDocumentType] = useState(preset?.documentType ?? "");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState({});
  const target = preset?.documentId ? documents.find((d) => d.documentId === preset.documentId) : null;

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={target ? `Request a new copy of ${typeLabel(target)}` : "Request a document"}
      description="The applicant is notified with your reason and a deadline (the agency's response deadline, 3 days by default). The due date is shown here after sending."
      confirmLabel="Send request"
      pending={pending}
      onConfirm={() => {
        const next = {};
        if (!documentType) next.documentType = "Choose a document type.";
        if (reason.trim().length < 3) next.reason = "Give the applicant a reason.";
        setErrors(next);
        if (Object.keys(next).length === 0) {
          onConfirm({ documentType, reason: reason.trim(), ...(target ? { targetDocumentId: target.documentId } : {}) });
        }
      }}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="request-type">Document type</Label>
          <select
            id="request-type"
            className={SELECT_CLASS}
            value={documentType}
            disabled={Boolean(target)}
            aria-invalid={Boolean(errors.documentType)}
            onChange={(event) => setDocumentType(event.target.value)}
          >
            <option value="">Select a document type</option>
            {REQUESTABLE_DOCUMENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {DOCUMENT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
          <FieldError id="request-type-error" message={errors.documentType} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="request-reason">Reason (shown to the applicant)</Label>
          <Textarea
            id="request-reason"
            value={reason}
            maxLength={500}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={errors.reason ? "request-reason-error" : undefined}
            onChange={(event) => setReason(event.target.value)}
          />
          <FieldError id="request-reason-error" message={errors.reason} />
        </div>
        <p className="text-body-sm text-muted-foreground">The resume can't be requested during the sprint: reject it and drop the application instead.</p>
      </div>
    </ConfirmDialog>
  );
}

/** Drop (FR-SCR-05): reason + remarks. Also opened by the Application board (decision 58). */
export function DropDialog({ companyName, applicantName, onClose, onConfirm, pending, error }) {
  const [reason, setReason] = useState("failed_verification");
  const [remarks, setRemarks] = useState("");
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Drop ${applicantName}'s application?`}
      description={`This closes the application and the applicant can no longer apply to ${companyName}'s jobs. The next applicant in line moves up automatically.`}
      confirmLabel="Drop application"
      destructive
      pending={pending}
      error={error}
      onConfirm={() => onConfirm({ reason, remarks: remarks.trim() })}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="drop-reason">Reason (HR only; the applicant is told only that it closed)</Label>
          <select id="drop-reason" className={SELECT_CLASS} value={reason} onChange={(event) => setReason(event.target.value)}>
            {Object.entries(DROP_REASON_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="drop-remarks">Remarks (optional)</Label>
          <Textarea id="drop-remarks" value={remarks} maxLength={500} onChange={(event) => setRemarks(event.target.value)} />
        </div>
      </div>
    </ConfirmDialog>
  );
}

const IN_INTERVIEW = [APPLICATION_STATUS.INTERVIEW_SCHEDULED, APPLICATION_STATUS.INTERVIEW_CONFIRMED];

/** The stored result once evaluated or computed from reused ratings (S14), with a link to the evaluation page. */
function EvaluationResult({ data }) {
  const { evaluation } = data;
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <ScoreChip kind="interview" value={evaluation.interviewScore} />
        <ScoreChip kind="final" value={evaluation.finalScore} />
        <Badge className={evaluation.passed ? TONE_CLASSES.success : TONE_CLASSES.error}>
          {evaluation.passed ? "Passed" : "Did not pass"}
        </Badge>
      </div>
      <p className="text-body-sm text-muted-foreground">
        {evaluation.reused ? "Computed from reused ratings (no interview)." : "From the interview evaluation."}
      </p>
      <Link
        to={`/admin/interviews/${data.vacancy.vacancyId}/${data.application.applicationId}`}
        className="font-semibold text-primary hover:underline"
      >
        View evaluation
      </Link>
    </div>
  );
}

/**
 * After full verification (FR-SCR-06): Schedule interview (S13), or for ratings on file (BR-21) Compute final
 * score (S14). Once scheduled, the interview is managed elsewhere; once scored, the result is shown.
 */
function NextStep({ data, onComputeReused }) {
  if (data.evaluation) return <EvaluationResult data={data} />;
  if (IN_INTERVIEW.includes(data.application.status)) {
    return (
      <p className="text-body-sm text-text">
        Interview scheduled. Edit the time or mark a no-show in{" "}
        <Link to="/admin/interviews" className="font-semibold text-primary hover:underline">
          Interview Assessment
        </Link>
        .
      </p>
    );
  }
  if (data.application.status !== APPLICATION_STATUS.SHORTLISTED) return null;
  if (!data.fullyVerified) {
    return (
      <p className="text-body-sm text-muted-foreground">
        Next step opens when the resume and every document are verified and no request is pending.
      </p>
    );
  }
  if (data.nextStep === "reuse_ratings") {
    return (
      <div className="flex flex-col items-start gap-1.5">
        <Button aria-describedby="next-step-caption" onClick={onComputeReused}>
          <History aria-hidden="true" />
          Compute final score (reused ratings)
        </Button>
        <p id="next-step-caption" className="text-body-sm text-muted-foreground">
          Applicants with ratings on file are not interviewed again: their earlier ratings count with this vacancy&apos;s section weights.
        </p>
      </div>
    );
  }
  // Decision 53: the Schedule interview page (Meet link, reminders, the email preview) replaces the dialog.
  return (
    <Link
      to={`/admin/screening/${data.vacancy.vacancyId}/${data.application.applicationId}/schedule`}
      className={cn(buttonVariants(), "self-start")}
    >
      <CalendarClock aria-hidden="true" />
      Schedule interview
    </Link>
  );
}

/**
 * Applicant review sheet (FR-SCR-02..06, UI_GUIDELINES §6 HR pp.16–17): profile, matching details, resume and
 * documents with verification actions, document requests, the gated next step, and Drop.
 * Decision 62: a large centered dialog from the sm breakpoint, full screen on phones (was a 480px right drawer).
 */
export function ReviewSheet({ applicationId, onClose }) {
  const review = useReviewApplication(applicationId);
  const photo = useApplicantPhotoUrl(review.data?.applicant.applicantId); // decision 48
  const verify = useVerify();
  const requestDocument = useRequestDocument();
  const withdraw = useWithdrawRequest();
  const drop = useDropApplication();
  const [rejecting, setRejecting] = useState(null); // { kind, id, title }
  const [verifying, setVerifying] = useState(null); // { kind, id, title } (decision 49: Mark as verified asks first)
  const [withdrawing, setWithdrawing] = useState(null); // the pending request (decision 49)
  const [requesting, setRequesting] = useState(null); // {} or { documentType, documentId }
  const [dropping, setDropping] = useState(false);
  const [computing, setComputing] = useState(false);
  const reuse = useReuseRatings();

  const data = review.data;
  const inScreening = data?.application.status === APPLICATION_STATUS.SHORTLISTED;
  const busy = verify.isPending || requestDocument.isPending || withdraw.isPending;

  function runVerify(kind, id, status, remarks) {
    verify.mutate(
      { kind, id, status, remarks, applicationId },
      {
        onSuccess: () => {
          toast.success(status === VERIFICATION_STATUS.VERIFIED ? "Marked as verified" : "Rejected");
          setRejecting(null);
          setVerifying(null);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  }

  return (
    <DetailDialog
      open={Boolean(applicationId)}
      onOpenChange={(open) => !open && onClose()}
      header={
        // pb-8 = the header's 1rem plus the drawer's former 1rem gap before the body
        <SheetHeader className="flex-row items-center gap-3 px-4 pt-6 pb-8 sm:px-6">
          {data && (
            // decorative photo / initials disc (designs 16/17, decision 48); the name is the title next to it
            <PhotoDisc
              name={fullName(data.applicant)}
              photoUrl={photo.data?.url}
              className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary font-heading text-body font-bold text-primary-foreground"
            />
          )}
          <div className="flex min-w-0 flex-col gap-0.5 pr-8">
            <SheetTitle className="text-section-title font-bold text-heading">
              {data ? fullName(data.applicant) : "Applicant review"}
            </SheetTitle>
            <SheetDescription>{data ? `${data.vacancy.jobTitle} · ${data.vacancy.companyName}` : "Loading the application"}</SheetDescription>
          </div>
        </SheetHeader>
      }
    >

        {review.isPending && applicationId && (
          <div className="flex flex-col gap-3 px-4 sm:px-6" aria-busy="true">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}
        {review.isError && (
          <div className="px-4 sm:px-6">
            <EmptyState
              icon={AlertCircle}
              title={review.error.status === 404 ? "Application not found" : "The application could not be loaded"}
              description={review.error.message}
              action={review.error.status !== 404 && <Button onClick={() => review.refetch()}>Try again</Button>}
            />
          </div>
        )}

        {data && (
          <div className="flex flex-col gap-4 px-4 pb-6 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge kind="application" value={data.application.status} />
              {data.application.locked && (
                <Badge className={cn("gap-1", TONE_CLASSES.neutral)}>
                  <Lock aria-hidden="true" />
                  Locked
                </Badge>
              )}
              {data.reusableEvaluation && (
                <Badge className={cn("gap-1", TONE_CLASSES.info)}>
                  <History aria-hidden="true" />
                  Ratings on file
                </Badge>
              )}
            </div>
            {data.reusableEvaluation && (
              <p className="text-body-sm text-text">
                Ratings on file from {data.reusableEvaluation.jobTitle} ({data.reusableEvaluation.companyName}),{" "}
                {formatDateTime(data.reusableEvaluation.ratedAt)}. This applicant is not interviewed again.
              </p>
            )}
            {/* decision 44: computed flags (a recompute switched to a new resume; data changed after the interview) */}
            {data.application.newResumeToVerify && (
              <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-body-sm text-warning">
                New resume, needs verification: the application now uses the applicant's latest file. Verify it below.
              </p>
            )}
            {data.application.changedAfterInterview && (
              <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-body-sm text-warning">
                Changed after interview scheduled: the matching score stays as it was. See the resume history.
              </p>
            )}
            {!inScreening && (
              <p role="status" className="rounded-md bg-surface-subtle px-3 py-2 text-body-sm text-muted-foreground">
                This application is no longer in screening, so verification actions are closed.
              </p>
            )}

            <Section title="Applicant">
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Fact label="Email">{data.applicant.email}</Fact>
                <Fact label="Contact number">{data.applicant.contactNumber}</Fact>
                <Fact label="Age">{data.applicant.age}</Fact>
                <Fact label="Gender">{data.applicant.gender}</Fact>
                <Fact label="Education">{EDUCATION_LEVEL_LABELS[data.applicant.educationLevel]}</Fact>
                <Fact label="Height">{data.applicant.heightCm ? `${data.applicant.heightCm} cm` : null}</Fact>
                <Fact label="Address">
                  {/* decision 46: street, barangay, city, province ZIP */}
                  {[
                    [data.applicant.addressLine, data.applicant.barangay, data.applicant.city, data.applicant.province]
                      .filter(Boolean)
                      .join(", "),
                    data.applicant.zipCode,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </Fact>
              </dl>
            </Section>

            {/* decision 45: the applicant's jobs with reasons for leaving, total experience and gap notes (HR only) */}
            <Section title="Employment history">
              <EmploymentHistorySection history={data.employmentHistory} />
            </Section>

            <Section title="Matching details">
              {data.matching ? (
                // The SBERT matching result is the sheet's centrepiece: the stored score, its section scores and weights.
                <div className="relative flex flex-col gap-4 overflow-hidden rounded-xl bg-card p-4 pt-5 shadow-card ring-1 ring-border/80">
                  <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-primary to-cyan" />
                  <div className="flex flex-col gap-2">
                    <ScoreChip kind="resume" value={data.matching.matchingScore} size="lg" className="self-start" />
                    <ScoreBar value={data.matching.matchingScore} className="h-2 w-full" />
                  </div>
                  <dl className="grid grid-cols-3 gap-3">
                    <SectionScore label="Skills" value={data.matching.skillsScore} />
                    <SectionScore label="Experience" value={data.matching.experienceScore} />
                    <div className="flex min-w-0 flex-col gap-1">
                      <dt className="text-label-sm font-semibold text-muted-foreground uppercase">weights</dt>
                      <dd className="font-heading text-body font-bold text-heading tabular">
                        {data.matching.weights.skills}/{data.matching.weights.experience}
                      </dd>
                    </div>
                  </dl>
                  <SkillPills label="Matched:" skills={data.matching.matchedSkills} tone="info" />
                  <SkillPills label="Missing:" skills={data.matching.missingSkills} tone="neutral" />
                  {/* Decision 40-1: svc's matching warnings (Phase 3, answer 15) are no longer listed here; the API still
                      sends them and matching is unchanged. */}
                </div>
              ) : (
                <p className="text-body-sm text-muted-foreground">No matching result (prescreen failed).</p>
              )}
            </Section>

            <Section
              title="Resume"
              action={
                // decision 44 (p6): every version of the applicant's data, with the diff and the files
                <span className="flex flex-wrap gap-3">
                  <Link
                    to={`/admin/screening/${data.vacancy.vacancyId}/${data.application.applicationId}/history`}
                    className="text-body-sm font-semibold text-primary hover:underline"
                  >
                    Resume history
                  </Link>
                  {/* decision 55 remainder: the emails VERA sent this applicant about this application */}
                  <Link
                    to={`/admin/settings?tab=email-log&applicationId=${data.application.applicationId}`}
                    className="text-body-sm font-semibold text-primary hover:underline"
                  >
                    Email log
                  </Link>
                </span>
              }
            >
              {data.resume ? (
                <ul>
                  <FileRow
                    title="Resume"
                    file={data.resume}
                    actionsEnabled={inScreening}
                    busy={busy}
                    onView={() => openSignedUrl(`/admin/applications/${applicationId}/resume/url`)}
                    onVerify={() => setVerifying({ kind: "resume", id: data.resume.resumeId, title: "the resume" })}
                    onReject={() => setRejecting({ kind: "resume", id: data.resume.resumeId, title: "the resume" })}
                  />
                </ul>
              ) : (
                <p className="text-body-sm text-muted-foreground">No current resume.</p>
              )}
            </Section>

            <Section
              title={`Supporting documents · ${data.documents.length}`}
              action={
                inScreening && (
                  <Button variant="secondary" size="sm" onClick={() => setRequesting({})} disabled={busy}>
                    <FilePlus2 aria-hidden="true" />
                    Request a document
                  </Button>
                )
              }
            >
              {data.documents.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">No supporting documents. Request any that the client needs.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.documents.map((doc) => (
                    <FileRow
                      key={doc.documentId}
                      title={typeLabel(doc)}
                      file={doc}
                      actionsEnabled={inScreening}
                      busy={busy}
                      onView={() => openSignedUrl(`/admin/applications/${applicationId}/documents/${doc.documentId}/url`)}
                      onVerify={() => setVerifying({ kind: "document", id: doc.documentId, title: typeLabel(doc) })}
                      onReject={() => setRejecting({ kind: "document", id: doc.documentId, title: typeLabel(doc) })}
                      onRequestCopy={() => setRequesting({ documentType: doc.documentType, documentId: doc.documentId })}
                    />
                  ))}
                </ul>
              )}
            </Section>

            <Section title={`Requests · ${data.requests.filter((r) => r.status === REQUEST_STATUS.PENDING).length} pending`}>
              {data.requests.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">No document requests.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.requests.map((r) => (
                    <li key={r.requestId} className="flex flex-col gap-1 rounded-xl bg-card p-3 ring-1 ring-border/80 sm:p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-body font-semibold text-heading">{DOCUMENT_TYPE_LABELS[r.documentType]}</p>
                        <Badge className={TONE_CLASSES[REQUEST_STATUS_LABELS[r.status].tone]}>{REQUEST_STATUS_LABELS[r.status].label}</Badge>
                      </div>
                      <p className="text-body-sm text-text">{r.reason}</p>
                      <p className="text-body-sm text-muted-foreground">Due {formatDateTime(r.dueAt)} (Philippine time)</p>
                      {r.status === REQUEST_STATUS.PENDING && inScreening && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="self-start"
                          disabled={busy}
                          onClick={() => {
                            withdraw.reset();
                            setWithdrawing(r);
                          }}
                        >
                          Withdraw request
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Next step">
              <NextStep
                data={data}
                onComputeReused={() => {
                  reuse.reset();
                  setComputing(true);
                }}
              />
              {inScreening && (
                <Button variant="destructive" className="self-start" onClick={() => setDropping(true)}>
                  Drop application
                </Button>
              )}
            </Section>
          </div>
        )}

        {rejecting && (
          <RejectDialog
            target={rejecting}
            pending={verify.isPending}
            onClose={() => setRejecting(null)}
            onConfirm={(remarks) => runVerify(rejecting.kind, rejecting.id, VERIFICATION_STATUS.REJECTED, remarks)}
          />
        )}
        {verifying && data && (
          <ConfirmDialog
            open
            onOpenChange={(open) => !open && setVerifying(null)}
            title={`Mark ${verifying.title} as verified?`}
            description={`${fullName(data.applicant)}'s ${verifying.title === "the resume" ? "resume" : verifying.title} is marked as verified. The first verification also locks this applicant's place in the shortlist.`}
            confirmLabel="Mark as verified"
            pending={verify.isPending}
            onConfirm={() => runVerify(verifying.kind, verifying.id, VERIFICATION_STATUS.VERIFIED)}
          />
        )}
        {withdrawing && (
          <ConfirmDialog
            open
            onOpenChange={(open) => !open && setWithdrawing(null)}
            title={`Withdraw the ${DOCUMENT_TYPE_LABELS[withdrawing.documentType]} request?`}
            description="The applicant no longer needs to upload it for this request."
            confirmLabel="Withdraw request"
            pending={withdraw.isPending}
            error={withdraw.error?.message}
            onConfirm={() =>
              withdraw.mutate(withdrawing.requestId, {
                onSuccess: () => {
                  toast.success("Request withdrawn");
                  setWithdrawing(null);
                },
              })
            }
          />
        )}
        {requesting && data && (
          <RequestDialog
            preset={requesting}
            documents={data.documents}
            pending={requestDocument.isPending}
            onClose={() => setRequesting(null)}
            onConfirm={(body) =>
              requestDocument.mutate(
                { applicationId, ...body },
                {
                  onSuccess: () => {
                    toast.success("Request sent");
                    setRequesting(null);
                  },
                  onError: (error) => toast.error(error.message),
                },
              )
            }
          />
        )}
        {computing && data?.reusableEvaluation && (
          <ConfirmDialog
            open
            onOpenChange={(open) => !open && setComputing(false)}
            title={`Compute the final score for ${fullName(data.applicant)}?`}
            description={`Uses the 15 ratings from ${data.reusableEvaluation.jobTitle} (${data.reusableEvaluation.companyName}), ${formatDateTime(data.reusableEvaluation.ratedAt)}, with ${data.vacancy.jobTitle}'s section weights, and this application's matching score. There is no interview. The result is final: below the passing score, the application closes and the applicant can no longer apply to ${data.vacancy.companyName}'s jobs.`}
            confirmLabel="Compute final score"
            pending={reuse.isPending}
            error={reuse.error?.message}
            onConfirm={() =>
              reuse.mutate(applicationId, {
                onSuccess: (result) => {
                  toast.success(`Final score ${Number(result.finalScore).toFixed(2)}%: ${result.passed ? "passed" : "did not pass"}`);
                  setComputing(false);
                },
              })
            }
          />
        )}
        {dropping && data && (
          <DropDialog
            companyName={data.vacancy.companyName}
            applicantName={fullName(data.applicant)}
            pending={drop.isPending}
            error={drop.error?.message}
            onClose={() => setDropping(false)}
            onConfirm={(body) =>
              drop.mutate(
                { applicationId, ...body },
                {
                  onSuccess: () => {
                    toast.success("Application dropped");
                    setDropping(false);
                    onClose();
                  },
                },
              )
            }
          />
        )}
    </DetailDialog>
  );
}
