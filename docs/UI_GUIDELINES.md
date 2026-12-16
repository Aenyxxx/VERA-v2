# VERA — UI Implementation Guidelines

> How to turn [DESIGN.md](./DESIGN.md) (the visual source of truth, derived from the 37 mockup pages) into React + Tailwind 4 + shadcn/ui code.
> **UI redesign (Oct 24, 2026):** visual tokens, component looks and the page → design-image map are now in [UI_REDESIGN.md](./UI_REDESIGN.md) (it replaces the colour values in §2 below; the token names are unchanged). This file keeps the behaviour, copy and reconciliation rules (§4.1 tones, §7, §9).
> **Precedence:** DESIGN.md decides *how things look*. [PRD](./PRD.md) and [APP_FLOW](./APP_FLOW.md) decide *what exists and how it behaves*. Where the mockups show an older process, §9 lists what wins.

---

## 1. Setup checklist (task P0.8)

1. Font: replace Inter with Roboto (variable font, so the design's 600 weight renders exactly).
   `pnpm --filter web remove @fontsource-variable/inter && pnpm --filter web add @fontsource-variable/roboto`
2. Replace the shadcn neutral theme in `index.css` with the tokens in §2. Delete the `.dark` block (no dark theme — DESIGN.md Don'ts).
3. Merge `styles/global.css` and `styles/login.css` into Tailwind classes or `index.css` `@layer components`; delete both files.
4. Fix `cn`: `lib/utils.js` → `twMerge(clsx(...))`; update every `components/ui/*` import from `"cn"` to `"@/lib/utils"`.
5. Theme the generated shadcn components once (§3): 44px controls, 4px radius on buttons/inputs/badges.
6. Add shared components (§4) in `components/shared/`.

---

## 2. Tokens → `index.css`

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";
@import "@fontsource-variable/roboto";

@theme inline {
  --font-sans: 'Roboto Variable', Roboto, Arial, sans-serif;
  --font-heading: var(--font-sans);

  /* shadcn semantic colors */
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);

  /* VERA tokens (DESIGN.md front matter) → classes like bg-nav, text-heading, bg-resume-soft */
  --color-primary-hover: #1054B3;
  --color-primary-pressed: #0D4594;
  --color-primary-soft: #E2F0FF;
  --color-nav: #112B49;
  --color-nav-hover: #1E3A59;
  --color-brand-yellow: #FEDE20;
  --color-surface-subtle: #F0F4F9;
  --color-surface-blue: #F0F8FF;
  --color-heading: #112B49;
  --color-text: #24364B;
  --color-control-border: #71839A;
  --color-success: #137A43;
  --color-success-soft: #E3F6E9;
  --color-warning: #8A5300;
  --color-warning-soft: #FFF5DF;
  --color-error: #B42332;
  --color-error-soft: #FFE6E9;
  --color-info: #1054B3;
  --color-info-soft: #E2F0FF;
  --color-interview: #6F35B5;
  --color-interview-soft: #F0E7FF;
  --color-resume: #087B61;
  --color-resume-soft: #E0F7F1;
  --color-disabled: #E8EDF3;
  --color-progress-track: #E2E9F1;

  /* radius: DESIGN.md sm 4 / md 8 / lg 12 */
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;

  /* layout */
  --spacing-sidebar: 232px;
  --spacing-header: 56px;

  /* type scale (DESIGN.md typography) */
  --text-display: 36px;      --text-display--line-height: 1.2;
  --text-page-title: 28px;   --text-page-title--line-height: 1.25;
  --text-section-title: 20px;--text-section-title--line-height: 1.3;
  --text-card-title: 18px;   --text-card-title--line-height: 1.35;
  --text-body-lg: 16px;      --text-body-lg--line-height: 1.5;
  --text-body: 14px;         --text-body--line-height: 1.5;
  --text-body-sm: 13px;      --text-body-sm--line-height: 1.5;
  --text-label-sm: 12px;     --text-label-sm--line-height: 1.4;
  --text-caption: 12px;      --text-caption--line-height: 1.5;
  --text-metric: 32px;       --text-metric--line-height: 1.15;
}

:root {
  --radius: 8px;
  --background: #F5F8FC;
  --foreground: #24364B;
  --card: #FFFFFF;
  --card-foreground: #24364B;
  --popover: #FFFFFF;
  --popover-foreground: #24364B;
  --primary: #1464D2;
  --primary-foreground: #FFFFFF;
  --secondary: #FFFFFF;          /* secondary button = white fill, blue label (§3) */
  --secondary-foreground: #1464D2;
  --muted: #F0F4F9;
  --muted-foreground: #52647A;
  --accent: #F0F8FF;
  --accent-foreground: #112B49;
  --destructive: #B42332;
  --border: #D7E2EE;
  --input: #71839A;              /* visible control boundary (3.88:1) */
  --ring: #1464D2;
  --sidebar: #112B49;
  --sidebar-foreground: #FFFFFF;
  --sidebar-primary: #1464D2;
  --sidebar-primary-foreground: #FFFFFF;
  --sidebar-accent: #1E3A59;
  --sidebar-accent-foreground: #FFFFFF;
  --sidebar-border: #1E3A59;
  --sidebar-ring: #FFFFFF;       /* white focus ring on the navy rail */
}

@layer base {
  * { @apply border-border outline-ring/50; }
  body { @apply bg-background text-text font-sans text-body antialiased; }
  h1, h2, h3, h4 { @apply text-heading; }
  .tabular { font-feature-settings: "tnum" 1; }
}
```

Usage: `text-page-title font-bold`, `bg-nav`, `text-resume bg-resume-soft`, `rounded-sm`, `w-sidebar`, `h-header`.

**Content width (decision 60, Dec 2, 2026):** the 1440px content cap (`--container-content`, `max-w-content`) is removed; pages use the full width beside the sidebar. The width rules are in [UI_REDESIGN.md §6](./UI_REDESIGN.md#6-v2-layout-rules-decision-60).

---

## 3. shadcn components → design components

Add with `pnpm dlx shadcn@latest add <name>`; theme once, then reuse.

| Design component | shadcn component | Theming rule |
|---|---|---|
| button-primary / secondary / danger / link | `button` | default height **44px** (`h-11 px-4`), `rounded-sm`, `font-semibold`; variants: `default` = primary (`hover:bg-primary-hover active:bg-primary-pressed`), `secondary` = white + blue label + `border border-primary`, `destructive` = outline red (solid red only in the final confirm dialog), `link`; loading state keeps width + spinner + action label |
| input / textarea / select | `input`, `textarea`, `select`, `label`, `field` (react-hook-form) | `h-11 rounded-sm border-input`; textarea min-height 112px; applicant portal uses `text-body-lg` (16px) |
| checkbox / radio | `checkbox`, `radio-group` | 20px visual box in a 44px hit area |
| tabs (experience groups, pool, documents) | `tabs` | muted labels, `text-primary` active, 2px underline indicator |
| table | `table` (+ TanStack Table in `DataTable`) | header `bg-surface-subtle text-label-sm h-10`, rows `h-12`, hover `bg-surface-blue`, actions in last column |
| card / metric tile | `card` | `rounded-md border p-6`, no shadow |
| dialog (560–640px; 720–880px for endorsement table) | `dialog`, `alert-dialog` (destructive confirm) | `rounded-lg p-6`, shadow `0 16px 48px rgba(17,43,73,.24)`, overlay `#112B4980` |
| right drawer (420–480px) | `sheet` (`side="right"`) | company detail, schedule interview, applicant review *(superseded by decision 62: `components/shared/DetailDialog.jsx`, a centered `max-w-4xl` dialog, full screen on phones; UI_REDESIGN §6 rule 14)* |
| tooltip | `tooltip` | `bg-nav text-white text-caption rounded-sm` |
| toast | `sonner` | white, semantic icon; errors persist; success ~6 s |
| badge | `badge` | `rounded-sm px-1 text-label-sm` + tone classes (§4.1) |
| sidebar | `sidebar` | `bg-nav w-sidebar`; active item `bg-primary`; hover `bg-nav-hover`; Log out pinned to the bottom *(item 75: HR / admin also get the System settings gear beside it)* |
| file upload | `FileDropzone` (shared, built on `input type=file`) | PDF only, ≤ 10 MB message shown, upload/failed/complete states |
| pagination | `pagination` | range + total + page controls |
| skeleton | `skeleton` | list loading |
| calendar / date-time | `calendar` + `popover` | interview scheduling |

---

## 4. Shared components (`components/shared/`)

| Component | Purpose |
|---|---|
| `PageHeader` | title (`text-page-title`), optional supporting sentence, right-side actions. *Decision 36: most pages pass no sentence (no empty `<p>` is rendered); see the note under §6* |
| `StatusBadge` | `<StatusBadge kind="application" value={status} audience="hr|applicant" />` → label + tone from `@vera/shared` |
| `ScoreChip` / `ScoreBar` | resume (teal), interview (purple), final (blue); numeric % always visible; `null` → "Not evaluated" |
| `ScoreBreakdownDialog` | View matching details: matched/missing skills, per-requirement similarity and credit, interview ratings × weights, final formula with the same rounded numbers (ALGORITHM.md §4). Title "Score breakdown: {name}" only: no "Rank N" line or text under it (decision 24, Oct 19); the rank is the ranking table's column |
| `MetricTile` | dashboard total (`text-metric tabular`), optional link to the filtered list or the tile's working page (decision 38) |
| `DataTable` | TanStack Table + shadcn table, sorting, pagination, empty/no-match states |
| `EmptyState` | icon, message, primary action ("Add company", "Upload resume"). *Decision 36: the title alone is enough; a description is optional and left out where it only explained the workflow* |
| `ConfirmDialog` | names the record and the consequence |
| `FileDropzone`, `FileRow` | uploads and document rows (type, filename, size, uploaded at, status, actions) |
| `DocumentViewer` | PDF preview ⅔ + metadata/actions ⅓ (Mark as verified, Request new copy) |
| `Timeline` | application status history (from `application_status_history`) |
| `DeadlineHint` | "Respond by Oct 9, 5:00 PM (3 days left)" |
| `SkillGrid` | *Item 77 (Dec 16, 2026):* every list of skills, in tidy columns: `<SkillGrid label items renderItem getKey columns="wide" \| "narrow" ordered className />` → a `ul` / `ol` grid; each cell's chip, pill or button fills the cell |

**Skill grid rule (item 77, Dec 16, 2026; adviser revision):** a list of skills is never a wrapping row of chips or a comma list; it is a `SkillGrid`. **wide** = `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3` for a full page or a large window (DetailDialog, the vacancy form, the template window); **narrow** = `grid-cols-1 sm:grid-cols-2` for a card, a half column or a small window (`sm:max-w-2xl` dialogs, My Profile, the client panel, the New vacancy preview, the applicant job page). Print pages (score sheet, printable endorsement) add `print:grid-cols-3`. Same order and labels as the data; **no truncation** (no "+N more"): long names wrap inside their cell (`min-w-0 wrap-anywhere`). A grouping keeps **one grid per group**, each under its own heading or label (Matched / Missing; each category in the skill picker). The chip, pill or bullet look of each place is unchanged. *Not grids:* table cells (resume history "What changed", the Skills Bank row's other names), counts, and the typed text of a vacancy made before the bank. **Skill picker:** a chosen option is `aria-pressed="true"` + `aria-disabled="true"`, **not** natively `disabled` (a disabled button drops keyboard focus to the page), styled `aria-disabled:cursor-default` with a lighter fill; its handler returns early, so click, Enter and Space add nothing; only the × in the chosen list removes it. Enter in the picker's search box does nothing.

**Company logo (item 82, Dec 16, 2026; adviser revision):** the company avatar (`features/companies/CompanyAvatar.jsx`, the `size-10 rounded-lg` tile next to a company name) shows the company's **logo** on staff screens (HR and admin: company list and window, vacancies, screening, endorsements) from one `GET /api/admin/companies/logos` map; without a logo, for any other role, or when the link fails to load, it shows the **initials** as before. It stays decorative (`aria-hidden`; the name is always next to it). The client's header avatar shows its own company's logo (read-only). Applicants never see a logo (rule 4). HR and admin upload, replace or remove it in the company window's logo card (`CompanyLogoCard`), with the decision 49 confirm.

### 4.1 Status tones

Tone classes: success `bg-success-soft text-success` · warning `bg-warning-soft text-warning` · error `bg-error-soft text-error` · info `bg-info-soft text-info` · interview `bg-interview-soft text-interview` · neutral `bg-surface-subtle text-muted-foreground`.

| Application status | HR label | Applicant label (APP_FLOW §6) | Tone |
|---|---|---|---|
| prescreen_failed | Prescreen failed | Not qualified | error |
| below_threshold | Below threshold | Not shortlisted | neutral |
| waiting_pool | Waiting pool | Application received | neutral |
| shortlisted | Screening | Under review | info |
| interview_scheduled | For interview | Interview scheduled (old rows only, decision 37) | warning |
| interview_confirmed | For interview *(decision 37; was "Interview confirmed")* | Interview scheduled *(decision 37)* | interview |
| did_not_pass | Did not pass | Not selected (kept in applicant pool) | error |
| passed | Passed | Under final review | success |
| passed_awaiting_confirmation | Awaiting confirmation | Passed — for endorsement (old rows only, decision 37B) | warning |
| for_endorsement | For endorsement | For client interview | info |
| endorsed | Endorsed | For client interview | info |
| final_interview_scheduled *(Phase 2)* | Final interview | Final interview scheduled | interview |
| for_hiring *(Phase 2; old rows only, decision 37C)* | For hiring | For hiring | info |
| for_training *(decision 37C)* | For training | For training | info |
| for_requirements *(decision 37C)* | For requirements | For requirements | info |
| for_orientation *(decision 37C)* | For orientation | For orientation | info |
| hired | Deployed *(decision 37C; was "Hired")* | Deployed | success |
| not_hired | Not hired | Kept in applicant pool | error |
| training_failed | Training failed | Kept in applicant pool | error |
| standby | Standby | Kept in applicant pool | neutral |
| terminated | Terminated | Closed (you continued with another job) — old rows only: confirming an interview does not touch any other application, because an applicant has at most one ongoing application (BR-17) | neutral |
| dropped | Dropped | Closed (no response) | neutral |
| archived | Archived | Application closed *(decision 39-3, was "Closed (not endorsed)": HR removed the applicant at the final interview)* | neutral |
| not_selected | Not selected | Not selected (kept in applicant pool) | neutral |

While the applicant has an ongoing or hired application, the job list and job detail show an info notice ("You have an ongoing application for {job}. You can apply to another job once it is finished.") and Apply is disabled (BR-17). Every final status except hired shows the next action "You can apply to other jobs".

Documents: pending "For verification" (warning) · verified "Verified" (success, check icon) · rejected "Rejected" (error) · reupload_requested "Reupload required" (warning + reason).
Vacancy: draft (neutral) · open "Active" (success) · closed (neutral) · endorsing (info) · filled (success) · archived (neutral).
Interview: pending_confirmation "Awaiting confirmation" (warning; old rows only) · confirmed "Scheduled" (info; decision 37: every new interview, set at once) · completed (success) · no_show / expired (error) · cancelled / rescheduled (neutral).

Labels live in `packages/shared/src/labels.js` (`@vera/shared`); components never hard-code them. Applicant labels match APP_FLOW §6 exactly; the UI says "applicant pool" (`talent_pool` is only the DB name).

---

## 5. Shell and navigation

- Sidebar 232px navy (`bg-nav`), emblem ~80px + "VERA" at top, destinations, Log out at the bottom (red exit icon, readable label; same wording as the header menu); scrolls on short screens.
- Header 56px white: page context left; notification bell (real unread count), avatar initials, name + role, account menu right.
- Main: `p-6`, panel gaps 24px, full width beside the sidebar (no content cap since decision 60, UI_REDESIGN §6). Detail pages keep the parent nav item active.

**HR / Admin navigation (reconciled)**

| # | Label | Route | Note |
|---|---|---|---|
| 1 | Dashboard | `/admin` | |
| 2 | Company List | `/admin/companies` | page heading "Company Management" |
| 3 | Job Vacancies | `/admin/vacancies` | |
| 4 | Applicant Management | `/admin/applicants` | *removed by decision 74 (Dec 12, 2026): a redirect to the board* *(item 80, Dec 16, 2026: the redirect now opens User Management → Applicant accounts, `/admin/users?tab=applicants`)* |
| 5 | Resume Screening | `/admin/screening` | |
| 6 | Interview Assessment | `/admin/interviews` | Oct 19: singular, matching the list and evaluation page titles (the mockup's "Interviews Assessment" is no longer used) |
| 7 | Endorsement Management | `/admin/endorsements` | includes client outcomes + post-hiring (§9) |
| 8 | Applicant Pool | `/admin/talent-pool` | DB name `talent_pool` |
| 9 | Recruitment Reports | `/admin/reports` | optional (ROADMAP P9.6). *Decision 34: in the sidebar as the **last** item for HR and admin (icon `BarChart3`); a sample-data preview* |
| — | Settings | `/admin/settings` | below a divider |
| — | User Management · Competencies | `/admin/users` · `/admin/competencies` | **admin only**, below a divider |

**v2 navigation now (decision 71, Dec 12, 2026; the table above is the v1 plan):** the HR / admin sidebar has **12 items**: Dashboard · Company List · Job Vacancies · Applicant Management · Resume Screening · Interview Assessment · Endorsement Management · Applicant Pool · User Management · Skills Bank · Recruitment Reports · System Settings (the same for HR and admin; `layouts/navigation.js`). There is no **Application Board** item: the board (decision 58) is the **Board** tab of Endorsement Management (tabs Board, the default, · Outcomes; `?view=board | outcomes`), and `/admin/board` redirects there. Phone bottom bar (below `md`, decision 61): staff **Home · Screening · Endorsements · Reports**; applicant Profile · Jobs · Applications · Documents.

**v2 navigation now (decision 74, Dec 12, 2026; supersedes the sentence above for the sidebar):** the HR / admin sidebar has **11 items**: Dashboard · Company List · Job Vacancies · Resume Screening · Interview Assessment · Endorsement Management · Applicant Pool · User Management · Skills Bank · Recruitment Reports · System Settings. There is no **Applicant Management** item: its features are on the board (each card's **Account actions** menu, the **Search name or email** with **Other jobs**, the Vacancy picker's **Not applied to a job**), and `/admin/applicants` redirects to `/admin/endorsements?view=board`. The phone bottom bar is unchanged.

**v2 navigation now (item 75, Dec 15, 2026; adviser revision; supersedes the System Settings item above):** the HR / admin sidebar has **10 items** (the list above without System Settings; Recruitment Reports is last). System Settings is a **gear button** in the sidebar's bottom block, beside **Log out** (`layouts/Sidebar.jsx`, `STAFF_SETTINGS` in `navigation.js`): `size-11` square, the `Settings` icon `size-5`, `aria-label` and native `title` tooltip "System settings", the active pill (`bg-primary text-white shadow-glow`, `aria-current="page"`) on every `/admin/settings` tab; outside the scrolling list, in the desktop sidebar and the phone drawer (there is no collapsed sidebar); HR and admin only. The header's page context still reads System Settings there. The header avatar shows the applicant's own photo (decision 48), else the initials.

**v2 navigation now (item 76, Dec 15, 2026; adviser revision; supersedes the applicant bar above and A12's My Applications item):** the applicant sidebar and phone drawer are **My Profile · Job Vacancies · My Documents**; the applicant phone bottom bar is **Profile · Jobs · Documents** (the **My Applications** item and the **Applications** tab are removed). The My applications card stays on My Profile; `/applicant#my-applications` (old links) still scrolls to it, and My Profile is the highlighted item with or without the hash. `isNavItemActive` matches by path only (no nav address has a query or a hash).

**v2 navigation now (item 81, Dec 16, 2026; adviser revision; supersedes decision 71's Board tab and decision 74's board features above):** the sidebar and the phone bar are unchanged (**Endorsement Management** / **Endorsements** → `/admin/endorsements`). That page has **no view tabs**: it is the vacancy list. The board is the **Board** view of each vacancy's endorsement page: a **List \| Board** switch under the header card (the shared `Tabs`, `aria-label="View"`, the same look as System Settings' tabs; `?view=board`, absent = List; not shown for an archived vacancy). The board shows that vacancy's endorsement columns only (Endorsed / Final interview · For training · For requirements · For orientation · Deployed · Closed) with the **Search name or email** box above them; no Vacancy / Client / City pickers, no Other jobs, no Not applied to a job (those are in User Management → Applicant accounts, item 80). Cards, the ⋯ account menu, drag, **Move to…** and the phone chips (starting on Endorsed / Final interview) look as before.

**Sprint scope (ROADMAP §6):** Settings, Recruitment Reports, User Management, and Competencies are deferred, so they are not in the sidebar yet (`apps/web/src/layouts/navigation.js`). *(Since then: User Management is built (decision 19, admin only) and Recruitment Reports is in the sidebar as a sample-data preview (decision 34); Settings and Competencies stay out.)* The login page hides Google sign-in and Forgot password until they are built. The bell has no count until notifications exist (S11).

**Applicant navigation:** My Profile (`/applicant` — the dashboard: profile card, status panel, upcoming interview, notifications) · Job Vacancies · My Documents. *(Item 76, Dec 15, 2026: these three again; v2's My Applications item (A12, decision 61) was removed; phone bar Profile · Jobs · Documents.)*

Responsive (DESIGN.md Layout): ≥1200 full sidebar; 768–1199 sidebar becomes a `sheet` drawer; <768 single column, 16px padding, tables scroll inside their container.

---

## 6. Page → mockup map

| Route | Mockup | Build notes |
|---|---|---|
| `/login` | HR p.1 | 58/42 split; Montserrat only for the brand tagline; add **Create account** link (applicant sign-up) in place of "Contact your administrator" for applicants |
| `/signup`, `/signup/verify`, `/forgot-password`, `/reset-password` | — (not in mockups) | reuse the login card layout; 6-box OTP input (`input-otp`) |
| `/admin` | HR p.2 | 6 tiles: Total applicants, Waiting pool, For screening, For interview, For endorsement, Hired (+ active vacancies in header or 7th tile); upcoming interviews table |
| `/admin/companies` | HR pp.3–5 | table + Add company dialog + detail `sheet`; add **Website** field |
| `/admin/vacancies` (+new, :id) | HR pp.6–8 | 3-col cards; form groups Company & Position · Job Description · Key Responsibilities · Qualifications (prescreen) · **Selection Settings** (slots, cap, endorsement count, threshold, passing score — new group; named "Pipeline settings" before decision 35, same name on the detail panel). *Decision 35: no helper lines under the Requirements and Qualifications groups, no shortlist / cap / threshold hints (the published "Can only be raised" hint stays); weights text "Set how much each section counts. Weights must total 100%."* · Competency weights = the 3 Competency Profile **sections** (A/B/C, items listed under each; live total, must be 100%, 0% allowed) |
| `/admin/vacancies/:id` ranking | HR pp.9–11 | ranking table with ScoreChips; Notify dialog; Matching Details dialog with worked calculation. *Decision 32: the Notify dialog adds the shared `FinalInterviewFields` (fieldset "Final interview with the client (Philippine time)": Date, Time, "Location and details"; all required, errors under the fields). *Decision 35: labels "Notification title" and "Location and details" (no "(fixed)" / "(no company name)"), and no hint under the message; the API's company-name check and 422 are unchanged.* Decision 33: a last column (header "Endorsement packet", screen-reader only) shows a secondary **Download** button (`PacketButton`, aria-label "Download {name}'s endorsement packet", spinner while pending, errors as a toast) on rows that passed and are in `PACKET_STATUSES`* |
| `/admin/users` *(Phase 4, decision 19)* | — | admin only (nav item hidden from HR): staff table (name + email, role, Active/Inactive badge, last sign-in), **Add HR account** dialog (Email, Full name, Password, Confirm password; "Passwords do not match" under the confirm field), **Edit** dialog on every row (decision 22, Oct 19: title "Edit {name}", the email as text, Full name, New password + Confirm new password, "Leave blank to keep the current password"; only changed fields are sent; "Nothing to change." when none), Deactivate / Activate confirm; your own row has Edit only *(item 80, Dec 16, 2026: a tab **Applicant accounts** for HR and the admin, built like the Email log (a filter card with Search, Account and Application above a `DataTable` with a server pager in its footer, `mobileCard` on phones); the row's actions are the shared `AccountActionsMenu` (`features/applicants`, ghost icon button, 44 px on phones), the job title a link)* |
| `/admin/applicants` (+:id) | HR pp.12–13 | stage tiles, table, documents with download + ZIP; add status timeline. *Decision 39-4 (Oct 25; no mockup, the look moved from the Applicant Pool, decision 37D): a last **Account** column: `Badge` **Active** (success tone) / **Inactive** (neutral tone), "Reason: …" (`text-body-sm`, muted) while inactive, and a small **Deactivate** (destructive, `UserX`) / **Activate** (secondary, `UserCheck`) button, aria-label "Deactivate {name}'s account". `AccountDialog` = `ConfirmDialog` with a required **Reason** textarea; when the current application is ongoing, a warning note (`role="note"`, `bg-warning-soft`, `TriangleAlert`) says it will be closed; a Deployed row gets a muted line "Their Deployed application for {job} stays as it is."* |
| `/admin/screening` (+:vacancyId) | HR pp.14–15 | vacancy list → tabs *Applicants with Work Experience* / *First-Time Job Seekers*; **no Run Resume Screening button** (shortlist is automatic; show "Shortlist updates automatically" caption + last refreshed time) |
| `/admin/screening/:vacancyId/:applicationId` | HR pp.16–17 | DocumentViewer; Mark as verified; Request new copy (reason required, shows deadline) |
| schedule interview `sheet` | HR p.18 | date, time, duration, meeting link, interviewer; reminders are automatic (24 h) — show as info text, not toggles. *Sprint (S13): a `dialog` over the review sheet (also used for **Edit time** on `/admin/interviews`); date + time inputs in Philippine time (sent as +08:00) instead of `calendar` + `popover`; no reminder text, because reminders are deferred (ROADMAP §6)* |
| `/admin/interviews` (+:vacancyId) | HR pp.19–20 | combined list; evaluation page (decision 13): rubric 60% on the left + applicant card 40% on the right (summary, 3 score slots, View resume, Save evaluation; on phones below the rubric); rubric = the **Competency Profile**: all 15 items rated 1–5, grouped by section A/B/C with the section weight shown, the five rating interpretations once per section as column headers aligned with the 1–5 columns, each row showing only the number and the radio (decision 23, Oct 19, replaces the text on each choice; every radio keeps "{interpretation} {n}" as its accessible name; phones hide the headers and show the compact "Rating scale" key), live section %, interview score, and overall rating of probability of success (S14) |
| `/admin/endorsements` (+:vacancyId) | HR pp.21–22 | vacancy rows → confirmed candidates; Generate form, Send to company, Download (single/bulk); tabs **Outcomes** (Hired / Not hired) and **Post-hiring** (details form, training failed). *Decision 32: the **Create endorsement** confirm has the same `FinalInterviewFields` (empty, required). A 409 `FINAL_INTERVIEW_CHANGED` shows a warning box (`bg-warning-soft`, not the red error) naming the applicants who were told another time; the confirm button becomes "Create and send 'time changed'"; editing the schedule clears the warning. Decision 33: no Download packet on the Outcomes rows (it is on the Ranking tab)* *Decision 37C: each Outcomes row has a **stage tracker** (`features/endorsements/StageTracker.jsx`: an `ol` "Client stages" of 5 rounded pills — Final interview · For training · For requirements · For orientation · Deployed; done = success tone with a check icon, current = info tone, semibold, `aria-current="step"`, upcoming = neutral) under the badges, and **only the next valid buttons**: Final interview: secondary **Change time**, primary **Proceed**, destructive **Not hired**; For training: primary **Training passed**, secondary **Training failed**, destructive **Not hired**; For requirements: primary **For orientation**, destructive **Not hired**; For orientation: primary **Mark as deployed**, destructive **Not hired**; Deployed: none. Each stage button opens a ConfirmDialog (e.g. "Move {name} to For training?"). Not-hired / training-failed rows are not listed; a batch with none left shows "No applicant from this endorsement is still with the client." and keeps **Printable page**. The vacancy cards' "Hired" count reads **Deployed**; the rematch line and **Run rematch again** are no longer on this tab* *Decision 39-3: the vacancy page shows the header card and the Outcomes view only (no tabs, no Candidates, no Create endorsement); a Final interview row adds a secondary **Remove** (user-minus icon) → ConfirmDialog "Remove {name} from the endorsement?" with a required **Reason** and the solid red **Remove from endorsement**; the list rows show only **Endorsed** and **Deployed** counts.* *Item 81 (Dec 16, 2026): `/admin/endorsements` shows the vacancy rows only (no Board · Outcomes tabs); the vacancy page adds a **List \| Board** switch (`Tabs`, "View") under the header card, replacing the **View on the board** button: List = the Outcomes view above, Board = the board of this vacancy's endorsed applications (decision 58's columns from Endorsed / Final interview to Closed, cards and moves unchanged). No switch for an archived vacancy.* |
| `/admin/talent-pool` | HR pp.23–24 | *~~Decision 37C: a **Run rematch again** button on a not-hired Returned by Client row~~ — removed by decision 39-2 (Oct 25): no rematch button; the "Latest offer or invitation" cell shows only the offer or "None".* tabs **Waiting** (available) · **Invited**; history dialog = Timeline; Invite to vacancy. *Phase 3 (decision 18; PRD wins): tabs **Waiting** · **Returned by Client** (by pool reason, `POOL_TABS`), column "Latest offer or invitation" with a kind badge, per-tab empty states; no manual invite. The vacancy detail gains a **Pool invitations** tab (run summary, Run pool matching again, invitation table).* *Decision 37D: tabs on the left and a **Search name or email** `Input` (search icon, like Applicant Management; `?q=` kept across tabs; no-result empty state "No applicant matches this search") on the right; the Applicant cell shows the email under the name; a last **Account** column: `Badge` Active (success tone) / Inactive (neutral tone), the reason as a caption while inactive, and a small button **Deactivate** (destructive outline) / **Activate** (secondary) → `ConfirmDialog` naming the applicant and the consequence; Deactivate has a required **Reason** textarea and the solid red confirm.* *Decision 39-4 (Oct 25): the Account column is **read-only** here (badge + reason caption, no buttons, no dialog); the control is on Applicant Management.* |
| `/admin/reports` | HR p.31 | optional; charts from real data; PDF/Excel export only if implemented. *Decision 34 (Oct 20): a placeholder with **sample data** and no API: `PageHeader` with **Export PDF** / **Export Excel** (*owner change Oct 20: enabled, normal secondary look, inactive: no request, navigation, download, or toast; no "Coming soon" and no banner*), 4 `MetricTile`s, two chart cards drawn in HTML/CSS (no chart library): **Applicant progress** (named "Recruitment pipeline" before decision 36; horizontal bars, one hue `#1464D2`, direct value labels) and **Hiring outcomes** (one stacked bar, fixed categorical order `#1464D2` / `#eb6834` / `#1baf7a` with 2px gaps and a legend naming each value; checked with the dataviz palette validator), each mark focusable with a hover/focus tooltip; then a **Vacancy performance** `DataTable` (the table view of the same numbers)*. *Decision 36: no page description; no "What happened to the N endorsed applicants." line in Hiring outcomes*. *Decision 40-4: a period selector under the header, the shared `Tabs` / `TabsList` look (`aria-label="Period"`: Week · Month · Year, Month selected first, local state); it swaps the tiles, both charts and the table to that period's sample set (`SAMPLE_PERIODS`); still no API* |
| `/applicant` | Applicant p.1 | 60/40: profile card · status panel + **Upcoming interviews** (decision 37: no confirmation pop-up or button; the agency interview with its meeting link at once and **Request reschedule** only before the interview time; the client's final interview as its own row with a "Final interview" badge, date, time and details, never the company) + notifications. *Decision 31, amended by 35: the profile card header has the initials avatar (first + last name, `bg-nav`) only; no Upload photo button in view or edit mode, no file input (the header account menu is unchanged)* |
| `/applicant/setup` | — | dropzone → parsing state → profile card in edit mode → Confirm profile. *Decision 35: header "Upload your resume to get started."; step 2 starts with `ProfilePhotoPicker` (initials avatar `size-16` + secondary **Upload photo**, hidden `input accept="image/*"`, non-image → "Choose an image file."; the chosen image is a local object-URL preview in the avatar, never uploaded or saved), then "Check your profile and fill in any missing fields."; labels "Contact number" and "Height in cm" (still optional); every input stays white with the normal border (no faded disabled Age / Email, no autofill tint, no gray in OS dark mode)* |
| `/applicant/jobs` (+:id) | Applicant pp.2–3 | 2-col cards, no company; detail with Apply |
| Apply dialog | Applicant p.4 → **replaced** | radio group *First-time job seeker* / *Experienced* + optional "Attach documents to this application?" checklist of current documents (none checked, Select all; decision 16) + Submit application |
| `/applicant/documents` | Applicant pp.5–6 | Resume tab (one file; **Re-upload** opens Replace resume, allowed during active applications, decision 16) · Supporting documents tab · Requests list. **Upload document** dialog (decisions 29–30): title, **Document type** select with only Certificate · Diploma · Other, name field for Certificate/Other, `FileDropzone` ("PDF only, up to 10 MB."); no description line. HR's **Request a document** select lists the same three |

*Decision 40-1 (Oct 25, text and small UI changes; the PRD rules are unchanged):*
- **`/admin` Dashboard:** 7 `MetricTile`s (no Waiting pool; `SHOWN_TILES` in the page, the API keeps 8).
- **Company detail `sheet`:** 4 count rows (Vacancies, In agency interview, Deployed, Total endorsed); no Awaiting client.
- **`ScoreBreakdownDialog`:** the matching `Block` is titled **RESUME MATCHING**; no WSM-01 caption beside the interview `Score`.
- **Review sheet → Matching details:** scores, Matched / Missing pills; no "Matching notes" list.
- **Evaluate page (`/admin/interviews/…`):** the Scores block has its three `ScoreSlot`s and the pass / below line, no formula line.
- **`/admin/users` dialogs:** each password field is a shared `PasswordInput` (`components/shared/PasswordInput.jsx`): the `Input` with `pr-12` and a right-aligned eye button (`Eye` / `EyeOff`, `aria-label` "Show password" / "Hide password", `aria-pressed`, `aria-controls` = the field), as on Login. Edit account's description: "Share a new password with the staff member."
- **`/applicant/documents`:** no info note on the Resume tab; the Supporting documents note reads "Optional. Upload them early to speed up screening."

*Decision 40-3 (Oct 25, archive vacancies):*
- **`/admin/vacancies`:** `PageHeader` actions are a secondary **Archive vacancies** button (`Archive` icon) before **Create job vacancy**. "All statuses" hides archived vacancies; **Archived** stays an option of the status select.
- **`ArchiveVacanciesDialog`** (`Dialog`, `sm:max-w-[560px]`): title "Archive vacancies", a description of what archiving does; a **Select all** row and one bordered row per vacancy (checkbox, job title, company, `StatusBadge` Closed / Filled; selected rows `border-primary bg-primary-soft`, the ApplyDialog pattern; each checkbox is named "{job} {company} {status}"); a muted line for closed vacancies left out; empty text "No vacancies can be archived right now."; footer Cancel + solid red **Archive N vacancies** (disabled until something is chosen, spinner while running). After the run: a **Results** list (`CircleCheck` success / `CircleX` error + "Archived …" / "Not archived: {reason}") and **Done**.
- **Vacancy page Archive confirm on a filled vacancy:** no close-out summary; the text says nothing else changes.

*Decision 36 (Oct 24, text only):*
- **No `PageHeader` description** on `/admin/applicants`, `/admin/screening`, `/admin/interviews`, `/admin/endorsements`, `/admin/talent-pool`, `/admin/users`, `/admin/reports`, `/applicant` (My Profile), or `/applicant/documents`.
- **No description element** in the company detail `sheet` or the **Add HR account** dialog, so they have no `aria-describedby`.
- **Empty states keep only their title** on the Dashboard upcoming interviews, `/admin/interviews` (the "Go to Resume Screening" link stays), the Candidates and Outcomes tabs, Applicant Pool → Returned by Client (the Waiting tab keeps its line), and the applicant Requests tab.
- **Candidates tab:** only "N notified applicant(s) still to answer." when someone is still to answer. *Decision 37B: that line is gone (nobody answers); the header reads "N for endorsement", and each row has a destructive-outline **Remove** button → ConfirmDialog "Remove {name} from the endorsement?" with the consequence and a required **Reason** (5–500), solid red **Remove from endorsement**.* *Decision 39-3: the Candidates tab is removed; Remove moved to the Outcomes row at the Final interview (secondary button). The Ranking tab's Notify dialog is titled "Notify and endorse N applicant(s)?", its confirm button **Notify**, toast "Notified and endorsed N applicant(s)."*
- **Ranking tab, Notify closed:** the heading only.
- **Resume Screening:** "Locked slots stay with their applicants." and "No one is waiting.".
- **Login subtitle:** "Virtual Employment and Recruitment Assistant".

---

## 7. Copy rules

- Sentence case everywhere except proper nav labels. Buttons say exactly what happens and keep the same verb in the toast: *Publish vacancy* → "Vacancy published".
- Key action names: Upload resume · Confirm profile · Submit application · Mark as verified · Request new copy · Schedule interview · ~~Confirm attendance~~ (removed, decision 37) · Request reschedule · Save evaluation · Notify applicant · ~~Confirm endorsement~~ (removed, decision 37B) · Remove from endorsement (HR, decision 37B) · Generate endorsement form · Send to company · Mark as hired · Mark as not hired · Send post-hiring details · Invite to vacancy.
- Errors say what happened and how to fix it: "This PDF has no selectable text. Upload a text-based PDF (not a scanned image)."
- Deadlines always show date, time, and time zone (Asia/Manila) plus days left.
- Never show a score without its label and %; never show 0 for an interview that did not happen.

---

## 8. Quality checklist per screen

- [ ] Loading, empty, no-match, error, and success states.
- [ ] Keyboard: focus visible (blue ring; white on the navy rail), dialogs trap focus and return it.
- [ ] Inputs keep values after a failed submit; errors are next to the field.
- [ ] Applicant/job/company context visible in every review dialog and drawer.
- [ ] Readable at 360, 768, 1024, 1440 px and 200% zoom; tables scroll inside their own container.
- [ ] Score values identical in ranking, matching details, and evaluation views.
- [ ] No company information on applicant screens.

---

## 9. Reconciliation: mockups vs agreed process

| Mockup / DESIGN.md | Agreed (PRD) — build this |
|---|---|
| "Run Resume Screening" button (HR p.15) | Removed; shortlist (2 × slots per group) refreshes automatically |
| Apply dialog selects documents (Applicant p.4) | Radio button for applicant type; stored resume is used. *(Decision 16: an optional checklist of the applicant's current supporting documents is back; the resume is never chosen.)* |
| Interview rubric separate from vacancy competency weights; scores 0–100 | Superseded by S9b (next row) |
| Rubric criteria (Communication Skills, Technical Knowledge, Attitude and Behavior, Analytical Thinking, Overall Impression); 6 flat competencies in the vacancy form | **Competency Profile** (the agency's form): 3 sections / 15 items, every item rated 1–5 in every interview; the vacancy weights the **3 sections** (total 100%, 0% allowed); interview = two-level WSM (ALGORITHM.md §4 WSM-01); plus an informational overall rating of probability of success (WSM-02). *(S9b, decided Oct 7, 2026)* |
| 50/50 final formula marked "proposed" | Confirmed: final = (matching + interview) / 2 |
| Applicant Pool tabs Waiting / Final Interview / On Training | Applicant Pool = talent pool (Waiting, Invited). Final (client) interview and training are tracked in Endorsement Management as outcomes and post-hiring details; client interview scheduling stays outside VERA (optional date field only) |
| Final-interview scheduling drawer (address, person to look for) | Not built (client handles it); HR records the outcome |
| Training invitation form | Post-hiring details form (training schedule, pre-employment requirements, orientation, deployment) |
| Recruitment Reports page | Optional, after all PRD requirements (P9.6). *Decision 34: a sample-data preview (banner, disabled exports) until real reports are built* |
| Company form has Website | Added (`company.website`) |
| My Profile shows age and birthday | Age is computed from birthday (read-only) |
| Age/gender in vacancy qualifications "policy undecided" | Used only as HR-set prescreen conditions; never in any score |
| Applicant job detail lists age range and gender | **Not shown on any applicant screen** (and not returned by the applicant API). RA 10911 (Anti-Age Discrimination in Employment Act) prohibits publishing job notices that state age preferences; gender preferences in job ads raise similar anti-discrimination concerns. Both are still enforced at apply time (prescreen) and the `prescreen_failed` notification names the unmet condition (FR-APP-03). Applicants see required skills, minimum years of experience, minimum education, and minimum height (when set). *(decided Oct 7, 2026)* |
| No registration/recovery screens | Built per APP_FLOW §2 using the login card layout |
| Notify Applicant = availability message | Notify = "passed, confirm endorsement" with editable text and a 3-day deadline; *decision 32:* plus the client's final interview (date, time, details), which the applicant's **Confirm your endorsement** pop-up shows ("Message from the agency (with your final interview)"). *Decision 37B:* an information notice "Selected for endorsement: {job}" (no deadline, no pop-up, nothing to confirm); the applicant moves to For endorsement at once |
