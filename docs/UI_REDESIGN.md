# VERA — UI Redesign Reference

> The reference for every redesign tab. Read this instead of `docs/design/UI_RULES.pdf`; if they ever differ, the PDF wins.
> Behaviour, copy and what exists come from the [PRD](./PRD.md), [APP_FLOW](./APP_FLOW.md) and [UI_GUIDELINES](./UI_GUIDELINES.md) (§7 copy rules, §9 mockups vs process). Phase 0 (Oct 24, 2026) built §2 tokens and the §3 shell and shared components; pages follow one tab at a time.

---

## 1. Rules digest (UI_RULES.pdf, non-negotiable)

1. **Visual only.** No change to `apps/api`, `packages/shared` logic, `apps/svc`, `supabase/`, routes, data, API contracts, validation, workflows, statuses, roles, permissions, matching or scoring (SBERT, cosine, WSM, weights, thresholds, ranking).
2. **No new dependency.** Use what `apps/web/package.json` already has (Tailwind 4, shadcn/base-ui, lucide-react, Roboto + Montserrat via `@fontsource-variable`).
3. **Keep everything that exists:** every navigation item, label, heading, button text, field, column, action, status label, aria role and accessible name (tests query them). Keep event handlers, state, data bindings and form submissions.
4. **Add nothing that does not exist:** no fake data, no non-working buttons, no new metrics, charts, AI explanations, recommendations, notifications, statuses or empty-state actions. Only show values the app already calculates or stores.
5. **Matching is the visual centrepiece** where it already appears (Resume Screening, Ranking, scores): polished score badges and progress bars, restrained electric blue and cyan. Never add scores to pages that do not show them.
6. **ERD, DFD and Use Case Diagrams stay valid**: nothing here may require changing them.
7. **Names:** the app is **VERA — Virtual Employment and Recruitment Assistant** (the mockups' "Verified Evaluation and Recruitment Assistant" and "Confiable Recruitment and Employment System" are wrong). The `hired` status shows as **Deployed** (decision 37C).
8. **PRD wins over mockups** (UI_GUIDELINES §9). Where a mockup shows something VERA does not have, skip it and add it to §5.
9. **Accessibility:** text ≥ 4.5:1, control borders and focus rings ≥ 3:1, visible keyboard focus, 44px targets, no horizontal page scroll at phone width; dense HR tables stay usable.
10. **Tests:** run `pnpm --filter web test` and `pnpm lint` after every tab; fix only what the change broke, assertions at least as strict. Never claim a check passed without running it.

---

## 2. Tokens (`apps/web/src/index.css`)

Token **names** are the ones UI_GUIDELINES §2 introduced (pages and tests use them); Phase 0 changed their **values**.

### 2.1 Palette
| Token / class | Value | Use |
|---|---|---|
| `nav` (`--sidebar`) | **#0D1B2A** midnight navy | sidebar, avatar disc, headings |
| `navy-deep` | **#123A63** deep navy | sidebar gradient end |
| `nav-hover` | #1A2E45 | navy hover |
| `primary` | **#155EEF** electric blue (white text 5.4:1) | primary actions, active nav, links, focus ring |
| `primary-hover` / `primary-pressed` | #0F4FD6 / #0B3FB0 | button states |
| `primary-soft` | #E8F0FF | soft blue fills, selected rows, icon discs |
| `cyan` | **#22D3EE** | decorative accents only (gradients, underline, glow) — **never text on white** (1.8:1) |
| `brand-yellow` | **#FFCC00** Confiable yellow | short brand rules, logo area — decorative only |
| `background` / `surface-blue` | **#F3F8FF** workspace | page background, row hover |
| `surface-subtle` / `muted` | #EEF3FA | table header, neutral badge fill |
| `card` / `popover` | #FFFFFF | cards, dialogs, inputs |
| `heading` | #0D1B2A | titles |
| `text` / `foreground` | #1E293B slate-800 | body text |
| `muted-foreground` | #475569 slate-600 (7.6:1 on white) | supporting text, labels in tiles |
| `border` | #DCE5F2 | hairlines, card rings |
| `input` / `control-border` | #71839A (3.88:1) | input and select borders |
| `destructive` | #B42332 | destructive actions |

### 2.2 Status tones (`components/shared/tones.js` → `TONE_CLASSES`, class names fixed)
| Tone | Text | Soft fill | Contrast |
|---|---|---|---|
| success | #137A43 | #E3F6E9 | ≥ 4.5:1 |
| warning | #8A5300 | #FFF5DF | ≥ 4.5:1 |
| error | #B42332 | #FFE6E9 | ≥ 4.5:1 |
| info | #1D4ED8 | #E8F0FF | 5.9:1 |
| interview | #6F35B5 | #F0E7FF | ≥ 4.5:1 |
| neutral | #475569 | #EEF3FA | 6.8:1 |
| resume (ScoreChip) | #087B61 | #E0F7F1 | ≥ 4.5:1 |

### 2.3 Radius, spacing, shadows
- Radius: `sm` 6px (small controls), `md` 8px (buttons, inputs, badges), `lg` 12px (menus, toasts), `xl` 16px (cards, tables, dialogs, metric tiles, empty states).
- Spacing: Tailwind's 4px scale. Page padding 16px (phone) / 24px (≥ md); card padding 16 / 24px; gaps 8 / 12 / 16 / 24px. Sidebar `w-sidebar` 256px; top bar `h-header` 56px; content full width beside the sidebar (no 1440px cap since decision 60, §6).
- Shadows (navy-tinted): `shadow-card` (cards, tables, tiles), `shadow-raised` (menus, toasts, hovered tiles), `shadow-dialog` (dialogs, sheets), `shadow-glow` (blue glow: **only** primary-button hover and the active nav item).

### 2.4 Typography
Montserrat Variable = `font-heading` (titles, metric numbers, brand). Roboto Variable = `font-sans` (everything else). `h1`–`h4` use `font-heading` by default.
| Role | Class | Size / weight |
|---|---|---|
| Page title | `text-page-title font-extrabold` (PageHeader) | 28px / 800, Montserrat |
| Section heading | `text-section-title font-bold` | 20px / 700, Montserrat |
| Card title | `text-card-title font-bold` | 18px / 700, Montserrat |
| Metric number | `text-metric font-extrabold tabular` | 32px / 800, Montserrat |
| Body | `text-body` | 14px / 400, Roboto |
| Supporting text | `text-body-sm text-muted-foreground` | 13px |
| Form label | `Label` (`text-sm font-medium`, unchanged in Phase 0) | 14px / 500 |
| Table header / cell | `text-label-sm font-semibold text-heading` / `text-body` | 12px / 600; 14px |
| Badge | `text-label-sm font-semibold` | 12px / 600 |

### 2.5 Focus and motion
- Focus: `focus-visible:ring-3 ring-ring/40` + `border-ring` on controls (electric blue); **white** ring (`ring-sidebar-ring`) on the navy sidebar. Never remove an outline without a ring.
- Motion: 150–200 ms `ease-out` on colour, shadow and small translations (tile lift 2px, chevron 2px). `prefers-reduced-motion: reduce` turns transitions and animations off globally (index.css).

---

## 3. Component rules

### 3.1 Shell (built in Phase 0)
- **Sidebar** (`layouts/Sidebar.jsx`): navy gradient `nav → navy-deep`, two faint CSS circles at the bottom (no image, `aria-hidden`), logo 96px + **VERA** (Montserrat 800) + a short yellow rule. Items: 44px, `rounded-lg`, icon 20px + label, `text-white/80`, hover `bg-white/8`. **Active** = electric-blue pill, white semibold text, `shadow-glow`. **Log out** pinned at the bottom, white semibold label, red icon. Same items per role (`navigation.js`), same disabled state on Setup, `aria-label="Main"`. Below 1200px it is the drawer (Sheet).
- **Top bar** (`layouts/Header.jsx`): 56px, white 85% with blur and a hairline. Left: the page label (kept, Montserrat bold). Right: bell (blue, round hover, red count only when unread > 0), a divider, account trigger = navy initials avatar + name + role (blue) + chevron; the menu keeps **Log out**.
- **Footer** (`layouts/AppShell.jsx`): static, hairline on top: "Virtual Employment and Recruitment Assistant" (left, Montserrat) and "© 2026 Confiable Manpower Solutions Inc." (right). No links (no Privacy/Terms/Help pages exist). Not on the login and print pages.

### 3.2 Building blocks
- **Page header** (`PageHeader`): Montserrat 28px extrabold title, optional slate description (decision 36 removed most), actions on the right; stacks on phones.
- **Card** (`ui/card`): white, `rounded-xl`, `shadow-card`, `ring-1 ring-border/80`; `CardTitle` Montserrat bold heading colour. Pages that build their own card (`rounded-md border bg-card`) move to this look in their tab.
- **Metric tile** (`MetricTile`): white `rounded-xl` card with a 4px **blue → cyan** top bar, label (12px slate semibold) directly followed by the number (Montserrat 32px); with `to` the whole tile is a link, lifts 2px with `shadow-raised` on hover and shows a blue chevron. With the optional `icon` prop (Dashboard) the tile switches to the tinted look: soft `tone` fill (info, warning, resume, interview, success, neutral; badge pairs of §2.2), icon in a round disc on the left, number above the label (label stays first in the DOM), chevron in the tone colour. Dashboard tints: Total applicants and For endorsement info · Waiting pool warning · For screening resume · For interview interview · Deployed (hired) and Active vacancies success · Applicant pool neutral. Keep the label and the number as direct siblings.
- **Table / DataTable**: container `rounded-xl` + `shadow-card` + ring; header row `bg-surface-subtle`, 44px, 12px semibold heading-colour labels, sort buttons turn blue on hover; rows 56px, hairline separators, hover `bg-surface-blue`, selected `bg-primary-soft`. **Pagination** = the existing "Showing X–Y of N" + **Previous** / **Next** secondary buttons (keep the words; no numbered pages unless the page already has them). Narrow screens scroll the table inside its container, never the page. Inside a card (Dashboard **Upcoming interviews**) pass `bare`: no shadow or ring of its own, and its empty / error state is bare too (no doubled frame).
- **Buttons** (`ui/button`, `rounded-md`, 44px): **default/primary** electric blue, white text, glow on hover; **secondary** white with a blue border and blue label (hover `primary-soft`); **destructive** white with a red border and red label (the solid red fill only on the final confirm in `ConfirmDialog`); **ghost** for icon buttons; **link** for inline links. One primary action per area.
- **Input / textarea** (`ui/input`, `ui/textarea`): white, `rounded-md`, `border-input`, slate placeholder, darker border on hover, blue border + ring on focus, red border + ring when `aria-invalid`. *Decision 39-1:* every editable field is white, also in OS dark mode and with browser autofill; **disabled or read-only = light gray** (`surface-subtle`) with `muted-foreground` text (≈ 7:1), never faded.
- **Select**: VERA uses native `<select>`; every one uses `SELECT_CLASS` (`components/shared/fieldClasses.js`, the input look and the same disabled rule) and adds only its width. `index.css` adds the focus ring, transition and pointer cursor to every `select`.
- **Tabs** (`ui/tabs`, line variant): semibold slate labels, active = electric blue with a 2px **blue → cyan** underline; long tab lists scroll inside themselves (`overflow-x-auto`).
- **Badge / StatusBadge**: `rounded-md`, `px-2 py-0.5`, 12px semibold, soft fill + tone text from `TONE_CLASSES`; never a bare colour without the label.
- **Score badge** (ScoreChip, restyled in the Resume Screening / Ranking tab): keeps "Resume / Interview / Final" + the value with two decimals + "%", and "Not evaluated" for null. Colour bands (owner, Oct 24) — **blue scale, no red/green, so no implied pass/fail** (the vacancy's own threshold and passing score stay the only rules):
  | Score | Look |
  |---|---|
  | ≥ 80.00 | solid `primary` fill, white text (5.4:1) |
  | 60.00–79.99 | `info-soft` fill, `info` text |
  | < 60.00 | `surface-subtle` fill, `muted-foreground` text |
  | null | `surface-subtle`, "Not evaluated" |
  A progress bar may show the same value (track `progress-track`, fill `primary → cyan`), only where the score is already shown.
  Sizes come from the `size` prop (`sm` default 12px, `md` 14px on screening rows, `lg` in the review sheet's matching panel).
- **Empty state** (`EmptyState`): white `rounded-xl` panel with shadow and ring, a 56px soft blue → cyan disc with the icon, Montserrat title, optional description (decision 36: most lists show the title only), the action only if the page already has it. `bare` drops the shadow and ring when the panel sits inside a card.
- **Dialog / Sheet** (`ui/dialog`, `ui/sheet`, `ConfirmDialog`): navy 55% overlay with a light blur; `rounded-xl` white popup, `shadow-dialog`, 24px padding, Montserrat title; footer buttons right-aligned (Cancel = secondary, confirm = primary or solid red when destructive); API errors in a `bg-error-soft` box with `role="alert"`. Existing widths stay (dialog 560px, review sheet 480px). *(v2, decision 53: Schedule interview, Edit time and Approve a reschedule are a page now, not the 560px dialog.)*
- **Dropdown menu**: `rounded-lg`, `shadow-raised`, ring.
- **Toast** (sonner): white, `rounded-lg` (12px), `shadow-raised`, lucide icons per type; text unchanged.
- **Loading**: existing skeletons (`Skeleton`) and spinners (`Loader2`) stay; no new loaders.

### 3.3 Status → colour map (from `@vera/shared` `APPLICATION_STATUS_LABELS`; change tones there only with the owner)
| Status | HR label | Applicant label | Tone |
|---|---|---|---|
| prescreen_failed | Prescreen failed | Not shortlisted | neutral |
| below_threshold | Below threshold | Not shortlisted | neutral |
| waiting_pool | Waiting pool | Application received | neutral |
| shortlisted | Screening | Under review | info |
| interview_scheduled *(old rows)* | For interview | Interview scheduled | warning |
| interview_confirmed | For interview | Interview scheduled | interview |
| did_not_pass | Did not pass | Not selected (kept in applicant pool) | error |
| passed | Passed | Under final review | success |
| passed_awaiting_confirmation *(old rows)* | Awaiting confirmation | Passed — for endorsement | warning |
| for_endorsement | For endorsement | For client interview | info |
| endorsed | Endorsed | For client interview | info |
| final_interview_scheduled | Final interview | Final interview scheduled | interview |
| for_hiring *(old rows)* | For hiring | For hiring | info |
| for_training | For training | For training | info |
| for_requirements | For requirements | For requirements | info |
| for_orientation | For orientation | For orientation | info |
| hired | **Deployed** | **Deployed** | success |
| not_hired | Not hired | Kept in applicant pool | error |
| training_failed | Training failed | Kept in applicant pool | error |
| standby | Standby | Kept in applicant pool | neutral |
| terminated *(old rows)* | Terminated | Closed (you continued with another job) | neutral |
| dropped | Dropped | Closed (no response) | neutral |
| archived | Archived | Application closed *(decision 39-3)* | neutral |
| not_selected | Not selected | Not selected (kept in applicant pool) | neutral |

Other kinds (same `StatusBadge`): **vacancy** Draft neutral · Active success · Closed neutral · Endorsing info · Filled success · Archived neutral. **Verification** For verification warning · Verified success · Rejected error · Reupload required warning. **Interview** Awaiting confirmation warning · Scheduled info · Reschedule requested warning · Rescheduled neutral · Completed success · No-show error · Expired error · Cancelled neutral. **Document request** Pending warning · Uploaded success · Expired error · Withdrawn neutral.

---

## 4. Page map (route → component → design image)

Images are in `docs/design/pages/`. Phase 0 reviewed only **01, 02, 15, 33**; each tab reviews its own images first and adds what it skips to §5.

| Route | Component | Image(s) |
|---|---|---|
| `/login`, `/signup` (AuthLayout) | `pages/auth/Login.jsx`, `pages/auth/SignUp.jsx`, `layouts/AuthLayout.jsx` | 01 |
| `/auth/callback` | `pages/auth/AuthCallback.jsx` | — |
| `/admin` | `pages/admin/Dashboard.jsx` | 02 |
| `/admin/companies`, `/admin/companies/:id` | `pages/admin/Companies.jsx` | 03, 04, 05 |
| `/admin/vacancies` | `pages/admin/Vacancies.jsx` | 06 |
| `/admin/vacancies/new`, `/admin/vacancies/:id/edit` | `pages/admin/VacancyEdit.jsx` (+ `features/vacancies/VacancyForm.jsx`) | 07 |
| `/admin/vacancies/:id` (details, Ranking tab) | `pages/admin/VacancyDetail.jsx` | 08, 09, 10, 11 |
| `/admin/applicants` | `pages/admin/Applicants.jsx` | 12 (13 = applicant detail: **skip**) *(decision 74, Dec 12, 2026: page deleted; the route redirects to `/admin/endorsements?view=board`, whose cards and lists in `features/board/` (`BoardCard.jsx`, `NotAppliedList.jsx`, `OtherJobs.jsx`) carry design 12's account look)* |
| `/admin/screening` | `pages/admin/Screening.jsx` | 14 |
| `/admin/screening/:vacancyId(/:applicationId)` | `pages/admin/ScreeningVacancy.jsx` (+ `features/screening/ReviewSheet.jsx`, `features/interviews/ScheduleInterviewDialog.jsx`) | 15, 16, 17, 18 |
| `/admin/interviews(/:vacancyId)` | `pages/admin/Interviews.jsx` | 19 |
| `/admin/interviews/:vacancyId/:applicationId` | `pages/admin/InterviewEvaluation.jsx` | 20 |
| `/admin/endorsements` | `pages/admin/Endorsements.jsx` (decision 71: tabs Board, the default, and Outcomes, the vacancy list) | 21 |
| `/admin/endorsements/:vacancyId` | `pages/admin/EndorsementVacancy.jsx` (+ `features/endorsements/*`) | 22 |
| `/admin/endorsements/:vacancyId/print/:endorsementId` | `pages/admin/EndorsementPrint.jsx` | — (print page, no shell) |
| `/admin/talent-pool` | `pages/admin/TalentPool.jsx` | 23, 24 (25–30: **skip**) |
| `/admin/users` (admin only) | `pages/admin/Users.jsx` | — (follow 03's table look) |
| `/admin/reports` | `pages/admin/Reports.jsx` (+ v2 decision 57: `features/reports/` ReportBuilder, ReportCharts, params, api) | 31; v2 panel p12 |
| `/admin/notifications`, `/applicant/notifications` | `pages/Notifications.jsx` (+ `features/notifications/NotificationList.jsx`) | 32 |
| `/applicant/setup` | `pages/applicant/Setup.jsx` | — (follow 33's form look) |
| `/applicant` (My Profile) | `pages/applicant/Dashboard.jsx` | 33 |
| `/applicant/jobs` | `pages/applicant/Jobs.jsx` | 34 |
| `/applicant/jobs/:vacancyId` | `pages/applicant/JobDetailPage.jsx` (+ apply dialog) | 35, 36 |
| `/applicant/documents` | `pages/applicant/Documents.jsx` | 37, 38 |
| `*`, placeholders | `pages/NotFound.jsx`, `pages/ComingSoon.jsx` | — |
| *v2:* `/applicant/review` | `pages/applicant/ReviewExtracted.jsx` (decision 44); *decision 66: page removed, the route redirects to `/applicant` (skills read-only on My Profile; the review is in Setup step 3 and Replace resume)* | panel p6 / p15 |
| *v2:* `/admin/screening/:vacancyId/:applicationId/history` | `pages/admin/ResumeHistory.jsx` (decision 44) | panel p6 |
| *v2:* `/admin/skills`, `/admin/skills/:id` | `pages/admin/SkillsBank.jsx` (decision 50) | panel p7 |
| *v2:* `/admin/screening/:vacancyId/:applicationId/schedule`, `/admin/interviews/:vacancyId/:interviewId/edit`, `…/approve` | `pages/admin/ScheduleInterview.jsx` (decision 53) | `docs/design/v2/schedule-interview.png` |
| *v2:* `/admin/settings` | `pages/admin/Settings.jsx` (decisions 51, 52, 53, 55: + Google Calendar, Interview defaults, Email templates, Email log; `features/email/`) | panel p8, p9 |
| *v2:* `/admin/vacancies/new` step 1 | `features/vacancies/NewVacancyStart.jsx` (decision 51) | panel p14 |
| *v2:* `/admin/interviews/:vacancyId/:applicationId/score-sheet` | `pages/admin/ScoreSheet.jsx` + `features/score-sheet/` (decision 56; no admin layout, like the printable endorsement) | panel p11 |
| *v2:* `/admin/interviews/competency-profile` | `pages/admin/CompetencyProfile.jsx` + `features/competency-profile/` (decision 54; the **Competency profile** button on Interview Assessment) | panel p10 |
| *v2:* `/admin/board` | `pages/admin/Board.jsx` + `features/board/` (decision 58: moves, delayed commit, BoardCard, BoardColumn, MoveToSheet, announcements, keyboard) *(since decision 71: Board view of Endorsement Management: `features/board/BoardView.jsx` inside `pages/admin/Endorsements.jsx` (tabs Board · Outcomes, no heading of its own); `/admin/board` is `routes/BoardRedirect.jsx`)* | panel p13; phones p15 |
| *v2:* `/client` | `pages/client/ApproveVacancies.jsx` + `features/client-vacancies/` (decision 59: VacancyList, VacancyDetailPanel, the comment schemas) in `layouts/ClientLayout.jsx` (one sidebar item, no bottom bar) | `docs/design/v2/client-approve-vacancies.pdf` |
| *v2:* `/client/notifications` | `pages/Notifications.jsx` (shared; decision 59 notices link to their vacancy) | — |
| *v2:* `/admin/users` | `pages/admin/Users.jsx` (decision 59: one heading, tabs for the admin) + `features/users/StaffAccountsTab.jsx`, `ClientAccountsTab.jsx`, `CreateClientDialog.jsx` | — (decision 19 page + the tab) |
| *v2:* company drawer, vacancy page, vacancy form, vacancy cards | `features/companies/CompanyDetailSheet.jsx` (Client approval card), `features/vacancies/ClientApprovalCard.jsx`, `VacancyStatusActions.jsx`, `VacancyForm.jsx`, `VacancyCard.jsx` (decision 59 badges; `StatusBadge` kind `clientApproval`) | — |

*v2 panel mockups are in `docs/design/v2/panel-feedback-mockups.pdf` (p1–p15); conflicts with VERA's rules are listed in V2_PANEL_CHANGES §1.*

---

## 5. Skip list and conflicts (never build these)

**Known (owner):** Remember me · Forgot password · Google sign-in ("Sign in with Google", "or") · Privacy Policy / Terms of Use / Help links · **Run Resume Screening** button (the shortlist is automatic) · applicant detail page (13) · Applicant Pool **Final Interview / On Training** tabs and training steps (25–30; the client stages live on the Outcomes tab's stage tracker, decision 37C) · any 6-competency or 0–100 rubric (VERA: 15 items in A/B/C, ratings 1–5).

**Found in 01 (Login):** the wrong long name and "Welcome to VERA" wording (keep Login's real texts and the real name) · "Don't have an account? Contact your administrator." (check the real sign-up link first) · "WORK TODAY. A BETTER TOMORROW." tagline (no source; keep the existing brand panel texts) · "Sign in to your account to continue" subtitle (no source) · placeholder-only fields (VERA keeps visible labels; the mail/lock icons are decorative) · "Log In" capitalisation (keep "Log in"). VERA's existing **Remember me** checkbox (FR-AUTH-03) stays: the owner skip covers only adding the mockup's version.

**Found in 02 (HR dashboard):** "Good day, Admin!" greeting, the subtitle and the date panel (decision 36 removed page descriptions; no greeting exists) · tile names that differ from VERA's 8 tiles (keep VERA's labels: Total applicants, Waiting pool, For screening, For interview, For endorsement, Deployed, Applicant pool, Active vacancies; the hired tile reads **Deployed** since the polish pass, decision 37C, with its key and `?status=hired` unchanged) · six tiles instead of eight · per-row **View** button, ⋮ row menu, **View All** button, a "Scheduled" status column and a "Join Meeting" link column (use only the columns and links the dashboard already has) *(v2, decision 53: a **Join** link column is built now: the interview's own meeting link, new tab; still no View, ⋮ or View All)* · footer wording.

**Found in 03–05 (Company Management):** page description and date panel (decision 36) · **All Industries** filter and **Sort by** dropdown (VERA searches by name and sorts by column header) · search placeholder "company name, industry, email or contact person…" (the search covers the name only) · `#`, **Industry**, **Contact Number** and **Date Added** columns (list rows carry none of the last two; industry stays under the name) · numbered pagination · company logos (a decorative initials tile from the real name instead) · the add form as a full page with "Back to Company Management" (VERA keeps the dialog, which also edits) · group subtitles, red required asterisks, "Company Description" / "Company Website" / "Contact Person Name" wording, an **Industry** select and the mockup placeholders (keep VERA's labels, free-text industry and "(optional)" on Website only) · **Add Company's Job Vacancies** button · "Company Details" drawer title and industry pill under the name (the title stays the company name, nothing under it — decision 36) · company Address, company-level Email / Contact Number separate from the contact person · **Total Applicants**, **Ongoing Interviews**, **Hired Applicants** tiles and their **View All / View Applicants / View Interviews / View Reports** links (VERA shows its five FR-COMP-03 counts, at the top, without links) · the wide two-column drawer (it keeps 440px).

**Found in 06–08 (Job Vacancies):** page descriptions and the date panel (decision 36) · "Add Job Vacancies" / "Add Job Vacancy" / "Create Job Vacancy" / "Job Vacancy Details" wording (keep "Create job vacancy", **Save draft** / **Save and publish**, and the job title as the details heading) · search placeholder "Search job title or company…" (keep "Search title or company") · company logos (the decorative initials tile instead) · separate **Needed Slots** / **Remaining Slots** tiles on the list card (VERA keeps its "X of Y slots remaining" line, status badge and four stage counts) · numbered form steps 1–5 (section icons instead; the form stays one page) · **Back to Job Vacancies** and **Cancel** buttons on the form (it has neither; the details page keeps its "Job Vacancies" back link) · red asterisks, 0/2000 character counters, mockup placeholders, an **Other Qualifications** field and required education/gender (keep VERA's labels and "(optional)" fields) · six competency weights with icons and a pencil button (VERA weights its A/B/C sections) · Job Description and Key Responsibilities as two cards (VERA keeps both in its "Job description" section, side by side from 1024px) · company industry / employee-size line, meta chips (industry, location, On-site, Full-time, **Competitive Salary**) and "Posted on" beside the status (location, employment type and Posted stay in the Position card; no salary is stored) · **Hiring Information** slot tiles, competency-weight **progress bars** (the weights table stays; no charts) · **Additional Information** (Job ID, company website, email, number — not on the vacancy) · **Rank Candidates** button and its note (Ranking is a tab) · bullet lists for responsibilities and qualifications (the text shows as entered, one per line) · an icon-only edit button (keep **Edit**).

**Found in 09–11 (Ranking and Notify):** "Rank Candidates" page, its description and **Back to Job Vacancies Details** (Ranking is a tab of the vacancy page) · company/job header card with location, Full-time, On-site, **Competitive Salary** and **Needed / Remaining Slots** tiles (the tab keeps its "X of Y selected" / places-left card) · candidate search box, **Sort by** dropdown, `#` column wording, "Candidate Name" / "Resume Matching" / "Final Matching Score" headers, numbered pagination (keep Rank, Applicant, Matching, Interview, Final, the column sort and Previous / Next) · per-row **Notify** buttons (VERA selects passed rows and sends one Notify) · **View Matching Details** wording and eye icon (keep **Breakdown**) · green / purple bar colours (blue bands and blue → cyan bars) · Notify dialog's "Notify Applicant" title, "Request confirmation of availability" subtitle, recipient card with job, company and email, **To** and **Subject** fields, "Confiable HR Team" sign-off, response-link note and "Status after sending: Awaiting confirmation" (decision 37B: an information notice, nothing to confirm; applicants never see the company; decision 35 removed the helper notes) · **Send Message** label (keep "Notify applicants") · breakdown title "Matching Details", the avatar header with job title and company, the big % numbers, every **Why this score** bullet, the "Evidence:" lines, "Balances resume alignment…" and "Proposed weighting" texts (no AI explanations; VERA shows only its stored numbers and formula) · the "Resume × 50% + Interview × 50%" wording (keep VERA's "(matching + interview) ÷ 2" line) · the footer **Close** button (the dialog closes with ✕ or Escape).

**Found in 12 (Applicant Management):** "View and manage applicant registrations…" description and the date panel (decision 36) · the **Total Applicants / Screening / Hired / Pooling / For Interview** tiles (no new metrics; the dashboard tiles link here through `?status=`) · the **Export** button (not in VERA) · "Search applicant name, email, or contact number…" placeholder (keep "Search name or email"; no phone number is searched) · "All Status" (keep "All applicants" and the dashboard tile labels) · `#`, "Applicant Name", "Position Applied", a separate Email column, **Contact Number**, **Registration Date** and **Action** columns (keep Applicant with name and email, Current application, Status, Last update) · per-row **View** buttons and row links (no applicant detail page; 13 is skipped) · the mockup's pill colours and "Pooling" wording (VERA's status labels and §3.3 tones) · "of 124 applicants" wording and numbered pagination (keep "Showing X–Y of N" with Previous / Next). Borrowed: the initials disc, the blue search icon, the pager inside the table card (DataTable `footer`). *Decision 39-4 (Oct 25; owner change, not from the mockup):* VERA adds a last **Account** column (Active / Inactive badge, reason, Deactivate / Activate), styled like the Applicant Pool's 37D column; its **Action** column is still skipped (no View).

**Found in 14 (Resume Screening list):** "Select a job vacancy to review applicants." subtitle (decision 36) · the search box (the list has none) · one "N Applicants" total (VERA shows its per-group "X of Y" shortlist counts as pills, plus the waiting / not-shortlisted line and the status badge) · **View Applicants** text (the whole row is the link; a decorative chevron only) · per-job icons (the decorative company initials tile instead) · a real table (each vacancy stays one link, `Screen {job} at {company}`).

**Found in 15 (Resume Screening):** **Run Resume Screening** (owner skip, above) · per-row **View Supporting Documents** and **Schedule Interview** buttons (VERA opens the review sheet; scheduling is inside it) · "Back to Job Vacancies" (keep the back link the page already has) · applicant-count pill · numbered pagination · resume file-name links in the table · "Document Status" wording and icons (use VERA's verification labels) · column headers and a real table (each applicant row is one `Review {name}` link holding the lock and markers; the rows take the column look with a grid) · **red / green / amber score colours** (use the blue bands, §3.2).

**Found in 16–17 (Supporting documents, View document):** separate Supporting Documents and View Supporting Document pages and their **Back to …** buttons (VERA keeps everything in the review sheet) · the email line in the header card (it stays under Applicant) · `#`, **Seminar / Training** and **Date Uploaded** columns (the file line keeps name · size · uploaded date) · "6 Documents" pill and "Showing N uploaded documents" (the section heading keeps its count) · the in-page PDF viewer with page, zoom and download controls (**View** opens the short signed URL) · the **Document Details** panel · **Verification Notes (Optional)** field (VERA asks for remarks only on Reject) · "Mark as Verified" / "Request New Copy" capitalisation (keep "Mark as verified", "Request new copy").

**Found in 18 (Schedule interview):** the side-panel layout *(superseded by v2 decision 53: a **Schedule interview page** from `docs/design/v2/schedule-interview.png` replaces the 560px dialog for Schedule, Edit time and Approve a reschedule; one column on phones: Interview details → Meeting link → Sent together in one step → Email to the applicant → the actions, full-width buttons below `sm`; from `xl` a main column 3/5 + the email panel 2/5)* · "Applicant • Job" title line (the description keeps "{name} · {job}. Online interview; all times are Philippine time.") · red asterisks · MM/DD/YYYY and HH:MM AM/PM placeholders (native date and time inputs) · **Additional Reminders (Optional)** field (not stored) · "Schedule Interview" capitalisation (keep "Schedule interview"). VERA's Duration and Interviewer fields and the note stay.

**Found in schedule-interview.png (v2, decision 53):** the email **Template** select, the editable **Subject** and **Message** and the merge-field line (Q29: the email is the notice wrapped by its template; the page shows it read-only), "…position at {client_name}" (rule 4, A2), **Send from the no-reply address** (A7: sent from the agency Gmail), the separate **Send** button (the page's submit is the send), the **Join button** in the email (HTML email: not built, decision 55 remainder, owner), the **Email log** card with Delivered / Opened / Bounced and Export (55 remainder: the log is a System Settings tab; this page links to it with **Email log for this application**), and the interviewer "HR Staff" sample. Built: Interview details with **Reminders** chips (+ the Interview defaults), **Meeting link: Created automatically** with **Use my own meeting link instead**, "Invites are sent from {account}, set in System Settings", **Sent together in one step** (only what the settings send).

**Decision 55 remainder (Email templates, Email log; no mockup of their own; owner, Dec 6, 2026):** not built:
- the **Delivered / Opened / Bounced** statuses: Gmail SMTP reports none of them; the log shows Pending / Sent / Failed / Expired;
- merge fields beyond {title} {message} {first_name} {link} (Q29: a template wraps the notice);
- the schedule page's email **Template** select and separate **Send**: the page shows the email read-only, with a link to the log;
- an **HTML** email and its **Join** button: emails stay plain text;
- a **Retry** button on failed emails;
- an Email column in the CSV export (data minimization).

**Found in 19 (Interview Assessment):** "Interviews Assessment" title and its "List of applicants with scheduled interviews." subtitle (keep "Interview Assessment", decision 36) · the search box and **All Dates** filter (VERA filters by its **Vacancy** select) · `#` column and "Applicant Name" / "Position Applied" / "Interview Date & Time" / "Meeting Link" / "Action" headers (keep Applicant, Vacancy, Matching, Interview (Philippine time), Status, Actions) · the raw meeting URL as the cell text (keep the "Meeting link" link) · Evaluate as the only action (VERA keeps Evaluate, Edit time, Mark no-show, and Approve / Decline for reschedule requests, with their disabled reasons).

**Found in 20 (Interview Evaluation):** "Interview Evaluation" title, its subtitle and **Back to Interview List** (keep "Interview Assessment", the applicant · job · company line and the "Interview Assessment" back link) · header contact row with email, phone, Online and the meeting link (the page shows group and interview time only) · "Resume Matching Score" / "Final Matching Score" tile names and big % numbers (keep ScoreChip "Resume / Interview / Final" with bars) · **View Resume** preview card and **View Full Resume** (keep the "View resume" button, which opens the signed URL) · **Notes** field (not stored) · the five-criteria **Interview Grading** table with descriptions, **0–100** scores, per-criterion weights and weighted scores, and "Enter a score from 0 to 100" (owner skip: VERA rates 15 items in A/B/C 1–5 with the five labels as column headers, decision 23, and weights its sections) · **Total Score — / 100** (VERA shows the interview score and the overall rating) · **Cancel**, **Save Evaluation** and **Submit Evaluation** as three buttons (VERA has one **Save evaluation**, disabled until all 15 are rated, with a confirm).

**Found in 21 (Endorsement list):** "Select a job vacancy to view and manage candidates for endorsement." subtitle (decision 36) · the "Job Vacancies" card heading with its briefcase icon and subtitle · the search box and **All Companies** filter (the list has neither) · the location / employment type / slots meta row (the list carries only VERA's To endorse, Endorsed and Deployed counts, shown as pills) · company logos (the decorative initials tile instead) · the round chevron button (the whole row is the link; a decorative chevron only) · "Showing N job vacancies" and numbered pagination · an always-"Active" badge (the real vacancy status shows).

**Found in 22 (Endorsement vacancy):** the "Job Vacancy Details" modal (VERA keeps the page with its Candidates / Outcomes tabs — *decision 39-3: Outcomes only*; the header card borrows its look) · location, employment type and slots lines under the company (the header keeps "{company} · X of Y slots filled") · **Total / Filled / Remaining Slots** and **To Be Endorsed** tiles (no new metrics; the counts stay in the header line and "N for endorsement") · "List of Candidates to be Endorsed" heading and "These candidates have confirmed their availability…" (decision 37B: nobody confirms) · `#`, **Position Applied**, **Date Confirmed** and a "Confirmed" status column (rows keep rank, initials, name, group, the three scores and **Remove**) · per-row **Download Details** and **Download All Details** (decision 33: the packet is on the Ranking tab; the Outcomes tab keeps **Printable page**) · footer **Close**.

**Found in 23–24 (Applicant Pool):** "Applicants awaiting a new job match." subtitle (decision 36) · the **Final Interview / On Training** tabs (owner skip; VERA keeps Waiting / Returned by Client) · tab counts "Waiting (10)" and the "10 Applicants" line (no new counts) · `#` column and "Applicant Name" / "Registration Date" / "Action" headers (keep Applicant, Reason, Added, From, Latest offer or invitation, Account; pool rows carry no registration date) · "Search applicant name…" placeholder (keep "Search name or email") · per-row **View** button and the whole **Applicant History** modal (24): avatar header, Registration Date, "In Applicant Pool" pill, Previous Application card with Outcome, the Application Timeline with dates and a match %, **View Resume** and **Close** (VERA has no applicant history view; the row already shows the reason, source vacancy and latest offer or invitation) · numbered pagination. Borrowed: the initials disc, the blue search icon. *Decision 39-4 (Oct 25):* the Account column stays but is read-only (badge + reason, no buttons).

**Found in 28–29 (Applicant Pool final interview / training; style borrowed only):** the Applicant Pool **Final Interview / On Training** tabs and **Update Status** buttons (owner skip; the steps live on the Outcomes tab) · the "Update Final Interview Status" modal with **For Training / Rejected** (VERA shows only the next valid buttons on each row: Proceed, Training passed, For orientation, Mark as deployed, Not hired, Training failed) · interview **Type**, **Interview Address** and **Person to Look For** (not stored; VERA shows the time and the instructions) · the "Invite to Training" form (training date, time, venue, details, **Additional Reminders**), its "Passed the final interview" banner and **Back / Send Training Invitation** (not in VERA). Borrowed: the initials disc, the soft info panel with icons, the timeline-style stage tracker, the outline red button for the negative outcome.

**User Management (no image):** nothing skipped (the tab follows the look of the tabs already done). Borrowed: the initials disc, the red outline **Deactivate** button (solid red only on the confirm), dialogs that scroll inside themselves on short phone screens.

**Found in 31 (Recruitment Reports; decision 34 sample-data preview):** the page description (decision 36) · the date-range picker and **All Companies** filter · the **Export Report** primary button and the bottom "Export and Share Reports" card with its text and **Export as PDF / Export as Excel** (VERA keeps its inactive **Export PDF** / **Export Excel** in the header) · "vs previous period" trend percentages (new metrics) · three tiles named "Total Applicants" / "Endorsed to Companies" / "Hired" (VERA keeps its four sample tiles, tinted like the Dashboard's) · "Recruitment Pipeline" / "Hiring Outcome" titles and their subtitles (keep "Applicant progress" with its line and "Hiring outcomes" with none, decision 36) · vertical multi-colour pipeline columns and y-axis gridlines (VERA keeps seven horizontal one-hue bars) · the "In Process" / "For Feedback" outcome categories (the ring draws VERA's same Deployed / Not hired / Still with the client numbers) · `#`, Position, Needed Slots, Remaining and Completion columns (keep Vacancy, Company, Applications, Shortlisted, Endorsed, Deployed, Fill rate) · red / amber / green completion bars (the fill-rate bar is blue only, beside the same %) · the mockup's company names (the table keeps its "Sample …" names). Borrowed: the tinted tiles, the ring with the total in the middle and a side legend, the bar in the rate column. *(v2, decision 57: this page is replaced by the p12 report builder, see "Found in p12" below.)*

**Found in 32 (Notifications):** the "Stay updated with the latest activities…" description (keep "Updates about your applications.") · the **All / Applicants / Companies / Endorsements / System** category tabs and their counts (no categories, no new counts) · the "Search notifications…" box · the per-row ⋮ menu (VERA has no per-item read, archive or delete; only **Mark all as read**, which stays in the page header and shows only while something is unread) · "Showing 7 notifications" and the numbered pager (the page shows the latest 50, no paging) · relative times ("10 minutes ago"; keep the date and time) · the mockup's notification types and texts (New Applicant, Company Registration, New Job Vacancy Posted, Company Slot Update…; only VERA's types) · a bell dropdown (the bell stays a link to this page) · clickable rows (the rows carry no link today). Borrowed: the card look, the larger tone disc, the time and unread dot on the right (under the message on phones).

**Found in 33 (My Profile):** "Manage your personal information…" description (removed by decision 36) · date panel · one **Full Name** field (VERA keeps First name, Middle name (optional), Last name, Suffix (optional)) · an Age field with a spinner and a Birthday MM/DD/YYYY picker (Age stays disabled and computed from the birthday; Birthday stays the native date input; number spinners stay hidden, decision 35) · Province / Municipality dropdowns and the mockup's address order (VERA keeps free-text House number / street, Municipality / city, Province, in that order; *superseded by v2 decision 46: House number / street, then Province → City / municipality → Barangay dropdowns and a ZIP*) · the icon-only pencil (keep the **Edit profile** button with its pencil) · **Upcoming Interview** extras: **View All**, the "Online" pill, "Via Google Meet" with the raw meeting URL, "Interviewer: HR Team", the "link will be active 10 minutes before" note and **View Details** (the card keeps its Online interview line, the interviewer only when HR entered one, **Join the online interview**, **Request reschedule** and its own info note) · notification icons, texts and relative times that are not VERA's (rows come from the Notifications tab's list) · the mockup has no **My applications** card (VERA keeps it, FR-PROF-08). Borrowed: the large navy initials disc, bold navy labels, section headings with a hairline, card headers with a round icon disc and a hairline, the interview date block with a large day number.

**Setup (no image; follows 33's form look):** nothing skipped. The same profile form and initials disc (with the local-only **Upload photo** preview, decision 35), larger step discs, and the resume dropzone restyled in blue (shared: the Documents tab's upload and replace-resume dialogs get the same look).

**Found in 34–36 (Job Vacancies, job detail, Apply dialog):** "Explore available job opportunities…" description and the date panel (keep VERA's existing "Jobs offered through Confiable Manpower Solutions.") · "Search job vacancies…" placeholder (keep "Search job title") · per-job icons (code, brush, megaphone…; one briefcase tile for every job) · the chevron-only card (keep the **View details** link, now with a chevron and stretched over the whole card) · **Back to Job Vacancies** wording on the detail page (keep "Job Vacancies"; the 404 state keeps its own "Back to Job Vacancies" button) · the summary sentence under the detail title (the detail page does not show the summary) · **Apply for this Job** and its full-width button under the description (keep **Apply** in the header, next to the reason notice and the Applied / Status line) · Title-Case section headings (keep "Job description", "Qualifications", "Key responsibilities") · "Select the documents you want to submit…" description and the "Select Documents" / "Choose from your uploaded documents." headings (keep VERA's description and "Attach documents to this application?") · the **Resume** row with its **Required** pill (the current resume is always used and is not in the list) · red PDF icons (a blue file icon; red reads as an error) · the "1 document selected" counter (no new counts) · **Submit** with an arrow (keep **Cancel** and **Submit application** with its send icon) · the mockup has no applicant-type choice (VERA keeps "Which describes you?", FR-APP-02, as two radio cards side by side from 640px). Borrowed: the rounded icon tiles, the soft blue documents panel with white row cards (blue when checked), blue bullets, the whole-card click target.

**Found in 37–38 (My Documents):** the page icon, the "Upload your resume and manage your supporting documents." description and the date panel (decision 36) · "Supporting Documents" capitalisation (keep the **Supporting documents** tab and VERA's labels) · **Upload Supporting Documents** wording and its place on the Supporting tab only (keep **Upload document** in the page header, on every tab) · the banner texts "One resume is required. Upload one file at a time." and "Supporting documents are optional. Upload one file at a time." (keep VERA's two info notes) · the **Required** pill on the resume row · uppercase column headers and no Status column (keep Document, File, Uploaded and Status with the verification badge) · the blue file name and the bracketed size "(1.2 MB)" (the file name stays body text, the size below it) · the two-line date (keep the one-line date and time) · the warning triangle with "Reupload required" under the buttons (the status badge and HR's remarks show in the Status column) · **Delete** / **Remove** buttons (VERA has no delete; a document is replaced by uploading it again) · "Reupload" wording (keep **Re-upload**, next to **View**) · the mockup has no **Requests** tab (VERA keeps Requests from HR, FR-DOC-03) · the sample names, files and dates. Borrowed: the soft blue info panel, the document icon tiles, the blue **View**.

**Found in p10 (Competency profile, v2 decision 54):** the drag handles (owner: **Move up / Move down** buttons, 44px, with aria-labels "Move A2 up"; no drag-and-drop dependency) · the pencil buttons (the names are edited in place) · "Edit the 15 competency items used to rate applicants." (the description is A23's "Changes apply to new evaluations; saved ratings keep their wording.") · the mockup's item names (Verbal communication, Initiative, Job knowledge…) and short section names ("Communication and Interpersonal", "Job-Specific"): VERA keeps its real items and section names · "5 items" in every section (each section shows its real count) · the yellow note "Adding or removing items changes the maximum score. HR is asked to confirm before saving." (false under WSM-01: the maximum stays 100; replaced by A23 in the header, and the confirm lists every change) · the sample edit-log entries (the log shows VERA's own rows). Built as drawn: a card per section with the code disc, "N items · rating scale 1 to 5", the "Default weight N%" chip and **Add item**; the **Section weights** card (Must total 100%, Total N%, "Each vacancy can still set its own section weights."); the **Edit log** card; **Discard changes** / **Save competency profile**. Phones: one column (sections, then weights, then the log), full-width header buttons, the confirm as a bottom sheet.

**Found in p11 (Competency score sheet, v2 decision 56):** the page description "The printed sheet now includes the applicant's work experience with the reason for leaving." · the app shell around the sheet (the page has no admin layout, like the printable endorsement; the mockup's sidebar also lists **Application Board**, decision 58, not built) · the 4-digit "Sheet no. CS-0147" (VERA: `CS-` + the first 8 hex digits of the application id) · the location after the client ("Kabayan Mart, Baliuag": the client's name only) · "HR Staff" after the interviewer (the name only) · the mockup's item names and 5 items per section (VERA's own items, with the wording they were rated under) · "Avg 4.4 · 88" and the 1-decimal scores 78.0 / 84.4 / 81.2 (A22: e.g. "Avg 4.4 · 85.00%", 2 dp everywhere, the stored values) · the side note "Work experience is taken from the applicant's confirmed profile, so edits the applicant made appear here." (false under audit M8: the note names the data version and says later edits do not change the sheet) · **Edit ratings** on a saved evaluation (evaluations are final: only on the "No evaluation yet" state, owner). Built as drawn: the header, the applicant block with the photo, the Work experience table with Total experience · Matched skills, the sections with "(weight N%)", numbered items and 1–5 boxes, Matching · Interview (WSM) · Final, the signature lines, **Download PDF** / **Print**, the **Sheet contents** checklist. Phones: one column (the sheet, then the checklist), full-width buttons.

**Found in p12 (Recruitment Reports, v2 decision 57):** the **Saved reports** card, **Save report** and **Export PDF** (cut line A24) · the description "Build a report with the filters and columns you need, then save it for later." (no description, decision 36; nothing is saved) · the tile and column word **Hired** (shown as **Deployed**, decision 37C) · "79.4" (A22: 2 dp, "79.40") · the mockup's client names, job roles and numbers (VERA's own records) · "Kabayan Mart and ClayGo · all cities" as fixed text (the caption is built from the chosen filters). Built as drawn: the **Report builder** card (a right panel from `xl`, first on phones) with Report type, From / To (+ the presets This week · This month · This year that replace decision 40-4's tabs), Client, Job role, City / Municipality (a Province select first), Group by, Columns and **Run report**; the four tinted tiles with their captions; the chart "Endorsed and prospect pool by job role" (two bars per job role, values printed, legend; blue #1464D2 and orange #eb6834, dataviz validator: all checks pass); the table with a **Total** row (DataTable `totals`); **Export CSV** in the header (full width on phones).

**Found in p13 / p15 (Application board, v2 decision 58):** the **Board settings** button (A18) · the page description "Track every applicant… The applicant is emailed on every move." (decision 36: no page descriptions; a move always notifies in VERA, the email follows the email templates) · the toast "Email and calendar invite sent to the applicant · Undo" = **Undo after sending** (A4: VERA's Undo comes **before** anything is sent, 6 s, simple stage moves only; dialog moves have none, A24) · dragging **Applied → Shortlisted** (refused: the shortlist is automatic, CLAUDE.md rule 3) · the **Prescreening** badge and "—" card (VERA has no prescreening step: the card is **Prescreen failed**) · **Resume edited** (VERA's decision 44 badges: **New resume, needs verification** / **Changed after interview scheduled**) · whole-percent scores "78%" / "83.1" (2 dp everywhere, A22: the ScoreChip) · "Cashier · Kabayan Mart" on phone cards (the job title only; the vacancy line shows the client) · dragging on phones (p15 "Tap a card": **Move to…** only). Built as drawn: Vacancy, Client, City / Municipality filters, "N applicants · M slots", **Search applicant**, coloured column headers with counts, cards with initials / photo, name, job, date (interview time on interview cards), score and badges, the grip handle, the Undo toast, phone stage chips with counts and the Home · Screening · Board · Reports tab bar. Added by VERA: the **Closed** column (collapsed), the **Move to…** button on desktop cards, the Closed drop zones (Not hired, Remove, Training failed, Drop, No-show) while dragging, the drop feedback (blue allowed / red with the reason).

**Found in `client-approve-vacancies.pdf` (decision 59):** built as drawn (sidebar with only Job Vacancies, the company name + "Client" in the header, the tabs with counts, the list, the detail card with the blue top line, the comment box, Request changes / Approve vacancy). Added where the mockup is silent: a confirm before each decision (decision 49), the read-only Approved and Sent back views with the decision date and the client's comment, a "no longer waiting for you" state for a vacancy taken back, loading / empty / error states, and the phone layout (list, then the detail with Back to list). The badge texts come from `@vera/shared` `CLIENT_TABS`.

**Found in p15 (Mobile view fixes, v2 decision 61; five phone screens):** *Create account*: the **Full name** field and the consent text with two tick boxes inside the form (decision 42 owner change: email and password only; consent in the Data Privacy pop-up, a bottom sheet on phones). *Jobs*: the company name on each card (rule 4 / A2: never the company) · an **Apply** button on each card (the card opens the job detail, where Apply is) · "Full-time" as a corner badge (shown as a tag with the other tags). *Resume screening*: the status badge on each card (the list heading already says Shortlist or Waiting pool) · "Reason: Met all prescreen rules" and the skill chips (not in the shortlist row data; no API change in 61; the review sheet shows the matched skills) · **Open resume history** on the card (in the review sheet, decision 44) · the first card expanded (every row shows the same lines) · "78%" (A22: 2 dp, the ScoreChip). *Board*: see p13 / p15 above. Built as drawn: the bottom tab bars; the declaration as a bottom sheet (**Confirm and save** / **Go back**); the job filter chips with × and a **Filters** button opening a bottom sheet; the count line "5 vacancies in Baliuag, Marilao" (only the chosen cities; more than two: "… and N more"); on the screening rows **Uploaded** and **Last change** as labelled values with the change in amber. Added by VERA: **Show N vacancies** and **Clear all** in the sheet (decision 47), the table cards on Applicant Management and the Email log.

**General:** the mockups' top bar has no page label — VERA keeps it (PDF §5) · mockup footer "Confiable Recruitment and Employment System" — use the real name · any sample names, numbers, photos or counts in the mockups are illustrations, never data.

---

## 6. v2 layout rules (decision 60)

Built Dec 2, 2026 (V2_PANEL_CHANGES decision 60). Replaces the 1440px content rule of §2.3. §1 rules 1–2 (visual only, no new dependency) governed the v1 redesign. The v2 build follows `docs/V2_PANEL_CHANGES.md`, decision by decision.

1. **No content cap.** `main` and the footer in `layouts/AppShell.jsx` use the full width beside the sidebar (`w-full`, no `max-w-*`, no `mx-auto`). The `--container-content` token and the `max-w-content` class are gone.
2. **Padding unchanged:** 16px on phones, 24px from `md`; gaps 16 / 24px.
3. **No page caps either.** A page does not wrap itself in `max-w-*` + `mx-auto` (the vacancy form lost its `max-w-5xl`).
4. **Tables stretch** to the content width; narrow screens still scroll inside the table container (§3.2), never the page.
5. **Forms** use 2–3 column field grids from `lg` (the vacancy form: Job description and Requirements 2, Qualifications and Selection Settings 3). One-field rows stay full width.
6. **Long text keeps a readable measure:** a free-text paragraph that can grow wide gets `max-w-prose` (the applicant job description). It applies to the paragraph, not to its card. Short helper text keeps `max-w-md` (EmptyState, FileDropzone errors).
7. **New v2 pages** (Skills Bank, Resume history, Capture check, System Settings, Score sheet, Reports builder) use a main column plus a right side panel from `xl` when they are built.
8. **Widths that stay:**
   - the auth cards (Login and Sign up 440px, AuthCallback 420px);
   - print pages (EndorsementPrint `max-w-4xl`; the score sheet print page of decision 56 follows the same rule);
   - dialogs and sheets (dialog 560px default, the phone drawer); *Schedule interview is a page since decision 53*; *the review sheet (480px) and the company drawer (440px) are detail dialogs, `max-w-4xl`, since decision 62 (rule 14)*;
   - search inputs (`max-w-md` / `max-w-sm`: a control width, not a page cap);
   - cell truncation (`max-w-56`) and tooltips.
9. **Setup** (`pages/applicant/Setup.jsx`) keeps its `max-w-4xl` for now. Decisions 42, 43 (capture check), 46 and 48 rebuild Setup and the profile form, and they apply rules 1–7 there. *(Done Dec 5, 2026, audit L1, `1d61cd8`: Setup has no width cap any more, like My Profile.)*
10. **Phones (decision 61, shell part):**
    - Below `md` a bottom tab bar (`layouts/BottomNav.jsx`) is fixed to the screen: applicant Profile · Jobs · Applications · Documents; staff Home · Screening · Board · Reports (Board added by decision 58). *(Decision 71: staff **Home · Screening · Endorsements · Reports**; Endorsements, Handshake icon, takes Board's slot.)* *(Item 76, Dec 15, 2026: applicant **Profile · Jobs · Documents**; the Applications tab and the My Applications sidebar item are removed.)*
    - The bar has 56px tabs, a blue active tab with a top indicator and `aria-current`, and the safe-area inset. The content column gets `pb-[calc(4rem+env(safe-area-inset-bottom))]` (none from `md`). The drawer still lists everything.
    - Below `sm`, confirmations (ConfirmDialog, DeclarationDialog) open as bottom sheets.
    - Every dialog and sheet uses `max-h-[calc(100dvh-2rem)]` with inner scrolling, never `vh`.
11. **Phones (decision 61 remainder, Stage A):** a `DataTable` with a `mobileCard` render prop shows one card per row below `md` (`BELOW_MD_QUERY`, 768px): same states, pager and footer, no sort buttons, no Total row. Applicant Management and the Email log use it; the card stacks name / email, labelled values (`dt` muted, `dd` body) and full-width 44px buttons. Tables without the prop keep their sideways scroll inside the table container (rule 4).
12. **Phones (decision 61 remainder, Stage B):** a page whose filters sit in a card shows, below `md`, its active filters as chips and a **Filters** button (`components/shared/FiltersSheet.jsx`, 44px, "Filters, N active") at the end of the chips row. The button opens a bottom sheet titled Filters: the fields scroll, **Clear all** and the main "Show N …" button stay in view; filters apply at once and the main button only closes the sheet. Used by the applicant Job Vacancies page only; the page renders its fields once per layout (card or sheet).
13. **Phones (decision 61 remainder, Stage C):** the Job Vacancies count line names only the cities the applicant chose (`vacancyCountLine`: "5 vacancies in Baliuag, Marilao", three or more "… and N more"; never the default province or a company). Below `sm` a Resume Screening row shows **Uploaded** and **Last change** as a two-column `dl` (muted `dt`, semibold `dd`; the change in `text-warning`), instead of the one-line text it keeps from `sm`. Decision 61 is complete; the manual check of the p15 screens at 360 / 390 / 768px is TC-215 to TC-222.
14. **Detail panels (decision 62, owner change after 61):** no right-side drawers. A detail panel uses `components/shared/DetailDialog.jsx`:
    - **Desktop (from `sm`):** a centered dialog, `max-w-4xl`, `max-h-[90dvh]`, rounded.
    - **Phones (below `sm`):** full screen.
    - **Header:** the panel's `SheetHeader` and the close button, never scrolling.
    - **Body:** `overflow-y-auto` with a thin muted scrollbar (`scrollbar-width: thin`). No wide native bar beside the panel.
    - **Users:** the company detail, the applicant review, the skill panel and Review terms.
    - **Left alone:** the page's own scrollbar and base-ui's scroll-lock gutter, at the window edge (owner: "dialog only").
    - **Still sheets:** the phone menu drawer (left) and rule 10–12's bottom sheets.
    - **Sidebar nav (owner correction):** the nav list in `layouts/Sidebar.jsx` (desktop sidebar and phone menu drawer) keeps `overflow-y-auto` but hides its native scrollbar with `scrollbar-none`, the one `@utility` in `index.css` (`scrollbar-width: none` + `::-webkit-scrollbar { display: none }`). It still scrolls with the wheel, touch and keyboard focus. Log out sits outside the list, always visible. Use `scrollbar-none` nowhere else.
