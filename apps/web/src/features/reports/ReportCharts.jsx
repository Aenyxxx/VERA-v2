import { NO_JOB_ROLE_LABEL } from "@vera/shared";

// Decision 57 chart, drawn with plain HTML/CSS (apps/web has no chart library; none is added).
// Two series (identity) → categorical, fixed order: Endorsed = the brand blue, Prospect pool = orange. Checked with the
// dataviz palette validator (light, categorical): lightness, chroma, CVD (worst adjacent ΔE 27.4, protan), normal-vision
// (ΔE 37.1) and contrast (both ≥ 3:1) all pass. Every bar also prints its value, and the legend names both series, so
// colour never carries the meaning alone; the table below gives the same numbers.
const SERIES = [
  { key: "endorsed", label: "Endorsed", color: "#1464D2" },
  { key: "prospectPool", label: "Prospect pool", color: "#eb6834" },
];

/**
 * Hover / keyboard-focus readout for one mark: the value first, then what it is (UI text, never the mark color).
 * `w-max max-w-full`: it wraps inside its anchor, so even while hidden it never widens the card or the page.
 */
function MarkTooltip({ value, label }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none invisible absolute bottom-full left-0 z-10 mb-1 w-max max-w-full rounded-md border bg-card px-2 py-1 text-body-sm text-text shadow-raised group-hover:visible group-focus-within:visible"
    >
      <span className="font-semibold text-heading tabular">{value}</span> <span className="text-muted-foreground">{label}</span>
    </span>
  );
}

/**
 * "Endorsed and prospect pool by job role": per job role, two horizontal bars from a shared baseline (one scale for
 * both series), each labelled with its value. `rows` = the API's chart ([{ jobRoleId, jobRole, endorsed,
 * prospectPool }]); `caption` = the filters in words ("All clients · all cities").
 */
export function EndorsedPoolChart({ rows, caption }) {
  const max = Math.max(1, ...rows.flatMap((r) => SERIES.map((s) => r[s.key])));
  return (
    <figure className="flex flex-col gap-3" aria-labelledby="report-chart-title">
      <figcaption id="report-chart-title" className="font-heading text-card-title font-bold text-heading">
        Endorsed and prospect pool by job role
      </figcaption>
      <p className="text-body-sm text-muted-foreground">{caption}</p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text" aria-label="Legend">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      {rows.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">Nothing to chart for these filters.</p>
      ) : (
        <ul className="mt-1 flex flex-col gap-4">
          {rows.map((r) => {
            const role = r.jobRole ?? NO_JOB_ROLE_LABEL;
            return (
              <li key={r.jobRoleId ?? "none"} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
                <span className="text-body-sm break-words text-muted-foreground">{role}</span>
                <div className="flex min-w-0 flex-col gap-1">
                  {SERIES.map((s) => (
                    <div key={s.key} className="group relative flex min-w-0 items-center gap-2">
                      <div
                        tabIndex={0}
                        role="img"
                        aria-label={`${role}: ${r[s.key]} ${s.label.toLowerCase()}`}
                        className="h-4 rounded-r-[4px] outline-none transition-opacity group-hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50"
                        style={{ width: `${(r[s.key] / max) * 85}%`, minWidth: r[s.key] > 0 ? 4 : 0, backgroundColor: s.color }}
                      />
                      <span className="text-body-sm font-semibold text-heading tabular">{r[s.key]}</span>
                      <MarkTooltip value={r[s.key]} label={`${s.label.toLowerCase()} · ${role}`} />
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}
