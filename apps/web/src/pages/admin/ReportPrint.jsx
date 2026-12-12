import {
  dayLabel,
  DEPLOYED_LIST_LABELS,
  NO_CITY_LABEL,
  NO_JOB_ROLE_LABEL,
  REPORT_COLUMN_LABELS,
  REPORT_GROUP_LABELS,
  REPORT_NONE,
  REPORT_TYPE,
  REPORT_TYPE_LABELS,
} from "@vera/shared";
import { AlertCircle, ArrowLeft, Printer } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompanies } from "@/features/companies/api";
import { useCities } from "@/features/geo/api";
import { useDeployedList, useReport } from "@/features/reports/api";
import { rangeLabel, readReport, reportQueryString, reportSearchParams } from "@/features/reports/params";
import { EMPTY_LABEL, keyHeader, keyText, measureText, reportLayout, scoreText } from "@/features/reports/reportTable";
import { useJobRoles } from "@/features/templates/api";
import { formatDateTime } from "@/lib/format";

const tableClass =
  "w-full border-collapse text-body-sm [&_td]:py-2 [&_td]:pr-3 [&_th]:py-2 [&_th]:pr-3 [&_td:first-child]:pl-3 [&_th:first-child]:pl-3 print:[&_td:first-child]:pl-0 print:[&_th:first-child]:pl-0";
const frameClass = "overflow-x-auto rounded-lg ring-1 ring-border print:overflow-visible print:rounded-none print:ring-0";
const headRowClass = "border-b bg-surface-subtle text-left text-label-sm text-heading print:bg-transparent";

function Fact({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-label-sm text-muted-foreground">{label}</dt>
      <dd className="text-body text-heading">{children}</dd>
    </div>
  );
}

function Tile({ label, value, caption }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border p-3 break-inside-avoid print:rounded-none">
      <span className="text-label-sm text-muted-foreground">{label}</span>
      <span className="font-heading text-card-title font-extrabold text-heading tabular">{value}</span>
      <span className="text-label-sm text-muted-foreground">{caption}</span>
    </div>
  );
}

/**
 * Printable report (decision 64): any report type, saved with the browser's Print → Save as PDF (no PDF file is made).
 * Reads the same query string as /admin/reports, so it shows that exact report: the filters, the tiles, the table with
 * its Total row and, for the Deployed report, every deployed applicant (names; HR and admin only). Rendered without the
 * admin layout; the buttons are hidden when printing.
 */
