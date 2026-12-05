import { APPLICANT_TYPE_LABELS, APPLICATION_STATUS, PACKET_STATUSES, successProbabilityFor } from "@vera/shared";
import { BarChart3, FileText, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { DataTable } from "@/components/shared/DataTable";
import { PhotoDisc } from "@/components/shared/PhotoDisc";
import { ScoreBar } from "@/components/shared/ScoreBar";
import { ScoreChip } from "@/components/shared/ScoreChip";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

import { useRanking } from "./api";
import { NotifyDialog } from "./NotifyDialog";
import { PacketButton } from "./PacketButton";
import { ScoreBreakdownDialog } from "./ScoreBreakdownDialog";

/** A score cell: the chip with its bar underneath (design 09; the bar only repeats the shown value). */
function Score({ kind, value }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <ScoreChip kind={kind} value={value} />
      <ScoreBar value={value} />
    </div>
  );
}

/** Decision 39-3: rows Notify can endorse. For endorsement = an accepted job offer (rematch) or an older notified row. */
const NOTIFIABLE = [APPLICATION_STATUS.PASSED, APPLICATION_STATUS.FOR_ENDORSEMENT];

/**
 * Final ranking tab (FR-END-01, FR-VAC-06, FR-END-03; S15): every evaluated application of the vacancy, both groups in
 * one list, in the API's RANK-03 order. Passed applicants can be selected for Notify, at most the places left in the
 * endorsement; the top passed ones are preselected (decision support: HR may pick others). Decision 39-3: Notify also
 * endorses them (one batch with the final interview); For endorsement rows (already holding a place) can be selected
 * too, outside the place limit. Decision 33: the endorsement packet is downloaded here (Download on passed rows,
 * PACKET_STATUSES), not from Endorsement Outcomes.
 */
