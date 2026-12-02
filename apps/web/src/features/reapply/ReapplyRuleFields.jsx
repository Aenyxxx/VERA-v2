import {
  REAPPLY_COUNTS_FROM,
  REAPPLY_COUNTS_FROM_LABELS,
  REAPPLY_SCOPE,
  REAPPLY_SCOPE_LABELS,
  REAPPLY_WAIT_MAX,
  REAPPLY_WAIT_UNIT,
} from "@vera/shared";

import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Decision 52 (p9): the fields of a reapply rule, controlled: `value` = { waitValue, waitUnit, appliesTo, countsFrom,
 * allowEarly }, onChange(next). Used by Settings → Reapply rules, the vacancy form override and the template dialog.
 * `errors` = { field: message } from the API; `idPrefix` keeps the ids unique when two forms are on one page.
 */
export function ReapplyRuleFields({ value, onChange, errors = {}, idPrefix = "reapply", disabled = false }) {
  const set = (key, next) => onChange({ ...value, [key]: next });
  const id = (name) => `${idPrefix}-${name}`;

  return (
    <fieldset disabled={disabled} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("waitValue")}>Reapply after</Label>
        <div className="flex gap-2">
          <Input
            id={id("waitValue")}
            type="number"
            min="1"
            max={REAPPLY_WAIT_MAX}
            step="1"
            className="w-24 tabular"
            value={value.waitValue}
            aria-invalid={Boolean(errors.waitValue)}
            onChange={(event) => set("waitValue", event.target.value === "" ? "" : Number(event.target.value))}
          />
          <select
            aria-label="Wait unit"
            className={SELECT_CLASS}
            value={value.waitUnit}
            onChange={(event) => set("waitUnit", event.target.value)}
          >
            <option value={REAPPLY_WAIT_UNIT.MONTH}>months</option>
            <option value={REAPPLY_WAIT_UNIT.YEAR}>years</option>
          </select>
        </div>
        <FieldError id={`${id("waitValue")}-error`} message={errors.waitValue} />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("countsFrom")}>Counts from</Label>
        <select id={id("countsFrom")} className={SELECT_CLASS} value={value.countsFrom} onChange={(e) => set("countsFrom", e.target.value)}>
          {Object.values(REAPPLY_COUNTS_FROM).map((option) => (
            <option key={option} value={option}>
              {REAPPLY_COUNTS_FROM_LABELS[option]}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5 sm:col-span-2">
        <Label htmlFor={id("appliesTo")}>Applies to</Label>
        <select id={id("appliesTo")} className={SELECT_CLASS} value={value.appliesTo} onChange={(e) => set("appliesTo", e.target.value)}>
          {Object.values(REAPPLY_SCOPE).map((option) => (
            <option key={option} value={option}>
              {REAPPLY_SCOPE_LABELS[option]}
            </option>
          ))}
        </select>
      </div>

      <label className="flex items-start gap-2 text-body sm:col-span-2">
        <Checkbox className="mt-0.5" checked={value.allowEarly} onCheckedChange={(checked) => set("allowEarly", checked === true)} />
        <span>
          Allow one early reapply with a reason
          <span className="block text-body-sm text-muted-foreground">HR can let an applicant apply before the wait ends, once.</span>
        </span>
      </label>
    </fieldset>
  );
}
