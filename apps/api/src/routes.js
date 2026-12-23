// Mounts every module router under /api. Each area applies authenticate/requireRole once.
import { ROLES, STAFF_ROLES } from "@vera/shared";
import { Router } from "express";

import { authenticate } from "./middleware/authenticate.js";
import { requireClientCompany } from "./middleware/requireClientCompany.js";
import { requireRole } from "./middleware/requireRole.js";
import { applicantProfileRouter } from "./modules/applicant-profile/applicant-profile.routes.js";
import { applicantsRouter } from "./modules/applicants/applicants.routes.js";
import { applicationsRouter } from "./modules/applications/applications.routes.js";
import { boardRouter } from "./modules/board/board.routes.js";
import { calendarCallbackRouter, calendarRouter, interviewDefaultsRouter } from "./modules/calendar/calendar.routes.js";
import { clientAccountsRouter } from "./modules/client-accounts/client-accounts.routes.js";
import { clientVacanciesRouter } from "./modules/client-vacancies/client-vacancies.routes.js";
import { companiesRouter } from "./modules/companies/companies.routes.js";
import { clientLogoRouter, staffLogoRouter } from "./modules/company-logos/company-logos.routes.js";
import { competenciesRouter, competencyProfileRouter } from "./modules/competencies/competencies.routes.js";
import { emailLogRouter } from "./modules/email-log/email-log.routes.js";
import { emailFooterRouter, emailTemplatesRouter } from "./modules/email-templates/email-templates.routes.js";
import { consentsRouter } from "./modules/consents/consents.routes.js";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes.js";
import { dataVersionsRouter } from "./modules/data-versions/data-versions.routes.js";
import { documentRequestsRouter, documentsRouter } from "./modules/documents/documents.routes.js";
import { earlyReapplyRouter } from "./modules/early-reapply/early-reapply.routes.js";
import { endorsementsRouter } from "./modules/endorsements/endorsements.routes.js";
import { employmentRouter } from "./modules/employment/employment.routes.js";
import { evaluationsRouter } from "./modules/evaluations/evaluations.routes.js";
import { extractedRouter, skillLookupRouter } from "./modules/extracted/extracted.routes.js";
import { geoRouter } from "./modules/geo/geo.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { adminInterviewsRouter, applicantInterviewsRouter } from "./modules/interviews/interviews.routes.js";
import { adminInvitationsRouter } from "./modules/invitations/invitations.routes.js";
import { jobRolesRouter } from "./modules/job-roles/job-roles.routes.js";
import { meRouter } from "./modules/me/me.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { passwordResetRouter } from "./modules/password-reset/password-reset.routes.js";
import { adminPhotoRouter, applicantPhotoRouter } from "./modules/photos/photos.routes.js";
import { publicVacanciesRouter } from "./modules/public-vacancies/public-vacancies.routes.js";
import { reapplyRulesRouter } from "./modules/reapply-rules/reapply-rules.routes.js";
import { reportsRouter } from "./modules/reports/reports.routes.js";
import { adminRankingRouter } from "./modules/ranking/ranking.routes.js";
import { adminRematchRouter, applicantOffersRouter } from "./modules/rematch/rematch.routes.js";
import { resumesRouter } from "./modules/resumes/resumes.routes.js";
import { scoreSheetRouter } from "./modules/score-sheet/score-sheet.routes.js";
import { screeningRouter } from "./modules/screening/screening.routes.js";
import { skillCategoriesRouter, skillsRouter } from "./modules/skills/skills.routes.js";
import { templatesRouter } from "./modules/templates/templates.routes.js";
import { usersRouter } from "./modules/users/users.routes.js";
import { vacanciesRouter } from "./modules/vacancies/vacancies.routes.js";

export const routes = Router();

routes.use("/health", healthRouter); // public
// Items 93 + 94: Forgot password, public (nobody is signed in); the service checks role and status at every step.
routes.use("/auth/password-reset", passwordResetRouter);
routes.use("/me", meRouter);
routes.use("/notifications", authenticate, requireRole(...Object.values(ROLES)), notificationsRouter); // every role, own feed only
routes.use("/geo", authenticate, requireRole(...Object.values(ROLES)), geoRouter); // decision 46: PSGC lists, any signed-in role

// Applicant area (TRD §6.2)
const applicant = Router();
applicant.use(authenticate, requireRole(ROLES.APPLICANT));
applicant.use("/resume", resumesRouter);
applicant.use("/profile/photo", applicantPhotoRouter); // decision 48: PUT/DELETE photo, GET own signed URL
applicant.use("/profile", applicantProfileRouter);
applicant.use("/employment", employmentRouter); // decision 45: Employment history (GET, PUT reasons + gap notes, decision 66)
applicant.use("/extracted", extractedRouter); // decision 44: the confirmed skills (GET only since decision 66)
applicant.use("/skills", skillLookupRouter); // decision 50 Part B: POST /lookup (chip labels)
applicant.use("/documents", documentsRouter);
applicant.use("/document-requests", documentRequestsRouter); // FR-DOC-03 action items
applicant.use("/vacancies", publicVacanciesRouter); // agency-branded: never company fields (rule 4)
applicant.use("/applications", applicationsRouter); // apply + status panel: never company fields either
// Decision 37B: no applicant endorsement confirm/decline routes (Notify is information only).
applicant.use("/interviews", applicantInterviewsRouter); // S13 / decision 37A: job title only, the link of a set interview
applicant.use("/offers", applicantOffersRouter); // S17 rematch offer accept/decline (job title only)
applicant.use("/consents", consentsRouter); // decision 42 / A8: talent-pool opt-in (evidence in consent_record)
routes.use("/applicant", applicant);

