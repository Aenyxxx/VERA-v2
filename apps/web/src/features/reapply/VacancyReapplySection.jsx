import { useController } from "react-hook-form";

import { FieldError } from "@/components/shared/FieldError";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";

import { useEffectiveReapplyRule } from "./api";
import { ReapplyRuleFields } from "./ReapplyRuleFields";
import { ruleSummary, ruleValues } from "./summary";

/** Without an override: the client's rule (or the default), copied when the vacancy is saved. */
function ClientRule({ effective, companyId }) {
  if (!companyId) return <p className="text-body-sm text-muted-foreground">Choose a company to see its reapply rule.</p>;
  if (effective.isPending) return <Skeleton className="h-16 w-full" />;
  if (effective.isError || !effective.data?.rule) {
    return (
      <p role="alert" className="text-body-sm text-error">
        The client's reapply rule could not be loaded. {effective.error?.message}
      </p>
    );
  }
  const { source, companyName, rule } = effective.data;
  return (
    <div className="flex flex-col gap-1.5">
      <Badge variant="secondary" className="self-start">
        {source === "company" ? `Using the ${companyName} rule` : "Using the default rule"}
      </Badge>
      <p className="text-body text-heading">{ruleSummary(rule)}</p>
    </div>
  );
}

/**
 * Decision 52 (p14 "Reapply after"): the vacancy's reapply rule. By default it is the client's rule (or the default
 * rule), copied when the vacancy is saved: shown with the badge "Using the {client} rule". "Override for this vacancy"
 * opens the fields, starting from that rule (a template's or past posting's rule arrives already overridden). The form
 * field is `reapply`: { overridden: false } or { overridden: true, ...rule }. Published: read only (locked like the
 * other requirements).
 */
export function VacancyReapplySection({ control, companyId, published, vacancy }) {
  const { field, fieldState } = useController({ control, name: "reapply" });
  const effective = useEffectiveReapplyRule(published ? null : companyId);
  const value = field.value ?? { overridden: false };

  if (published) {
    if (!vacancy?.reapply) return <p className="text-body text-heading">—</p>;
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-body text-heading">{ruleSummary(vacancy.reapply)}</p>
        <p className="text-body-sm text-muted-foreground">
          {vacancy.reapply.overridden ? "Overridden for this vacancy." : "Copied from the client's rule when the vacancy was saved."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {!value.overridden && <ClientRule effective={effective} companyId={companyId} />}
      <label className="flex items-center gap-2 text-body font-semibold text-heading">
        <Checkbox
          checked={value.overridden}
          onCheckedChange={(checked) =>
            field.onChange(checked === true ? { overridden: true, ...ruleValues(effective.data?.rule) } : { overridden: false })
          }
        />
        Override for this vacancy
      </label>
      {value.overridden ? (
        <ReapplyRuleFields
          idPrefix="vacancy-reapply"
          value={value}
          errors={{ waitValue: fieldState.error?.waitValue?.message ?? fieldState.error?.message }}
          onChange={(next) => field.onChange({ ...next, overridden: true })}
        />
      ) : (
        <FieldError id="reapply-error" message={fieldState.error?.message} />
      )}
    </div>
  );
}
