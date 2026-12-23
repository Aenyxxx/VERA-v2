// Route map (APP_FLOW §1, sprint scope). Guards: RequireAuth → RequireRole → (applicant) RequireProfile. Decision 59: a
// client account has its own branch (/client); RequireRole sends every role away from another role's pages to its home.
// Placeholder pages say which roadmap slice builds them; each slice swaps in its real page.
import { ROLES, STAFF_ROLES } from "@vera/shared";
import { Navigate } from "react-router-dom";

import { AdminLayout } from "@/layouts/AdminLayout";
import { ApplicantLayout } from "@/layouts/ApplicantLayout";
import { AuthLayout } from "@/layouts/AuthLayout";
import { ClientLayout } from "@/layouts/ClientLayout";
import AuthCallback from "@/pages/auth/AuthCallback";
import ForgotPassword from "@/pages/auth/ForgotPassword";
import Login from "@/pages/auth/Login";
import SignUp from "@/pages/auth/SignUp";
import Dashboard from "@/pages/applicant/Dashboard";
import Documents from "@/pages/applicant/Documents";
import JobDetailPage from "@/pages/applicant/JobDetailPage";
import Jobs from "@/pages/applicant/Jobs";
import Setup from "@/pages/applicant/Setup";
import Companies from "@/pages/admin/Companies";
import CompetencyProfile from "@/pages/admin/CompetencyProfile";
import AdminDashboard from "@/pages/admin/Dashboard";
import EndorsementPrint from "@/pages/admin/EndorsementPrint";
import Endorsements from "@/pages/admin/Endorsements";
import EndorsementVacancy from "@/pages/admin/EndorsementVacancy";
import InterviewEvaluation from "@/pages/admin/InterviewEvaluation";
import Interviews from "@/pages/admin/Interviews";
import Screening from "@/pages/admin/Screening";
import ReportPrint from "@/pages/admin/ReportPrint";
import Reports from "@/pages/admin/Reports";
import ResumeHistory from "@/pages/admin/ResumeHistory";
import ScheduleInterview from "@/pages/admin/ScheduleInterview";
import ScoreSheet from "@/pages/admin/ScoreSheet";
import ScreeningVacancy from "@/pages/admin/ScreeningVacancy";
import Settings from "@/pages/admin/Settings";
import SkillsBank from "@/pages/admin/SkillsBank";
import TalentPool from "@/pages/admin/TalentPool";
import Users from "@/pages/admin/Users";
import Vacancies from "@/pages/admin/Vacancies";
import VacancyDetail from "@/pages/admin/VacancyDetail";
import VacancyEdit from "@/pages/admin/VacancyEdit";
import ApproveVacancies from "@/pages/client/ApproveVacancies";
import NotFound from "@/pages/NotFound";
import Notifications from "@/pages/Notifications";
import { BoardRedirect } from "@/routes/BoardRedirect";
import { RedirectIfSignedIn } from "@/routes/RedirectIfSignedIn";
import { RequireAuth } from "@/routes/RequireAuth";
import { RequireNoProfile, RequireProfile } from "@/routes/RequireProfile";
import { RequireRole } from "@/routes/RequireRole";
import { RootRedirect } from "@/routes/RootRedirect";

