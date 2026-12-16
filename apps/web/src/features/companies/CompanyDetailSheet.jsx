import {
  AlertCircle,
  Briefcase,
  BriefcaseBusiness,
  CalendarCheck,
  CircleCheck,
  ExternalLink,
  FileText,
  Globe,
  Mail,
  Pencil,
  Phone,
  Send,
  ShieldCheck,
  Tag,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DetailDialog } from "@/components/shared/DetailDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";

import { useCompany, useSetClientApproval } from "./api";
import { CompanyAvatar } from "./CompanyAvatar";
import { CompanyLogoCard } from "./CompanyLogoCard";

// FR-COMP-03 counts (definitions in PRD FR-COMP-03). Icons are decorative (design 05). Decision 40-1: no Awaiting
// client tile (the API still sends awaitingClient).
const COUNT_TILES = [
  { key: "vacancies", label: "Vacancies", icon: Briefcase },
  { key: "inAgencyInterview", label: "In agency interview", icon: CalendarCheck },
  { key: "hired", label: "Deployed", icon: CircleCheck }, // decision 37C: hired = Deployed
  { key: "endorsed", label: "Total endorsed", icon: Send },
];

// The icon sits inside the <dt> (a <dl> group may only hold dt/dd), positioned in the row's left gutter.
function Row({ icon: Icon, label, children }) {
  return (
    <div className="relative flex flex-col gap-0.5 pl-8">
      <dt className="text-label-sm text-muted-foreground">
        <Icon className="absolute top-0.5 left-0 size-5 text-primary" aria-hidden="true" />
        {label}
      </dt>
      <dd className="text-body wrap-anywhere text-heading">{children || "—"}</dd>
    </div>
  );
}

function InfoCard({ title, children }) {
  return (
    <section className="overflow-hidden rounded-xl bg-card shadow-card ring-1 ring-border/80">
      <h3 className="bg-surface-subtle px-4 py-3 font-heading text-body font-bold text-heading">{title}</h3>
      <dl className="flex flex-col gap-4 p-4">{children}</dl>
    </section>
  );
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Owner wording (decision 59): the toast after turning client approval off, from the PATCH response's withdrawn. */
function turnedOffMessage(withdrawn) {
  if (!withdrawn) return "Client approval turned off.";
  return `Client approval turned off. ${plural(withdrawn, "vacancy", "vacancies")} taken back.`;
}

/**
 * "Requires client approval" (decision 59; HR and admin): On / Off with Turn on / Turn off, each asking first; the
 * active client-account count with a link to User Management → Client accounts (decision 70: Add client account
 * opens there with this company chosen).
 */
function ClientApprovalCard({ company }) {
  const setFlag = useSetClientApproval(company.companyId);
  const [asking, setAsking] = useState(false);
  const on = company.requiresClientApproval;

  function confirm() {
    setFlag.mutate(!on, {
      onSuccess: (result) => {
        toast.success(on ? turnedOffMessage(result.withdrawn) : "Client approval turned on.");
        setAsking(false);
      },
    });
  }

  return (
    <InfoCard title="Client approval">
      <div className="relative flex flex-col gap-0.5 pl-8">
        <dt className="text-label-sm text-muted-foreground">
          <ShieldCheck className="absolute top-0.5 left-0 size-5 text-primary" aria-hidden="true" />
          Requires client approval
        </dt>
        <dd className="flex flex-wrap items-center justify-between gap-2">
          <Badge className={TONE_CLASSES[on ? "info" : "neutral"]}>{on ? "On" : "Off"}</Badge>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setFlag.reset();
              setAsking(true);
            }}
          >
            {on ? "Turn off" : "Turn on"}
          </Button>
        </dd>
      </div>
      <Row icon={UserRound} label="Client accounts">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="tabular">{plural(company.activeClientAccounts ?? 0, "active client account", "active client accounts")}</span>
          {/* decision 70: opens Add client account with this company chosen */}
          <Link
            to={`/admin/users?tab=clients&addFor=${encodeURIComponent(company.companyId)}`}
            className="font-semibold text-primary hover:underline"
          >
            Manage client accounts
          </Link>
        </span>
      </Row>
      {asking && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setAsking(false)}
          title={on ? `Turn off client approval for ${company.companyName}?` : `Turn on client approval for ${company.companyName}?`}
          description={
            on
              ? "Vacancies waiting for or approved by the client are taken back; the client is told in VERA."
              : `Vacancies of ${company.companyName} must be approved by the client before they are published. Published vacancies are not affected.`
          }
          confirmLabel={on ? "Turn off" : "Turn on"}
          pending={setFlag.isPending}
          error={setFlag.error?.message}
          onConfirm={confirm}
        />
      )}
    </InfoCard>
  );
}

