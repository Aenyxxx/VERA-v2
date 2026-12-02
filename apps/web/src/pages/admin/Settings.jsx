import { ArrowRight, Library } from "lucide-react";
import { Link } from "react-router-dom";

import { PageHeader } from "@/components/shared/PageHeader";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { JobRolesCard } from "@/features/templates/JobRolesCard";
import { TemplatesCard } from "@/features/templates/TemplatesCard";

// Only the tabs that work now (decision 51). Decisions 52 (Reapply rules), 53 (Google Calendar, Interview defaults)
// and 55 (Email templates) add their own tabs here; there are no placeholder tabs.
const TABS = [{ value: "job-roles", label: "Job roles and skills" }];

/**
 * System Settings (p8 layout; HR and admin, A14), /admin/settings?tab=job-roles. "Job roles and skills": the job roles,
 * the vacancy templates New vacancy starts from (p14 "Manage templates" links here) and a link to the Skills Bank.
 */
export default function Settings() {
  const tab = TABS[0].value;
  return (
    <>
      <PageHeader title="System Settings" />
      <Tabs value={tab} className="mb-6">
        <TabsList aria-label="Settings">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-6">
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-5">
          <div className="xl:col-span-2">
            <JobRolesCard />
          </div>
          <div className="min-w-0 xl:col-span-3">
            <TemplatesCard />
          </div>
        </div>
        <Link
          to="/admin/skills"
          className="flex items-center justify-between gap-3 rounded-xl bg-surface-blue px-4 py-3 text-body font-semibold text-primary ring-1 ring-border/80 outline-none hover:ring-primary focus-visible:ring-3 focus-visible:ring-ring/40 sm:px-6"
        >
          <span className="flex items-center gap-2">
            <Library className="size-5" aria-hidden="true" />
            Manage skills in the Skills Bank
          </span>
          <ArrowRight className="size-5" aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}
