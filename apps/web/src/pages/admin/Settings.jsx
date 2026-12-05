import { ArrowRight, Library } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/PageHeader";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GoogleCalendarTab } from "@/features/calendar/GoogleCalendarTab";
import { InterviewDefaultsTab } from "@/features/calendar/InterviewDefaultsTab";
import { EmailLogTab } from "@/features/email/EmailLogTab";
import { EmailTemplatesTab } from "@/features/email/EmailTemplatesTab";
import { ReapplyRulesTab } from "@/features/reapply/ReapplyRulesTab";
import { JobRolesCard } from "@/features/templates/JobRolesCard";
import { TemplatesCard } from "@/features/templates/TemplatesCard";

// Only the tabs that work now: Job roles and skills (51), Reapply rules (52), Google Calendar and Interview defaults
// (53), Email templates and Email log (55 remainder). There are no placeholder tabs.
const TABS = [
  { value: "job-roles", label: "Job roles and skills" },
  { value: "reapply", label: "Reapply rules" },
  { value: "calendar", label: "Google Calendar" },
  { value: "interview-defaults", label: "Interview defaults" },
  { value: "email-templates", label: "Email templates" },
  { value: "email-log", label: "Email log" },
];

function JobRolesTab() {
  return (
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
  );
}

/**
 * System Settings (p8 layout; HR and admin, A14), /admin/settings?tab=job-roles | reapply | calendar | interview-defaults |
 * email-templates | email-log (decision 55 remainder; the log keeps its filters, e.g. applicationId, in the address).
 * "Job roles and skills": job roles, vacancy templates, the Skills Bank link. "Reapply rules" (decision 52, p9).
 * "Google Calendar" and "Interview defaults" (decision 53, p8). Google's OAuth redirect lands here with
 * ?tab=calendar&calendar=connected | error&reason=…: read once, then removed from the address.
 */
export default function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get("tab")) ? params.get("tab") : TABS[0].value;
  const [callback] = useState(() =>
    params.get("calendar") ? { result: params.get("calendar"), reason: params.get("reason") } : null,
  );

  const announced = useRef(false); // one toast, also under StrictMode
  useEffect(() => {
    if (!callback || announced.current) return;
    announced.current = true;
    if (callback.result === "connected") toast.success("Google Calendar connected.");
    setParams({ tab: "calendar" }, { replace: true });
  }, [callback, setParams]);

  return (
    <>
      <PageHeader title="System Settings" />
      <Tabs value={tab} onValueChange={(value) => setParams({ tab: value }, { replace: true })} className="mb-6">
        <TabsList aria-label="Settings">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === "reapply" ? (
        <ReapplyRulesTab />
      ) : tab === "calendar" ? (
        <GoogleCalendarTab callback={callback} />
      ) : tab === "interview-defaults" ? (
        <InterviewDefaultsTab />
      ) : tab === "email-templates" ? (
        <EmailTemplatesTab />
      ) : tab === "email-log" ? (
        <EmailLogTab />
      ) : (
        <JobRolesTab />
      )}
    </>
  );
}
