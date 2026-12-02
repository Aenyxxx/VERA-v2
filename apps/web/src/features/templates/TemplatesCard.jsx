import { LayoutTemplate, Plus, Search } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DataTable } from "@/components/shared/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompetencies } from "@/features/vacancies/api";
import { useDebounce } from "@/hooks/useDebounce";

import { useJobRoles, useSetTemplateStatus, useTemplates } from "./api";
import { TemplateDialog } from "./TemplateDialog";

/**
 * Vacancy templates (decision 51, Settings → Job roles and skills; p14 "Manage templates"): list with search, add,
 * edit and deactivate / activate. A template pre-fills New vacancy; it never holds a company, slots or a status.
 */
export function TemplatesCard() {
  const [search, setSearch] = useState("");
  const debounced = useDebounce(search.trim());
  const templates = useTemplates({ search: debounced, status: "all" });
  const roles = useJobRoles("active");
  const rubric = useCompetencies();
  const setStatus = useSetTemplateStatus();
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = add, id = edit
  const [toggling, setToggling] = useState(null); // the template whose status changes
  const [error, setError] = useState("");

  const columns = [
    {
      accessorKey: "name",
      header: "Template",
      cell: ({ row }) => (
        <div className="flex min-w-48 flex-col">
          <span className="font-semibold text-heading">{row.original.name}</span>
          {row.original.jobDescription && <span className="line-clamp-1 text-body-sm text-muted-foreground">{row.original.jobDescription}</span>}
        </div>
      ),
    },
    {
      accessorKey: "jobRoleName",
      header: "Job role",
      cell: ({ row }) => (
        <span>
          {row.original.jobRoleName}
          {!row.original.jobRoleActive && <span className="text-muted-foreground"> (inactive)</span>}
        </span>
      ),
    },
    { accessorKey: "skillCount", header: "Skills", cell: ({ row }) => <span className="tabular">{row.original.skillCount}</span> },
    {
      accessorKey: "usageCount",
      header: "Used",
      cell: ({ row }) => <span className="tabular">{`${row.original.usageCount} ${row.original.usageCount === 1 ? "time" : "times"}`}</span>,
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => (row.original.isActive ? "Active" : <Badge variant="secondary">Inactive</Badge>),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" aria-label={`Edit ${row.original.name}`} onClick={() => setEditing(row.original.templateId)}>
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${row.original.isActive ? "Deactivate" : "Activate"} ${row.original.name}`}
            onClick={() => {
              setError("");
              setToggling(row.original);
            }}
          >
            {row.original.isActive ? "Deactivate" : "Activate"}
          </Button>
        </div>
      ),
    },
  ];

  function confirmStatus() {
    const isActive = !toggling.isActive;
    setStatus.mutate(
      { templateId: toggling.templateId, isActive },
      {
        onSuccess: () => {
          toast.success(isActive ? "Template activated" : "Template deactivated");
          setToggling(null);
        },
        onError: (err) => setError(err.message),
      },
    );
  }

  return (
    <section aria-labelledby="templates-title" className="flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="templates-title" className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
          <LayoutTemplate className="size-5 text-primary" aria-hidden="true" />
          Vacancy templates
        </h2>
        <Button onClick={() => setEditing(null)} disabled={!roles.data || !rubric.data}>
          <Plus aria-hidden="true" />
          Add template
        </Button>
      </div>
      <div className="relative sm:max-w-md">
        <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
        <Input
          type="search"
          className="pl-11"
          aria-label="Search templates"
          placeholder="Search template or job role"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <DataTable
        bare
        columns={columns}
        data={templates.data ?? []}
        pageSize={20}
        isLoading={templates.isPending}
        isError={templates.isError}
        onRetry={() => templates.refetch()}
        isFiltered={Boolean(debounced)}
        empty={{ title: "No templates yet", description: "Add a template so HR can start a vacancy from it on New vacancy." }}
      />
      {editing !== undefined && roles.data && rubric.data && (
        <TemplateDialog open templateId={editing} jobRoles={roles.data} rubric={rubric.data} onClose={() => setEditing(undefined)} />
      )}
      {toggling && (
        <ConfirmDialog
          open
          onOpenChange={(next) => !next && setToggling(null)}
          title={`${toggling.isActive ? "Deactivate" : "Activate"} ${toggling.name}?`}
          description={
            toggling.isActive
              ? "It is no longer offered on New vacancy. Vacancies made from it keep their values."
              : "It is offered on New vacancy again."
          }
          confirmLabel={toggling.isActive ? "Deactivate" : "Activate"}
          pending={setStatus.isPending}
          error={error}
          onConfirm={confirmStatus}
        />
      )}
    </section>
  );
}