export const routes = [
  {
    element: <AuthLayout />,
    children: [
      {
        element: <RedirectIfSignedIn />,
        children: [
          { path: "/login", element: <Login /> },
          { path: "/signup", element: <SignUp /> },
          { path: "/forgot-password", element: <ForgotPassword /> }, // items 93 + 94 (admin and applicant accounts)
        ],
      },
      { path: "/auth/callback", element: <AuthCallback /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      { path: "/", element: <RootRedirect /> },
      {
        element: <RequireRole roles={[ROLES.APPLICANT]} />,
        children: [
          {
            element: <ApplicantLayout />,
            children: [
              { element: <RequireNoProfile />, children: [{ path: "/applicant/setup", element: <Setup /> }] },
              {
                element: <RequireProfile />,
                children: [
                  { path: "/applicant", element: <Dashboard /> },
                  { path: "/applicant/jobs", element: <Jobs /> },
                  { path: "/applicant/jobs/:vacancyId", element: <JobDetailPage /> },
                  { path: "/applicant/documents", element: <Documents /> },
                  // decision 66: Review extracted details is removed (skills change only at the review after an upload)
                  { path: "/applicant/review", element: <Navigate to="/applicant" replace /> },
                  { path: "/applicant/notifications", element: <Notifications /> },
                ],
              },
            ],
          },
        ],
      },
      {
        element: <RequireRole roles={STAFF_ROLES} />,
        children: [
          {
            element: <AdminLayout />,
            children: [
              { path: "/admin", element: <AdminDashboard /> },
              { path: "/admin/companies", element: <Companies /> },
              { path: "/admin/companies/:id", element: <Companies /> },
              { path: "/admin/vacancies", element: <Vacancies /> },
              { path: "/admin/vacancies/new", element: <VacancyEdit /> },
              { path: "/admin/vacancies/:id", element: <VacancyDetail /> },
              { path: "/admin/vacancies/:id/edit", element: <VacancyEdit /> },
              // decision 74: Applicant Management is removed; item 80: old links open User Management → Applicant accounts
              // (decision 74 sent them to the board)
              { path: "/admin/applicants", element: <Navigate to="/admin/users?tab=applicants" replace /> },
              { path: "/admin/applicants/:id", element: <Navigate to="/admin/users?tab=applicants" replace /> },
              { path: "/admin/screening", element: <Screening /> },
              { path: "/admin/screening/:vacancyId", element: <ScreeningVacancy /> },
              { path: "/admin/screening/:vacancyId/:applicationId", element: <ScreeningVacancy /> },
              { path: "/admin/screening/:vacancyId/:applicationId/history", element: <ResumeHistory /> }, // decision 44 (p6)
              // decision 71: the Application board (58) moved into Endorsement Management; the old address redirects
              // (replace). Item 81: ?vacancyId=X → that vacancy's endorsement page (item 85: the board), else the list
              { path: "/admin/board", element: <BoardRedirect /> },
              // decision 53: the Schedule interview page (schedule / edit time / approve a reschedule)
              { path: "/admin/screening/:vacancyId/:applicationId/schedule", element: <ScheduleInterview mode="schedule" /> },
              { path: "/admin/interviews", element: <Interviews /> },
              // decision 54 (p10): the Competency profile, reached from Interview Assessment (HR and admin, A14); a static
              // segment, so it wins over /admin/interviews/:vacancyId
              { path: "/admin/interviews/competency-profile", element: <CompetencyProfile /> },
              { path: "/admin/interviews/:vacancyId", element: <Interviews /> },
              { path: "/admin/interviews/:vacancyId/:applicationId", element: <InterviewEvaluation /> },
              { path: "/admin/interviews/:vacancyId/:interviewId/edit", element: <ScheduleInterview mode="edit" /> },
              { path: "/admin/interviews/:vacancyId/:interviewId/approve", element: <ScheduleInterview mode="approve" /> },
              { path: "/admin/endorsements", element: <Endorsements /> }, // item 81: the vacancy list (no view tabs)
              { path: "/admin/endorsements/:vacancyId", element: <EndorsementVacancy /> }, // item 85: the board (no List; any query replaces itself)
              { path: "/admin/talent-pool", element: <TalentPool /> },
              // decision 50 Part A: Skills Bank (HR and admin); :id opens the skill panel ("new" = add a skill)
              { path: "/admin/skills", element: <SkillsBank /> },
              { path: "/admin/skills/:id", element: <SkillsBank /> },
              { path: "/admin/reports", element: <Reports /> }, // decision 57: report builder + CSV export, HR and admin
              { path: "/admin/settings", element: <Settings /> }, // decision 51 (p8): System Settings, HR and admin
              { path: "/admin/notifications", element: <Notifications /> },
              // Phase 4 (decision 19); decision 59: HR and admin. The page shows HR only the Client accounts tab (the Staff
              // accounts tab and its API stay admin only). Item 80: both roles also get the Applicant accounts tab.
              { path: "/admin/users", element: <Users /> },
            ],
          },
          // S16: the printable endorsement has no admin layout, so Print → Save as PDF shows only the document.
          { path: "/admin/endorsements/:vacancyId/print/:endorsementId", element: <EndorsementPrint /> },
          // Decision 56 (p11): the competency score sheet, also without the admin layout (Print shows only the sheet).
          { path: "/admin/interviews/:vacancyId/:applicationId/score-sheet", element: <ScoreSheet /> },
          // Decision 64: the printable report (any type; the Deployed one with names), also without the admin layout.
          { path: "/admin/reports/print", element: <ReportPrint /> },
        ],
      },
      {
        // Decision 59: a client account (one company) sees only "Approve job vacancies" and its notifications.
        element: <RequireRole roles={[ROLES.CLIENT]} />,
        children: [
          {
            element: <ClientLayout />,
            children: [
              { path: "/client", element: <ApproveVacancies /> },
              { path: "/client/notifications", element: <Notifications /> },
            ],
          },
        ],
      },
    ],
  },
  { path: "*", element: <NotFound /> },
];