function Details({ company, onEdit }) {
  return (
    <>
      <section aria-label="Summary" className="grid grid-cols-2 gap-3">
        {COUNT_TILES.map(({ key, label, icon: Icon }) => (
          <div key={key} className="flex flex-col gap-1 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80">
            <span className="mb-1 flex size-9 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <p className="font-heading text-metric font-extrabold text-heading tabular">{company.counts[key]}</p>
            <p className="text-body-sm font-medium text-muted-foreground">
              {label}
              {key === "vacancies" && ` (${company.counts.openVacancies} open)`}
            </p>
          </div>
        ))}
      </section>

      <InfoCard title="Company information">
        <Row icon={Tag} label="Industry">
          {company.industry}
        </Row>
        <Row icon={FileText} label="Description">
          {company.description}
        </Row>
        <Row icon={Globe} label="Website">
          {company.website && (
            <a
              href={company.website}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline"
            >
              {company.website.replace(/^https?:\/\//, "")}
              <ExternalLink className="ml-1 inline size-3.5 align-[-2px]" aria-hidden="true" />
            </a>
          )}
        </Row>
      </InfoCard>

      <InfoCard title="Contact person">
        <Row icon={UserRound} label="Name">
          {company.contactPersonName}
        </Row>
        <Row icon={BriefcaseBusiness} label="Position">
          {company.contactPersonPosition}
        </Row>
        <Row icon={Mail} label="Email">
          <a href={`mailto:${company.contactEmail}`} className="text-primary hover:underline">
            {company.contactEmail}
          </a>
        </Row>
        <Row icon={Phone} label="Contact number">
          {company.contactNumber && <span className="tabular">{company.contactNumber}</span>}
        </Row>
      </InfoCard>

      <CompanyLogoCard company={company} />

      <ClientApprovalCard company={company} />

      <Button variant="secondary" onClick={() => onEdit(company)} className="self-start">
        <Pencil aria-hidden="true" />
        Edit company
      </Button>
    </>
  );
}

/** Company detail dialog (FR-COMP-03): a large centered dialog, full screen on phones (decision 62; was a right drawer). */
export function CompanyDetailSheet({ companyId, onClose, onEdit }) {
  const company = useCompany(companyId);

  return (
    <DetailDialog
      open={Boolean(companyId)}
      onOpenChange={(open) => !open && onClose()}
      className="bg-background"
      header={
        <SheetHeader className="border-b border-border/70 bg-card px-4 py-4 pr-14 sm:px-6">
          <div className="flex items-center gap-3">
            {company.data && (
              <CompanyAvatar name={company.data.companyName} companyId={company.data.companyId} className="size-12 text-body" />
            )}
            <SheetTitle className="min-w-0 text-section-title font-bold wrap-anywhere text-heading">
              {company.data?.companyName ?? "Company details"}
            </SheetTitle>
          </div>
        </SheetHeader>
      }
    >
        <div className="flex flex-col gap-4 p-4 sm:p-6">
          {company.isPending && (
            <div className="flex flex-col gap-3" aria-busy="true">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          )}
          {company.isError && (
            <EmptyState
              icon={AlertCircle}
              title={company.error.status === 404 ? "Company not found" : "The company could not be loaded"}
              description={company.error.message}
              action={company.error.status !== 404 && <Button onClick={() => company.refetch()}>Try again</Button>}
            />
          )}
          {company.data && <Details company={company.data} onEdit={onEdit} />}
        </div>
    </DetailDialog>
  );
}
