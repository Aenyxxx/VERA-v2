import { Building2, Eye, Pencil, Plus, Search } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DataTable } from "@/components/shared/DataTable";
import { PageHeader } from "@/components/shared/PageHeader";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompanies } from "@/features/companies/api";
import { CompanyAvatar } from "@/features/companies/CompanyAvatar";
import { CompanyDetailSheet } from "@/features/companies/CompanyDetailSheet";
import { CompanyFormDialog } from "@/features/companies/CompanyFormDialog";
import { useDebounce } from "@/hooks/useDebounce";

/**
 * Company Management (FR-COMP-01..03): searchable table, add/edit dialog, company detail dialog (decision 62).
 * The detail dialog follows the URL (/admin/companies/:id), so a company link can be shared and Back closes it.
 * Decision 70: after Add company succeeds, it offers the company's client account (Yes → User Management →
 * Add client account with the company chosen; Not now stays here).
 */
export default function Companies() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim());
  const companies = useCompanies(debouncedSearch);
  // form = null (closed) or { companyId } (null = add); the key resets the form each time it opens
  const [form, setForm] = useState(null);
  const [formKey, setFormKey] = useState(0);
  const [offer, setOffer] = useState(null); // decision 70: the company just added, until Yes / Not now

  function openForm(companyId = null) {
    setFormKey((key) => key + 1);
    setForm({ companyId });
  }

  const columns = [
    {
      id: "company",
      header: "Company",
      accessorFn: (row) => row.companyName,
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <CompanyAvatar name={row.original.companyName} companyId={row.original.companyId} />
          <div className="min-w-0">
            <p className="font-semibold text-heading">{row.original.companyName}</p>
            <p className="text-body-sm text-muted-foreground">{row.original.industry}</p>
          </div>
        </div>
      ),
    },
    { id: "contact", header: "Contact person", accessorFn: (row) => row.contactPersonName },
    {
      id: "email",
      header: "Email",
      accessorFn: (row) => row.contactEmail,
      cell: ({ row }) => <span className="text-muted-foreground">{row.original.contactEmail}</span>,
    },
    {
      // decision 59: the company's vacancies need its client's approval before they are published
      id: "clientApproval",
      header: "Client approval",
      accessorFn: (row) => (row.requiresClientApproval ? 1 : 0),
      cell: ({ row }) =>
        row.original.requiresClientApproval ? (
          <Badge className={TONE_CLASSES.info}>Required</Badge>
        ) : (
          <span className="text-muted-foreground">
            —<span className="sr-only">Not required</span>
          </span>
        ),
    },
    {
      id: "vacancies",
      header: "Vacancies",
      accessorFn: (row) => row.vacancyCount,
      cell: ({ row }) => <span className="tabular">{row.original.vacancyCount}</span>,
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary-pressed"
            aria-label={`View ${row.original.companyName}`}
            onClick={() => navigate(`/admin/companies/${row.original.companyId}`)}
          >
            <Eye aria-hidden="true" />
            View
          </Button>
          <Button variant="secondary" size="sm" aria-label={`Edit ${row.original.companyName}`} onClick={() => openForm(row.original.companyId)}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Company Management"
        actions={
          <Button onClick={() => openForm()}>
            <Plus aria-hidden="true" />
            Add company
          </Button>
        }
      />

      <div className="relative mb-4 max-w-md">
        <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-primary" aria-hidden="true" />
        <Input
          type="search"
          aria-label="Search company name"
          placeholder="Search company name"
          className="pl-11"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <DataTable
        columns={columns}
        data={companies.data?.data ?? []}
        isLoading={companies.isPending}
        isError={companies.isError}
        onRetry={companies.refetch}
        isFiltered={Boolean(debouncedSearch)}
        empty={{
          title: "No companies yet",
          description: "Add the first client company to start creating vacancies.",
          action: (
            <Button onClick={() => openForm()}>
              <Building2 aria-hidden="true" />
              Add company
            </Button>
          ),
        }}
      />

      <CompanyDetailSheet
        companyId={id}
        onClose={() => navigate("/admin/companies")}
        onEdit={(company) => openForm(company.companyId)}
      />

      {form && (
        <CompanyFormDialog
          key={formKey}
          open
          onOpenChange={(open) => !open && setForm(null)}
          companyId={form.companyId}
          onCreated={setOffer}
        />
      )}

      {offer && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setOffer(null)}
          title={`Create a client account for ${offer.companyName}?`}
          description={`Yes opens Add client account in User Management with ${offer.companyName} chosen. Nothing is created until you save it there; you can also add one later.`}
          confirmLabel="Yes"
          cancelLabel="Not now"
          onConfirm={() => navigate(`/admin/users?tab=clients&addFor=${encodeURIComponent(offer.companyId)}`)}
        />
      )}
    </>
  );
}
