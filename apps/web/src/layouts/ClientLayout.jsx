import { useClientCompanyLogo } from "@/features/companies/logo";

import { AppShell } from "./AppShell";
import { CLIENT_NAV } from "./navigation";

// Decision 59 (client-approve-vacancies.pdf): the client shell. The sidebar has only Job Vacancies; no phone bottom bar
// (one item: the drawer holds it). The header bell opens /client/notifications.
// Item 82: the header avatar shows the client's own company logo (read-only; the initials without one). It is loaded
// here, in the client-only layout, so the shared header never imports logo code (rule 4: the applicant shell uses it).
export function ClientLayout() {
  const logo = useClientCompanyLogo();
  return <AppShell items={CLIENT_NAV} avatarUrl={logo.data ?? null} />;
}
