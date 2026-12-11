import { CLIENT_TABS } from "@vera/shared";
import { AlertCircle, Inbox } from "lucide-react";

import { EmptyState } from "@/components/shared/EmptyState";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const EMPTY = {
  pending: { title: "Nothing waiting for you", description: "New job vacancies from the agency appear here." },
  approved: { title: "No approved vacancies yet", description: "Vacancies you approve appear here." },
  changes_requested: { title: "Nothing sent back", description: "Vacancies you ask the agency to change appear here." },
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * One tab of the client's vacancies (decision 59, mockup): title, "location · N slots", "Sent {date}", the tab's
 * badge. Loading, empty and error (Try again) states; `selectedId` is highlighted.
 * @param {{ tab: string, query: object, selectedId?: string, onSelect: (vacancyId: string) => void }} props
 */
export function VacancyList({ tab, query, selectedId, onSelect }) {
  const look = CLIENT_TABS.find((t) => t.status === tab);

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy="true">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <EmptyState
        bare
        icon={AlertCircle}
        title="The vacancies could not be loaded"
        description={query.error.message}
        action={<Button onClick={() => query.refetch()}>Try again</Button>}
      />
    );
  }
  const rows = query.data.data;
  if (rows.length === 0) return <EmptyState bare icon={Inbox} {...EMPTY[tab]} />;

  return (
    <ul aria-label={`${look.tab} vacancies`} className="divide-y divide-border">
      {rows.map((row) => {
        const selected = row.vacancyId === selectedId;
        return (
          <li key={row.vacancyId}>
            <button
              type="button"
              onClick={() => onSelect(row.vacancyId)}
              aria-current={selected ? "true" : undefined}
              className={cn(
                "flex w-full flex-col gap-1 px-4 py-4 text-left outline-none transition-colors duration-150 hover:bg-surface-blue focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:ring-inset",
                selected && "bg-primary-soft hover:bg-primary-soft",
              )}
            >
              <span className="flex items-start justify-between gap-3">
                <span className="font-heading text-body font-bold wrap-anywhere text-heading">{row.jobTitle}</span>
                <Badge className={cn("shrink-0", TONE_CLASSES[look.tone])}>{look.badge}</Badge>
              </span>
              <span className="text-body-sm text-muted-foreground">
                {/* decision 67: a vacancy without cities has no location line */}
                {[row.deploymentLocation, plural(row.slotsNeeded, "slot", "slots")].filter(Boolean).join(" · ")}
              </span>
              <span className="text-body-sm text-muted-foreground">Sent {formatDate(row.sentAt)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
