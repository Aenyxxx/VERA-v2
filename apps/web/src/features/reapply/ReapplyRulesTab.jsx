import { REAPPLY_SCOPE_LABELS } from "@vera/shared";
import { History } from "lucide-react";
import { useState } from "react";

import { DataTable } from "@/components/shared/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { useReapplyRules } from "./api";
import { ReapplyRuleDialog } from "./ReapplyRuleDialog";
import { waitText } from "./summary";

/**
 * System Settings → Reapply rules (decision 52, p9; HR and admin, A14). The default rule first, then every client
 * (its own rule, or "Default rule"). Edit rule opens the panel. Replaces the fixed 1-year block (decision 5).
 */
export function ReapplyRulesTab() {
  const rules = useReapplyRules();
  const [editing, setEditing] = useState(null);
  const data = rules.data
    ? [
        { key: "default", companyId: null, companyName: "Default (all other clients)", rule: rules.data.default, isDefault: true },
        ...rules.data.companies.map((c) => ({ key: c.companyId, ...c, rule: c.rule ?? rules.data.default, hasOwnRule: Boolean(c.rule) })),
      ]
    : [];

  const columns = [
    {
      accessorKey: "companyName",
      header: "Client",
      cell: ({ row }) => (
        <span className="flex flex-wrap items-center gap-2 font-semibold text-heading">
          {row.original.companyName}
          {!row.original.isDefault && !row.original.hasOwnRule && <Badge variant="secondary">Default rule</Badge>}
        </span>
      ),
    },
    { id: "wait", header: "Reapply after", cell: ({ row }) => waitText(row.original.rule) },
    { id: "appliesTo", header: "Applies to", cell: ({ row }) => REAPPLY_SCOPE_LABELS[row.original.rule.appliesTo] },
    { id: "early", header: "Early reapply", cell: ({ row }) => (row.original.rule.allowEarly ? "Allowed" : "Off") },
    {
      id: "edit",
      header: () => <span className="sr-only">Edit</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <Button variant="secondary" size="sm" aria-label={`Edit rule: ${row.original.companyName}`} onClick={() => setEditing(row.original)}>
          Edit rule
        </Button>
      ),
    },
  ];

  return (
    <section aria-labelledby="reapply-title" className="flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <div>
        <h2 id="reapply-title" className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
          <History className="size-5 text-primary" aria-hidden="true" />
          Reapply rules
        </h2>
        <p className="mt-1 text-body-sm text-muted-foreground">
          How long an applicant waits before applying again to the same client. Each new vacancy copies its client's rule.
        </p>
      </div>
      <DataTable
        bare
        columns={columns}
        data={data}
        pageSize={50}
        isLoading={rules.isPending}
        isError={rules.isError}
        onRetry={() => rules.refetch()}
        empty={{ title: "No rules yet" }}
      />
      {editing && <ReapplyRuleDialog key={editing.key} target={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
