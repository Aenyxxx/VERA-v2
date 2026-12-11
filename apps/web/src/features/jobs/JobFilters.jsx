import { EMPLOYMENT_TYPES } from "@vera/shared";
import { Search, SlidersHorizontal } from "lucide-react";
import { useState } from "react";

import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useCities } from "@/features/geo/api";

const withCount = (name, count) => (count ? `${name} (${count})` : name);
const vacancies = (n) => `${n} ${n === 1 ? "vacancy" : "vacancies"}`;

/**
 * Decision 47 (p5): the applicant job list's Filters card. Province (with counts), City / Municipality (search +
 * checkboxes with counts), Job role, Employment type. `filters` = { provinceCode, cityCodes, jobRoleId,
 * employmentType }; `onChange(changes)` updates them (the page keeps them in the URL).
 * Decision 63: the counts come from meta.facets, each = the list total after that choice (the other filters applied).
 * Province and city counts include the jobs open to any location: a place without a facet row counts just those, and
 * the note "Includes N open to any location" says so once. Employment type = the fixed list (EMPLOYMENT_TYPES).
 * Decision 61: `inSheet` renders the same fields without the card and its heading, for the phone Filters sheet (which
 * has its own "Filters" title).
 */
export function JobFilters({ filters, facets, provinces, onChange, inSheet = false }) {
  const [citySearch, setCitySearch] = useState("");
  const cities = useCities(filters.provinceCode);
  const anyLocation = facets?.anyLocation ?? 0;
  const placeCount = (list, code) => list?.find((item) => item.code === code)?.count ?? anyLocation;
  const typeCount = (value) => facets?.employmentTypes?.find((t) => t.value === value)?.count ?? 0;
  const needle = citySearch.trim().toLowerCase();
  const shownCities = (cities.data ?? []).filter((c) => !needle || c.name.toLowerCase().includes(needle));

  function toggleCity(code, on) {
    onChange({ cityCodes: on ? [...filters.cityCodes, code] : filters.cityCodes.filter((c) => c !== code) });
  }

  const Wrapper = inSheet ? "div" : "aside";
  return (
    <Wrapper
      aria-labelledby={inSheet ? undefined : "job-filters-title"}
      className={inSheet ? "flex min-w-0 flex-col gap-5" : "flex min-w-0 flex-col gap-5 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-5"}
    >
      {!inSheet && (
        <h2 id="job-filters-title" className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
          <SlidersHorizontal className="size-5 text-primary" aria-hidden="true" />
          Filters
        </h2>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="filter-province">Province</Label>
        <select
          id="filter-province"
          className={SELECT_CLASS}
          value={filters.provinceCode}
          onChange={(event) => {
            setCitySearch("");
            onChange({ provinceCode: event.target.value, cityCodes: [] });
          }}
        >
          <option value="">All provinces</option>
          {provinces.map((p) => (
            <option key={p.code} value={p.code}>
              {withCount(p.name, placeCount(facets?.provinces, p.code))}
            </option>
          ))}
        </select>
        {anyLocation > 0 && <p className="text-body-sm text-muted-foreground">Includes {anyLocation} open to any location</p>}
      </div>

      {filters.provinceCode && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-body font-semibold text-heading">City / Municipality</legend>
          <div className="relative">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-primary" aria-hidden="true" />
            <Input
              type="search"
              className="pl-9"
              aria-label="Search city or municipality"
              placeholder="Search city or municipality"
              value={citySearch}
              onChange={(event) => setCitySearch(event.target.value)}
            />
          </div>
          {cities.isPending ? (
            <Skeleton className="h-24 w-full" />
          ) : cities.isError ? (
            <p role="alert" className="text-body-sm text-error">
              The cities could not be loaded.
            </p>
          ) : (
            <div className="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
              {shownCities.map((city) => {
                const count = placeCount(facets?.cities, city.code);
                return (
                  <label key={city.code} className="flex min-h-9 items-center gap-2 rounded-md px-1 text-body">
                    <Checkbox
                      checked={filters.cityCodes.includes(city.code)}
                      onCheckedChange={(checked) => toggleCity(city.code, checked === true)}
                    />
                    <span className="flex-1">{city.name}</span>
                    <span className="text-body-sm text-muted-foreground tabular" aria-label={vacancies(count)}>
                      {count}
                    </span>
                  </label>
                );
              })}
              {shownCities.length === 0 && <p className="text-body-sm text-muted-foreground">No city or municipality matches.</p>}
            </div>
          )}
        </fieldset>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="filter-role">Job role</Label>
        <select id="filter-role" className={SELECT_CLASS} value={filters.jobRoleId} onChange={(e) => onChange({ jobRoleId: e.target.value })}>
          <option value="">All job roles</option>
          {(facets?.jobRoles ?? []).map((r) => (
            <option key={r.jobRoleId} value={r.jobRoleId}>
              {withCount(r.name, r.count)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="filter-type">Employment type</Label>
        <select
          id="filter-type"
          className={SELECT_CLASS}
          value={filters.employmentType}
          onChange={(e) => onChange({ employmentType: e.target.value })}
        >
          <option value="">All types</option>
          {EMPLOYMENT_TYPES.map((type) => (
            <option key={type} value={type}>
              {withCount(type, typeCount(type))}
            </option>
          ))}
        </select>
      </div>
    </Wrapper>
  );
}
