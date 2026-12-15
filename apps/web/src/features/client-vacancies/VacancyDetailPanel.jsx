import { CLIENT_APPROVAL_STATUS as CA, EDUCATION_LEVEL_LABELS } from "@vera/shared";
import { AlertCircle, ArrowLeft, Check, SearchX } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Chip } from "@/components/shared/Chip";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { FieldError } from "@/components/shared/FieldError";
import { SkillGrid } from "@/components/shared/SkillGrid";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useClientDecision } from "./api";
import { approveComment, requestChangesComment } from "./schemas";

const GENDER_LABELS = { any: "Any", male: "Male only", female: "Female only" };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function ageText({ minAge, maxAge }) {
  if (minAge && maxAge) return `${minAge} to ${maxAge}`;
  if (minAge) return `From ${minAge}`;
  if (maxAge) return `Up to ${maxAge}`;
  return "Any";
}

/** The detail badge: waiting for the client, or the decision and its date. */
function statusLook(v) {
  if (v.approvalStatus === CA.APPROVED) return { label: `Approved ${formatDate(v.decidedAt)}`, tone: "success" };
  if (v.approvalStatus === CA.CHANGES_REQUESTED) return { label: `Sent back ${formatDate(v.decidedAt)}`, tone: "neutral" };
  return { label: "Waiting for your approval", tone: "warning" };
}

function Block({ title, children, className }) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-2", className)}>
      <h3 className="font-heading text-body-lg font-bold text-heading">{title}</h3>
      {children}
    </section>
  );
}

function Qualification({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className="text-body font-semibold text-heading">{children}</dd>
    </div>
  );
}

/** Comment box + Request changes / Approve vacancy, each asking first (only while the vacancy waits for the client). */
function DecisionForm({ v, onDecided }) {
  const decision = useClientDecision();
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(null); // "request-changes" | "approve" while the confirm is open

  function ask(kind) {
    const result = (kind === "approve" ? approveComment : requestChangesComment).safeParse(comment);
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }
    setError("");
    decision.reset();
    setAsking(kind);
  }

  function send() {
    const text = comment.trim();
    decision.mutate(
      { vacancyId: v.vacancyId, decision: asking, comment: text || undefined },
      {
        onSuccess: () => {
          toast.success(asking === "approve" ? `You approved ${v.jobTitle}.` : `${v.jobTitle} was sent back to the agency.`);
          setAsking(null);
          onDecided();
        },
      },
    );
  }

  const approving = asking === "approve";
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="client-comment">Comments for the agency (needed only if you ask for changes)</Label>
        <Textarea
          id="client-comment"
          placeholder="Tell the agency what to change"
          value={comment}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "client-comment-error" : undefined}
          onChange={(event) => {
            setComment(event.target.value);
            setError("");
          }}
        />
        <FieldError id="client-comment-error" message={error} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => ask("request-changes")}>
          Request changes
        </Button>
        <Button onClick={() => ask("approve")}>
          <Check aria-hidden="true" />
          Approve vacancy
        </Button>
      </div>
      {asking && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setAsking(null)}
          title={approving ? `Approve ${v.jobTitle}?` : `Send ${v.jobTitle} back to the agency?`}
          description={
            approving
              ? "The agency can then publish it and invite applicants. You cannot undo the approval here."
              : "The agency changes the vacancy and sends it to you again. Your comment goes with it."
          }
          confirmLabel={approving ? "Approve vacancy" : "Request changes"}
          pending={decision.isPending}
          error={decision.error?.message}
          onConfirm={send}
        />
      )}
    </div>
  );
}

/**
 * The client's view of one vacancy (decision 59, mockup): only what the client approves (no applicants, scores,
 * settings or pool). Needs approval: the comment box and the two decisions; Approved / Sent back: read-only with the
 * decision date and the client's own comment. A vacancy taken back meanwhile (404) shows "no longer waiting".
 * @param {{ query: object, onBack?: () => void, onDecided: () => void }} props
 */
