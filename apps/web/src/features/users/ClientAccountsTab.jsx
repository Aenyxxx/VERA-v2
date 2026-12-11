import { ACCOUNT_STATUS } from "@vera/shared";
import { Building2, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DataTable } from "@/components/shared/DataTable";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { initialsOf } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";

import { useClientAccounts, useSetClientAccountStatus } from "./api";
import { CreateClientDialog } from "./CreateClientDialog";
import { EditStaffDialog } from "./EditStaffDialog";

const STATUS_LOOK = {
  [ACCOUNT_STATUS.ACTIVE]: { label: "Active", tone: "success" },
  [ACCOUNT_STATUS.INACTIVE]: { label: "Inactive", tone: "neutral" },
};

/**
 * User Management → Client accounts (decision 59; HR and admin): the client accounts of every company, Add client
 * account, Edit (full name / password; never the email or the company), Deactivate / Activate with a confirm (the
 * same rules and texts as staff accounts, decision 19). A client signs in to approve its company's job vacancies only.
 * Decision 70: ?addFor=<companyId> (after Add company, or the company window's link) opens Add client account once with
 * that company chosen; it is read once, then removed from the address (replace), so a refresh or Back does not reopen it.
 */
export function ClientAccountsTab() {
  const accounts = useClientAccounts();
  const setStatus = useSetClientAccountStatus();
  const [params, setParams] = useSearchParams();
  const [addFor] = useState(() => params.get("addFor"));
  const [creating, setCreating] = useState(() => addFor !== null);
  const [createKey, setCreateKey] = useState(0);
  const [defaultCompanyId, setDefaultCompanyId] = useState(addFor ?? "");
  const [target, setTarget] = useState(null); // the row being activated or deactivated
  const [editing, setEditing] = useState(null); // the row being edited (name / password)
  const [editKey, setEditKey] = useState(0);

  const cleared = useRef(false); // once, also under StrictMode
  useEffect(() => {
    if (addFor === null || cleared.current) return;
    cleared.current = true;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("addFor");
        return next;
      },
      { replace: true },
    );
  }, [addFor, setParams]);

  function openCreate() {
    setDefaultCompanyId(""); // the page's own Add button starts with no company
    setCreateKey((key) => key + 1);
    setCreating(true);
  }

  function openEdit(row) {
    setEditKey((key) => key + 1);
    setEditing(row);
  }

  function openStatus(row) {
    setStatus.reset();
    setTarget(row);
  }

  const deactivating = target?.accountStatus === ACCOUNT_STATUS.ACTIVE;
  const name = target?.fullName || target?.email;

  function confirmStatus() {
    const accountStatus = deactivating ? ACCOUNT_STATUS.INACTIVE : ACCOUNT_STATUS.ACTIVE;
    setStatus.mutate(
      { userId: target.userId, accountStatus },
      {
        onSuccess: (result) => {
          if (accountStatus === ACCOUNT_STATUS.ACTIVE) toast.success(`${name} can sign in again`);
          else if (result.signInBlocked) toast.success(`${name} can no longer sign in`);
          else toast.warning(`${name} is deactivated in VERA, but the sign-in block failed. Press Deactivate again.`);
          setTarget(null);
        },
      },
    );
  }

  const columns = [
    {
      id: "name",
      header: "Name",
      accessorFn: (row) => row.fullName ?? row.email,
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-nav text-label-sm font-semibold text-white"
          >
            {initialsOf(row.original.fullName || row.original.email)}
          </span>
          <div className="flex min-w-40 flex-col">
            <p className="font-semibold text-heading">{row.original.fullName ?? "—"}</p>
            <p className="text-body-sm break-all text-muted-foreground">{row.original.email}</p>
          </div>
        </div>
      ),
    },
    {
      id: "company",
      header: "Company",
      accessorFn: (row) => row.companyName,
      cell: ({ getValue }) => <span className="font-medium text-heading">{getValue()}</span>,
    },
    {
      id: "status",
      header: "Status",
      accessorFn: (row) => row.accountStatus,
      cell: ({ row }) => {
        const look = STATUS_LOOK[row.original.accountStatus];
        return <Badge className={TONE_CLASSES[look.tone]}>{look.label}</Badge>;
      },
    },
    {
      id: "lastSignIn",
      header: "Last sign-in",
      accessorFn: (row) => row.lastSignInAt,
      cell: ({ row }) => <span className="tabular whitespace-nowrap">{row.original.lastSignInAt ? formatDateTime(row.original.lastSignInAt) : "Never"}</span>,
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex justify-end gap-2 whitespace-nowrap">
          <Button variant="secondary" size="sm" onClick={() => openEdit(row.original)}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
          <Button
            variant={row.original.accountStatus === ACCOUNT_STATUS.ACTIVE ? "destructive" : "secondary"}
            size="sm"
            onClick={() => openStatus(row.original)}
          >
            {row.original.accountStatus === ACCOUNT_STATUS.ACTIVE ? "Deactivate" : "Activate"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-body text-muted-foreground">
          Client accounts approve their own company's job vacancies. They see nothing else in VERA.
        </p>
        <Button onClick={openCreate} className="self-end sm:self-auto">
          <Plus aria-hidden="true" />
          Add client account
        </Button>
      </div>

      <DataTable
        columns={columns}
        data={accounts.data ?? []}
        isLoading={accounts.isPending}
        isError={accounts.isError}
        onRetry={accounts.refetch}
        empty={{
          title: "No client accounts",
          description: "Add a client account for a company that approves its job vacancies in VERA.",
          action: (
            <Button onClick={openCreate}>
              <Building2 aria-hidden="true" />
              Add client account
            </Button>
          ),
        }}
      />

      {creating && (
        <CreateClientDialog key={createKey} open={creating} onOpenChange={setCreating} defaultCompanyId={defaultCompanyId} />
      )}
      {editing && (
        <EditStaffDialog key={editKey} kind="client" account={editing} onOpenChange={(open) => !open && setEditing(null)} />
      )}

      {target && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setTarget(null)}
          title={deactivating ? `Deactivate ${name}?` : `Activate ${name}?`}
          description={
            deactivating
              ? `${name} can no longer sign in. Their past work stays in VERA.`
              : `${name} can sign in again with their current password.`
          }
          confirmLabel={deactivating ? "Deactivate" : "Activate"}
          destructive={deactivating}
          pending={setStatus.isPending}
          error={setStatus.error?.message}
          onConfirm={confirmStatus}
        />
      )}
    </>
  );
}
