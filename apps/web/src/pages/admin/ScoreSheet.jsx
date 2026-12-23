import { AlertCircle, ArrowLeft, CheckCircle2, ClipboardCheck, Download, Loader2, Printer } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { EmptyState } from "@/components/shared/EmptyState";
import { PhotoDisc } from "@/components/shared/PhotoDisc";
import { SkillGrid } from "@/components/shared/SkillGrid";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useApplicantPhotoUrl } from "@/features/applicants/api";
import { useEvaluation } from "@/features/evaluations/api";
import { saveScoreSheet, useScoreSheet } from "@/features/score-sheet/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A stored score with 2 decimals (A22); "—" when there is none. */
const score = (value) => (value == null ? "—" : Number(value).toFixed(2));
const LINK_CLASS =
  "inline-flex min-h-11 items-center gap-1.5 rounded-md text-body font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40";

function Fact({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-label-sm text-muted-foreground">{label}</dt>
      <dd className="text-body text-heading">{children || "—"}</dd>
    </div>
  );
}

/** The 1–5 boxes of one item; the rated one filled. */
function RatingBoxes({ rating }) {
  return (
    <span className="flex shrink-0 gap-1" aria-label={`Rated ${rating} of 5`} role="img">
      {[1, 2, 3, 4, 5].map((value) => (
        <span
          key={value}
          aria-hidden="true"
          data-chosen={value === rating || undefined}
          className={cn(
            "grid size-6 place-items-center rounded-sm border text-label-sm tabular",
            value === rating ? "border-heading bg-heading font-bold text-white" : "border-border text-muted-foreground",
          )}
        >
          {value}
        </span>
      ))}
    </span>
  );
}

/** "data version 2, the latest at or before the first interview" (the side note, audit M8). */
function versionSource(version) {
  if (version.versionNumber == null) return "the applicant's current data (no data version on file)";
  if (version.afterCutoff) return `data version ${version.versionNumber} (recorded after the ${version.cutoffKind})`;
  return `data version ${version.versionNumber}, the latest at or before the ${version.cutoffKind === "interview" ? "first interview" : "evaluation"}`;
}

function SheetContents({ sheet }) {
  const items = [
    sheet.applicant.hasPhoto ? "Applicant details and photo" : "Applicant details (no photo on file)",
    "Work experience and reason for leaving",
    `${sheet.sections.reduce((n, s) => n + s.items.length, 0)} competency ratings`,
    "Section scores and weights",
    "Matching, interview and final score",
    "Signature lines",
  ];
  return (
    <aside aria-labelledby="sheet-contents" className="flex w-full flex-col gap-3 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 xl:sticky xl:top-6 xl:w-72 print:hidden">
      <h2 id="sheet-contents" className="font-heading text-card-title font-bold text-heading">
        Sheet contents
      </h2>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2 text-body-sm">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            {item}
          </li>
        ))}
      </ul>
      <p className="text-body-sm text-muted-foreground">
        Work experience is from {versionSource(sheet.version)}, so later edits do not change this sheet.
      </p>
    </aside>
  );
}

/**
 * Competency score sheet (decision 56, panel p11): /admin/interviews/:vacancyId/:applicationId/score-sheet. Internal to
 * HR and the admin (A16; the client's name shows). Every score is the stored one, with 2 decimals (A22). Rendered
 * without the admin layout, like the printable endorsement, so Print shows only the sheet; Download PDF gets the same
 * content built by the API. Evaluations are final, so Edit ratings only shows while there is no evaluation yet and the
 * interview can be rated now.
 * Item 92: Download PDF = the sheet, then the application's own resume (a Word resume as a second download; a resume
 * that could not be added: a warning). It replaces the removed endorsement packet; Print stays the sheet only.
 */