export function VacancyDetailPanel({ query, onBack, onDecided }) {
  const back = onBack && (
    <Button variant="ghost" className="self-start text-primary" onClick={onBack}>
      <ArrowLeft aria-hidden="true" />
      Back to list
    </Button>
  );

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-3 rounded-xl bg-card p-6 shadow-card ring-1 ring-border/80" aria-busy="true">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (query.isError) {
    const gone = query.error.status === 404;
    return (
      <div className="flex flex-col gap-3">
        {back}
        <EmptyState
          icon={gone ? SearchX : AlertCircle}
          title={gone ? "This vacancy is no longer waiting for you." : "The vacancy could not be loaded"}
          description={gone ? "The agency took it back or changed it. Pick another vacancy from the list." : query.error.message}
          action={!gone && <Button onClick={() => query.refetch()}>Try again</Button>}
        />
      </div>
    );
  }

  const v = query.data;
  const look = statusLook(v);
  const waiting = v.approvalStatus === CA.PENDING;

  return (
    <div className="flex flex-col gap-3">
      {back}
      <article className="overflow-hidden rounded-xl bg-card shadow-card ring-1 ring-border/80">
        <div aria-hidden="true" className="h-1 bg-linear-to-r from-primary to-cyan" />
        <div className="flex flex-col gap-5 p-4 sm:p-6">
          <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h2 className="font-heading text-section-title font-bold wrap-anywhere text-heading">{v.jobTitle}</h2>
              <p className="text-body-sm text-muted-foreground">
                {[v.employmentType, v.deploymentLocation, plural(v.slotsNeeded, "slot", "slots")].filter(Boolean).join(" · ")}
              </p>
            </div>
            <Badge className={cn("self-start", TONE_CLASSES[look.tone])}>{look.label}</Badge>
          </header>

          <div className="grid grid-cols-1 gap-5 border-t border-border pt-5 md:grid-cols-2">
            <Block title="Job description">
              <p className="text-body whitespace-pre-line text-text">{v.jobDescription || "—"}</p>
            </Block>
            <Block title="Key responsibilities">
              {v.keyResponsibilities.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-body text-text">
                  {v.keyResponsibilities.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-body text-text">—</p>
              )}
            </Block>
          </div>

          <div className="grid grid-cols-1 gap-5 border-t border-border pt-5 md:grid-cols-2">
            <Block title="Required skills">
              {v.requiredSkills.length > 0 ? (
                // item 77: tidy columns, 2 at most (this block is half the panel from md)
                <SkillGrid label="Required skills" columns="narrow" items={v.requiredSkills} renderItem={(skill) => <Chip>{skill}</Chip>} />
              ) : (
                <p className="text-body text-text">—</p>
              )}
            </Block>
            <Block title="Experience">
              <p className="text-body whitespace-pre-line text-text">{v.experienceRequirement || "Not required"}</p>
            </Block>
          </div>

          <Block title="Qualifications" className="border-t border-border pt-5">
            <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Qualification label="Age">{ageText(v)}</Qualification>
              <Qualification label="Gender">{GENDER_LABELS[v.genderRequirement] ?? "Any"}</Qualification>
              <Qualification label="Education">
                {v.minEducationLevel ? EDUCATION_LEVEL_LABELS[v.minEducationLevel] : "Any"}
              </Qualification>
              <Qualification label="Height">{v.minHeightCm ? `${v.minHeightCm} cm` : "Not required"}</Qualification>
            </dl>
          </Block>

          {waiting ? (
            <DecisionForm key={v.vacancyId} v={v} onDecided={onDecided} />
          ) : (
            <Block title="Your comment" className="border-t border-border pt-5">
              <p className="text-body whitespace-pre-line text-text">{v.latestComment || "No comment."}</p>
              <p className="text-body-sm text-muted-foreground">
                {v.approvalStatus === CA.APPROVED ? "Approved" : "Sent back"} on {formatDate(v.decidedAt)}
              </p>
            </Block>
          )}
        </div>
      </article>
    </div>
  );
}