export function RankingTab({ vacancyId }) {
  const ranking = useRanking(vacancyId);
  const [picked, setPicked] = useState(null); // null = the default selection (top passed up to the places left)
  const [notifying, setNotifying] = useState(false);
  const [breakdown, setBreakdown] = useState(null);

  const rows = useMemo(() => ranking.data?.ranking ?? [], [ranking.data]);
  const vacancy = ranking.data?.vacancy;
  const remaining = vacancy?.canNotify ? vacancy.notifyRemaining : 0;
  const passed = rows.filter((r) => r.status === APPLICATION_STATUS.PASSED);
  const selected = picked ?? passed.slice(0, remaining).map((r) => r.applicationId);
  const holding = rows.filter((r) => r.status === APPLICATION_STATUS.FOR_ENDORSEMENT && selected.includes(r.applicationId)).length;
  const usingPlaces = selected.length - holding; // passed rows take a new place
  const full = usingPlaces >= remaining;

  function toggle(applicationId, on) {
    const next = on ? [...selected, applicationId] : selected.filter((id) => id !== applicationId);
    setPicked(next);
  }

  const columns = [
    {
      id: "select",
      header: () => <span className="sr-only">Select</span>,
      enableSorting: false,
      cell: ({ row }) => {
        const r = row.original;
        if (!NOTIFIABLE.includes(r.status)) return null;
        const checked = selected.includes(r.applicationId);
        const takesPlace = r.status === APPLICATION_STATUS.PASSED;
        return (
          <Checkbox
            aria-label={`Select ${r.applicantName}`}
            checked={checked}
            disabled={!vacancy.canNotify || (!checked && takesPlace && full)}
            onCheckedChange={(on) => toggle(r.applicationId, on)}
          />
        );
      },
    },
    { accessorKey: "rank", header: "Rank", cell: ({ row }) => <span className="font-heading font-bold text-heading tabular">{row.original.rank}</span> },
    {
      accessorKey: "applicantName",
      header: "Applicant",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          {/* decorative photo / initials disc (design 09, decision 48); a div so the name stays the cell's first span */}
          <PhotoDisc
            name={row.original.applicantName}
            photoUrl={row.original.photoUrl}
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-label-sm font-semibold text-primary-foreground"
          />
          <div className="flex min-w-36 flex-col">
            <span className="font-semibold text-heading">{row.original.applicantName}</span>
            <span className="text-body-sm text-muted-foreground">
              {APPLICANT_TYPE_LABELS[row.original.applicantType]}
              {row.original.reused ? " · reused ratings" : ""}
            </span>
          </div>
        </div>
      ),
    },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge kind="application" value={row.original.status} /> },
    { accessorKey: "matchingScore", header: "Matching", cell: ({ row }) => <Score kind="resume" value={row.original.matchingScore} /> },
    { accessorKey: "interviewScore", header: "Interview", cell: ({ row }) => <Score kind="interview" value={row.original.interviewScore} /> },
    { accessorKey: "finalScore", header: "Final", cell: ({ row }) => <Score kind="final" value={row.original.finalScore} /> },
    {
      accessorKey: "overallRating",
      header: "Overall rating",
      cell: ({ row }) => (
        <span className="text-body-sm" title={successProbabilityFor(row.original.interviewScore).description}>
          <span className="font-semibold tabular">{row.original.overallRating}</span> {successProbabilityFor(row.original.interviewScore).label}
        </span>
      ),
    },
    // Decision 37B: no "Confirm by" column (Notify needs no answer from the applicant).
    {
      id: "details",
      header: () => <span className="sr-only">Details</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <Button variant="secondary" size="sm" aria-label={`Score breakdown for ${row.original.applicantName}`} onClick={() => setBreakdown(row.original)}>
          <BarChart3 aria-hidden="true" />
          Breakdown
        </Button>
      ),
    },
    {
      // Decision 56: the internal competency score sheet of every evaluated row (every Ranking row is evaluated).
      id: "scoreSheet",
      header: () => <span className="sr-only">Score sheet</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <Link
          to={`/admin/interviews/${vacancyId}/${row.original.applicationId}/score-sheet`}
          aria-label={`Score sheet for ${row.original.applicantName}`}
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          <FileText aria-hidden="true" />
          Score sheet
        </Link>
      ),
    },
    {
      // Decision 33: the endorsement packet for every applicant who passed (final ≥ passing) and is passed or later.
      id: "packet",
      header: () => <span className="sr-only">Endorsement packet</span>,
      enableSorting: false,
      cell: ({ row }) => (row.original.passed && PACKET_STATUSES.includes(row.original.status) ? <PacketButton row={row.original} /> : null),
    },
  ];

  const chosen = rows.filter((r) => selected.includes(r.applicationId));

  return (
    <div className="flex flex-col gap-4">
      {vacancy && (
        <div className="flex flex-col gap-3 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-col gap-0.5">
            <p className="text-body font-semibold text-heading">
              {vacancy.canNotify
                ? `${usingPlaces} of ${remaining} selected${holding ? ` (+${holding} already holding a place)` : ""}`
                : "Notify is closed for this vacancy"}
            </p>
            {vacancy.canNotify && (
              <p className="text-body-sm text-muted-foreground">
                {`Places left in the endorsement: ${remaining} of ${vacancy.endorsementCount} (endorsed applicants and accepted job offers use a place). Notify endorses the selected passed applicants, and accepted job offers, with the final interview.`}
              </p>
            )}
          </div>
          <Button className="self-start sm:self-auto" disabled={!vacancy.canNotify || selected.length === 0} onClick={() => setNotifying(true)}>
            <Send aria-hidden="true" />
            Notify ({selected.length})
          </Button>
        </div>
      )}

      <DataTable
        columns={columns}
        data={rows}
        isLoading={ranking.isPending}
        isError={ranking.isError}
        onRetry={() => ranking.refetch()}
        empty={{
          title: "No ranking yet",
          description: "The final ranking appears here once applicants are interviewed and evaluated.",
        }}
      />

      {notifying && vacancy && (
        <NotifyDialog
          vacancy={vacancy}
          applicants={chosen}
          onClose={() => setNotifying(false)}
          onDone={() => {
            setNotifying(false);
            setPicked(null); // back to the default selection for the places still left
          }}
        />
      )}
      {breakdown && <ScoreBreakdownDialog row={breakdown} onClose={() => setBreakdown(null)} />}
    </div>
  );
}