export default function ScoreSheet() {
  const { vacancyId, applicationId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const sheet = useScoreSheet(applicationId);
  const notEvaluated = sheet.isError && sheet.error.status === 409;
  const evaluation = useEvaluation(notEvaluated ? applicationId : undefined);
  const photo = useApplicantPhotoUrl(sheet.data?.applicantId);
  const [downloading, setDownloading] = useState(false);
  const evaluationPath = `/admin/interviews/${vacancyId}/${applicationId}`;

  const back = (
    <Link
      to={evaluationPath}
      className={LINK_CLASS}
      onClick={(event) => {
        if (location.key !== "default") {
          event.preventDefault();
          navigate(-1); // back to where HR came from (Ranking or the evaluation page)
        }
      }}
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Back
    </Link>
  );

  async function download() {
    setDownloading(true);
    try {
      await saveScoreSheet(applicationId); // its own toasts (item 92)
    } finally {
      setDownloading(false);
    }
  }

  if (sheet.isPending) {
    return (
      <main className="mx-auto flex max-w-4xl flex-col gap-4 p-6" aria-busy="true">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-96 w-full" />
      </main>
    );
  }
  if (sheet.isError) {
    const canRate = notEvaluated && evaluation.data?.canEvaluate === true;
    return (
      <main className="mx-auto flex max-w-4xl flex-col gap-4 p-4 sm:p-6">
        {back}
        <EmptyState
          icon={AlertCircle}
          title={notEvaluated ? "No evaluation yet" : sheet.error.status === 404 ? "Application not found" : "The score sheet could not be loaded"}
          description={sheet.error.message}
          action={
            canRate ? (
              <Link to={evaluationPath} className={buttonVariants()}>
                <ClipboardCheck aria-hidden="true" />
                Edit ratings
              </Link>
            ) : !notEvaluated && sheet.error.status !== 404 ? (
              <Button onClick={() => sheet.refetch()}>Try again</Button>
            ) : null
          }
        />
      </main>
    );
  }

  const data = sheet.data;
  const { applicant, interview, workExperience } = data;
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6 xl:flex-row xl:items-start xl:justify-center print:block print:p-0">
      <main className="flex w-full max-w-4xl flex-col gap-4 print:max-w-none">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between print:hidden">
          {back}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link to={evaluationPath} className={cn(buttonVariants({ variant: "secondary" }), "w-full sm:w-auto")}>
              <ClipboardCheck aria-hidden="true" />
              Open evaluation
            </Link>
            <Button variant="secondary" className="w-full sm:w-auto" disabled={downloading} onClick={download}>
              {downloading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
              Download PDF
            </Button>
            <Button className="w-full sm:w-auto" onClick={() => window.print()}>
              <Printer aria-hidden="true" />
              Print
            </Button>
          </div>
        </div>

        <article
          aria-labelledby="sheet-title"
          className="flex flex-col gap-6 rounded-xl bg-white p-4 text-text shadow-card ring-1 ring-border/80 sm:p-8 print:rounded-none print:p-0 print:shadow-none print:ring-0"
        >
          <header className="flex items-start justify-between gap-4 border-b pb-4">
            <div className="flex flex-col gap-1">
              <p className="text-label-sm font-semibold tracking-wide text-primary uppercase">{data.agencyName}</p>
              <h1 id="sheet-title" className="font-heading text-page-title font-extrabold tracking-tight text-heading">
                {data.title}
              </h1>
              <p className="text-body-sm">Sheet no. {data.sheetNumber}</p>
              <p className="text-body-sm text-muted-foreground">Printed {formatDate(data.printedAt)}</p>
            </div>
            <PhotoDisc
              name={applicant.fullName}
              photoUrl={photo.data?.url}
              className="grid size-24 shrink-0 place-items-center rounded-lg bg-nav font-heading text-section-title font-bold text-white ring-1 ring-border"
            />
          </header>

          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-2">
            <Fact label="Applicant">{applicant.fullName}</Fact>
            <Fact label="Position applied">{applicant.position}</Fact>
            <Fact label="Client">{applicant.client}</Fact>
            <Fact label="Initial interview">
              {interview ? `${formatDateTime(interview.scheduledAt)}${data.reused ? " (reused ratings)" : ""}` : null}
            </Fact>
            <Fact label="Interviewer">{interview?.interviewerName}</Fact>
            <Fact label="Mobile / Email">{`${applicant.mobile || "—"} / ${applicant.email || "—"}`}</Fact>
            <div className="sm:col-span-2 print:col-span-2">
              <Fact label="Data version">{data.version.label}</Fact>
            </div>
          </dl>

          <section aria-labelledby="sheet-work" className="flex flex-col gap-2">
            <h2 id="sheet-work" className="font-heading text-card-title font-bold text-heading">
              Work experience
            </h2>
            <div className="overflow-x-auto rounded-lg ring-1 ring-border print:overflow-visible print:ring-0">
              <table className="w-full border-collapse text-body-sm">
                <thead>
                  <tr className="border-b bg-surface-subtle text-left text-label-sm text-heading print:bg-transparent">
                    <th className="px-3 py-2 font-semibold">Company</th>
                    <th className="px-3 py-2 font-semibold">Position</th>
                    <th className="px-3 py-2 font-semibold">Period</th>
                    <th className="px-3 py-2 font-semibold">Reason for leaving</th>
                  </tr>
                </thead>
                <tbody>
                  {workExperience.jobs.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-2 text-muted-foreground">
                        No jobs listed in this version.
                      </td>
                    </tr>
                  )}
                  {workExperience.jobs.map((job, index) => (
                    <tr key={`${job.company}-${job.startMonth}-${index}`} className="border-b last:border-b-0">
                      <td className="px-3 py-2">{job.company || "—"}</td>
                      <td className="px-3 py-2">{job.position}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{job.period}</td>
                      <td className="px-3 py-2">
                        {job.reason ?? "—"}
                        {job.reasonDetail && <span className="block text-muted-foreground">{job.reasonDetail}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-body-sm">
              <span className="font-semibold">Total experience:</span> {workExperience.total}
            </p>
            {/* item 77: the matched skills in tidy columns (3 on paper) */}
            <div className="flex flex-col gap-1 text-body-sm">
              <span className="font-semibold">Matched skills:</span>
              {data.matchedSkills.length ? (
                <SkillGrid label="Matched skills" items={data.matchedSkills} className="gap-x-4 gap-y-0.5 print:grid-cols-3" />
              ) : (
                <span>none</span>
              )}
            </div>
            {data.reused && <p className="text-body-sm text-muted-foreground">{data.reused.note}</p>}
          </section>

          {data.sections.map((section) => (
            <section key={section.sectionCode} aria-labelledby={`section-${section.sectionCode}`} className="flex flex-col gap-2 break-inside-avoid">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id={`section-${section.sectionCode}`} className="font-heading text-body font-bold text-heading">
                  {section.sectionCode}. {section.sectionName} (weight {section.weight}%)
                </h2>
                <p className="font-semibold text-heading tabular">
                  Avg {section.average.toFixed(1)} · {score(section.score)}%
                </p>
              </div>
              <ol className="flex flex-col divide-y">
                {section.items.map((item, index) => (
                  <li key={item.competencyId} className="flex items-center gap-3 py-1.5 text-body-sm">
                    <span className="w-5 shrink-0 text-muted-foreground tabular">{index + 1}</span>
                    <span className="min-w-0 flex-1">{item.label}</span>
                    <RatingBoxes rating={item.rating} />
                  </li>
                ))}
              </ol>
            </section>
          ))}

          <dl className="grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-3 print:grid-cols-3">
            <Fact label="Matching score">{score(data.scores.matching)}</Fact>
            <Fact label="Interview score (WSM)">{score(data.scores.interview)}</Fact>
            <Fact label="Final score">{score(data.scores.final)}</Fact>
          </dl>

          <div className="grid grid-cols-1 gap-8 pt-8 sm:grid-cols-[2fr_1fr] print:grid-cols-[2fr_1fr]">
            {data.signatures.map((label) => (
              <div key={label} className="border-t border-heading pt-1 text-body-sm text-muted-foreground">
                {label}
              </div>
            ))}
          </div>
        </article>
      </main>
      <SheetContents sheet={data} />
    </div>
  );
}
