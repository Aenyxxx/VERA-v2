import { useLocation } from "react-router-dom";

import { AppShell } from "./AppShell";
import { APPLICANT_BOTTOM_NAV, APPLICANT_NAV } from "./navigation";

// The sidebar (and the phone bottom bar, decision 61) stays disabled until the profile is confirmed (APP_FLOW §1.2).
export function ApplicantLayout() {
  const { pathname } = useLocation();
  return <AppShell items={APPLICANT_NAV} bottomItems={APPLICANT_BOTTOM_NAV} navDisabled={pathname === "/applicant/setup"} />;
}