export default function ReportPrint() {
  const [params] = useSearchParams();
  const report = useMemo(() => readReport(params), [params]);
  const queryString = reportQueryString(report);
  const isDeployed = report.type === REPORT_TYPE.HIRES;
  const result = useReport(queryString);
  const deployed = useDeployedList(queryString, isDeployed);
  const companies = useCompanies("");
  const jobRoles = useJobRoles("all");
  const cities = useCities(report.provinceCode);
  const back = (
    <Link
      to={`/admin/reports?${reportSearchParams(report).toString()}`}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-body font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Back to Recruitment Reports
    </Link>
  );

  if (result.isPending || (isDeployed && deployed.isPending)) {
    return (
      <main className="mx-auto flex max-w-5xl flex-col gap-4 p-6" aria-busy="true">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-96 w-full" />
      </main>
    );
  }
  const error = result.error ?? (isDeployed ? deployed.error : null);
  if (error) {
    return (
      <main className="mx-auto flex max-w-5xl flex-col gap-4 p-6">
        {back}
        <EmptyState icon={AlertCircle} title="The report could not be loaded" description={error.message} />
      </main>
    );
  }

  const { tiles, rows, totals } = result.data;
  const { keys, measures } = reportLayout(report);
  const clientName = report.companyId
    ? ((companies.data?.data ?? []).find((c) => c.companyId === report.companyId)?.companyName ?? "One client")
    : "All clients";
  const jobRoleName =
    report.jobRoleId === REPORT_NONE
      ? NO_JOB_ROLE_LABEL
      : report.jobRoleId
        ? ((jobRoles.data ?? []).find((r) => r.jobRoleId === report.jobRoleId)?.name ?? "One job role")
        : "All job roles";
  const cityName =
    report.cityCode === REPORT_NONE
      ? NO_CITY_LABEL
      : report.cityCode
        ? ((cities.data ?? []).find((c) => c.code === report.cityCode)?.name ?? "One city or municipality")
        : "All cities";
  const list = deployed.data?.rows ?? [];

  // On screen a white sheet on the workspace background; in print plain paper (no shadow, ring, or fills).
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 bg-white p-4 text-text sm:my-6 sm:rounded-xl sm:p-8 sm:shadow-card sm:ring-1 sm:ring-border/80 print:m-0 print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back}
        <Button onClick={() => window.print()}>
          <Printer aria-hidden="true" />
          Print / Save as PDF
        </Button>
      </div>

      <header className="flex flex-col gap-1 border-b pb-4">
        <p className="text-label-sm font-semibold tracking-wide text-primary uppercase">Confiable Manpower Solutions Inc.</p>
        <span aria-hidden="true" className="my-1 block h-1 w-12 rounded-full bg-brand-yellow" />
        <h1 className="font-heading text-page-title font-extrabold tracking-tight text-heading">
          Recruitment report: {REPORT_TYPE_LABELS[report.type]}
        </h1>
        <p className="text-body-sm text-muted-foreground">Generated {formatDateTime(new Date().toISOString())} (Philippine time)</p>
      </header>

      <section aria-labelledby="print-filters">
        <h2 id="print-filters" className="mb-2 font-heading text-card-title font-bold text-heading">Filters</h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3">
          <Fact label="Period">
            {rangeLabel(report.from, report.to)}
            {report.type === REPORT_TYPE.PROSPECT_POOL && " (the prospect pool is counted now)"}
          </Fact>
          <Fact label="Client">{clientName}</Fact>
          <Fact label="Job role">{jobRoleName}</Fact>
          <Fact label="City / Municipality">{cityName}</Fact>
          <Fact label="Group by">{REPORT_GROUP_LABELS[report.groupBy]}</Fact>
        </dl>
      </section>

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4">
        <Tile label="Endorsed applicants" value={tiles.endorsed} caption={rangeLabel(report.from, report.to)} />
        <Tile label="Prospect pool" value={tiles.prospectPool} caption="Active in talent pool" />
        <Tile label="Deployed" value={tiles.hired} caption={tiles.hiredPercent === null ? "— of endorsed" : `${tiles.hiredPercent}% of endorsed`} />
        <Tile label="Avg final score" value={scoreText(tiles.avgFinal)} caption="Endorsed only" />
      </section>

      <section aria-labelledby="print-table">
        <h2 id="print-table" className="mb-2 font-heading text-card-title font-bold text-heading">Report table</h2>
        {rows.length === 0 ? (
          <p className="text-body text-muted-foreground">No results for these filters</p>
        ) : (
          <div className={frameClass}>
            <table className={tableClass}>
              <thead>
                <tr className={headRowClass}>
                  {keys.map((key) => <th key={key} className="font-semibold">{keyHeader(key, report.groupBy)}</th>)}
                  {measures.map((m) => <th key={m} className="text-right font-semibold">{REPORT_COLUMN_LABELS[m]}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={index} className="border-b break-inside-avoid">
                    {keys.map((key) => (
                      <td key={key} className={key === report.groupBy ? "font-semibold text-heading" : undefined}>
                        {keyText(row, key) ?? EMPTY_LABEL[key] ?? "—"}
                      </td>
                    ))}
                    {measures.map((m) => <td key={m} className="text-right tabular">{measureText(row, m)}</td>)}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-semibold text-heading break-inside-avoid">
                  {keys.map((key, i) => <td key={key}>{i === 0 ? "Total" : ""}</td>)}
                  {measures.map((m) => <td key={m} className="text-right tabular">{measureText(totals, m)}</td>)}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {isDeployed && (
        <section aria-labelledby="print-deployed">
          <h2 id="print-deployed" className="mb-2 font-heading text-card-title font-bold text-heading">
            Deployed applicants ({deployed.data.total})
          </h2>
          {list.length === 0 ? (
            <p className="text-body text-muted-foreground">Nobody was deployed with these filters</p>
          ) : (
            <div className={frameClass}>
              <table className={tableClass}>
                <thead>
                  <tr className={headRowClass}>
                    {Object.values(DEPLOYED_LIST_LABELS).map((label) => <th key={label} className="font-semibold">{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {list.map((row, index) => (
                    <tr key={index} className="border-b break-inside-avoid">
                      <td className="font-semibold text-heading">{row.applicantName}</td>
                      <td>{row.jobTitle}</td>
                      <td>{row.client}</td>
                      <td className="tabular">{dayLabel(row.deployedOn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
