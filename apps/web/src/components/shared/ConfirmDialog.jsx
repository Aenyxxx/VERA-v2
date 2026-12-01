import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Confirmation for an action with consequences (UI_GUIDELINES §4): the title names the record,
 * the description states what will happen. `destructive` uses the solid red button (final confirm only).
 * `children` can hold extra inputs (e.g. a new application cap); `error` shows the API's message.
 * `cancelLabel` renames Cancel (the declaration's "Go back"); `confirmDisabled` keeps the confirm button disabled
 * until the dialog's own input is complete (the declaration checkbox, decision 49).
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  pending = false,
  confirmDisabled = false,
  error,
  onConfirm,
  children,
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* taller content (e.g. Notify's message and final interview) scrolls inside the dialog on short screens */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            // the dialog is portalled, but React still bubbles submit to a form around it (decision 49 confirms)
            event.stopPropagation();
            if (pending || confirmDisabled) return; // Enter in a field must not bypass a disabled confirm
            onConfirm();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          {error && (
            <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={pending}>
              {cancelLabel}
            </Button>
            <Button
              type="submit"
              disabled={pending || confirmDisabled}
              className={destructive ? "bg-destructive text-white hover:bg-destructive/90 hover:shadow-none" : undefined}
            >
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
