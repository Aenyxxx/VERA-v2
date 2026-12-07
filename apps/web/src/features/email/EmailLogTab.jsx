import { EMAIL_DELIVERY } from "@vera/shared";
import { Download, Loader2, Search } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { Chip } from "@/components/shared/Chip";
import { DataTable } from "@/components/shared/DataTable";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useVacancies } from "@/features/vacancies/api";
import { useDebounce } from "@/hooks/useDebounce";
import { saveFile } from "@/lib/apiClient";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useEmailLog, useExportEmailLog } from "./api";

export const LOG_PAGE_SIZE = 20;

const DELIVERY = {
  [EMAIL_DELIVERY.PENDING]: { label: "Pending", tone: TONE_CLASSES.warning },
  [EMAIL_DELIVERY.SENT]: { label: "Sent", tone: TONE_CLASSES.success },
  [EMAIL_DELIVERY.FAILED]: { label: "Failed", tone: TONE_CLASSES.error },
  [EMAIL_DELIVERY.EXPIRED]: { label: "Expired", tone: TONE_CLASSES.neutral },
};

function DeliveryCell({ delivery, errorCode }) {
  const d = DELIVERY[delivery] ?? { label: delivery, tone: TONE_CLASSES.neutral };
  return (
    <div className="flex flex-col items-start gap-0.5">
      <span title={errorCode ?? undefined} className={cn("rounded-md px-2 py-0.5 text-label-sm font-semibold", d.tone)}>
        {d.label}
      </span>
      {errorCode && <span className="text-caption text-muted-foreground">{errorCode}</span>}
    </div>
  );
}

const columns = [
  { accessorKey: "createdAt", header: "Created", cell: ({ row }) => <span className="text-body-sm tabular">{formatDateTime(row.original.createdAt)}</span> },
  {
    accessorKey: "sentAt",
    header: "Sent",
    cell: ({ row }) => <span className="text-body-sm tabular">{row.original.sentAt ? formatDateTime(row.original.sentAt) : "—"}</span>,
  },
  {
    accessorKey: "applicantName",
    header: "Applicant",
    cell: ({ row }) => (
      <div className="flex flex-col">
        <span className="font-semibold text-heading">{row.original.applicantName || "—"}</span>
        <span className="text-body-sm text-muted-foreground">{row.original.email}</span>
      </div>
    ),
  },
  { accessorKey: "jobTitle", header: "Job", cell: ({ row }) => row.original.jobTitle ?? "—" },
  { accessorKey: "title", header: "Update", cell: ({ row }) => <span className="block max-w-72">{row.original.title}</span> },
  { accessorKey: "delivery", header: "Delivery", cell: ({ row }) => <DeliveryCell {...row.original} /> },
  { accessorKey: "attempts", header: "Attempts", cell: ({ row }) => <span className="tabular">{row.original.attempts}</span> },
];

