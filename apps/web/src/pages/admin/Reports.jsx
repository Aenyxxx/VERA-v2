import {
  NO_CITY_LABEL,
  NO_CLIENT_LABEL,
  NO_JOB_ROLE_LABEL,
  REPORT_COLUMN as C,
  REPORT_COLUMN_LABELS,
  REPORT_GROUP as G,
  REPORT_GROUP_LABELS,
  REPORT_MEASURE_COLUMNS,
  REPORT_NONE,
  REPORT_SPLIT_COLUMNS,
  REPORT_TYPE_MEASURE,
} from "@vera/shared";
import { BadgeCheck, Download, Gauge, Loader2, Send, Users } from "lucide-react";
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { DataTable } from "@/components/shared/DataTable";
import { MetricTile } from "@/components/shared/MetricTile";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompanies } from "@/features/companies/api";
import { useCities } from "@/features/geo/api";
import { useExportReport, useReport } from "@/features/reports/api";
import { monthLabel, rangeLabel, readReport, reportQueryString, reportSearchParams } from "@/features/reports/params";
import { ReportBuilder } from "@/features/reports/ReportBuilder";
import { EndorsedPoolChart } from "@/features/reports/ReportCharts";
import { saveFile } from "@/lib/apiClient";

const cardClass = "min-w-0 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6";

// The group fields of a row (the API's names) and the label of an empty group.
const LABEL_FIELD = { [G.JOB_ROLE]: "jobRole", [G.CLIENT]: "client", [G.CITY]: "city", [G.MONTH]: "month" };
const EMPTY_LABEL = { [G.JOB_ROLE]: NO_JOB_ROLE_LABEL, [G.CLIENT]: NO_CLIENT_LABEL, [G.CITY]: NO_CITY_LABEL };

const scoreText = (value) => (value === null || value === undefined ? "—" : value.toFixed(2));

/** The group keys (the group, then each ticked split column) and the shown measures, as the API builds them. */
function layout({ type, groupBy, columns }) {
  const keys = [groupBy, ...REPORT_SPLIT_COLUMNS.filter((col) => col !== groupBy && columns.includes(col))];
  const measures = REPORT_MEASURE_COLUMNS.filter((col) => col === REPORT_TYPE_MEASURE[type] || columns.includes(col));
  return { keys, measures };
}

function tableColumns({ keys, measures }, groupBy) {
  const keyColumns = keys.map((key) => ({
    id: key,
    header: key === groupBy ? REPORT_GROUP_LABELS[key] : REPORT_COLUMN_LABELS[key],
    accessorFn: (row) => row[LABEL_FIELD[key]] ?? "",
    cell: ({ row }) => {
      const value = row.original[LABEL_FIELD[key]];
      if (value === null || value === undefined) return <span className="text-muted-foreground">{EMPTY_LABEL[key] ?? "—"}</span>;
      const text = key === G.MONTH ? monthLabel(value) : value;
      return key === groupBy ? <span className="font-semibold text-heading">{text}</span> : text;
    },
  }));
  const measureColumns = measures.map((measure) => ({
    id: measure,
    accessorKey: measure,
    header: REPORT_COLUMN_LABELS[measure],
    cell: ({ row }) => <span className="tabular">{measure === C.AVG_FINAL ? scoreText(row.original[measure]) : row.original[measure]}</span>,
  }));
  return [...keyColumns, ...measureColumns];
}

/**
 * Recruitment Reports (decision 57, p12; HR and admin): real data from GET /api/admin/reports. The builder writes the
 * report into the URL; the tiles, the chart and the table read it from there. Export CSV downloads the same table
 * (no applicant data). Cut line A24: no saved reports, no PDF. Replaces the decision 34 / 40-4 sample preview.
 */
export default function Reports() {
  const [params, setParams] = useSearchParams();
  const report = useMemo(() => readReport(params), [params]);
  const queryString = reportQueryString(report);
  const result = useReport(queryString);
  const exporter = useExportReport();
  const companies = useCompanies("");
  const cities = useCities(report.provinceCode);
  const data = result.data;
  const rows = data?.rows ?? [];
  const shape = layout(report);

  // The builder shows "No city on profile" in its Province select; the URL keeps only cityCode=none.
  const builderValues = useMemo(
    () => ({ ...report, provinceCode: report.cityCode === REPORT_NONE ? REPORT_NONE : report.provinceCode }),
    [report],
  );

  function run(values) {
    setParams(reportSearchParams(values));
  }

  function exportCsv() {
    exporter.mutate(queryString, {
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
  const footerTotals = totals && {
    [shape.keys[0]]: "Total",
    ...Object.fromEntries(shape.measures.map((m) => [m, m === C.AVG_FINAL ? scoreText(totals[m]) : totals[m]])),
  };

  return (
    <>
      <PageHeader
        title="Recruitment Reports"
        actions={
          <Button
            type="button"
            variant="secondary"
            className="w-full sm:w-auto"
            disabled={exporter.isPending || result.isLoading || rows.length === 0}
            onClick={exportCsv}
          >
            {exporter.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
            Export CSV
          </Button>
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
              totals={footerTotals}
              empty={{ title: "No results for these filters" }}
            />
          </section>
        </div>
      </div>
    </>
  );
}
