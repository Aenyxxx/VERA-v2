import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { cn } from "@/lib/utils";

const LAYOUT_CLASSES = {
  // from sm: a large dialog in the middle of the screen, at most 90% of the visible height
  centered:
    "top-1/2 left-1/2 max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 rounded-xl ring-1 ring-border/60 shadow-dialog duration-150 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
  // phones (below sm): the whole visible screen
  fullscreen: "inset-0 h-dvh w-full",
};

/**
 * Decision 62 (owner change after 61): a detail panel (company, applicant review, skill, review terms) opens as a
 * large centered dialog from sm up and full screen on phones, instead of a right-side drawer.
 * `header` stays fixed with the close button; only `children` scroll, with a thin scrollbar (no wide native bar).
 * `header` can hold SheetHeader / SheetTitle / SheetDescription: they are the same base-ui Dialog title and
 * description, so the dialog keeps its accessible name. Escape, the overlay, the focus trap and focus return are
 * base-ui's, as with the drawer.
 */
export function DetailDialog({ open, onOpenChange, header, children, className }) {
  const phone = useMediaQuery(PHONE_QUERY);
  const layout = phone ? "fullscreen" : "centered";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup
          data-slot="detail-dialog"
          data-layout={layout}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-popover text-sm text-popover-foreground outline-none",
            LAYOUT_CLASSES[layout],
            className,
          )}
        >
          <div data-slot="detail-dialog-header" className="relative shrink-0">
            {header}
            <DialogClose render={<Button variant="ghost" size="icon-sm" className="absolute top-4 right-4" />}>
              <XIcon />
              <span className="sr-only">Close</span>
            </DialogClose>
          </div>
          <div
            data-slot="detail-dialog-body"
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]",
              phone && "pb-[env(safe-area-inset-bottom)]",
            )}
          >
            {children}
          </div>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </Dialog>
  );
}
