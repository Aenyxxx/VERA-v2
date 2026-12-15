// Sidebar destinations (UI_GUIDELINES §5). Competencies stay deferred (ROADMAP §6). User Management is back (Phase 4,
// decision 19); since decision 59 HR sees it too (Client accounts tab; the Staff accounts tab stays admin only). The
// Application Board (v2 decision 58) has no item since decision 71: it is the Board view of Endorsement Management
// (item 81: of each vacancy's endorsement page). Applicant Management has no item since decision 74 (11 items).
// Skills Bank (v2 decision 50, A13), then Recruitment Reports (decision 34; real data
// since decision 57), then System Settings (v2 decision 51, p8; HR and admin, A14), always the last item.
// Item 75 (adviser revision): System Settings left the list (10 items); it is the gear beside Log out (STAFF_SETTINGS).
import {
  BarChart3,
  BriefcaseBusiness,
  Building2,
  ClipboardCheck,
  FileSearch,
  FileText,
  Handshake,
  House,
  LayoutDashboard,
  Library,
  Settings,
  UserCog,
  UserRound,
  UsersRound,
} from "lucide-react";

export const ADMIN_NAV = [
  { label: "Dashboard", to: "/admin", icon: LayoutDashboard, end: true },
  { label: "Company List", to: "/admin/companies", icon: Building2 },
  { label: "Job Vacancies", to: "/admin/vacancies", icon: BriefcaseBusiness },
  { label: "Resume Screening", to: "/admin/screening", icon: FileSearch },
  { label: "Interview Assessment", to: "/admin/interviews", icon: ClipboardCheck },
  { label: "Endorsement Management", to: "/admin/endorsements", icon: Handshake }, // item 81: the list; each vacancy's page has List | Board
  { label: "Applicant Pool", to: "/admin/talent-pool", icon: UsersRound },
  { label: "User Management", to: "/admin/users", icon: UserCog }, // decision 59: HR and admin (tabs inside)
  { label: "Skills Bank", to: "/admin/skills", icon: Library }, // decision 50 Part A (A13; HR and admin, A14)
  { label: "Recruitment Reports", to: "/admin/reports", icon: BarChart3 },
];

// Item 75: System Settings (decision 51, p8; HR and admin, A14) as the sidebar's gear button beside Log out, not a list
// item. The label is the header's page context on /admin/settings; the button itself says "System settings".
export const STAFF_SETTINGS = { label: "System Settings", to: "/admin/settings", icon: Settings };

/** The items this role may see: an item with `roles` is shown only to those roles. */
export function navFor(items, role) {
  return items.filter((item) => !item.roles || item.roles.includes(role));
}

// Item 76 (adviser revision): no "My Applications" item (A12) or "Applications" tab any more. The My applications card
// stays on My Profile, and an old /applicant#my-applications link still scrolls to it (pages/applicant/Dashboard.jsx).
export const APPLICANT_NAV = [
  { label: "My Profile", to: "/applicant", icon: UserRound, end: true },
  { label: "Job Vacancies", to: "/applicant/jobs", icon: BriefcaseBusiness },
  { label: "My Documents", to: "/applicant/documents", icon: FileText },
];

// Decision 61 (mockup p15): the phone bottom tab bar, below md. The drawer keeps every item. Staff "Endorsements"
// (decision 71) replaces decision 58's "Board" tab in the same slot: Endorsement Management opens on its Board view.
export const APPLICANT_BOTTOM_NAV = [
  { label: "Profile", to: "/applicant", icon: UserRound, end: true },
  { label: "Jobs", to: "/applicant/jobs", icon: BriefcaseBusiness },
  { label: "Documents", to: "/applicant/documents", icon: FileText },
];

// Decision 59 (client-approve-vacancies.pdf): a client account has one page, "Approve job vacancies". One item, so no
// phone bottom bar (ClientLayout passes none); the drawer still holds it.
export const CLIENT_NAV = [{ label: "Job Vacancies", to: "/client", icon: BriefcaseBusiness, end: true }];

export const STAFF_BOTTOM_NAV = [
  { label: "Home", to: "/admin", icon: House, end: true },
  { label: "Screening", to: "/admin/screening", icon: FileSearch },
  { label: "Endorsements", to: "/admin/endorsements", icon: Handshake },
  { label: "Reports", to: "/admin/reports", icon: BarChart3 },
];

/**
 * Whether a nav item is the current place: on its path (`end` = exact, otherwise also its sub-pages). The query and
 * the hash do not count. Item 76: with My Applications gone no item has a hash, so the hash rule (A12) was removed;
 * My Profile is current on /applicant with or without #my-applications.
 */
export function isNavItemActive(item, { pathname }) {
  return item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`);
}

/** Label for the header's page context: the nav item that owns the current path (detail pages keep the parent). */
export function pageContextFor(pathname, items) {
  if (pathname.endsWith("/notifications")) return "Notifications";
  if (pathname === "/applicant/setup") return "Set up your profile";
  const match = items
    .filter((item) => (item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return match?.label ?? "";
}
