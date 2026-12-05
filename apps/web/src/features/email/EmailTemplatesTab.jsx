import { Mail } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DataTable } from "@/components/shared/DataTable";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useEmailTemplates, useSetEmailTemplateStatus } from "./api";
import { EmailTemplateDialog } from "./EmailTemplateDialog";
import { turnedOffMessage } from "./messages";

/**
 * System Settings → Email templates (decision 55 remainder; A14 HR and admin; A20). One row per applicant notice type
 * that is emailed: Edit the wrapper text, or turn the email Off / On (each asks first). Off = no email for that type;
 * the in-app notice stays, and emails of that type still waiting are not sent.
 */
export function EmailTemplatesTab() {
  const templates = useEmailTemplates();
  const setStatus = useSetEmailTemplateStatus();
  const [editing, setEditing] = useState(null);
  const [toggling, setToggling] = useState(null);

  function confirmToggle() {
    const isActive = !toggling.isActive;
    setStatus.mutate(
      { templateKey: toggling.templateKey, isActive },
      {
        onSuccess: (result) => {
          toast.success(isActive ? "Email turned on." : turnedOffMessage(result.pendingNotSent));
          setToggling(null);
        },
      },
    );
  }

  const columns = [
    { accessorKey: "label", header: "Notice", cell: ({ row }) => <span className="font-semibold text-heading">{row.original.label}</span> },
    { accessorKey: "subject", header: "Subject", cell: ({ row }) => <span className="block max-w-56 truncate">{row.original.subject}</span> },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => (
        <span className={cn("rounded-md px-2 py-0.5 text-label-sm font-semibold", row.original.isActive ? TONE_CLASSES.success : TONE_CLASSES.neutral)}>
          {row.original.isActive ? "Active" : "Off"}
        </span>
      ),
    },
    {
      accessorKey: "updatedAt",
      header: "Last edited",
      cell: ({ row }) =>
        row.original.isDefault && !row.original.updatedByName ? (
          <span className="text-muted-foreground">Default text</span>
        ) : (
          <span className="text-body-sm">
            {formatDateTime(row.original.updatedAt)}
            {row.original.updatedByName ? ` · ${row.original.updatedByName}` : ""}
          </span>
        ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" aria-label={`Edit the ${row.original.label} email`} onClick={() => setEditing(row.original)}>
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${row.original.isActive ? "Turn off" : "Turn on"} the ${row.original.label} email`}
            onClick={() => {
              setStatus.reset();
              setToggling(row.original);
            }}
          >
            {row.original.isActive ? "Turn off" : "Turn on"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 text-body-sm text-muted-foreground">
        <Mail className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        Each email repeats the notice the applicant sees in VERA. Edit the text around it; the notice itself and the footer are fixed.
      </p>
      <DataTable
        columns={columns}
        data={templates.data ?? []}
        pageSize={30}
        isLoading={templates.isPending}
        isError={templates.isError}
        onRetry={() => templates.refetch()}
        empty={{ title: "No email templates" }}
      />
      {editing && <EmailTemplateDialog key={editing.templateKey} template={editing} onClose={() => setEditing(null)} />}
      {toggling && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setToggling(null)}
          title={toggling.isActive ? `Turn off the "${toggling.label}" email?` : `Turn on the "${toggling.label}" email?`}
          description={
            toggling.isActive
              ? "Applicants stop getting this email; the notice in VERA stays. Emails of this type still waiting to be sent will not be sent."
              : "Applicants get this email again for new notices. Emails skipped while it was off are not sent."
          }
          confirmLabel={toggling.isActive ? "Turn off" : "Turn on"}
          destructive={toggling.isActive}
          pending={setStatus.isPending}
          error={setStatus.error?.message}
          onConfirm={confirmToggle}
        />
      )}
    </div>
  );
}
