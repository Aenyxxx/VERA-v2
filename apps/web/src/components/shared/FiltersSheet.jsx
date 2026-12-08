import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/**
 * Decision 61 (p15): on phones a page's filter fields move into a bottom sheet behind a "Filters" button, while the
 * page keeps showing the active filters as chips. The filters apply at once, as on desktop (the page keeps them, e.g.
 * in the URL); the primary button (`resultLabel`, e.g. "Show 5 vacancies") only closes the sheet. "Clear all" calls
 * `onClear` and is disabled when no filter is active. `children` are the page's filter fields.
 */
export function FiltersSheet({ activeCount = 0, resultLabel, onClear, children }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {/* the trigger gives the button aria-expanded and gets the focus back when the sheet closes */}
      <SheetTrigger render={<Button type="button" variant="secondary" className="min-h-11" aria-label={`Filters, ${activeCount} active`} />}>
        <SlidersHorizontal aria-hidden="true" />
        Filters
        {activeCount > 0 && (
          <span aria-hidden="true" className="rounded-full bg-primary px-1.5 text-label-sm font-semibold text-white tabular">
            {activeCount}
          </span>
        )}
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[calc(100dvh-2rem)] gap-0 rounded-t-xl text-body">
        <SheetHeader className="px-6 pt-6 pb-2">
          <SheetTitle className="text-card-title">Filters</SheetTitle>
        </SheetHeader>
        {/* the fields scroll; the title and the buttons stay in view */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-2">{children}</div>
        <SheetFooter className="flex-row gap-2 border-t px-6 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button type="button" variant="secondary" className="min-h-11 flex-1" disabled={activeCount === 0} onClick={onClear}>
            Clear all
          </Button>
          <Button type="button" className="min-h-11 flex-1" onClick={() => setOpen(false)}>
            {resultLabel}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
