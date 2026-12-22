import { Controller, useWatch } from "react-hook-form";

import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { FieldLabel } from "@/components/shared/FieldLabel";
import { useBarangays, useCities, useProvinces } from "@/features/geo/api";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { fieldLabel } from "./fields";

function Field({ id, label, required = false, error, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      {children}
      {error && <FieldError id={`${id}-error`} message={error} />}
    </div>
  );
}

/**
 * One PSGC dropdown. Controlled, so a stored or pre-selected code shows as soon as its list arrives; choosing a value
 * clears the levels below it (`clears`). Disabled until the level above is chosen.
 */
function PlaceSelect({ control, setValue, name, placeholder, query, waitingFor, clears = [], required, error }) {
  const items = query.data ?? [];
  return (
    <Field id={name} label={fieldLabel(name)} required={required} error={error}>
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
            aria-required={required || undefined}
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
 * Item 88: all five are required; `required` (false in view mode) shows "(Required)" and sets aria-required on the
 * dropdowns (the text inputs get it from ProfileForm's `input`).
 */
export function AddressFields({ control, setValue, input, errors, required = false }) {
  const provinceCode = useWatch({ control, name: "provinceCode" }) ?? "";
  const cityCode = useWatch({ control, name: "cityCode" }) ?? "";
  const provinces = useProvinces();
  const cities = useCities(provinceCode);
  const barangays = useBarangays(cityCode);

  return (
    <>
      <Field id="addressLine" label={fieldLabel("addressLine")} required={required} className="sm:col-span-2" error={errors.addressLine?.message}>
        <Input autoComplete="street-address" {...input("addressLine")} />
      </Field>
      <PlaceSelect
        control={control}
        setValue={setValue}
        name="provinceCode"
        placeholder="Select province"
        query={provinces}
        waitingFor={null}
        clears={["cityCode", "barangayCode"]}
        required={required}
        error={errors.provinceCode?.message}
      />
      <PlaceSelect
        control={control}
        setValue={setValue}
        name="cityCode"
        placeholder={provinceCode ? "Select city or municipality" : "Select a province first"}
        query={cities}
        waitingFor={provinceCode}
        clears={["barangayCode"]}
        required={required}
        error={errors.cityCode?.message}
      />
      <PlaceSelect
        control={control}
        setValue={setValue}
        name="barangayCode"
        placeholder={cityCode ? "Select barangay" : "Select a city or municipality first"}
        query={barangays}
        waitingFor={cityCode}
        required={required}
        error={errors.barangayCode?.message}
      />
      <Field id="zipCode" label={fieldLabel("zipCode")} required={required} error={errors.zipCode?.message}>
        <Input inputMode="numeric" autoComplete="postal-code" maxLength={4} placeholder="e.g. 3000" {...input("zipCode")} />
      </Field>
    </>
  );
}
