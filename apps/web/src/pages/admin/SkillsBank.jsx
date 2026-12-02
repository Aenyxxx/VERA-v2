import { BookOpen, BriefcaseBusiness, FileUp, Layers, Plus, Search, Unlink } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { DataTable } from "@/components/shared/DataTable";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { MetricTile } from "@/components/shared/MetricTile";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSkillCategories, useSkills, useSkillsSummary } from "@/features/skills/api";
import { ImportSkillsDialog } from "@/features/skills/ImportSkillsDialog";
import { SkillPanel } from "@/features/skills/SkillPanel";
import { useDebounce } from "@/hooks/useDebounce";

const PAGE_SIZE = 20;
const STATUSES = { all: "All skills", active: "Active", inactive: "Inactive" };

function columnsFor(open) {
  return [
    {
      accessorKey: "name",
      header: "Skill",
      cell: ({ row }) => (
        <div className="flex min-w-48 flex-col">
          <span className="font-semibold text-heading">{row.original.name}</span>
          {row.original.aliases.length > 0 && (
            <span className="text-body-sm text-muted-foreground">Also read as: {row.original.aliases.join(", ")}</span>
          )}
        </div>
      ),
    },
    { accessorKey: "categoryName", header: "Category" },
    {
      accessorKey: "vacancyCount",
      header: "Used by vacancies",
      cell: ({ row }) =>
        row.original.vacancyCount === 0 ? (
          <span className="text-muted-foreground">Not used</span>
        ) : (
          <span>
            <span className="font-semibold tabular">{row.original.vacancyCount}</span>
            {row.original.jobTitles.length > 0 && <span className="text-muted-foreground"> · {row.original.jobTitles.join(", ")}</span>}
          </span>
        ),
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => (row.original.isActive ? "Active" : <Badge variant="secondary">Inactive</Badge>),
    },
    {
      id: "edit",
      header: () => <span className="sr-only">Edit</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <Button variant="secondary" size="sm" aria-label={`Edit ${row.original.name}`} onClick={() => open(row.original.skillId)}>
          Edit
        </Button>
      ),
    },
  ];
}

/**
 * Skills Bank (decision 50 Part A, p7; HR and admin, A14): the standard skills list vacancies pick from. Tiles, a
 * searchable list (name or "Also read as" wording; category and status filters; the server pages it), the skill side
 * panel at /admin/skills/:id (or /new), and Import list. Part B (with decision 44) adds the applicant counts, the talent
 * pool column and the unmapped resume terms.
 */
export default function SkillsBank() {
  const navigate = useNavigate();
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const urlSearch = params.get("search") ?? "";
  const categoryId = params.get("category") ?? "";
  const status = STATUSES[params.get("status")] ? params.get("status") : "all";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "", 10) || 1);

  const [search, setSearch] = useState(urlSearch);
  const [importing, setImporting] = useState(false);
  const debouncedSearch = useDebounce(urlSearch.trim());
  const skills = useSkills({ search: debouncedSearch, categoryId, status, page, pageSize: PAGE_SIZE });
  const summary = useSkillsSummary();
  const categories = useSkillCategories();
  const rows = skills.data?.data ?? [];
  const meta = skills.data?.meta;

  function update(changes, { replace = false } = {}) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, String(value));
          else next.delete(key);
        }
        return next;
      },
      { replace },
    );
  }
  const keep = params.toString() ? `?${params}` : "";
  const openSkill = (skillId) => navigate(`/admin/skills/${skillId}${keep}`);
  const closePanel = () => navigate(`/admin/skills${keep}`);

  const first = meta ? (meta.page - 1) * meta.pageSize + 1 : 0;
  const last = meta ? first + rows.length - 1 : 0;
  const tile = (key) => (summary.isPending ? "…" : (summary.data?.[key] ?? "—"));

  return (
    <>
      <PageHeader
        title="Skills Bank"
        actions={
          <>
            <Button variant="secondary" onClick={() => setImporting(true)}>
              <FileUp aria-hidden="true" />
              Import list
            </Button>
            <Button onClick={() => navigate(`/admin/skills/new${keep}`)}>
              <Plus aria-hidden="true" />
              Add skill
            </Button>
          </>
        }
      />

      <section aria-label="Skills bank summary" className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricTile label="Skills in the bank" value={tile("activeSkills")} icon={BookOpen} />
        <MetricTile label="Categories" value={tile("categories")} icon={Layers} tone="neutral" />
        <MetricTile label="Vacancies using them" value={tile("vacanciesUsing")} icon={BriefcaseBusiness} tone="success" />
        <MetricTile label="Vacancies not linked to the bank" value={tile("vacanciesNotLinked")} icon={Unlink} tone="warning" />
      </section>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative w-full sm:max-w-md">
          <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search skill or wording"
            placeholder="Search skill or wording"
            className="pl-11"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              update({ search: event.target.value, page: null }, { replace: true });
            }}
          />
        </div>
        <select
          aria-label="Category"
          className={`${SELECT_CLASS} sm:w-56`}
          value={categoryId}
          onChange={(event) => update({ category: event.target.value, page: null })}
        >
          <option value="">All categories</option>
          {(categories.data ?? []).map((c) => (
            <option key={c.categoryId} value={c.categoryId}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Status"
          className={`${SELECT_CLASS} sm:w-44`}
          value={status}
          onChange={(event) => update({ status: event.target.value === "all" ? null : event.target.value, page: null })}
        >
          {Object.entries(STATUSES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <DataTable
        columns={columnsFor(openSkill)}
        data={rows}
        pageSize={PAGE_SIZE}
        isLoading={skills.isPending}
        isError={skills.isError}
        onRetry={() => skills.refetch()}
        isFiltered={Boolean(debouncedSearch || categoryId || status !== "all")}
        empty={{ title: "No skills yet", description: "Add a skill or import a list to start the bank." }}
        footer={
          rows.length > 0 && (
            <>
              <span className="tabular">
                Showing {first}–{last} of {meta.total}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1 || skills.isPlaceholderData} onClick={() => update({ page: page - 1 })}>
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={last >= meta.total || skills.isPlaceholderData}
                  onClick={() => update({ page: page + 1 })}
                >
                  Next
                </Button>
              </div>
            </>
          )
        }
      />

      <SkillPanel open={Boolean(id)} skillId={id && id !== "new" ? id : null} onClose={closePanel} />
      <ImportSkillsDialog open={importing} onClose={() => setImporting(false)} />
    </>
  );
}
