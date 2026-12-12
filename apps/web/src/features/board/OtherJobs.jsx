import { BOARD_VACANCY_STATUSES } from "@vera/shared";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

import { StatusBadge } from "@/components/shared/StatusBadge";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { useApplicants } from "@/features/applicants/api";
import { useDebounce } from "@/hooks/useDebounce";

/** The board search searches every job from this many characters (Applicant Management searched them all). */
const OTHER_JOBS_MIN_CHARS = 2;
const LIMIT = 10;

/** True when the row's current application is on a vacancy the board lists (else it belongs to "Not applied"). */
const onBoard = (row) => Boolean(row.vacancyId) && BOARD_VACANCY_STATUSES.includes(row.vacancyStatus);

/**
 * Decision 74: under the board's filters, the applicants matching the search on OTHER jobs (GET /api/admin/applicants,
 * server search, debounced): name, email, the current application's job and vacancy status, Inactive. Each row opens
 * that vacancy on the board (or "Not applied to a job" when it has none listed), keeping the search. Rows belonging to
 * what is shown now (`currentVacancyId`, or the Not applied list when `notApplied`) are left out.
 * `onOpen` runs before the link changes the view (the board sends a waiting move).
 */
export function OtherJobs({ search, currentVacancyId, notApplied, onOpen }) {
  const text = useDebounce(search.trim());
  const enabled = text.length >= OTHER_JOBS_MIN_CHARS;
  const list = useApplicants({ search: text, page: 1, pageSize: LIMIT, enabled });
  if (!enabled || search.trim().length < OTHER_JOBS_MIN_CHARS || !list.data) return null;

  const rows = list.data.data.filter((r) => (notApplied ? onBoard(r) : !(onBoard(r) && r.vacancyId === currentVacancyId)));
  if (rows.length === 0) return null;
  const hrefOf = (r) => {
    const params = new URLSearchParams({ view: "board" });
    if (onBoard(r)) params.set("vacancyId", r.vacancyId);
    else params.set("list", "notApplied");
    params.set("search", search);
    return `/admin/endorsements?${params}`;
  };

  return (
    <section aria-label="Other jobs" className="mb-4 rounded-xl bg-surface-subtle p-3">
      <h2 className="mb-2 text-body-sm font-semibold text-heading">Other jobs</h2>
      <ul className="flex flex-col gap-1">
        {rows.map((r) => (
          <li key={r.applicantId}>
            <Link
              to={hrefOf(r)}
              onClick={onOpen}
              aria-label={onBoard(r) ? `Open ${r.applicantName}'s job: ${r.jobTitle}` : `Open ${r.applicantName} in Not applied to a job`}
              className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-card px-3 py-2 text-body-sm outline-none ring-1 ring-border/80 hover:bg-surface-blue focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="font-semibold text-heading">{r.applicantName}</span>
              <span className="break-all text-muted-foreground">{r.email}</span>
              {onBoard(r) ? (
                <span className="flex items-center gap-2">
                  <span className="text-heading">{r.jobTitle}</span>
                  <StatusBadge kind="vacancy" value={r.vacancyStatus} />
                </span>
              ) : (
                <span className="text-muted-foreground">Not applied to a job</span>
              )}
              {r.accountStatus === "inactive" && <Badge className={TONE_CLASSES.neutral}>Inactive</Badge>}
              <ChevronRight className="ml-auto size-4 text-primary" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {list.data.meta.total > list.data.data.length && (
        <p className="mt-2 text-caption text-muted-foreground">Showing the first {LIMIT} matches. Type more to narrow the search.</p>
      )}
    </section>
  );
}
