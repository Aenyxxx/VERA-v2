import { EMPLOYMENT_TYPES } from "@vera/shared";
import { AlertCircle, BriefcaseBusiness, Info, MapPin, Search, SearchX } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { Chip } from "@/components/shared/Chip";
import { EmptyState } from "@/components/shared/EmptyState";
import { FiltersSheet } from "@/components/shared/FiltersSheet";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useBlockingApplication } from "@/features/applications/api";
import { OngoingApplicationNotice } from "@/features/applications/OngoingApplicationNotice";
import { useCities, useProvinces } from "@/features/geo/api";
import { useJobs } from "@/features/jobs/api";
import { JobCard } from "@/features/jobs/JobCard";
import { JobFilters } from "@/features/jobs/JobFilters";
import { vacancyCountLine } from "@/features/jobs/text";
import { useProfile } from "@/features/profile/api";
import { useDebounce } from "@/hooks/useDebounce";
import { BELOW_MD_QUERY, useMediaQuery } from "@/lib/useMediaQuery";

const ANY = "any";
const SORTS = { newest: "Newest first", title: "Job title (A–Z)" };
const vacancies = (n) => `${n} ${n === 1 ? "vacancy" : "vacancies"}`;
const GRID = "grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-2";

/** Item 79: one group of the list under its own heading (the cards' titles become h3). */
function JobGroup({ id, title, jobs }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="font-heading text-section-title font-bold text-heading">
        {title}
      </h2>
      <div className={GRID}>
        {jobs.map((job) => (
          <JobCard key={job.vacancyId} job={job} headingLevel={3} />
        ))}
      </div>
    </section>
  );
}

/**
 * Applicant Job Vacancies (FR-VAC-04): open jobs only, agency-branded, never the company (A2, rule 4). Vacancies of
 * companies where the applicant failed never arrive from the API (BR-19). While an application is ongoing, a notice
 * says why Apply is unavailable (BR-17).
 * Decision 47 (p5): a Filters card (province, city / municipality with counts, job role, employment type), filter
 * chips with Clear all, and Sort; the filters live in the URL. With no province in the URL the applicant's own
 * province is the default (`province=any` = all provinces). Jobs open to any location match every location filter.
 * Decision 61 (p15): on phones (below md) the Filters card moves into a bottom sheet behind a Filters button at the end
 * of the chips row; its main button ("Show N vacancies") closes it. The filters apply at once, as on desktop.
 * The count line names the chosen cities only ("5 vacancies in Baliuag, Marilao"), never the default province.
 * Decision 63: an employment type outside the fixed list (an old link) is ignored: not sent, no chip.
 * Item 79: the API lists the recommended jobs first (a bank skill the applicant has; matchedSkillCount > 0). With
 * meta.recommended > 0 the list shows "Recommended for you", then "Other jobs"; otherwise one plain list as before. No
 * job is hidden; the count line, filters and counts are unchanged. Without any skill (meta.hasSkills false) one line
 * above the list asks for a resume with skills.
 */
