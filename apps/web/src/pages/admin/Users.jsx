import { ROLES } from "@vera/shared";
import { useSearchParams } from "react-router-dom";

import { PageHeader } from "@/components/shared/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApplicantAccountsTab } from "@/features/users/ApplicantAccountsTab";
import { ClientAccountsTab } from "@/features/users/ClientAccountsTab";
import { StaffAccountsTab } from "@/features/users/StaffAccountsTab";
import { useMe } from "@/hooks/useMe";

const STAFF = "staff";
const CLIENTS = "clients";
const APPLICANTS = "applicants";

/**
 * User Management (decision 19; decision 59: HR and admin). One "User Management" heading, then the tabs under it, with
 * the tab in the URL: the admin sees **Staff accounts** (the decision 19 page, admin only; the default), **Client
 * accounts** (?tab=clients) and **Applicant accounts** (?tab=applicants, item 80); HR sees **Client accounts** (the
 * default) and **Applicant accounts**. The Staff accounts tab is never rendered for HR, so GET /api/admin/users (admin
 * only) is never called, and ?tab=staff still shows the client accounts. Changing the tab keeps only `tab` in the
 * address (the other tab's search and filters are dropped); the default tab has no `tab` param.
 */
export default function Users() {
  const { data: me } = useMe(); // loaded by RequireAuth / RequireRole before this renders
  const [params, setParams] = useSearchParams();
  const isAdmin = me?.role === ROLES.ADMIN;
  const tabs = isAdmin ? [STAFF, CLIENTS, APPLICANTS] : [CLIENTS, APPLICANTS];
  const tab = tabs.includes(params.get("tab")) ? params.get("tab") : tabs[0];

  return (
    <>
      <PageHeader title="User Management" />
      <Tabs value={tab} onValueChange={(value) => setParams(value === tabs[0] ? {} : { tab: value }, { replace: true })}>
        <TabsList aria-label="Account type" className="mb-2">
          {isAdmin && <TabsTrigger value={STAFF}>Staff accounts</TabsTrigger>}
          <TabsTrigger value={CLIENTS}>Client accounts</TabsTrigger>
          <TabsTrigger value={APPLICANTS}>Applicant accounts</TabsTrigger>
        </TabsList>
        {isAdmin && (
          <TabsContent value={STAFF}>
            <StaffAccountsTab />
          </TabsContent>
        )}
        <TabsContent value={CLIENTS}>
          <ClientAccountsTab />
        </TabsContent>
        <TabsContent value={APPLICANTS}>
          <ApplicantAccountsTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
