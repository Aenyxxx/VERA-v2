import { AlertCircle, ArrowLeft, Download, ExternalLink, FileText, PencilLine, TriangleAlert } from "lucide-react";
import { Link, useParams } from "react-router-dom";

import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { SkillScrollBox } from "@/components/shared/SkillGrid";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { openSignedUrl } from "@/features/documents/api";
import { useResumeHistory } from "@/features/screening/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const KIND_LABEL = { upload: "New file", edit: "Edited" };

function Tile({ label, value, detail }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80">
      <span className="text-label-sm font-semibold text-muted-foreground uppercase">{label}</span>
      <span className="font-heading text-card-title font-bold text-heading">{value}</span>
      {detail && <span className="text-body-sm text-muted-foreground">{detail}</span>}
    </div>
  );
}

/**
 * A changed value: lists show removed items struck through and added items in green; text shows before → now.
 * Item 86: a list (the skills) scrolls inside its own box, still one per line; `label` names the box.
 */
function Value({ value, marked = [], tone, label }) {
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-muted-foreground">None</span>;
    return (
      <SkillScrollBox label={label}>
        <ul className="flex flex-col gap-0.5">
          {value.map((item) => (
            <li key={item} className={cn(marked.includes(item) && (tone === "removed" ? "text-error line-through" : "font-semibold text-success"))}>
              {item}
            </li>
          ))}
        </ul>
      </SkillScrollBox>
    );
  }
  if (!value) return <span className="text-muted-foreground">—</span>;
  return <span className={tone === "removed" ? "text-error line-through" : "font-semibold text-success"}>{value}</span>;
}

/**
 * Resume history (decision 44; p6; HR only): the applicant's data versions for one application. Tiles (First uploaded,
 * Latest version, Changes since first upload, Matching score: "Recomputed after vN" / "Frozen since interview"), the
 * flags, the version timeline, What changed (v1 → latest), and Download v1 / Download latest / Open latest resume
 * (10-minute signed links).
 */
export default function ResumeHistory() {
  const { vacancyId, applicationId } = useParams();
  const history = useResumeHistory(applicationId);
  const back = (
    <Link
      to={`/admin/screening/${vacancyId}/${applicationId}`}
      className="mb-3 inline-flex min-h-11 items-center gap-1.5 rounded-md text-body font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Back to the review sheet
    </Link>
  );

  if (history.isPending) {
    return (
      <>
        {back}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Loading the resume history">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-24" />
          ))}
        </div>
      </>
    );
  }
  if (history.isError) {
    return (
      <>
        {back}
        <EmptyState
          icon={AlertCircle}
          title={history.error.status === 404 ? "Application not found" : "The resume history could not be loaded"}
          description={history.error.message}
          action={<Button onClick={() => history.refetch()}>Try again</Button>}
        />
      </>
    );
  }

  const { application, tiles, flags, timeline, whatChanged } = history.data;
  const fileUrl = (version) => `/admin/applications/${applicationId}/history/resume-url?version=${version}`;

  return (
    <>
      {back}
      <PageHeader
        title="Resume history"
        description={`${application.applicantName} · ${application.jobTitle}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => openSignedUrl(fileUrl("first"))}>
              <Download aria-hidden="true" />
              Download v1
            </Button>
            <Button variant="secondary" onClick={() => openSignedUrl(fileUrl("latest"))}>
              <Download aria-hidden="true" />
              Download latest
            </Button>
            <Button onClick={() => openSignedUrl(fileUrl("latest"))}>
              <ExternalLink aria-hidden="true" />
              Open latest resume
            </Button>
          </div>
        }
      />

      {(flags.warning || flags.newResumeToVerify) && (
        <div className="mb-6 flex flex-col gap-2">
          {flags.warning && (
            <p role="status" className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-body text-warning">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {flags.warning}
            </p>
          )}
          {flags.newResumeToVerify && (
            <p role="status" className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-body text-warning">
              <FileText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              New resume, needs verification: the application now uses the applicant's latest file.
            </p>
          )}
        </div>
      )}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="First uploaded" value={formatDate(tiles.firstUploaded?.at) || "—"} detail={tiles.firstUploaded?.fileName} />
        <Tile
          label="Latest version"
          value={tiles.latestVersion ? `v${tiles.latestVersion.versionNumber}` : "—"}
          detail={tiles.latestVersion && `${formatDate(tiles.latestVersion.at)} · ${KIND_LABEL[tiles.latestVersion.kind]}`}
        />
        <Tile
          label="Changes since first upload"
          value={tiles.changes.fields}
          detail={`across ${tiles.changes.versions} ${tiles.changes.versions === 1 ? "version" : "versions"}`}
        />
        <Tile label="Matching score" value={tiles.matching.score ?? "—"} detail={tiles.matching.label} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_3fr]">
        <section aria-labelledby="timeline-title" className="rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
          <h2 id="timeline-title" className="mb-4 font-heading text-card-title font-bold text-heading">
            Versions
          </h2>
          <ol aria-label="Versions" className="flex flex-col gap-4">
            {timeline.map((version) => (
              <li key={version.versionNumber} className="flex gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft font-heading text-body-sm font-bold text-primary">
                  v{version.versionNumber}
                </span>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-semibold text-heading">
                    {version.kind === "upload" ? <FileText className="size-4" aria-hidden="true" /> : <PencilLine className="size-4" aria-hidden="true" />}
                    {KIND_LABEL[version.kind]} · {formatDateTime(version.at)}
                  </p>
                  <p className="truncate text-body-sm text-muted-foreground">{version.fileName}</p>
                  <p className="text-body-sm">{version.changedFields.length ? `Changed: ${version.changedFields.join(", ")}` : "First version"}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="changed-title" className="rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
          <h2 id="changed-title" className="mb-4 font-heading text-card-title font-bold text-heading">
            What changed
          </h2>
          {whatChanged.length === 0 ? (
            <p className="text-body text-muted-foreground">No changes since the first upload.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-body-sm">
                <caption className="sr-only">What changed between v1 and the latest version</caption>
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th scope="col" className="py-2 pr-4 font-semibold">Field</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Before (v1)</th>
                    <th scope="col" className="py-2 font-semibold">Now (v{tiles.latestVersion.versionNumber})</th>
                  </tr>
                </thead>
                <tbody>
                  {whatChanged.map((row) => (
                    <tr key={row.field} className="border-b border-border/60 align-top">
                      <th scope="row" className="py-2 pr-4 font-semibold text-heading">{row.label}</th>
                      <td className="py-2 pr-4"><Value value={row.before} marked={row.removed ?? []} tone="removed" label={`${row.label} before`} /></td>
                      <td className="py-2"><Value value={row.now} marked={row.added ?? []} tone="added" label={`${row.label} now`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
