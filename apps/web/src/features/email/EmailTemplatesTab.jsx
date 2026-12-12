import { Mail } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DataTable } from "@/components/shared/DataTable";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useEmailFooter, useEmailTemplates, useSetEmailTemplateStatus } from "./api";
import { EmailFooterDialog, FOOTER_SAMPLE_TYPE } from "./EmailFooterDialog";
import { EmailTemplateDialog } from "./EmailTemplateDialog";
import { turnedOffMessage } from "./messages";

/** Item 65: the footer under every email, with who last changed it, and Edit footer. */
function FooterCard({ footer, onEdit }) {
  return (
    <section aria-labelledby="email-footer-title" className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="email-footer-title" className="font-heading text-body font-bold text-heading">
          Footer (under every email)
        </h3>
        <Button variant="secondary" size="sm" disabled={!footer.data} onClick={onEdit}>
          Edit footer
        </Button>
      </div>
      {footer.isPending ? (
        <Skeleton className="h-12 w-full" aria-busy="true" />
      ) : footer.isError ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-body-sm text-error">
          The footer could not be loaded.
          <Button variant="secondary" size="sm" onClick={() => footer.refetch()}>
            Try again
          </Button>
        </p>
      ) : (
        <>
          <pre aria-label="Current footer" className="rounded-md bg-surface-subtle p-3 font-sans text-body-sm whitespace-pre-wrap text-text">
            {footer.data.footer}
          </pre>
          <p className="text-body-sm text-muted-foreground">
            {footer.data.updatedAt
              ? `Last edited ${formatDateTime(footer.data.updatedAt)}${footer.data.updatedByName ? ` · ${footer.data.updatedByName}` : ""}`
              : "Default text"}
          </p>
        </>
      )}
    </section>
  );
}

/**
 * System Settings → Email templates (decision 55 remainder; A14 HR and admin; A20). One row per applicant notice type
 * that is emailed: Edit the wrapper text, or turn the email Off / On (each asks first). Off = no email for that type;
 * the in-app notice stays, and emails of that type still waiting are not sent. Item 65: the footer card above the table.
 */
export function EmailTemplatesTab() {
  const templates = useEmailTemplates();
  const footer = useEmailFooter();
  const setStatus = useSetEmailTemplateStatus();
  const [editing, setEditing] = useState(null);
  const [editingFooter, setEditingFooter] = useState(false);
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
        Each email repeats the notice the applicant sees in VERA. Edit the text around it and the footer; the notice itself is written by
        VERA.
      </p>
      <FooterCard footer={footer} onEdit={() => setEditingFooter(true)} />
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
      {editingFooter && footer.data && (
        <EmailFooterDialog
          footer={footer.data}
          sample={templates.data?.find((t) => t.templateKey === FOOTER_SAMPLE_TYPE)}
          onClose={() => setEditingFooter(false)}
        />
      )}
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
