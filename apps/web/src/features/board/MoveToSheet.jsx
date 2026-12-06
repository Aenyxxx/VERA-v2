import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SheetContent } from "@/components/ui/sheet";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";

import { moveTargets, targetLabel, UNDO_MS } from "./moves";

const HINT = {
  simple: `You can undo for ${UNDO_MS / 1000} s before it is sent.`,
  dialog: "Opens a confirmation first.",
  page: "Opens its page.",
};

/**
 * "Move to…" (decision 58; p15 on phones, also a button on every desktop card): only the moves this card may make now
 * (moves.js), each with what happens next. With none, the reason. A bottom sheet on phones, a dialog otherwise.
 */
export function MoveToSheet({ card, vacancy, onClose, onChoose }) {
  const phone = useMediaQuery(PHONE_QUERY);
  const { targets, reason } = moveTargets(card, { vacancy, now: new Date() });
  const content = (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Move {card.applicantName} to…</DialogTitle>
        <DialogDescription>{targets.length > 0 ? "Choose the next step." : "No move available here."}</DialogDescription>
      </DialogHeader>
      {targets.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {targets.map(({ action, target, result }) => (
            <li key={action.id}>
              <button
                type="button"
                onClick={() => onChoose(card, result)}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg bg-card px-3 py-2 text-left ring-1 ring-border outline-none hover:bg-surface-blue focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex flex-col">
                  <span className="font-semibold text-heading">
                    {/* "For training · Proceed"; a Closed zone already names its action ("Closed: Not hired") */}
                    {target.includes(":") ? targetLabel(target) : `${targetLabel(target)} · ${action.label}`}
                  </span>
                  <span className="text-body-sm text-muted-foreground">{HINT[result.type]}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-primary" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="rounded-md bg-surface-subtle px-3 py-2 text-body text-text">
          {reason}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </DialogFooter>
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {phone ? (
        <SheetContent side="bottom" className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-t-xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-body">
          {content}
        </SheetContent>
      ) : (
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">{content}</DialogContent>
      )}
    </Dialog>
  );
}
