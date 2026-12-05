import { normalizeReminders, reminderLabel } from "@vera/shared";
import { AlertCircle, BellRing } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { DURATIONS } from "@/features/interviews/schemas";

import { useCalendarStatus, useSaveInterviewDefaults } from "./api";
import { ReminderPicker } from "./ReminderPicker";

const durationLabel = (m) => (m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`);

function DefaultsForm({ status }) {
  const save = useSaveInterviewDefaults();
  const [duration, setDuration] = useState(status.defaultDurationMinutes);
  const [reminders, setReminders] = useState(normalizeReminders(status.defaultReminders));
  const [confirm, setConfirm] = useState(false);
  const changed =
    duration !== status.defaultDurationMinutes ||
    JSON.stringify(reminders) !== JSON.stringify(normalizeReminders(status.defaultReminders));

  return (
    <section aria-labelledby="interview-defaults-title" className="flex min-w-0 flex-col gap-5 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <div>
        <h2 id="interview-defaults-title" className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
          <BellRing className="size-5 text-primary" aria-hidden="true" />
          Interview defaults
        </h2>
        <p className="mt-1 text-body-sm text-muted-foreground">Schedule interview starts with these values; HR can change them per interview.</p>
      </div>
      <div className="flex max-w-xs flex-col gap-1.5">
        <Label htmlFor="default-duration">Default duration</Label>
        <select id="default-duration" className={SELECT_CLASS} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
          {[...new Set([...DURATIONS, duration])]
            .sort((a, b) => a - b)
            .map((m) => (
              <option key={m} value={m}>
                {durationLabel(m)}
              </option>
            ))}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-heading">Default reminders</span>
        <ReminderPicker value={reminders} onChange={setReminders} />
      </div>
      <div>
        <Button disabled={!changed} onClick={() => setConfirm(true)}>
          Save defaults
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Save the interview defaults?"
        description={`${durationLabel(duration)}; reminders: ${reminders.length ? reminders.map(reminderLabel).join(", ") : "none"}. Interviews already scheduled keep theirs.`}
        confirmLabel="Save defaults"
        pending={save.isPending}
        error={save.error?.message}
        onConfirm={() =>
          save.mutate(
            { defaultDurationMinutes: duration, reminders },
            {
              onSuccess: () => {
                setConfirm(false);
                toast.success("Interview defaults saved.");
              },
            },
          )
        }
      />
    </section>
  );
}

/** System Settings → Interview defaults (decision 53, p8; HR and admin, A14): default duration and reminders. */
export function InterviewDefaultsTab() {
  const status = useCalendarStatus();
  if (status.isError) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Interview defaults could not be loaded"
        description={status.error.message}
        action={<Button onClick={() => status.refetch()}>Try again</Button>}
      />
    );
  }
  if (status.isPending) return <Skeleton className="h-48 w-full" aria-busy="true" />;
  return <DefaultsForm key={`${status.data.defaultDurationMinutes}-${status.data.defaultReminders.join(",")}`} status={status.data} />;
}
