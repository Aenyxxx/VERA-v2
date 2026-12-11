import { deploymentLocationLine } from "@vera/shared";
import { MapPin, Search } from "lucide-react";
import { useState } from "react";
import { useController } from "react-hook-form";

import { Chip } from "@/components/shared/Chip";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useCities, useProvinces } from "@/features/geo/api";

/**
 * Decision 47 (p5): the vacancy's deployment cities, from the PSGC lists (decision 46). Choose a province, then tick
 * its cities / municipalities (search narrows the list); the chosen ones show as removable chips "Baliuag, Bulacan",
 * from any number of provinces. None = any location. RANK-01 checks the applicant's city against this list.
 * The form field is `cities` ([{ cityCode, cityName, provinceCode, provinceName }]); the payload sends the codes.
 * Decision 67: the line applicants see is written by the API from these cities (deploymentLocationLine, shared); the
 * preview under the chips shows the same line.
 */
export function DeploymentCities({ control }) {
  const { field, fieldState } = useController({ control, name: "cities" });
  const [provinceCode, setProvinceCode] = useState("");
  const [search, setSearch] = useState("");
  const provinces = useProvinces();
  const cities = useCities(provinceCode);
  const chosen = field.value ?? [];
  const province = provinces.data?.find((p) => p.code === provinceCode);
  const needle = search.trim().toLowerCase();
  const shown = (cities.data ?? []).filter((c) => !needle || c.name.toLowerCase().includes(needle));

  function toggle(city, on) {
    if (on) {
      field.onChange([...chosen, { cityCode: city.code, cityName: city.name, provinceCode, provinceName: province.name }]);
    } else {
      field.onChange(chosen.filter((c) => c.cityCode !== city.code));
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Label htmlFor="city-province">Deployment cities (optional)</Label>
      {chosen.length > 0 ? (
        <>
          <ul aria-label="Deployment cities" className="flex flex-wrap gap-2">
            {chosen.map((c) => (
              <li key={c.cityCode}>
                <Chip
                  label={`${c.cityName}, ${c.provinceName}`}
                  onRemove={() => field.onChange(chosen.filter((x) => x.cityCode !== c.cityCode))}
                >
                  {c.cityName}, {c.provinceName}
                </Chip>
              </li>
            ))}
          </ul>
          <p className="flex items-center gap-1.5 text-body-sm text-muted-foreground">
            <MapPin className="size-4 text-primary" aria-hidden="true" />
            Applicants see the location as: {deploymentLocationLine(chosen)}
          </p>
        </>
      ) : (
        <p className="flex items-center gap-1.5 text-body-sm text-muted-foreground">
          <MapPin className="size-4 text-primary" aria-hidden="true" />
          Any location: applicants from anywhere can pass the prescreen.
        </p>
      )}

      <select
        id="city-province"
        className={SELECT_CLASS}
        value={provinceCode}
        onChange={(event) => {
          setProvinceCode(event.target.value);
          setSearch("");
        }}
      >
        <option value="">{provinces.isPending ? "Loading provinces…" : "Choose a province to add its cities"}</option>
        {(provinces.data ?? []).map((p) => (
          <option key={p.code} value={p.code}>
            {p.name}
          </option>
        ))}
      </select>

      {provinceCode && (
        <div className="flex flex-col gap-2 rounded-lg bg-surface-subtle p-3">
          <div className="relative">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-primary" aria-hidden="true" />
            <Input
              type="search"
              className="pl-9"
              aria-label="Search cities and municipalities"
              placeholder="Search city or municipality"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {cities.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : cities.isError ? (
            <p role="alert" className="text-body-sm text-error">
              The cities could not be loaded. {cities.error.message}
            </p>
          ) : shown.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">No city or municipality matches "{search.trim()}".</p>
          ) : (
            <div role="group" aria-label={`Cities in ${province?.name ?? "the province"}`} className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
              {shown.map((city) => (
                <label key={city.code} className="flex min-h-9 items-center gap-2 rounded-md px-2 text-body hover:bg-card">
                  <Checkbox
                    checked={chosen.some((c) => c.cityCode === city.code)}
                    onCheckedChange={(checked) => toggle(city, checked === true)}
                  />
                  {city.name}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      <FieldError id="cities-error" message={fieldState.error?.message} />
    </div>
  );
}
