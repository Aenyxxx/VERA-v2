import { dayLabel, DEPLOYED_LIST_LABELS, NO_CITY_LABEL, REPORT_COLUMN_LABELS, REPORT_NONE, REPORT_TYPE } from "@vera/shared";
import { BadgeCheck, Download, Gauge, Loader2, Printer, Send, Users } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { DataTable } from "@/components/shared/DataTable";
import { MetricTile } from "@/components/shared/MetricTile";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompanies } from "@/features/companies/api";
import { useCities } from "@/features/geo/api";
import { useDeployedList, useExportDeployed, useExportReport, useReport } from "@/features/reports/api";
import { rangeLabel, readReport, reportQueryString, reportSearchParams } from "@/features/reports/params";
import { ReportBuilder } from "@/features/reports/ReportBuilder";
import { EndorsedPoolChart } from "@/features/reports/ReportCharts";
import { EMPTY_LABEL, keyHeader, keyText, LABEL_FIELD, measureText, reportLayout, reportTotals, scoreText } from "@/features/reports/reportTable";
import { saveFile } from "@/lib/apiClient";

const cardClass = "min-w-0 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6";

function tableColumns({ keys, measures }, groupBy) {
  const keyColumns = keys.map((key) => ({
    id: key,
    header: keyHeader(key, groupBy),
    accessorFn: (row) => row[LABEL_FIELD[key]] ?? "",
    cell: ({ row }) => {
      const text = keyText(row.original, key);
      if (text === null) return <span className="text-muted-foreground">{EMPTY_LABEL[key] ?? "—"}</span>;
      return key === groupBy ? <span className="font-semibold text-heading">{text}</span> : text;
    },
  }));
  const measureColumns = measures.map((measure) => ({
    id: measure,
    accessorKey: measure,
    header: REPORT_COLUMN_LABELS[measure],
    cell: ({ row }) => <span className="tabular">{measureText(row.original, measure)}</span>,
  }));
  return [...keyColumns, ...measureColumns];
}

// Decision 64: the Deployed list (Applicant, Job title, Client, Deployed on "Dec 5, 2026").
const deployedColumns = [
  {
    id: "applicantName",
    accessorKey: "applicantName",
    header: DEPLOYED_LIST_LABELS.applicantName,
    cell: ({ row }) => <span className="font-semibold text-heading">{row.original.applicantName}</span>,
  },
  { id: "jobTitle", accessorKey: "jobTitle", header: DEPLOYED_LIST_LABELS.jobTitle },
  { id: "client", accessorKey: "client", header: DEPLOYED_LIST_LABELS.client },
  {
    id: "deployedOn",
    accessorKey: "deployedOn",
    header: DEPLOYED_LIST_LABELS.deployedOn,
    cell: ({ row }) => <span className="tabular">{dayLabel(row.original.deployedOn)}</span>,
  },
];

/**
 * Recruitment Reports (decision 57, p12; HR and admin): real data from GET /api/admin/reports. The builder writes the
 * report into the URL; the tiles, the chart and the table read it from there. Export CSV downloads the same table
 * (no applicant data). Cut line A24: no saved reports. Replaces the decision 34 / 40-4 sample preview.
 * Decision 64: the Deployed report also lists the deployed applicants (names) with **Export names (CSV)**, and
 * **Print / Save as PDF** opens the print view of any report (/admin/reports/print, same query string).
 */
