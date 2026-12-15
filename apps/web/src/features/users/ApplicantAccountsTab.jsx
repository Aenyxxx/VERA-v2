import { ACCOUNT_STATUS } from "@vera/shared";
import { Search } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { DataTable } from "@/components/shared/DataTable";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { PhotoDisc } from "@/components/shared/PhotoDisc";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccountActionsMenu } from "@/features/applicants/AccountActionsMenu";
import { AccountDialog } from "@/features/applicants/AccountDialog";
import { useApplicants } from "@/features/applicants/api";
import { EarlyReapplyDialog } from "@/features/reapply/EarlyReapplyDialog";
import { useDebounce } from "@/hooks/useDebounce";

export const APPLICANT_PAGE_SIZE = 20;

/** The Application filter in the address (application=with|none) → the API's hasApplication. */
const APPLICATION = { with: true, none: false };

const DISC_CLASS = "flex size-9 shrink-0 items-center justify-center rounded-full bg-nav text-label-sm font-semibold text-white";

function CurrentApplication({ row }) {
  if (!row.vacancyId) return <span className="text-muted-foreground">Not applied to a job</span>;
  return (
    <div className="flex flex-col items-start gap-1">
      <Link to={`/admin/vacancies/${row.vacancyId}`} className="font-medium text-primary underline-offset-2 hover:underline">
        {row.jobTitle}
      </Link>
      <StatusBadge kind="application" value={row.status} />
    </div>
  );
}

function AccountCell({ row }) {
  const inactive = row.accountStatus === ACCOUNT_STATUS.INACTIVE;
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge className={TONE_CLASSES[inactive ? "neutral" : "success"]}>{inactive ? "Inactive" : "Active"}</Badge>
      {inactive && row.deactivationReason && (
        <span className="max-w-64 text-body-sm break-words text-muted-foreground">Reason: {row.deactivationReason}</span>
      )}
    </div>
  );
}

/**
 * User Management → Applicant accounts (item 80, adviser revision; HR and admin). Every applicant with a confirmed
 * profile (GET /api/admin/applicants, 20 per page, the latest update first): name, email, the current application (its
 * job links to the vacancy page, with its status) or "Not applied to a job", the account (Active / Inactive with HR's
 * reason) and the actions menu: Deactivate / Activate account (decision 39-4's dialog) and Early reapply (decision 52).
 * The search (q), the Account and Application filters and the page live in the address next to tab=applicants; a
 * search or filter change starts again at page 1. Phones get one card per applicant (decision 61) with a 44 px menu.
 */
export function ApplicantAccountsTab() {
  const [params, setParams] = useSearchParams();
  const filters = {
    q: params.get("q") ?? "",
    account: Object.values(ACCOUNT_STATUS).includes(params.get("account")) ? params.get("account") : "",
    application: Object.hasOwn(APPLICATION, params.get("application") ?? "") ? params.get("application") : "",
  };
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "", 10) || 1);
  const [search, setSearch] = useState(filters.q);
  const q = useDebounce(filters.q.trim());
  const list = useApplicants({
    search: q,
    account: filters.account,
    hasApplication: filters.application ? APPLICATION[filters.application] : null,
    page,
    pageSize: APPLICANT_PAGE_SIZE,
  });
  const [account, setAccount] = useState(null); // AccountDialog row
  const [early, setEarly] = useState(null); // EarlyReapplyDialog applicant
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  /** Sets (or clears) address params; the tab and the other params stay. */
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
  const filter = (key) => (event) => update({ [key]: event.target.value, page: null });

  const menu = (row, className) => <AccountActionsMenu card={row} onAccount={setAccount} onEarly={setEarly} className={className} />;
  const columns = [
    {
      id: "applicant",
      header: "Applicant",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <PhotoDisc as="span" name={row.original.applicantName} photoUrl={row.original.photoUrl} className={DISC_CLASS} />
          <span className="font-semibold text-heading">{row.original.applicantName}</span>
        </div>
      ),
    },
    {
      id: "email",
      header: "Email",
      enableSorting: false,
      cell: ({ row }) => <span className="text-body-sm break-all text-muted-foreground">{row.original.email}</span>,
    },
    { id: "application", header: "Current application", enableSorting: false, cell: ({ row }) => <CurrentApplication row={row.original} /> },
    { id: "account", header: "Account", enableSorting: false, cell: ({ row }) => <AccountCell row={row.original} /> },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => <div className="flex justify-end">{menu(row.original)}</div>,
    },
  ];

  const first = meta ? (meta.page - 1) * meta.pageSize + 1 : 0;
  const last = meta ? first + rows.length - 1 : 0;
  const paging = list.isPlaceholderData;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="applicant-search">Search</Label>
          <div className="relative">
            <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
            <Input
              id="applicant-search"
              type="search"
              placeholder="Name or email"
              className="pl-11"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                update({ q: event.target.value, page: null }, { replace: true });
              }}
            />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="applicant-account">Account</Label>
          <select id="applicant-account" className={SELECT_CLASS} value={filters.account} onChange={filter("account")}>
            <option value="">All</option>
            <option value={ACCOUNT_STATUS.ACTIVE}>Active</option>
            <option value={ACCOUNT_STATUS.INACTIVE}>Inactive</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="applicant-application">Application</Label>
          <select id="applicant-application" className={SELECT_CLASS} value={filters.application} onChange={filter("application")}>
            <option value="">All</option>
            <option value="with">With an application</option>
            <option value="none">Not applied to a job</option>
          </select>
        </div>
      </div>

      <DataTable
        columns={columns}
        mobileCard={(row) => (
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <PhotoDisc as="span" name={row.applicantName} photoUrl={row.photoUrl} className={DISC_CLASS} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold text-heading">{row.applicantName}</span>
                <span className="text-body-sm break-all text-muted-foreground">{row.email}</span>
              </div>
              {menu(row, "size-11 shrink-0")}
            </div>
            <CurrentApplication row={row} />
            <AccountCell row={row} />
          </div>
        )}
        data={rows}
        pageSize={APPLICANT_PAGE_SIZE}
        isLoading={list.isPending}
        isError={list.isError}
        onRetry={() => list.refetch()}
        isFiltered={Boolean(q || filters.account || filters.application)}
        empty={{ title: "No applicant accounts yet", description: "Applicants appear here once they finish their profile setup." }}
        footer={
          rows.length > 0 && (
            <>
              <span className="tabular">
                Showing {first}–{last} of {meta.total}
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1 || paging} onClick={() => update({ page: page - 1 })}>
                  Previous
                </Button>
                <Button variant="secondary" size="sm" disabled={last >= meta.total || paging} onClick={() => update({ page: page + 1 })}>
                  Next
                </Button>
              </div>
            </>
          )
        }
      />

      {account && <AccountDialog key={account.applicantId} row={account} onClose={() => setAccount(null)} />}
      {early && <EarlyReapplyDialog key={early.applicantId} applicant={early} onClose={() => setEarly(null)} />}
    </div>
  );
}
