import { useMe } from "@/hooks/useMe";

import { AppShell } from "./AppShell";
import { ADMIN_NAV, navFor, STAFF_BOTTOM_NAV, STAFF_SETTINGS } from "./navigation";

// Item 75: HR and the admin (the staff guard) get the System settings gear beside Log out.
export function AdminLayout() {
  const { data: me } = useMe(); // loaded by RequireAuth / RequireRole before this renders
  return <AppShell items={navFor(ADMIN_NAV, me?.role)} bottomItems={STAFF_BOTTOM_NAV} settingsItem={STAFF_SETTINGS} />;
}
