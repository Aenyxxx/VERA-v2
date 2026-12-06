import { AppShell } from "./AppShell";
import { CLIENT_NAV } from "./navigation";

// Decision 59 (client-approve-vacancies.pdf): the client shell. The sidebar has only Job Vacancies; no phone bottom bar
// (one item: the drawer holds it). The header bell opens /client/notifications.
export function ClientLayout() {
  return <AppShell items={CLIENT_NAV} />;
}