// Decision 59: client area (role client; never staff, never applicant). requireClientCompany loads the account's one
// company; every client query is scoped to req.clientCompany.companyId. The bell uses /notifications above.
const clientArea = Router();
clientArea.use(authenticate, requireRole(ROLES.CLIENT), requireClientCompany);
clientArea.use("/vacancies", clientVacanciesRouter); // "Approve job vacancies": list, detail, approve, request changes
clientArea.use("/company/logo", clientLogoRouter); // item 82: GET the signed link of the client's OWN company logo
routes.use("/client", clientArea);

// Decision 53: Google OAuth redirect. It carries no bearer token, so ONLY this GET is mounted before the admin area;
// the one-time state minted for an authenticated admin protects it (modules/calendar). Every other calendar route is
// inside the admin area below.
routes.use("/admin/integrations/google/callback", calendarCallbackRouter);

// Admin / HR area (TRD §6.3)
const admin = Router();
admin.use(authenticate, requireRole(...STAFF_ROLES));
admin.use("/dashboard", dashboardRouter); // tile counts + upcoming interviews (S18, read-only)
admin.use("/applicants", applicantsRouter); // Applicant Management list (S18) + account status (decision 39-4)
admin.use("/applicants", adminPhotoRouter); // /:applicantId/photo/url (decision 48)
admin.use("/applicants", earlyReapplyRouter); // /:applicantId/reapply, /:applicantId/reapply-exceptions (decision 52)
admin.use("/users", requireRole(ROLES.ADMIN), usersRouter); // User Management, admin only (decision 19)
admin.use("/client-accounts", clientAccountsRouter); // decision 59: client accounts (HR and admin)
admin.use("/companies", staffLogoRouter); // item 82: GET /logos, PUT / DELETE /:id/logo (before /:id below)
admin.use("/companies", companiesRouter);
admin.use("/skills", skillsRouter); // decision 50 Part A: Skills Bank (HR and admin, A14)
admin.use("/skill-categories", skillCategoriesRouter);
admin.use("/job-roles", jobRolesRouter); // decision 51: Settings → Job roles and skills (HR and admin)
admin.use("/vacancy-templates", templatesRouter); // decision 51: templates for New vacancy (p14)
admin.use("/reapply-rules", reapplyRulesRouter); // decision 52: Settings → Reapply rules (HR and admin)
admin.use("/integrations/google", calendarRouter); // decision 53: Google Calendar tab (connect / disconnect: admin only)
admin.use("/interview-defaults", interviewDefaultsRouter); // decision 53: Interview defaults tab (HR and admin)
admin.use("/email-templates", emailTemplatesRouter); // decision 55 remainder: Email templates tab (HR and admin, A14)
admin.use("/email-footer", emailFooterRouter); // item 65: the footer under every email, same tab (HR and admin)
admin.use("/email-log", emailLogRouter); // decision 55 remainder: Email log tab + CSV export (HR and admin)
admin.use("/reports", reportsRouter); // decision 57: Recruitment Reports + CSV export (HR and admin, read-only)
admin.use("/board", boardRouter); // decision 58: Application board (HR and admin, read-only; moves use the existing routes)
admin.use("/competencies", competenciesRouter);
admin.use("/competency-profile", competencyProfileRouter); // decision 54 (p10): HR and admin edit the profile (A14)
admin.use("/vacancies", vacanciesRouter);
admin.use("/vacancies", adminRankingRouter); // /:id/ranking, /:id/notify (S15)
admin.use("/vacancies", adminInvitationsRouter); // /:id/invitations, /:id/pool-matching (Phase 3)
admin.use(screeningRouter); // /screening, /applications/:id, /resumes|documents/:id/verification, /document-requests
admin.use(dataVersionsRouter); // decision 44: /applications/:id/history[/resume-url] (Resume history, p6)
admin.use(adminInterviewsRouter); // /interviewers, /interviews (S13)
admin.use(evaluationsRouter); // /applications/:id/evaluation[/reuse] (S14)
admin.use(endorsementsRouter); // /endorsements, /endorsement-items/:id/outcome, /advance, /training-failed (S16, decision 37C)
admin.use(scoreSheetRouter); // decision 56: /applications/:id/score-sheet[.pdf] (HR and admin only, A16; applicants 403)
admin.use(adminRematchRouter); // /pool (S17; manual rematch removed 39-2; account control moved to /applicants, 39-4)
routes.use("/admin", admin);
