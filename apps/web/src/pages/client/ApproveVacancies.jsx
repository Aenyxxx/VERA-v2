import { CLIENT_APPROVAL_STATUS as CA, CLIENT_TABS } from "@vera/shared";
import { useSearchParams } from "react-router-dom";

import { PageHeader } from "@/components/shared/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useClientVacancies, useClientVacancy } from "@/features/client-vacancies/api";
import { VacancyDetailPanel } from "@/features/client-vacancies/VacancyDetailPanel";
import { VacancyList } from "@/features/client-vacancies/VacancyList";
import { useMediaQuery } from "@/lib/useMediaQuery";

const TAB_VALUES = CLIENT_TABS.map((t) => t.status);
const COUNT_KEYS = { [CA.PENDING]: "pending", [CA.APPROVED]: "approved", [CA.CHANGES_REQUESTED]: "changesRequested" };
const NARROW_QUERY = "(max-width: 1023.98px)"; // below lg: the list, then the detail with Back to list

/**
 * "Approve job vacancies" (decision 59; client-approve-vacancies.pdf): the client's only page. Tabs Needs approval ·
 * Approved · Sent back with counts, the list, and the selected vacancy's detail. The URL holds ?tab=&vacancyId=; a
 * notice link (/client?vacancyId=…) without a tab opens the tab of that vacancy's state. Phones: the list first, the
 * detail with Back to list.
 */
export default function ApproveVacancies() {
  const [params, setParams] = useSearchParams();
  const narrow = useMediaQuery(NARROW_QUERY);
  const vacancyId = params.get("vacancyId");
  const linked = useClientVacancy(vacancyId);
  const tabParam = params.get("tab");
  const tab = TAB_VALUES.includes(tabParam)
    ? tabParam
    : TAB_VALUES.includes(linked.data?.approvalStatus)
      ? linked.data.approvalStatus
      : CA.PENDING;

  const list = useClientVacancies(tab);
  const firstId = list.data?.data[0]?.vacancyId;
  const selectedId = vacancyId ?? (narrow ? null : firstId);
  const detail = useClientVacancy(selectedId);
  const counts = list.data?.meta.counts;

  const go = (next) => setParams(next, { replace: true });
  const showList = !narrow || !vacancyId;
  const showDetail = Boolean(selectedId) && (!narrow || Boolean(vacancyId));

  return (
    <>
      <PageHeader
        title="Approve job vacancies"
        description="Confiable Manpower Solutions prepared these vacancies for you. Check each one before it is published."
      />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {showList && (
          <section aria-label="Job vacancies" className="overflow-hidden rounded-xl bg-card shadow-card ring-1 ring-border/80">
            <Tabs value={tab} onValueChange={(value) => go({ tab: value })}>
              <TabsList aria-label="Vacancies by approval" className="w-full justify-start overflow-x-auto px-3 pt-3">
                {CLIENT_TABS.map((t) => (
                  <TabsTrigger key={t.status} value={t.status} className="flex-none">
                    {counts ? `${t.tab} · ${counts[COUNT_KEYS[t.status]]}` : t.tab}
                  </TabsTrigger>
                ))}
              </TabsList>
              {CLIENT_TABS.map((t) => (
                <TabsContent key={t.status} value={t.status} className="mt-2 border-t border-border">
                  <VacancyList tab={t.status} query={list} selectedId={selectedId} onSelect={(id) => go({ tab, vacancyId: id })} />
                </TabsContent>
              ))}
            </Tabs>
            <p className="border-t border-border bg-surface-subtle px-4 py-3 text-body-sm text-muted-foreground">
              You can only see and approve job vacancies here. Applicants and interviews are handled by the agency.
            </p>
          </section>
        )}
        {showDetail && (
          <VacancyDetailPanel
            query={detail}
            onBack={narrow ? () => go({ tab }) : undefined}
            onDecided={() => go({ tab: CA.PENDING })}
          />
        )}
      </div>
    </>
  );
}