export default function Jobs() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const phone = useMediaQuery(BELOW_MD_QUERY);
  const debouncedSearch = useDebounce(search.trim());
  const profile = useProfile();
  const provinces = useProvinces();

  const provinceParam = params.get("province");
  const usingDefault = provinceParam === null;
  const filters = {
    provinceCode: usingDefault ? (profile.data?.provinceCode ?? "") : provinceParam === ANY ? "" : provinceParam,
    cityCodes: params.getAll("city"),
    jobRoleId: params.get("role") ?? "",
    employmentType: EMPLOYMENT_TYPES.includes(params.get("type")) ? params.get("type") : "",
  };
  const sort = SORTS[params.get("sort")] ? params.get("sort") : "newest";
  const jobs = useJobs({ search: debouncedSearch, ...filters, sort }, !profile.isPending); // the default needs the profile
  const cities = useCities(filters.provinceCode);
  const rows = jobs.data?.data ?? [];
  const facets = jobs.data?.meta?.facets;
  const total = jobs.data ? (jobs.data.meta?.total ?? rows.length) : null;
  const grouped = (jobs.data?.meta?.recommended ?? 0) > 0; // item 79
  const recommendedRows = rows.filter((job) => job.matchedSkillCount > 0);
  const otherRows = rows.filter((job) => !(job.matchedSkillCount > 0));
  const { blocking } = useBlockingApplication();

  function update(changes) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if ("provinceCode" in changes) next.set("province", changes.provinceCode || ANY);
        if ("cityCodes" in changes) {
          next.delete("city");
          for (const code of changes.cityCodes) next.append("city", code);
        }
        for (const [key, param] of [["jobRoleId", "role"], ["employmentType", "type"]]) {
          if (!(key in changes)) continue;
          if (changes[key]) next.set(param, changes[key]);
          else next.delete(param);
        }
        if ("sort" in changes) next.set("sort", changes.sort);
        return next;
      },
      { replace: true },
    );
  }
  const clearAll = () => update({ provinceCode: "", cityCodes: [], jobRoleId: "", employmentType: "" });

  const provinceName = provinces.data?.find((p) => p.code === filters.provinceCode)?.name ?? "your province";
  const cityName = (code) => cities.data?.find((c) => c.code === code)?.name ?? facets?.cities?.find((c) => c.code === code)?.name ?? code;
  const chips = [
    filters.provinceCode && { key: "province", label: provinceName, remove: () => update({ provinceCode: "", cityCodes: [] }) },
    ...filters.cityCodes.map((code) => ({
      key: `city-${code}`,
      label: cityName(code),
      remove: () => update({ cityCodes: filters.cityCodes.filter((c) => c !== code) }),
    })),
    filters.jobRoleId && {
      key: "role",
      label: facets?.jobRoles?.find((r) => r.jobRoleId === filters.jobRoleId)?.name ?? "Job role",
      remove: () => update({ jobRoleId: "" }),
    },
    filters.employmentType && { key: "type", label: filters.employmentType, remove: () => update({ employmentType: "" }) },
  ].filter(Boolean);
  const otherFilters = filters.cityCodes.length > 0 || filters.jobRoleId || filters.employmentType;

  function emptyState() {
    if (debouncedSearch) return <EmptyState icon={SearchX} title="No matches" description="Try a different job title." />;
    // Owner (decision 47): the default province has nothing open → offer every province
    if (usingDefault && filters.provinceCode && !otherFilters) {
      const elsewhere = facets?.total ?? 0;
      return (
        <EmptyState
          icon={MapPin}
          title={`No open vacancies in ${provinceName} right now.`}
          description={elsewhere > 0 ? `${vacancies(elsewhere)} in other provinces` : undefined}
          action={<Button onClick={() => update({ provinceCode: "" })}>Show all provinces</Button>}
        />
      );
    }
    if (chips.length > 0) {
      return (
        <EmptyState
          icon={SearchX}
          title="No matches"
          description="No open job fits these filters."
          action={
            <Button variant="secondary" onClick={clearAll}>
              Clear all
            </Button>
          }
        />
      );
    }
    return <EmptyState icon={BriefcaseBusiness} title="No open jobs right now" description="Check again soon; new jobs are posted regularly." />;
  }

  return (
    <>
      <PageHeader title="Job Vacancies" description="Jobs offered through Confiable Manpower Solutions." />
      {blocking && <OngoingApplicationNotice blocking={blocking} className="mb-6" />}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        {!phone && <JobFilters filters={filters} facets={facets} provinces={provinces.data ?? []} onChange={update} />}

        <div className="flex min-w-0 flex-col gap-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search job title"
              placeholder="Search job title"
              className="h-11 bg-card pl-11"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-body font-semibold text-heading tabular" role="status">
              {total !== null ? vacancyCountLine(total, filters.cityCodes.map(cityName)) : " "}
            </p>
            <select
              aria-label="Sort by"
              className={`${SELECT_CLASS} sm:w-48`}
              value={sort}
              onChange={(event) => update({ sort: event.target.value })}
            >
              {Object.entries(SORTS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {/* on phones the row is always there: it ends with the Filters button (decision 61) */}
          {(chips.length > 0 || phone) && (
            <div className="flex flex-wrap items-center gap-2">
              {chips.length > 0 && (
                <ul aria-label="Active filters" className="flex flex-wrap gap-2">
                  {chips.map((chip) => (
                    <li key={chip.key}>
                      <Chip label={chip.label} onRemove={chip.remove}>
                        {chip.label}
                      </Chip>
                    </li>
                  ))}
                </ul>
              )}
              {phone ? (
                <FiltersSheet activeCount={chips.length} onClear={clearAll} resultLabel={total !== null ? `Show ${vacancies(total)}` : "Show vacancies"}>
                  <JobFilters filters={filters} facets={facets} provinces={provinces.data ?? []} onChange={update} inSheet />
                </FiltersSheet>
              ) : (
                <Button variant="ghost" size="sm" onClick={clearAll}>
                  Clear all
                </Button>
              )}
            </div>
          )}

          {jobs.data?.meta?.hasSkills === false && (
            <p className="flex items-start gap-2 text-body text-muted-foreground">
              <Info className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              Upload a resume with your skills to see jobs recommended for you.
            </p>
          )}

          {profile.isPending || jobs.isPending ? (
            <div className={GRID} aria-busy="true">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-48 w-full rounded-xl" />
              ))}
            </div>
          ) : jobs.isError ? (
            <EmptyState
              icon={AlertCircle}
              title="Jobs could not be loaded"
              description={jobs.error.message}
              action={<Button onClick={() => jobs.refetch()}>Try again</Button>}
            />
          ) : rows.length === 0 ? (
            emptyState()
          ) : grouped ? (
            <div className="flex flex-col gap-6 sm:gap-8">
              {recommendedRows.length > 0 && <JobGroup id="jobs-recommended" title="Recommended for you" jobs={recommendedRows} />}
              {otherRows.length > 0 && <JobGroup id="jobs-other" title="Other jobs" jobs={otherRows} />}
            </div>
          ) : (
            <div className={GRID}>
              {rows.map((job) => (
                <JobCard key={job.vacancyId} job={job} />
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