export default function Reports() {
  const [params, setParams] = useSearchParams();
  const report = useMemo(() => readReport(params), [params]);
  const queryString = reportQueryString(report);
  const isDeployed = report.type === REPORT_TYPE.HIRES;
  const result = useReport(queryString);
  const deployed = useDeployedList(queryString, isDeployed);
  const exporter = useExportReport();
  const namesExporter = useExportDeployed();
  const companies = useCompanies("");
  const cities = useCities(report.provinceCode);
  const data = result.data;
  const rows = data?.rows ?? [];
  const shape = reportLayout(report);
  const deployedRows = deployed.data?.rows ?? [];

  // The builder shows "No city on profile" in its Province select; the URL keeps only cityCode=none.
  const builderValues = useMemo(
    () => ({ ...report, provinceCode: report.cityCode === REPORT_NONE ? REPORT_NONE : report.provinceCode }),
    [report],
  );

  function run(values) {
    setParams(reportSearchParams(values));
  }

  function download(mutation) {
    mutation.mutate(queryString, {
      onSuccess: (file) => saveFile(file),
      onError: (error) => toast.error(error.message),
    });
  }

  const clientName = (companies.data?.data ?? []).find((c) => c.companyId === report.companyId)?.companyName;
  const cityName = (cities.data ?? []).find((c) => c.code === report.cityCode)?.name;
  const where = report.cityCode === REPORT_NONE ? NO_CITY_LABEL.toLowerCase() : report.cityCode ? (cityName ?? "one city or municipality") : "all cities";
  const caption = `${clientName ?? "All clients"} · ${where}`;
  const tiles = data?.tiles;
  const totals = data?.totals;

  return (
    <>
      <PageHeader
        title="Recruitment Reports"
        actions={
          <>
            <Link to={`/admin/reports/print?${reportSearchParams(report).toString()}`} className={buttonVariants({ variant: "secondary", className: "w-full sm:w-auto" })}>
              <Printer aria-hidden="true" />
              Print / Save as PDF
            </Link>
            <Button
              type="button"
              variant="secondary"
              className="w-full sm:w-auto"
              disabled={exporter.isPending || result.isLoading || rows.length === 0}
              onClick={() => download(exporter)}
            >
              {exporter.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
              Export CSV
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <aside className={`${cardClass} xl:order-2 xl:self-start`}>
          <ReportBuilder report={builderValues} onRun={run} />
        </aside>

        <div className="flex min-w-0 flex-col gap-6 xl:order-1">
          <section aria-label="Totals" className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            {tiles ? (
              <>
                <MetricTile label="Endorsed applicants" value={tiles.endorsed} caption={rangeLabel(report.from, report.to)} icon={Send} tone="info" />
                <MetricTile label="Prospect pool" value={tiles.prospectPool} caption="Active in talent pool" icon={Users} tone="neutral" />
                <MetricTile
                  label="Deployed"
                  value={tiles.hired}
                  caption={tiles.hiredPercent === null ? "— of endorsed" : `${tiles.hiredPercent}% of endorsed`}
                  icon={BadgeCheck}
                  tone="success"
                />
                <MetricTile label="Avg final score" value={scoreText(tiles.avgFinal)} caption="Endorsed only" icon={Gauge} tone="info" />
              </>
            ) : (
              Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)
            )}
          </section>

          <section className={cardClass}>
            {data ? <EndorsedPoolChart rows={data.chart} caption={caption} /> : <Skeleton className="h-40" />}
          </section>

          <section className="flex min-w-0 flex-col gap-3">
            <h2 className="text-section-title font-bold text-heading">Report table</h2>
            <DataTable
              columns={tableColumns(shape, report.groupBy)}
              data={rows}
              isLoading={result.isLoading}
              isError={result.isError}
              onRetry={() => result.refetch()}
              pageSize={25}
              totals={totals && reportTotals(shape, totals)}
              empty={{ title: "No results for these filters" }}
            />
          </section>

          {isDeployed && (
            <section aria-labelledby="deployed-list" className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h2 id="deployed-list" className="text-section-title font-bold text-heading">
                  Deployed applicants{deployed.data ? ` (${deployed.data.total})` : ""}
                </h2>
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full sm:w-auto"
                  disabled={namesExporter.isPending || deployed.isLoading || deployedRows.length === 0}
                  onClick={() => download(namesExporter)}
                >
                  {namesExporter.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                  Export names (CSV)
                </Button>
              </div>
              <DataTable
                columns={deployedColumns}
                data={deployedRows}
                isLoading={deployed.isLoading}
                isError={deployed.isError}
                onRetry={() => deployed.refetch()}
                pageSize={25}
                empty={{ title: "Nobody was deployed with these filters" }}
              />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
