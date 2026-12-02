import { BriefcaseBusiness, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DataTable } from "@/components/shared/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { useJobRoles, useSaveJobRole, useSetJobRoleStatus } from "./api";

const clean = (text) => text.trim().replace(/\s+/g, " ");

/**
 * Job roles (decision 51, Settings → Job roles and skills): add, rename, deactivate / activate. Every new vacancy has
 * one; decisions 47 and 57 filter and report by it. There is no delete: a deactivated role is no longer offered for new
 * vacancies and templates, and the ones that use it keep it. Each change asks first (decision 49).
 */
export function JobRolesCard() {
  const roles = useJobRoles("all");
  const [draft, setDraft] = useState("");
  const [action, setAction] = useState(null); // { kind: "add" | "rename" | "status", role?, name? }
  const [error, setError] = useState("");
  const add = useSaveJobRole(null);
  const rename = useSaveJobRole(action?.kind === "rename" ? action.role.jobRoleId : null);
  const setStatus = useSetJobRoleStatus();

  function open(next) {
    setError("");
    setAction(next);
  }
  const done = (message) => () => {
    toast.success(message);
    setAction(null);
    if (action.kind === "add") setDraft("");
  };
  const failed = (err) => setError(err.message);

  function confirmAction() {
    if (action.kind === "add") add.mutate(action.name, { onSuccess: done(`Job role "${action.name}" added`), onError: failed });
    if (action.kind === "rename") rename.mutate(clean(action.name), { onSuccess: done("Job role renamed"), onError: failed });
    if (action.kind === "status") {
      const isActive = !action.role.isActive;
      setStatus.mutate(
        { jobRoleId: action.role.jobRoleId, isActive },
        { onSuccess: done(isActive ? "Job role activated" : "Job role deactivated"), onError: failed },
      );
    }
  }

  const columns = [
    { accessorKey: "name", header: "Job role", cell: ({ row }) => <span className="font-semibold text-heading">{row.original.name}</span> },
    { accessorKey: "templateCount", header: "Templates", cell: ({ row }) => <span className="tabular">{row.original.templateCount}</span> },
    { accessorKey: "vacancyCount", header: "Vacancies", cell: ({ row }) => <span className="tabular">{row.original.vacancyCount}</span> },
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
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Rename ${row.original.name}`}
            onClick={() => open({ kind: "rename", role: row.original, name: row.original.name })}
          >
            Rename
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${row.original.isActive ? "Deactivate" : "Activate"} ${row.original.name}`}
            onClick={() => open({ kind: "status", role: row.original })}
          >
            {row.original.isActive ? "Deactivate" : "Activate"}
          </Button>
        </div>
      ),
    },
  ];

  const pending = add.isPending || rename.isPending || setStatus.isPending;
  const dialog = !action
    ? null
    : action.kind === "add"
      ? { title: `Add the job role ${action.name}?`, description: "It can be chosen for new vacancies and templates right away.", confirmLabel: "Add job role" }
      : action.kind === "rename"
        ? {
            title: `Rename ${action.role.name}`,
            description: "Vacancies and templates that use this role show the new name.",
            confirmLabel: "Save name",
          }
        : action.role.isActive
          ? {
              title: `Deactivate ${action.role.name}?`,
              description: "It is no longer offered for new vacancies and templates. Vacancies and templates that use it keep it.",
              confirmLabel: "Deactivate",
            }
          : { title: `Activate ${action.role.name}?`, description: "It can be chosen for new vacancies and templates again.", confirmLabel: "Activate" };

  return (
    <section aria-labelledby="job-roles-title" className="flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <h2 id="job-roles-title" className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
        <BriefcaseBusiness className="size-5 text-primary" aria-hidden="true" />
        Job roles
      </h2>
      <form
        noValidate
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          const name = clean(draft);
          if (name) open({ kind: "add", name });
        }}
      >
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="new-job-role">New job role</Label>
          <Input id="new-job-role" maxLength={100} placeholder="e.g. Store Crew" value={draft} onChange={(e) => setDraft(e.target.value)} />
        </div>
        <Button type="submit" disabled={!clean(draft)}>
          <Plus aria-hidden="true" />
          Add job role
        </Button>
      </form>
      <DataTable
        bare
        columns={columns}
        data={roles.data ?? []}
        pageSize={20}
        isLoading={roles.isPending}
        isError={roles.isError}
        onRetry={() => roles.refetch()}
        empty={{ title: "No job roles yet", description: "Add the roles the agency recruits for, e.g. Cashier or Store Crew." }}
      />
      {dialog && (
        <ConfirmDialog
          open
          onOpenChange={(next) => !next && setAction(null)}
          title={dialog.title}
          description={dialog.description}
          confirmLabel={dialog.confirmLabel}
          pending={pending}
          confirmDisabled={action.kind === "rename" && !clean(action.name ?? "")}
          error={error}
          onConfirm={confirmAction}
        >
          {action.kind === "rename" && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rename-job-role">Job role name</Label>
              <Input
                id="rename-job-role"
                maxLength={100}
                value={action.name}
                onChange={(e) => setAction({ ...action, name: e.target.value })}
              />
            </div>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}
