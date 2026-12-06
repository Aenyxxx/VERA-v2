import { zodResolver } from "@hookform/resolvers/zod";
import {
  NO_CITY_LABEL,
  NO_JOB_ROLE_LABEL,
  REPORT_COLUMN,
  REPORT_COLUMN_LABELS,
  REPORT_GROUP_LABELS,
  REPORT_NONE,
  REPORT_TYPE_LABELS,
  REPORT_TYPE_MEASURE,
} from "@vera/shared";
import { Play } from "lucide-react";
import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { FieldError } from "@/components/shared/FieldError";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCompanies } from "@/features/companies/api";
import { useCities, useProvinces } from "@/features/geo/api";
import { useJobRoles } from "@/features/templates/api";

import { activePreset, PRESETS, presetRange } from "./params";

const builderSchema = z
  .object({
    type: z.string(),
    from: z.iso.date("Choose a start date."),
    to: z.iso.date("Choose an end date."),
    companyId: z.string(),
    jobRoleId: z.string(),
    provinceCode: z.string(),
    cityCode: z.string(),
    groupBy: z.string(),
    columns: z.array(z.string()),
  })
  .refine((f) => f.from <= f.to, { path: ["to"], message: "The end date is before the start date." });

const fieldClass = "flex flex-col gap-1.5";

/**
 * A native select whose value is controlled by the form, so a value from the URL shows once its options arrive
 * (companies, job roles and cities load after the form).
 */
function ControlledSelect({ control, name, id, children }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <select id={id} className={SELECT_CLASS} value={field.value} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref}>
          {children}
        </select>
      )}
    />
  );
}

/**
 * Decision 57 report builder (p12; A24: no Save report). The values are a draft until **Run report**, which hands
 * them to `onRun` (the page writes them into the URL). The report type's own column is always ticked.
 */
export function ReportBuilder({ report, onRun }) {
  const { control, register, handleSubmit, reset, setValue, formState } = useForm({
    resolver: zodResolver(builderSchema),
    defaultValues: report,
  });
  useEffect(() => reset(report), [report, reset]); // the URL changed (Back / Forward): show that report

  const [type, from, to, provinceCode] = useWatch({ control, name: ["type", "from", "to", "provinceCode"] });
  const companies = useCompanies("");
  const jobRoles = useJobRoles("all");
  const provinces = useProvinces();
  const cities = useCities(provinceCode && provinceCode !== REPORT_NONE ? provinceCode : "");
  const pressed = activePreset({ from, to });
  const typeMeasure = REPORT_TYPE_MEASURE[type];

  function choosePreset(key) {
    const range = presetRange(key);
    setValue("from", range.from, { shouldValidate: true });
    setValue("to", range.to, { shouldValidate: true });
  }

  /** Province "No city on profile" = cityCode none; another province clears the chosen city. */
  function chooseProvince(event) {
    const value = event.target.value;
    setValue("provinceCode", value);
    setValue("cityCode", value === REPORT_NONE ? REPORT_NONE : "");
  }

  return (
    <form
      aria-label="Report builder"
      noValidate
      onSubmit={handleSubmit((values) => onRun({ ...values, provinceCode: values.provinceCode === REPORT_NONE ? "" : values.provinceCode }))}
      className="flex flex-col gap-4"
    >
      <h2 className="font-heading text-card-title font-bold text-heading">Report builder</h2>

      <div className={fieldClass}>
        <Label htmlFor="report-type">Report type</Label>
        <select id="report-type" className={SELECT_CLASS} {...register("type")}>
          {Object.entries(REPORT_TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className={fieldClass}>
          <Label htmlFor="report-from">From</Label>
          <Input id="report-from" type="date" aria-invalid={Boolean(formState.errors.from)} aria-describedby="report-from-error" {...register("from")} />
          <FieldError id="report-from-error" message={formState.errors.from?.message} />
        </div>
        <div className={fieldClass}>
          <Label htmlFor="report-to">To</Label>
          <Input id="report-to" type="date" aria-invalid={Boolean(formState.errors.to)} aria-describedby="report-to-error" {...register("to")} />
          <FieldError id="report-to-error" message={formState.errors.to?.message} />
        </div>
      </div>
      <div role="group" aria-label="Date presets" className="flex flex-wrap gap-2">
        {PRESETS.map(({ key, label }) => (
          <Button key={key} type="button" size="sm" variant={pressed === key ? "default" : "secondary"} aria-pressed={pressed === key} onClick={() => choosePreset(key)}>
            {label}
          </Button>
        ))}
      </div>

      <div className={fieldClass}>
        <Label htmlFor="report-client">Client</Label>
        <ControlledSelect control={control} name="companyId" id="report-client">
          <option value="">All clients</option>
          {(companies.data?.data ?? []).map((c) => (
            <option key={c.companyId} value={c.companyId}>{c.companyName}</option>
          ))}
        </ControlledSelect>
      </div>

      <div className={fieldClass}>
        <Label htmlFor="report-job-role">Job role</Label>
        <ControlledSelect control={control} name="jobRoleId" id="report-job-role">
          <option value="">All job roles</option>
          {(jobRoles.data ?? []).map((r) => (
            <option key={r.jobRoleId} value={r.jobRoleId}>{r.name}</option>
          ))}
          <option value={REPORT_NONE}>{NO_JOB_ROLE_LABEL}</option>
        </ControlledSelect>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
        <div className={fieldClass}>
          <Label htmlFor="report-province">Province</Label>
          <select id="report-province" className={SELECT_CLASS} value={provinceCode} onChange={chooseProvince}>
            <option value="">All cities</option>
            {(provinces.data ?? []).map((p) => (
              <option key={p.code} value={p.code}>{p.name}</option>
            ))}
            <option value={REPORT_NONE}>{NO_CITY_LABEL}</option>
          </select>
        </div>
        {provinceCode && provinceCode !== REPORT_NONE && (
          <div className={fieldClass}>
            <Label htmlFor="report-city">City / Municipality</Label>
            <ControlledSelect control={control} name="cityCode" id="report-city">
              <option value="">Every city in the province</option>
              {(cities.data ?? []).map((c) => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </ControlledSelect>
          </div>
        )}
      </div>

      <div className={fieldClass}>
        <Label htmlFor="report-group">Group by</Label>
        <select id="report-group" className={SELECT_CLASS} {...register("groupBy")}>
          {Object.entries(REPORT_GROUP_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-label-sm font-semibold text-heading">Columns</legend>
        <Controller
          control={control}
          name="columns"
          render={({ field }) =>
            Object.values(REPORT_COLUMN).map((col) => {
              const locked = col === typeMeasure;
              const checked = locked || field.value.includes(col);
              const toggle = (next) => field.onChange(next === true ? [...field.value, col] : field.value.filter((c) => c !== col));
              return (
                <Label key={col} className="flex min-h-11 items-center gap-3 font-normal">
                  <Checkbox checked={checked} disabled={locked} onCheckedChange={toggle} />
                  {REPORT_COLUMN_LABELS[col]}
                </Label>
              );
            })
          }
        />
      </fieldset>

      <Button type="submit" className="w-full">
        <Play aria-hidden="true" />
        Run report
      </Button>
    </form>
  );
}
