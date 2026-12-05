import { MAX_REMINDERS, normalizeReminders, REMINDER_PRESETS, reminderLabel } from "@vera/shared";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Decision 53: interview reminders (minutes before), shared by Settings → Interview defaults and the Schedule interview
 * page. Toggle chips over the presets (plus any stored value that is not a preset); at most 5 chosen. `label` names
 * the list for screen readers.
 */
export function ReminderPicker({ value, onChange, idPrefix = "reminder", label = "Reminders" }) {
  const choices = normalizeReminders([...REMINDER_PRESETS, ...value]);
  const full = value.length >= MAX_REMINDERS;
  const toggle = (minutes) =>
    onChange(value.includes(minutes) ? value.filter((m) => m !== minutes) : normalizeReminders([...value, minutes]));
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2" aria-label={label}>
        {choices.map((minutes) => {
          const on = value.includes(minutes);
          return (
            <li key={minutes}>
              <button
                type="button"
                id={`${idPrefix}-${minutes}`}
                aria-pressed={on}
                disabled={!on && full}
                onClick={() => toggle(minutes)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-body-sm font-medium ring-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60",
                  on ? "bg-primary-soft text-primary ring-primary" : "bg-card text-text ring-border hover:bg-surface-blue",
                )}
              >
                {on && <Check className="size-4" aria-hidden="true" />}
                {reminderLabel(minutes)}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-body-sm text-muted-foreground">
        {value.length === 0 ? "No reminders." : `${value.length} of at most ${MAX_REMINDERS} reminders.`}
      </p>
    </div>
  );
}
