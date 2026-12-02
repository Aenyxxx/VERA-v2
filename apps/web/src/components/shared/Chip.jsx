import { X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * A small rounded label (decision 50: skill wording, a vacancy's chosen skills). With `onRemove` it has a remove
 * button named "Remove <label>"; `muted` marks an inactive skill.
 */
export function Chip({ children, label, onRemove, muted = false, className }) {
  return (
    <span
      className={cn(
        "inline-flex min-h-8 items-center gap-1 rounded-full bg-primary-soft py-1 pr-1 pl-3 text-body-sm font-medium text-primary",
        !onRemove && "pr-3",
        muted && "bg-surface-subtle text-muted-foreground",
        className,
      )}
    >
      {children}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${label ?? children}`}
          className="flex size-6 items-center justify-center rounded-full outline-none hover:bg-primary/10 focus-visible:ring-3 focus-visible:ring-ring/40"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
