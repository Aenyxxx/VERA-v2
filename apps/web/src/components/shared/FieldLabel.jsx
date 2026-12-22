import { Label } from "@/components/ui/label";

/**
 * Item 88: a field's label, with "(Required)" beside it while the field is required. The mark sits outside the
 * `<label>` and is hidden from screen readers, so the field's accessible name stays the label alone; the control itself
 * carries aria-required="true" (the caller sets it on the same rule).
 */
export function FieldLabel({ htmlFor, required = false, children }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5">
      <Label htmlFor={htmlFor} className="font-semibold text-heading">
        {children}
      </Label>
      {required && (
        <span aria-hidden="true" data-slot="required-mark" className="text-body-sm text-muted-foreground">
          (Required)
        </span>
      )}
    </div>
  );
}
