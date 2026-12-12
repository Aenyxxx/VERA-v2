import { History } from "lucide-react";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const DRAFT_BANNER_TEXT =
  "You have changes on this form that were not saved. Restore them, or discard them and keep what is saved.";

/**
 * Item 72: shown when a form opens with an unsaved draft from earlier in this tab. Never restored by itself: Restore
 * fills the fields, Discard removes the draft. The buttons are 44 px high (phones).
 */
export function DraftBanner({ onRestore, onDiscard, description = DRAFT_BANNER_TEXT, className }) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        "flex flex-col gap-3 rounded-xl bg-warning-soft px-4 py-3 ring-1 ring-warning/15 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="flex min-w-0 gap-2">
        <History className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0">
          <h2 id={titleId} className="text-body font-semibold text-heading">
            Restore draft?
          </h2>
          <p className="text-body-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button type="button" variant="secondary" className="flex-1 sm:flex-none" onClick={onDiscard}>
          Discard
        </Button>
        <Button type="button" className="flex-1 sm:flex-none" onClick={onRestore}>
          Restore
        </Button>
      </div>
    </section>
  );
}
