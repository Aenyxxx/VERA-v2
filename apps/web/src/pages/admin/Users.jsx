import { ROLES } from "@vera/shared";
import { useSearchParams } from "react-router-dom";

import { PageHeader } from "@/components/shared/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClientAccountsTab } from "@/features/users/ClientAccountsTab";
import { StaffAccountsTab } from "@/features/users/StaffAccountsTab";
import { useMe } from "@/hooks/useMe";

const STAFF = "staff";
const CLIENTS = "clients";

/**
 * User Management (decision 19; decision 59: HR and admin). One "User Management" heading, then: the admin sees two
 * tabs under it, **Staff accounts** (the decision 19 page, admin only) and **Client accounts**, with the tab in the URL
 * (?tab=clients, default staff); HR sees only the Client accounts body, without tabs. The Staff accounts tab is never
 * rendered for HR, so GET /api/admin/users (admin only) is never called, and ?tab=staff still shows the client accounts.
 */
export default function Users() {
  const { data: me } = useMe(); // loaded by RequireAuth / RequireRole before this renders
  const [params, setParams] = useSearchParams();
  const isAdmin = me?.role === ROLES.ADMIN;
  const tab = params.get("tab") === CLIENTS ? CLIENTS : STAFF;

  return (
    <>
      <PageHeader title="User Management" />
      {isAdmin ? (
        <Tabs value={tab} onValueChange={(value) => setParams(value === CLIENTS ? { tab: CLIENTS } : {}, { replace: true })}>
          <TabsList aria-label="Account type" className="mb-2">
            <TabsTrigger value={STAFF}>Staff accounts</TabsTrigger>
            <TabsTrigger value={CLIENTS}>Client accounts</TabsTrigger>
          </TabsList>
          <TabsContent value={STAFF}>
            <StaffAccountsTab />
          </TabsContent>
          <TabsContent value={CLIENTS}>
            <ClientAccountsTab />
          </TabsContent>
        </Tabs>
      ) : (
        <ClientAccountsTab />
      )}
    </>
  );
}
