import { Controller, useWatch } from "react-hook-form";

import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { useBarangays, useCities, useProvinces } from "@/features/geo/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

function Field({ id, label, error, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id} className="font-semibold text-heading">
        {label}
      </Label>
      {children}
      {error && <FieldError id={`${id}-error`} message={error} />}
    </div>
  );
}

/**
 * One PSGC dropdown. Controlled, so a stored or pre-selected code shows as soon as its list arrives; choosing a value
 * clears the levels below it (`clears`). Disabled until the level above is chosen.
 */
function PlaceSelect({ control, setValue, name, label, placeholder, query, waitingFor, clears = [], error }) {
  const items = query.data ?? [];
  return (
    <Field id={name} label={label} error={error}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <select
            id={name}
            ref={field.ref}
            name={field.name}
            value={field.value}
            onBlur={field.onBlur}
            onChange={(event) => {
              field.onChange(event.target.value);
              for (const child of clears) setValue(child, "");
            }}
            disabled={waitingFor === "" || query.isPending}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${name}-error` : undefined}
            className={SELECT_CLASS}
          >
            <option value="">{waitingFor !== "" && query.isPending ? "Loading…" : placeholder}</option>
            {items.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
        )}
      />
    </Field>
  );
}

/**
 * Decision 46 (A9, A10): house no. / street, then Province → City / Municipality → Barangay (PSGC, whole Philippines;
 * NCR = "Metro Manila"; highly urbanized cities under their geographic province), then a 4-digit ZIP code. Used inside
 * ProfileForm (Setup and My Profile); the API checks the codes again and writes the names from them.
 */
export function AddressFields({ control, setValue, input, errors }) {
  const provinceCode = useWatch({ control, name: "provinceCode" }) ?? "";
  const cityCode = useWatch({ control, name: "cityCode" }) ?? "";
  const provinces = useProvinces();
  const cities = useCities(provinceCode);
  const barangays = useBarangays(cityCode);

  return (
    <>
      <Field id="addressLine" label="House number / street" className="sm:col-span-2" error={errors.addressLine?.message}>
        <Input autoComplete="street-address" {...input("addressLine")} />
      </Field>
      <PlaceSelect
        control={control}
        setValue={setValue}
        name="provinceCode"
        label="Province"
        placeholder="Select province"
        query={provinces}
        waitingFor={null}
        clears={["cityCode", "barangayCode"]}
        error={errors.provinceCode?.message}
      />
      <PlaceSelect
        control={control}
        setValue={setValue}
        name="cityCode"
        label="City / municipality"
        placeholder={provinceCode ? "Select city or municipality" : "Select a province first"}
        query={cities}
        waitingFor={provinceCode}
        clears={["barangayCode"]}
        error={errors.cityCode?.message}
      />
      <PlaceSelect
        control={control}
        setValue={setValue}
        name="barangayCode"
        label="Barangay"
        placeholder={cityCode ? "Select barangay" : "Select a city or municipality first"}
        query={barangays}
        waitingFor={cityCode}
        error={errors.barangayCode?.message}
      />
      <Field id="zipCode" label="ZIP code" error={errors.zipCode?.message}>
        <Input inputMode="numeric" autoComplete="postal-code" maxLength={4} placeholder="e.g. 3000" {...input("zipCode")} />
      </Field>
    </>
  );
}