/** Decision 61: one email as a card on phones, with the same data as the table row. */
function EmailCard({ email: r }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="font-semibold text-heading">{r.applicantName || "—"}</span>
          <span className="text-body-sm break-all text-muted-foreground">{r.email}</span>
        </div>
        <div className="shrink-0">
          <DeliveryCell {...r} />
        </div>
      </div>
      <p className="text-body-sm text-heading">{r.title}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm">
        <div>
          <dt className="text-muted-foreground">Job</dt>
          <dd>{r.jobTitle ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Attempts</dt>
          <dd className="tabular">{r.attempts}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Created</dt>
          <dd className="tabular">{formatDateTime(r.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Sent</dt>
          <dd className="tabular">{r.sentAt ? formatDateTime(r.sentAt) : "—"}</dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * System Settings → Email log (decision 55 remainder; A14 HR and admin). The applicant emails VERA queued: Pending,
 * Sent, Failed (error code shown) or Expired (not sent within 24 hours). Filters live in the URL (dates are Philippine
 * calendar days); the server pages the list; Export CSV downloads the filtered rows (no email address, no message).
 * `applicationId` (from the review sheet or the Schedule interview page) narrows it to one application.
 * Decision 61: on phones each email is a card.
 */
export function EmailLogTab() {
  const [params, setParams] = useSearchParams();
  const filters = {
    status: Object.values(EMAIL_DELIVERY).includes(params.get("status")) ? params.get("status") : "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
    vacancyId: params.get("vacancyId") ?? "",
    applicationId: params.get("applicationId") ?? "",
    q: params.get("q") ?? "",
  };
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "", 10) || 1);
  const [search, setSearch] = useState(filters.q);
  const q = useDebounce(filters.q.trim());
  const query = { ...filters, q };
  const log = useEmailLog(query, { page, pageSize: LOG_PAGE_SIZE });
  const vacancies = useVacancies("", "");
  const exporter = useExportEmailLog();
  const rows = log.data?.data ?? [];
  const meta = log.data?.meta;

  /** Sets (or clears) URL params; a filter change starts again at page 1; the tab stays. */
  function update(changes, { replace = false } = {}) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, String(value));
          else next.delete(key);
        }
        return next;
      },
      { replace },
    );
  }
  const filter = (key) => (event) => update({ [key]: event.target.value, page: null });

  function exportCsv() {
    exporter.mutate(query, {
      onSuccess: (file) => saveFile(file),
      onError: (error) => toast.error(error.message),
    });
  }

  const first = meta ? (meta.page - 1) * meta.pageSize + 1 : 0;
  const last = meta ? first + rows.length - 1 : 0;
  const paging = log.isPlaceholderData;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:grid-cols-2 xl:grid-cols-5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="log-status">Delivery</Label>
          <select id="log-status" className={SELECT_CLASS} value={filters.status} onChange={filter("status")}>
            <option value="">All</option>
            {Object.entries(DELIVERY).map(([value, d]) => (
              <option key={value} value={value}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="log-from">From (Philippine time)</Label>
          <Input id="log-from" type="date" value={filters.from} max={filters.to || undefined} onChange={filter("from")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="log-to">To (Philippine time)</Label>
          <Input id="log-to" type="date" value={filters.to} min={filters.from || undefined} onChange={filter("to")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="log-vacancy">Vacancy</Label>
          <select id="log-vacancy" className={SELECT_CLASS} value={filters.vacancyId} onChange={filter("vacancyId")}>
            <option value="">All vacancies</option>
            {(vacancies.data?.data ?? []).map((v) => (
              <option key={v.vacancyId} value={v.vacancyId}>
                {v.jobTitle} · {v.companyName}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="log-search">Applicant</Label>
          <div className="relative">
            <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
            <Input
              id="log-search"
              type="search"
              placeholder="Name or email"
              className="pl-11"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                update({ q: event.target.value, page: null }, { replace: true });
              }}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {filters.applicationId && (
            <Chip label="the application filter" onRemove={() => update({ applicationId: null, page: null })}>
              One application
            </Chip>
          )}
        </div>
        <Button variant="secondary" disabled={exporter.isPending} onClick={exportCsv}>
          {exporter.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
          Export CSV
        </Button>
      </div>

      <DataTable
        columns={columns}
        mobileCard={(r) => <EmailCard email={r} />}
        data={rows}
        pageSize={LOG_PAGE_SIZE}
        isLoading={log.isPending}
        isError={log.isError}
        onRetry={() => log.refetch()}
        isFiltered={Boolean(filters.status || filters.from || filters.to || filters.vacancyId || filters.applicationId || q)}
        empty={{ title: "No emails yet" }}
        footer={
          rows.length > 0 && (
            <>
              <span className="tabular">
                Showing {first}–{last} of {meta.total}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1 || paging} onClick={() => update({ page: page - 1 })}>
                  Previous
                </Button>
                <Button variant="secondary" size="sm" disabled={last >= meta.total || paging} onClick={() => update({ page: page + 1 })}>
                  Next
                </Button>
              </div>
            </>
          )
        }
      />
    </div>
  );
}
