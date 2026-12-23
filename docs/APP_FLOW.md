# VERA — App Flow

> How users move through VERA: routes, screens, flows, and state machines.
> Requirements live in [PRD](./PRD.md); endpoints in [TRD](./TRD.md) §6; tables in [DATABASE_SCHEMA](./DATABASE_SCHEMA.md).

---

## 1. Route map (`apps/web`)

### 1.1 Public
| Route | Screen | Notes |
|---|---|---|
| `/login` | Login | email/password, remember me, forgot password, Google, link to sign up *(v2, item 93: **Forgot password?** under the form; after a reset the page says "Password changed. Please sign in with your new password."; Google still not shown)* |
| `/signup` | Applicant sign-up | email, password, confirm, privacy consent *(v2, decision 42: **Create account** opens the Data Privacy Notice and Consent pop-up, then the 6-digit code)* |
| `/signup/verify` | Enter 6-digit code | resend code (60 s cooldown) *(v2, decision 41: built as the code step inside `/signup`, no separate route)* |
| `/forgot-password` | Request reset link | *(v2, items 93 + 94: built as one page with three steps (email → 6-digit code, "The code expires in 5 minutes." → new password + confirm); admin and applicant accounts only; a signed-in visitor goes home, like `/login`)* |
| `/reset-password` | Set new password | opened from the email link *(v2, item 93: not built; the new password is the third step of `/forgot-password`, no link)* |
| `/auth/callback` | OAuth / email link landing | resolves session, then role redirect |

### 1.2 Applicant (`role = applicant`)
| Route | Screen | Sidebar |
|---|---|---|
| `/applicant/setup` | Upload resume → review profile → confirm | (sidebar disabled until done) |
| `/applicant` | Dashboard (profile card, status panel, interview, notifications) | My Profile |
| `/applicant/jobs` | Job Vacancies list *(item 79: **Recommended for you** first, then **Other jobs**; the order from the API; no job hidden, counts unchanged; "Upload a resume with your skills to see jobs recommended for you." without any skill)* | Job Vacancies |
| `/applicant/jobs/:vacancyId` | Vacancy detail + Apply *(item 79: a check on each required skill the applicant has)* | Job Vacancies |
| `/applicant/documents` | My Documents (Resume tab, Supporting tab, Requests) | My Documents |
| `/applicant/review` | *(v2, decision 44)* Review extracted details (skills chips, education, contact; declaration). *Decision 66 (Dec 12, 2026): removed; the route redirects to `/applicant` (skills and jobs change only in the review right after an upload)* | (was: My Profile → Edit extracted data) |
| `/applicant#my-applications` | *(v2, A12)* My Profile scrolled to the My applications card *(item 76, Dec 15, 2026: no menu item or tab links here any more; an old link still opens My Profile at the card)* | ~~My Applications~~ My Profile *(item 76: My Profile is highlighted with or without the hash)* |
| `/applicant/notifications` | All notifications | (bell in header) |

### 1.3 Admin / HR (`role = admin | hr`)
| Route | Screen | Sidebar |
|---|---|---|
| `/admin` | Dashboard | Dashboard |
| `/admin/companies` · `/admin/companies/:id` | Company List · Company detail | Company List |
| `/admin/vacancies` · `/admin/vacancies/new` · `/admin/vacancies/:id` · `/admin/vacancies/:id/edit` | Vacancies · form · detail (ranking) | Job Vacancies |
| `/admin/applicants` · `/admin/applicants/:id` | Applicant Management · applicant detail *(Sprint S18: the detail page is cut, so `/:id` stays a placeholder; §4.7)* *(**Decision 74, Dec 12, 2026:** both are only a redirect to `/admin/endorsements?view=board`, replace, query params dropped; the page is removed and its features are on the board, §4.9)* *(**Item 80, Dec 16, 2026:** both now redirect to `/admin/users?tab=applicants` (User Management → Applicant accounts, §4.8), replace, query params dropped)* | ~~Applicant Management~~ *(no item since decision 74)* |
| `/admin/screening` · `/admin/screening/:vacancyId` · `/admin/screening/:vacancyId/:applicationId` | Resume Screening | Resume Screening |
| `/admin/screening/:vacancyId/:applicationId/history` | *(v2, decision 44)* Resume history (versions, What changed, Download v1 / latest) | Resume Screening |
| `/admin/board` | *(v2, decision 58, p13 / p15)* **Application Board**: one vacancy's applications by stage (filters `vacancyId`, `companyId`, `cityCode` in the URL; a local name search); drag or **Move to…** (§4.9) *(**decision 71:** only a redirect to `/admin/endorsements?view=board&…`, every query param kept, replace; the board is the Board view of Endorsement Management, row below)* *(**item 81, Dec 16, 2026:** `?vacancyId=X` → `/admin/endorsements/X?view=board`; without a vacancy → `/admin/endorsements`; the other params are dropped; replace)* *(**item 85, Dec 21, 2026:** `?vacancyId=X` → `/admin/endorsements/X`, no `?view=board`)* | none since decision 71 (was Application Board after Resume Screening; phones: the **Board** tab) |
| `/admin/interviews` · `/admin/interviews/:vacancyId` | Interview Assessment | Interview Assessment |
| `/admin/screening/:vacancyId/:applicationId/schedule` · `/admin/interviews/:vacancyId/:interviewId/edit` · `…/approve` | *(v2, decision 53)* **Schedule interview** page (schedule, Edit time, Approve a reschedule; replaces the dialog) | Resume Screening / Interview Assessment |
| `/admin/endorsements` · `/admin/endorsements/:vacancyId` | Endorsement Management: tabs Candidates · Outcomes · Post-hiring *(decision 39-3: Outcomes only)* *(**decision 71:** `/admin/endorsements` has the views **Board** (default; the Application board, §4.9, with its filters `vacancyId`, `companyId`, `cityCode` in the URL) and **Outcomes** (the vacancy list → `/:vacancyId`): `?view=board \| outcomes`, a missing or unknown value = Board, switching keeps only `view` (replace). The Dashboard's For endorsement tile and the vacancy page's back link open `?view=outcomes`; the vacancy page has **View on the board** → `?view=board&vacancyId=…`, not for an archived vacancy)* *(**item 81, Dec 16, 2026:** `/admin/endorsements` has **no view tabs**: it is the vacancy list; an old `?view=board&vacancyId=X` → `/admin/endorsements/X?view=board`, any other query → `/admin/endorsements` (replace). `/:vacancyId` has a **List \| Board** switch: `?view=board` = the board of this vacancy's endorsed applications (§4.9), absent = List (the batches); switching replaces; no switch on an archived vacancy (`?view=board` there = List). The Dashboard tile and the back link open `/admin/endorsements`)* *(**item 85, Dec 21, 2026:** `/:vacancyId` is the board only (no switch, no List); any query replaces itself with the bare address; `?view=board&vacancyId=X` on the list → `/admin/endorsements/X`; an archived vacancy shows its endorsements read-only (§4.9))* | Endorsement Management (phones: the **Endorsements** tab, decision 71) |
| `/admin/talent-pool` | Applicant Pool (talent pool): tabs Waiting · Invited *(Sprint S17: one minimal list, no tabs, §4.6)* | Applicant Pool |
| `/admin/reports` | Recruitment Reports *(optional, P9.6; decision 34, Oct 20: a **preview with sample data**, no API, exports disabled; last sidebar item for HR and admin)* *(**v2, decision 57:** real data. The **Report builder** (type, From / To with This week · This month · This year, Client, Job role, Province → City, Group by, Columns, **Run report**) writes the report into the URL (`type, from, to, companyId, jobRoleId, provinceCode, cityCode, groupBy, columns`; unknown values fall back to the defaults: Endorsed, this month, by job role); tiles, the chart "Endorsed and prospect pool by job role", the table with a Total row, **Export CSV**. No saved reports, no PDF (A24); second-to-last item, before System Settings)* *(**v2, decision 64:** the date preset **All time** (from 2025-01-01); for the Deployed report the section **Deployed applicants (N)** with **Export names (CSV)**; **Print / Save as PDF** opens `/admin/reports/print?<the same query string>` (`ReportPrint`, staff only, outside the admin layout like the printable endorsement: title, filters, tiles, table with Total, the Deployed list; the browser's Save as PDF))* | Recruitment Reports |
| `/admin/skills` | *(v2, decision 50)* Skills Bank (skills, categories, aliases, import, Review terms) | Skills Bank |
| `/admin/settings` | Deadlines & defaults *(v2, decision 51: **System Settings**, HR and admin, last nav item: tabs Job roles and skills, Reapply rules (52); deadlines and defaults have no screen)* *(item 75, Dec 15, 2026: no nav item any more (HR / admin sidebar: 10 items); reached by the **gear** button "System settings" beside **Log out** in the sidebar and the phone menu drawer, highlighted on every tab; the route and the page are unchanged)* | System Settings | *(v2, decision 53: + tabs **Google Calendar** (`?tab=calendar`; Google's OAuth redirect lands here with `calendar=connected|error&reason=…`) and **Interview defaults** (`?tab=interview-defaults`))* *(v2, decision 55: + tabs **Email templates** (`?tab=email-templates`) and **Email log** (`?tab=email-log`; filters `status`, `from`, `to`, `vacancyId`, `q`, `page` in the URL; `&applicationId=` from the screening review sheet and the Schedule interview page shows one application))*
| `/admin/users` | *(v2, decision 59: HR and admin)* **User Management**: one heading; the admin sees tabs **Staff accounts** (admin only, unchanged) and **Client accounts** (`?tab=clients`); HR sees only the client accounts. *(Decision 70: `&addFor=<companyId>` opens **Add client account** once with that company chosen, then is removed from the address (replace); an unknown id chooses nothing)* *(**Item 80, Dec 16, 2026:** a third tab **Applicant accounts** (`?tab=applicants`) for both roles: the admin sees Staff · Client · Applicant accounts, HR Client · Applicant accounts (no longer the client accounts alone). Without `tab`: admin → Staff, HR → Client; HR at `?tab=staff` → Client. The tab's `q`, `account`, `application` and `page` are in the address too; changing the tab keeps only `tab`)* | User Management |
| `/admin/interviews/competency-profile` | *(v2, decision 54, p10)* **Competency profile** (HR and admin, A14): sections A/B/C with their items (rename, Add item, Remove = deactivate, Move up / Move down), Section weights (the defaults for new vacancies, total 100), Edit log; Discard changes / Save competency profile (a confirm lists every change). Replaces the planned admin-only `/admin/competencies` (never built) | Interview Assessment (a **Competency profile** button in its header, A13) |
| `/admin/interviews/:vacancyId/:applicationId/score-sheet` | *(v2, decision 56, p11)* **Competency score sheet** (HR and admin, internal): the sheet + **Sheet contents**; **Download PDF**, **Print**, **Open evaluation**; without the admin layout (like the printable endorsement); "No evaluation yet" with **Edit ratings** only while the interview can be rated. *Item 92 (Dec 24, 2026): **Download PDF** = the sheet, then the application's own resume (a Word resume as a second download); it replaces the endorsement packet* | a **Score sheet** link on the vacancy's **Ranking** rows and the evaluation page header |
| `/admin/notifications` | All notifications | (bell in header) |

### 1.4 Client (`role = client`; v2, decision 59)
| Route | Screen | Notes |
|---|---|---|
| `/client` | **Approve job vacancies** (client-approve-vacancies.pdf): tabs **Needs approval · Approved · Sent back** with counts, the list, the vacancy's client view; **Request changes** / **Approve vacancy** (each asks first) on Needs approval; read-only otherwise. `?tab=&vacancyId=`; a notice link without a tab opens the tab of the vacancy's state | sidebar: **Job Vacancies** only; no phone bottom bar; header: the company name + "Client" |
| `/client/notifications` | All notifications (the shared page) | bell in header; a vacancy notice's title opens `/client?vacancyId=…` |

Route guards: `RequireAuth` → `RequireRole(['applicant'])` / `RequireRole(['admin','hr'])` / *(decision 59)* `RequireRole(['client'])` → (applicant only) `RequireProfile` (redirects to `/applicant/setup` if no profile). A role on another role's page is sent to its own home (`homePathFor`: client → `/client`).

---

## 2. Authentication flows

### 2.1 Sign-up with code
> *v2, decisions 41 / 42 (Dec 2, 2026): the code flow below is built (`verifyOtp` / `resend`, Brevo as Supabase's SMTP); the consent pop-up comes before `signUp`, and the auth trigger copies the consent evidence into `consent_record`. Old links still open `/auth/callback`.*
> *Sprint (ROADMAP S6, simplified):* Supabase emails a confirmation **link** instead of a code. The link opens `/auth/callback` → session → `/applicant/setup`; if it opens in another browser or device, the page says "Your email is confirmed. Please log in." (TRD §7.2).
```mermaid
sequenceDiagram
  actor A as Applicant
  participant W as Web
  participant S as Supabase Auth
  participant DB as Postgres
  A->>W: email, password, confirm, consent
  W->>S: auth.signUp(email, password)
  S-->>A: email with 6-digit code
  A->>W: enters code
  W->>S: auth.verifyOtp({email, token, type:'signup'})
  S->>DB: auth.users.email_confirmed_at set
  DB->>DB: trigger creates user_account (role applicant)
  W->>W: session stored → /applicant/setup
```

### 2.2 Login and role redirect
1. `supabase.auth.signInWithPassword` (or `signInWithOAuth({provider:'google'})` → `/auth/callback`).
2. Storage chosen by **Remember me**: checked → `localStorage`; unchecked → `sessionStorage`.
3. Web calls `GET /api/me` → `{ role, account_status, hasProfile }`.
4. Inactive → sign out + message. `admin|hr` → `/admin`. `applicant` → `/applicant` or `/applicant/setup`. *(v2, decision 59)* `client` → `/client` (`/api/me` also returns `company: { companyId, companyName }`).

### 2.3 Forgot password
`/forgot-password` → `auth.resetPasswordForEmail(email, { redirectTo: <origin>/reset-password })` → email link → `/reset-password` → `auth.updateUser({ password })` → `/login`.

*v2, items 93 + 94 (Dec 24, 2026; FINAL_DESIGN_DECISIONS rows 93 / 94), as built (the browser calls no Supabase method for a reset):*
1. **Email** → `POST /api/auth/password-reset/request { email }`. The API reads the account: unknown → "No account uses this email."; HR / client → "Your password is managed by the admin. Please contact the admin."; inactive or sign-up never finished → "Please contact the admin."; admin / applicant, active → Supabase emails a 6-digit code → "We sent a code to {email}."
2. **Code** ("The code expires in 5 minutes."; Resend 60 s after each send; "Wrong email? Start over" → 1) → `POST …/verify { email, code }`: the account is checked again; the API checks the code, ends the recovery session at once and returns a one-time ticket (10 min, one per account); wrong / expired → "The code is wrong or has expired. Check it, or send a new code."
3. **New password + Confirm password** (the sign-up rule; no "Save password?" dialog, decision 49) → `POST …/save { ticket, password, confirmPassword }`: the account is checked again; the password is set and every session of the account ends → `/login` with "Password changed. Please sign in with your new password." An expired ticket → "This reset has expired. Please start again." → 1.
A lost connection at any step: the item 87 message, the step and its values stay, nobody signed out. Leaving after step 2 signs nobody in.

---

## 3. Applicant flows

### 3.1 First-time setup
*v2 (decisions 43–46, 48):* the upload takes a **PDF, DOCX, JPG or PNG** (OCR for photos and scans); a **Check your file** step (Capture check) follows the parse; the review step shows the skills as chips; Confirm writes v1 of the data versions and the jobs found in the resume as Employment history rows; the address uses the PSGC dropdowns; a chosen photo is uploaded right after Confirm. Steps: Upload resume → Check your file → Review your profile. *(Item 78, Dec 16, 2026: **Upload photo** first opens the **Photo requirements** card every time; **Choose photo** opens the file picker, **Cancel** changes nothing. The same card comes before My Profile's **browse** and a drop, where a dropped photo waits for **Use this photo**.)* *(Item 88, Dec 22, 2026: the chips show the skill name only (an OCR-unsure one amber, with one line above the chips); the job cards have no Current / Previous title (unnamed = "Work history N"); required fields show "(Required)"; **Confirm profile** first checks the profile, the skills and the jobs in the browser (the API's rules) and, if anything is wrong, sends nothing and names every field to fix at the bottom ("Some fields are invalid: …", each a button to the field; a server 400's fields join the list). The two "These are matched to each job's …" sentences are gone.)*

*Decision 66 (Dec 12, 2026):* the review step also has **Work history**: the jobs read from the resume (parse `jobs`), with Edit (a dialog: job title required, employer optional, months, reason for leaving optional, duties), Add a job and Remove (asks first). Confirm sends `skills` and `jobs`; jobs left as read keep the resume's own experience text as matching input, byte for byte. After Confirm, skills and jobs change only with a new resume (§3.4).

*Item 72 (Dec 12, 2026):* the parse answer, the Capture check step, the reviewed skills and jobs and the profile fields are kept in the tab's sessionStorage (never the file or the photo). After a reload Setup opens on the upload with **Restore draft?**: **Restore** returns to the Capture check or the review (nothing is sent; the photo is chosen again), **Discard** removes it. A new upload or **Upload a different resume** removes the old draft; a successful Confirm and every sign-out clear it. If Confirm answers 422 "Upload your resume first." (no uploaded resume waiting), the draft is deleted and Setup returns to the upload with "We could not find the resume you uploaded. Upload it again to continue." *(Item 78, Dec 16, 2026: a photo held by the Photo requirements card, waiting for **Use this photo**, is not kept in the draft either.)*
*Item 83 (Dec 16, 2026; adviser revision 9 of 9):* the prefilled profile is read better from Philippine resumes, and it now also **pre-fills the ZIP code and pre-selects the barangay** (inside the city matched from the resume; `barangayCode` in the parse answer), next to the province and city of decision 46. House number and street no longer carries the barangay. The applicant still checks and can change every field on the review step; nothing is saved before **Confirm profile**. Skills, jobs and matching are read as before (a DOCX whose skills sit in a text box now has its Skills section found). *(Item 83 Part B, Dec 16, 2026: the personal fields also use the file's layout (the name in the largest font; a label and its value on the same row, only in the applicant's own details, never a reference's; icons removed), and photos and scans are cleaned before OCR, so a tilted or shadowed phone photo is read in full. Same screens and steps; the applicant still reviews every field. A photo or scan may now give different skills or jobs than before Part B, because more of it is read.)*
```mermaid
flowchart LR
  A[Upload PDF] --> B[POST /api/applicant/resume/parse]
  B --> C{svc /extract ok?}
  C -- no --> A2[Show error: not a text PDF / too large] --> A
  C -- yes --> D[resume_draft saved\nprefilled profile returned]
  D --> E[Review & edit profile card,\nskills and jobs - decision 66]
  E --> F[POST /api/applicant/profile/confirm]
  F --> G[(applicant + resume + resume_extraction\nin one transaction; draft deleted)]
  G --> H[/applicant dashboard/]
```

### 3.2 Apply
One ongoing application at a time (BR-17); vacancies of a company where the applicant failed within the last year are hidden (BR-19, decision 5; *v2, decision 52: hidden while the vacancy's reapply rule blocks the applicant, RANK-06; the default rule is this one*); every application gets fresh matching (BR-20): experience = relevance only (no minimum years, decision 11), and a missing skills or experience section is replaced by the whole resume text (decision 12).
```mermaid
flowchart TD
  V[Vacancy detail] --> P{Has profile?}
  P -- no --> S[/applicant/setup/]
  P -- yes --> O{Ongoing or hired application?}
  O -- yes --> OB[Apply disabled: 'You have an ongoing application for ...']
  O -- no --> R[Apply dialog: radio First-time / Experienced<br/>+ optional: attach current documents, decision 16]
  R --> X[POST /api/applicant/applications]
  X --> AD{Address complete? v2, decision 46}
  AD -- no --> AI[400 ADDRESS_INCOMPLETE: complete the address on My Profile]
  AD -- yes --> FC{Blocked by the vacancy's reapply rule? v2 RANK-06, default: failed there within 1 year}
  FC -- yes --> NA[404 'This job is not available for your application.'<br/>never shown in the list anyway]
  FC -- no --> PS{Prescreen: age, gender, education, height, location v2}
  PS -- fail --> F1[prescreen_failed + notify reason<br/>'Not shortlisted' + applicant pool, Phase 3]
  PS -- pass --> M[svc /match from stored extraction]
  M --> T{score >= threshold?}
  T -- no --> F2[below_threshold + notify<br/>'Not shortlisted' + applicant pool, Phase 3]
  T -- yes --> WP[waiting_pool]
  WP --> SR[refresh shortlist for vacancy+group]
  SR --> CAP{cap reached?}
  CAP -- yes --> CL[vacancy closed]
```

### 3.3 Respond to requests
- **Document request** (dashboard action card + My Documents → Requests): upload the requested type before `due_at`.
- **Upload document** (My Documents, decisions 29–30): the dialog has the title, **Document type** with only **Certificate, Diploma, Other**, a name field for Certificate (optional) / Other (required), and the PDF file area ("PDF only, up to 10 MB."); no helper line under the title. HR requests (§4.2) offer the same three types.
- **Interview** (pop-up): *Confirm* or *Request reschedule* (reason). Shows meeting link once confirmed. *(Phase 4, decision 20: built. The pop-up offers "Request a new time" and the dashboard card **Request reschedule** while requests are left and the interview has not started; a reason is required; while it waits the card says "Reschedule requested. The agency will set a new time or keep this one.")* *(Sprint, S13: the pop-up opens on the dashboard while an interview awaits confirmation and offers **Confirm attendance** only; reschedule requests are deferred, so an applicant who can't attend contacts the agency. Job title only, never the company; times in Philippine time. The dashboard's Upcoming interview card keeps the button and shows the link after confirming.)* *(**Decision 37, Oct 24 — notify only, replaces all of the above:** no pop-up and no Confirm. When HR schedules, the interview is set at once and the applicant is notified; the dashboard card **Upcoming interviews** shows the job title, Philippine time, interviewer and the **meeting link right away**, plus **Request reschedule** while requests are left **and the original interview time has not passed** (after it, the button disappears). The card also lists the client's **final interview** (date, time, details; never the company; no request button: HR changes it).)*
- **Endorsement confirmation** (pop-up): *Confirm* or *Decline*. *(Removed by decision 37B, Oct 24: Notify is an information notice "Selected for endorsement: {job}" with the final interview; nothing to answer, no pop-up.)*
- **Suggested vacancy** *(S17, to be revised)*: HR offers a vacancy from the applicant pool; the applicant accepts or declines. Accepting starts a normal application (§3.2).
- **Job invitation** *(Phase 3, decision 17e; §3.8)*: same pop-up and dashboard row as a job offer, titled **Job invitation**, with **Apply** / **Decline**. Apply → a normal application at `waiting_pool` (then the shortlist); decline → stays in the pool.

### 3.4 Replace resume (My Documents → Resume tab)
Allowed only if no active application. Upload → parse → review profile diff (current vs extracted) → confirm → old resume archived/deleted → verification reset.

*(Phase 4, decision 16, built — replaces the rule above:)* **Re-upload** on the resume row opens **Replace resume**: choose a PDF → "Reading your resume…" (svc /extract; an unreadable PDF shows the svc message) → "{file} is ready" + reading notes → **Use this resume** → toast "Resume replaced. The agency will check it again." Allowed **during active applications**: applications already sent keep their resume and matching (HR sees that resume); new applications use the new one, which starts *For verification*. The profile does not change (no diff screen; edit it in My Profile). While a job offer or job invitation is pending the dialog shows "Answer your pending job offer or invitation first." (409).

*v2, decision 44 (amends "applications already sent keep their resume and matching"):* the replace is a data version (upload). An application still in `waiting_pool` / `shortlisted` is recomputed from the new file's text, switches to the new resume and shows HR "New resume, needs verification"; from the interview on the application keeps its resume and score. The file may be a PDF, DOCX, JPG or PNG, with the same Check your file step as Setup (decision 43). *Audit M2(a), Dec 5, 2026:* while an offer or invitation is pending, Review extracted details (different skills) and Employment history (different job content) are refused too: 409 "You have a pending job offer or invitation. Answer it first, then update your skills or work history."; profile edits, reasons for leaving and gap notes are saved.

*Decision 66 (Dec 12, 2026):* upload → Check your file → **Check skills and jobs** (review step: the new file's skills as chips and its jobs, with the reasons for leaving carried over from saved jobs with the same title, employer and start month; "This list replaces your Employment history."; when the list has fewer jobs than the saved history, the warning "Your new resume shows N jobs; your Employment history has M. Jobs not in this list will be removed." names the saved jobs not carried over; **Back to the check**) → **Use this resume** → Replace your resume? → `POST /api/applicant/resume/replace { skills, jobs }` once. The reviewed jobs replace the Employment history in the replace transaction (a gap note is kept while its gap remains). This is now the only way to change skills or job content after Setup, so the M2(a) refusals above apply to it alone (its own 409). No body (or `{}`) = the new file as read.

**Attach documents when applying** *(decision 16)*: the Apply dialog lists the applicant's current supporting documents under "Attach documents to this application?" (none checked, **Select all**). With no documents it says "You have no documents yet. Upload them in My Documents; the agency may request them later." Attaching is optional and changes nothing in verification; HR sees the badge **Attached when applying** on those documents in the review sheet (§4.2).

### 3.5 Applicant status panel (dashboard)
One row per application: vacancy title, applicant type, applied date, **stage label** (mapping in §6), next action + deadline if any. While one row is ongoing or hired, the job list and job detail show why Apply is unavailable (BR-17).

### 3.6 Applying again after an unsuccessful application
After a final outcome other than `hired` the applicant may apply elsewhere (BR-18). Outcome classes (BR-19):

| Class | Statuses | Effect |
|---|---|---|
| ongoing | waiting_pool, shortlisted, interview_scheduled, interview_confirmed, passed, passed_awaiting_confirmation, for_endorsement, endorsed, final_interview_scheduled, for_hiring, for_training, for_requirements, for_orientation *(the last five: Phase 2 and decision 37C)* | blocks applying |
| hired | hired *(shown as Deployed, decision 37C)* | blocks applying (Deployed is final; training failed now comes before it) |
| failed | did_not_pass, not_hired, training_failed, dropped | frees the applicant **and** hides every vacancy of that company from them |
| neutral | prescreen_failed, below_threshold, not_selected, standby, archived, terminated | frees the applicant, no company block |

If the applicant has a completed evaluation, the new application reuses its 15 ratings (BR-21, §4.2). *(v2, decision 54: the original interview's own ratings, whatever the Competency Profile holds now.)*

### 3.7 Automatic rematch after a client rejection *(S17; PRD BR-23, sprint note)*
```mermaid
flowchart TD
  NH[HR: Mark as not hired] --> C1[(commit: application not_hired<br/>pool entry not_hired)]
  C1 --> PRE{not_hired, pool entry from it active,<br/>applicant free BR-17, no pending offer?}
  PRE -- no --> E409[the hook returns failed:<br/>applicant stays in the pool]
  PRE -- yes --> F[Candidate vacancies, one SQL: open, not a failed company BR-19 - v2: not blocked by the reapply rule RANK-06,<br/>endorsement not full, never applied BR-14,<br/>never offered from this pool entry]
  F --> M[per vacancy, sequential, NO transaction:<br/>prescreen RANK-01 → svc /match MAT-04, carried-over type<br/>→ RANK-02 rounding → WSM-01/03 original ratings × its weights → FIN-01]
  M -->|svc error / anything throws| FAIL[outcome response rematch: failed<br/>applicant stays in the pool]
  M --> R[RANK-04: keep M >= threshold, F >= passing<br/>order M desc, F desc, vacancy id]
  R --> K{Kept?}
  K -- no --> NM[no_match: applicant stays in the pool]
  K -- yes --> OF[(tx, applicant lock: re-check, insert pool_invitation pending<br/>pool availability invited, notify applicant + staff)]
  OF --> AP{Applicant, dashboard}
  AP -- Decline --> DC[(tx: offer declined, availability available,<br/>notify staff)] --> NM2[stays in the pool<br/>pool matching on publish may invite]
  AP -- Accept --> L[(tx: lock job_vacancy → applicant<br/>re-check everything)]
  L -- ok --> FE[(application source rematch → for_endorsement<br/>matching_result + final_evaluation from the offer<br/>offer accepted, pool entry closed reapplied)]
  L -- fails --> CX[(commit: offer expired, availability available,<br/>neutral notice) → 409]
```
*Decision 39-2 (Oct 25, 2026): there is no manual rematch (Run rematch again and its route removed, 404); the scan above runs only after Mark as not hired.*

**Rules that keep svc calls out of transactions:** the not_hired transaction commits first; the scan (reads + svc) runs with no transaction open; only the offer insert is a short transaction. The accept never calls svc: the offer stores the svc result and every number.

**Accept re-check** (under job_vacancy → applicant locks): offer still `pending`, its pool entry active, vacancy `open`, endorsement not full, applicant free (BR-17), not at a failed company (BR-19; *v2: not blocked by the vacancy's reapply rule, RANK-06*), never applied there, prescreen passes, stored matching ≥ the current threshold, and the final recomputed from the original ratings ≥ the current passing score. Any failure → offer `expired` (committed, not rolled back) + neutral notice "no longer available" + 409. No automatic rescan; HR may run it again.

**Concurrency:** the applicant row lock and the unique index `pool_invitation_one_pending` (one pending offer per pool entry) stop a second scan or a double click (409). The unique `(talent_pool_id, job_vacancy_id)` means a vacancy is offered once per pool entry. No run table.

**Decided Oct 10, 2026 (sprint):** rank 1 is offered automatically (HR is notified, no suggest/skip step); decline ends the rematch; a pending offer is left as it is when the applicant applies elsewhere (the accept re-check then fails); the deadline is shown, not enforced.

**Offer states (`pool_invitation.status`):** `pending` → `accepted` | `declined` | `expired` (failed accept re-check). Applicants see job title, location, employment type, and deadline; never the company or a score.

### 3.8 Pool matching on publish and job invitations *(Phase 3, decisions 17/18)*
```mermaid
flowchart TD
  F[prescreen_failed / below_threshold / dropped] --> PE[(pool entry, tab Waiting)]
  PUB[HR: Publish] --> C[(commit: vacancy open)]
  C --> R[response: poolMatching started]
  C -. background .-> L[free pool entries: no pending row,<br/>not invited or applied here, BR-17, BR-19 - v2: RANK-06,<br/>opted in to the talent pool - v2 A8]
  AG[HR: Run pool matching again, open only] -.-> L
  L --> P{Prescreen RANK-01}
  P -- fail --> SK[skipped, no svc]
  P -- pass --> M[svc /match, source applicant type, 15 s]
  M -- error --> FA[failed]
  M --> T{RANK-05: M >= threshold?}
  T -- no --> SK
  T -- yes --> INV[(tx: lock vacancy, applicant<br/>job_invitation pending, availability invited)]
  INV --> N[notify applicant 'Job invitation: job']
  INV --> SUM[summary on the vacancy + staff notice]
  N --> A{Applicant}
  A -- Apply --> RC{re-check under locks:<br/>open, below cap, free, not applied,<br/>prescreen, stored M >= threshold}
  RC -- ok --> APP[application waiting_pool, source talent_pool<br/>matching from the invitation, shortlist refresh]
  RC -- fail --> EX[expired + 'Job no longer available' + 409]
  A -- Decline --> DE[declined, stays in the pool]
  CLOSE[Vacancy leaves open: close, cap close,<br/>endorsing, filled, archive] --> EX2[pending job invitations expired<br/>in the same transaction]
```
**Invitation states:** `pending` → `accepted` | `declined` | `expired` (vacancy left open, or a failed accept re-check). One pending offer **or** invitation per pool entry. Reopening a vacancy never runs pool matching.

---

## 4. HR / Admin flows

### 4.1 Vacancy setup
Company List → add company (if new) → Job Vacancies → **New vacancy** (multi-section form: Details · Requirements · Prescreen · Pipeline · Competencies & weights) → save as draft → **Find matches in talent pool** (optional, invite) → **Publish**.

*v2 (decisions 47, 50, 51, 52):* **Create job vacancy** first shows a chooser (a job role template, a past posting, or Start blank; the company and slots are never filled), then the form: Company & position (with the required **Job role**), Job description, Requirements (skills picked from the **Skills Bank**; *item 77, Dec 16, 2026:* a chosen skill can't be picked again, only its × removes it, Enter in the skill search does nothing, and the skills are shown in columns as every skill list is), Qualifications (prescreen, with **Deployment cities**), Selection Settings, **Reapply rule** (the client's, or Override for this vacancy), Competency weights. **Save as a new template** is on new and draft vacancies. Pool matching runs automatically on publish (Phase 3; no Find matches step). *Decision 54 (Q32):* the competency weights start from the chosen template's or past posting's weights, else from the Competency profile's default section weights; the vacancy keeps its own weights afterwards.

*v2, decision 59 (client approval):* for a company with **Requires client approval** (company drawer, Turn on / off), a draft is sent to the client before publishing: vacancy page → **Client approval** card → **Send for approval** (asks first) → the client approves or asks for changes on `/client` → HR's notice → (changes: edit → Send for approval again) → **Publish** (disabled with "Waiting for client approval." until approved). Editing a client-visible field of a pending or approved draft, archiving it, or turning the flag off takes it back (the client is told in VERA). Client accounts: User Management → Client accounts (HR and admin). *Decision 68:* the vacancy form offers **Save and send for approval** for such a company until the draft is approved (save, then send; a failed send keeps the draft and opens it with the reason, plus **Add a client account** when the company has none), and **Save as a new template** only when a template can be saved.

*Item 72 (Dec 12, 2026):* the vacancy form (new and draft; not a published vacancy) and the company form (add and edit) keep an unsaved draft in the tab's sessionStorage, per user and record; so do the email template editor and the footer dialog (System Settings → Email templates). Opening the form again shows **Restore draft?** (**Restore** fills the fields; **Discard** removes it); for a new vacancy it shows on the New vacancy chooser too, and Restore opens the form. Every save still asks first. Cleared on a successful save, on Discard and on sign-out; Cancel keeps it.

### 4.2 Resume screening
```mermaid
flowchart LR
  L[Pick vacancy] --> G[Tabs: Experienced | First-time\nshortlist = top 2×slots by matching score]
  G --> D[Open applicant]
  D --> V[Verify resume + each document]
  V -->|first HR action: verify, reject, or request| LK[verification_started_at set → slot locked]
  V --> RQ{Need a document / new copy?}
  RQ -- yes --> RQ2[Request with reason, due in 3 days] --> W[Wait]
  W -->|uploaded| V
  W -->|deadline passed: HR clicks Drop with a reason| DR[dropped → next moves up]
  V -->|rejected| RJ{HR: request new copy or Drop}
  V -->|all verified, no earlier evaluation| SC[Schedule interview]
  SC --> IS[interview_scheduled → leaves screening]
  V -->|all verified, earlier evaluation on file| RU[Compute final score - reused ratings]
  RU --> FE[passed / did_not_pass → ranking, no interview]
```
**S12 details:** verification is per applicant document and carries across applications; re-uploaded documents are pending again and marked **New upload to verify** on the shortlist row and in the review sheet. Reject needs remarks and never drops by itself. After full verification the next step is a **disabled** placeholder until its slice exists: *Schedule interview* (S13) or *Compute final score (reused ratings)* (S14). No automatic expiry: HR drops manually.

**Decision 16 (Phase 4):** the review sheet shows **the resume the application was sent with** (`application.resume_id`), even after the applicant replaced it; HR verifies that one (the newer resume is refused for this application), and Schedule interview / Compute final score check it. *(v2, decision 44: before the interview a new file becomes the application's resume (recomputed; "New resume, needs verification" on the row and the sheet); the sheet links to **Resume history**, and rows show **Resume uploaded**, **Last changed** and "Changed after interview scheduled".)* Documents the applicant attached when applying carry the badge **Attached when applying** (information only).

**Rating reuse (BR-21, S12/S14):** the review sheet shows "Ratings on file from {job} ({company}), {date}". Once the resume and documents are verified, HR clicks **Compute final score (reused ratings)** instead of Schedule interview: the earlier 15 item ratings (followed to the original interview) × this vacancy's section weights → interview score *(v2, decision 54: the original interview's own rated items, grouped by section; a profile edit since then never blocks or changes it)*; final = (this application's matching + interview) ÷ 2. *S14:* re-checked under the locks (still shortlisted, fully verified, a source exists; otherwise 409 / 422); the new `final_evaluation` stores `ratings_source_application_id` = the original interview and has no rating rows of its own; `shortlisted → passed / did_not_pass` with the same pool entry and notice as Evaluate (§4.3).

### 4.3 Interview assessment
Combined list (both groups). Columns: applicant, group, matching score, interview status, scheduled time, attempts used. Applicants whose ratings are reused (BR-21) are never interviewed again and do not appear here; confirming an interview no longer touches other applications (BR-17).
- **Schedule** (date/time, duration, link, interviewer) → applicant has 3 days to confirm. *(Decision 37, Oct 24: **notify only** — the interview is set at once (attempt `confirmed`, application `interview_confirmed`), the applicant is notified and sees the link; no confirmation, no deadline. **Edit time** also works after the interview time has passed (HR reschedules on its own, the applicant is notified). **Approve** a request = HR sets the new time in the same step, set at once, applicant notified; **Decline** = the original time stays, applicant notified. No-show is unchanged: allowed after the interview time → `dropped` → Applicant Pool (Waiting).)* *(**v2, decision 53:** the Schedule interview page. Meet link (connected): Google `events.insert` with `conferenceData` **before** the transaction (failure → 502, nothing written), then the usual transaction; own link: the transaction, then the calendar event **after the commit** (best effort). Edit time / Approve patch or move the event the same way; Decline makes no Google call. No-show, the archive / fill close-out and the 39-4 deactivation cancel the attempt in their transaction and delete the event **last**, after the commit (best effort). The final interview has no event. The applicant's email carries the .ics invite.)*
- **Reschedule requested** → HR sets new time (attempt + 1, max 3 total). *(Phase 4, decision 20: the row shows the applicant's reason and "Request n of 2"; only **Approve** (the schedule dialog with an empty date and time: a new attempt the applicant confirms) and **Decline** ("Keep the current time") are offered until HR answers.)*
- **Mark no-show** → `dropped`.
- *Sprint (S13):* the list shows open interviews across vacancies with a vacancy filter (applicant, group, vacancy + company, matching score, Philippine time + interviewer + link, status + confirm-by). **Edit time** changes the open attempt in place (a confirmed interview stays confirmed; the applicant is notified). **Mark no-show** is enabled only when allowed: unconfirmed → after the confirmation deadline or the interview time (attempt `expired`); confirmed → after the interview time (attempt `no_show`). The confirm dialog states the consequence: application closed, the company blocked for this applicant (BR-19), next in line moves up. It goes through the Resume Screening drop. Reschedule requests are deferred.
- **Evaluate** (after the interview; S14, decided Oct 10, 2026) → `/admin/interviews/:vacancyId/:applicationId`: the **Competency Profile**, all **15 items** rated 1–5, grouped by section A (3 items) / B (9) / C (3) with the vacancy's section weight shown and the five rating interpretations as column headers once per section, each row showing only 1–5 with the radios (decision 23, Oct 19; phones: a "Rating scale" key) → live section %, interview score (WSM-01), overall rating of probability of success (WSM-02), and final score (FIN-01) → **Save evaluation** → `passed` / `did_not_pass`.
  - Allowed only when the application is `interview_confirmed`, its attempt is `confirmed`, and the interview **start time has passed** (checked in SQL, `scheduled_at <= now()`, under the locks, like Mark no-show). Earlier → 409 "The interview has not started yet."; an unconfirmed interview cannot be evaluated (HR uses Mark no-show).
  - All 15 items are required (missing → 400, nothing saved). The server recomputes every score from the ratings; scores from the browser are ignored. An evaluation is final (a second save → 409; no edit).
  - *v2, decision 54:* "15 items" = every active item of the Competency profile (any number per section; each keeps at least one); Save stays disabled until every shown item is rated. The page sends the profile version it loaded: a profile edited since then → 409 "The competency profile changed. Reload the form." with **Reload the form** in the confirm (the page is read again and every rating cleared); with the current version a missing item → 400, an item outside the profile → 422. A saved or reused evaluation shows the items it was rated on, with their own wording.
  - Saving stores the 15 `competency_rating` rows and the `final_evaluation` (with `section_scores`), and sets the attempt to **`completed`**. `passed` gets no notice yet (S15 Notify). `did_not_pass` → applicant pool (`did_not_pass`; an earlier active pool entry is closed) + a neutral notice without scores or company ("You can apply to other jobs"); it is a failed outcome, so the company is blocked for that applicant (BR-19).
  - Reused evaluations (BR-21) open the same page read-only, with the original interview's 15 ratings and "Ratings from {job} ({company}), {date}".
  - *v2, decision 56:* a saved or reused evaluation has a **Score sheet** (the page header button and every Ranking row): the stored scores (2 dp; S = the stored WSM-01 section score), the rated items with their wording, the work experience of the data version at the first interview (owner, audit M8), Print and Download PDF. Evaluations stay final: **Edit ratings** shows only on the sheet's "No evaluation yet" state while the interview can be rated.

### 4.4 Ranking, notify, endorsement
Vacancy detail → **Final ranking** tab (combined) → select passed applicants up to endorsement count → **Notify** (editable message) → applicants confirm → Endorsement Management → review list → **Generate form** (PDF + XLSX) → preview → **Send to company** (prefilled contact email) and/or **Download** → remaining `passed` → `standby` (talent pool).

*Sprint (S15, decided Oct 10, 2026):*
- **Final ranking** (RANK-03): every evaluated application of the vacancy, whatever its status now (the ranking stays a record), both groups in one list, ordered by final score DESC, matching DESC, applied time ASC, application id ASC; rank = position 1..n. The stored scores are shown as they are (no rounding).
- **Notify** (FR-END-03):
  - HR selects **any** `passed` applicants; the UI preselects the top passed ones up to the places left.
  - Places left = endorsement count − (`passed_awaiting_confirmation` + `for_endorsement` + `endorsed`), the BR-23 definition; hired applications are not counted. More than that → refused.
  - Only while the vacancy is open, closed, or endorsing (not draft, filled, or archived).
  - HR edits only the message body (default: "You passed the agency assessment for {job}, and we would like to endorse you to the employer. The employer makes the final hiring decision."). The title is fixed ("Please confirm: {job}"). A body that names the client company is refused. The API appends a fixed last line "Please confirm on your dashboard by {date} (Philippine time)."
  - Each applicant → `passed_awaiting_confirmation` (HR = actor) with `action_due_at` = now + `response_deadline_days`. In-app only (emails deferred).
  - *Decision 32 (Oct 20, 2026):* the dialog also has **required** fields for the client's **final interview**: **Date**, **Time** (Philippine time), and **Location and details** (one text, 1–500 characters, refused if it names the company; any time accepted, no clock check). The schedule is the same for every applicant notified in that click. The API puts it in the message between HR's body and the deadline line: "{body} Final interview: {date and time} (Philippine time). {details} Please confirm on your dashboard by {deadline} (Philippine time)." (the details' whitespace runs become one space). Nothing new is stored: the schedule lives in the message text until Create endorsement.
- *Decision 37B (Oct 24, 2026) — no applicant confirmation; replaces the Notify status and the applicant answer below:* Notify moves each selected applicant straight to **`for_endorsement`** (HR = actor, reason "Notified for endorsement", no `action_due_at`, no deadline) with the information notice **"Selected for endorsement: {job}"** = HR's body + the final interview line (nothing to answer). There is no pop-up and no Confirm / Decline (routes removed, 404). If an applicant tells the agency they will not continue, HR clicks **Remove** on the Candidates tab (reason required, HR only) → `archived` (neutral: no pool entry, no company block), notice "Application closed: {job}" (never the reason); the place counts again. Places left = endorsement count − (for_endorsement + with the client; old passed_awaiting_confirmation rows still count). Create endorsement still compares its schedule with the Notify notice (decision 32).
- ***Decision 39-3 (Oct 25, 2026) — Notify = the endorsement; supersedes the for_endorsement step above, Create endorsement (§4.5) and the Candidates tab:*** the Ranking tab's **Notify** dialog ("Notify and endorse N applicants?") takes the selected applicants, HR's message and the client's final interview, and in **one transaction** (HR = actor): one `endorsement` batch (sent) + one item per applicant with the final interview; each `passed → endorsed → final_interview_scheduled` (two history rows); **one** notice "Selected for endorsement: {job}" = body + final interview line (no "Sent to the employer", no "Final interview scheduled"); the vacancy → `endorsing` (an open job's pending job invitations end; HR may Reopen). The final interview shows at once in the applicant's **Upcoming interviews**. Accepted rematch offers (`for_endorsement`) and older `for_endorsement` rows are selectable too, outside the place limit (they already hold a place). Passed applicants who are not notified **stay `passed`** (later batches) until the close-out moves them to standby. The toast reads "Notified and endorsed N applicants."; the packet download stays on this tab. *(Item 92, Dec 24, 2026: the packet download is removed; each row keeps its **Score sheet**, whose Download PDF carries the resume.)*
- **Applicant answer** (FR-END-04), on the dashboard *(superseded by decision 37B; old rows only)*:
  - *Decision 32:* the **Confirm your endorsement** pop-up shows the Notify message (with the final interview), so the applicant confirms the schedule once.
  - **Confirm** → `for_endorsement`; S16's Create endorsement picks these up.
  - **Decline** → `archived`. Archived is neutral: no applicant-pool entry and no company block, so the applicant may apply again, the same company included (BR-15).
  - Staff get `hr_endorsement_confirmed` / `hr_endorsement_declined`. The applicant is the actor.
  - The deadline is shown, not enforced (automatic expiry deferred, ROADMAP §6); answering works while the status is still `passed_awaiting_confirmation`. A close-out that wins the race leaves them `standby`, and a late answer then gets 409.

### 4.5 Outcomes and post-hiring
Endorsement Management → per endorsed applicant: **Hired** / **Not hired** (+ optional client interview date, remarks).
Hired → **Post-hiring details** form → **Send**. Later: **Training failed** → talent pool.
Hired count = slots → vacancy `filled`.

*Decision 39-3 (Oct 25, 2026):* Endorsement Management keeps **only Outcomes** (no Candidates tab, no **Create endorsement**: `POST /api/admin/endorsements` → 404). Each Notify batch (§4.4) is one section with its **Printable page**. **Remove** (reason required) is on the row **only at the Final interview** step: `final_interview_scheduled → archived` (neutral: no pool entry, no company block, no rematch; the item keeps outcome `pending` with remarks "Removed from endorsement"; notice "Application closed: {job}" — "Your application for {job} is closed. You can apply to other jobs."); the row leaves Outcomes and the place counts again. *Decision 71 (Dec 12, 2026): the vacancy's Outcomes page header has **View on the board** (the same vacancy on the Board view, §4.9; hidden for an archived vacancy); its back link returns to the Outcomes list.* *Item 81 (Dec 16, 2026): `/admin/endorsements` is the vacancy list only (no view tabs); the vacancy page has a **List \| Board** switch under its header (`?view=board`, absent = List, replace; no switch on an archived vacancy). **List** = this page as described here; **Board** = the board of this vacancy's endorsed applications (§4.9), with the same stage moves and dialogs. **View on the board** became the switch; the back link opens `/admin/endorsements`.* The decision 32 comparison below (409 `FINAL_INTERVIEW_CHANGED`) is no longer used. The Create endorsement description below is kept for history.

*Sprint (S16, decided Oct 10, 2026):*
- **Create endorsement** *(removed by decision 39-3)* (per vacancy, one click, several batches allowed; vacancy open, closed, or endorsing):
  - Every `for_endorsement` application (any source, so S17's rematch applications too) → `endorsed` (HR), each with an `endorsement_item` (rank at endorsement = its RANK-03 rank, the stored final score, outcome `pending`).
  - The remaining `passed` (never notified) → `standby` + pool, recorded as the system with reason "endorsement created: not included"; notice "will not go forward to the employer".
  - Unanswered `passed_awaiting_confirmation` stay (they become standby at fill).
  - The vacancy → `endorsing`. The `endorsement` row is `sent` (sent_by, sent_at); no email, no PDF/XLSX: a **printable endorsement page** (vacancy, company, candidate table with rank and scores, one profile section per candidate) is saved with the browser's Print → Save as PDF.
  - *Decision 32 (Oct 20, 2026; supersedes the separate "Schedule final interview" step for new endorsements):* the Create dialog has the same **required** final interview fields as Notify (date, time, location and details; refused if the details name the company; no clock check; nothing prefilled, because the Notify schedule exists only as message text). In the **same transaction** (all or nothing), every endorsed item gets `client_interview_at` + `final_interview_details`, and each application moves `endorsed` → `final_interview_scheduled` (two history rows, HR = actor, reasons "Endorsed to the client" and "Final interview scheduled"; same `changed_at`, ordered by `history_id`). The "Sent to the employer" notice stays. The schedule notice depends on the applicant's latest "Please confirm" message:
    - it announced **exactly** this final interview (same time; same details after whitespace is folded) → **no second notice** (the applicant already confirmed it);
    - it announced **another** time or other details → the API first answers **409 `FINAL_INTERVIEW_CHANGED`** listing those applications (nothing written); HR confirms again (`acknowledgeChange: true`) and they get **"Final interview time changed: {job}"**;
    - **no** Notify message with a final interview (an accepted rematch offer skips Notify) → **"Final interview scheduled: {job}"** (the first notice).
- **Final interview and the client stages** *(Phase 2, decision 14, Oct 17, 2026; decision 32, Oct 20; **decision 37C, Oct 24: the fixed order replaces For hiring**; no clock check anywhere: HR can move the applicant right after scheduling)*:
  ```mermaid
  flowchart LR
    P[passed, or for_endorsement after an accepted rematch offer] -->|Notify = the endorsement, decision 39-3: endorsed, then final_interview_scheduled in one transaction, ONE notice| F[final_interview_scheduled]
    E[endorsed, older rows only] -->|Schedule final interview: HR encodes the client's time + instructions; applicant notified| F
    F -->|Change time: notified again| F
    F -->|Remove, decision 39-3: neutral, reason required| AR[archived: no pool, no company block]
    F -->|Proceed| T[for_training]
    T -->|Training passed| Q[for_requirements]
    Q -->|For orientation| O[for_orientation]
    O -->|Mark as deployed| HI[hired = Deployed]
    T -->|Training failed| TF[training_failed: pool, company block, no rematch]
    E -->|Not hired: client declined before the final interview| NH[not_hired]
    F -->|Not hired| NH
    T -->|Not hired| NH
    Q -->|Not hired| NH
    O -->|Not hired| NH
    NH --> R[pool not_hired + automatic rematch after the commit]
  ```
  - *Decision 37C:* one stage at a time (`POST /api/admin/endorsement-items/:id/advance { to }`; a skipped or backward move → 409); each move notifies the applicant ("For training: {job}", "For requirements: {job}", "For orientation: {job}"), never the company; buttons only (no date or remarks per stage). The Outcomes tab shows a **stage tracker** (Final interview · For training · For requirements · For orientation · Deployed, the current one highlighted) and only the next valid buttons: Final interview: **Change time · Proceed · Not hired** *(· **Remove**, decision 39-3)*; For training: **Training passed · Training failed · Not hired**; For requirements: **For orientation · Not hired**; For orientation: **Mark as deployed · Not hired**; Deployed: none. An old `for_hiring` row shows **Mark as deployed · Not hired**.
  - The final interview notices ("Final interview scheduled" for a rematch application at Create endorsement or an older `endorsed` row, "Final interview time changed" for Change time or an acknowledged change at Create) carry the job title, the time (Philippine time), and HR's instructions; details that name the company are refused (422). The time is stored in `endorsement_item.client_interview_at`. **Change time** after the confirmation is unchanged.
  - **Endorsement packet** (decision 21): one PDF = competency cover + the application's own resume (PRD FR-END-05 note). The cover shows only the header, the 15 ratings under their section headings, and the interview score (decision 25, Oct 19). *Decision 33 (Oct 20): downloaded from the vacancy's **Ranking** tab (**Download** on rows that passed, final ≥ passing, at passed through hired / not hired), not from Outcomes; `GET /api/admin/applications/:id/packet`.* *Item 92 (Dec 24, 2026; owner): **removed everywhere** (the route → 404, no Download). The file for the client is the **score sheet PDF with the resume** (`GET /api/admin/applications/:id/score-sheet.pdf`: the sheet, then `application.resume_id`'s file; PDF pages, a JPG / PNG page; a Word resume as a second download from `…/score-sheet/resume`; an unusable resume → the sheet alone with a warning), from the score sheet page or the board's **Printable pages** (one "Score sheet PDF: {name}" per applicant still with the client or deployed; the batch printable page stays in Details and the archived view). HR and admin only; HR sends it to the client outside VERA. Downloading changes no status.*
- **Client decision** per applicant with the client (HR):
  - **Hired** → `hired`, only from `for_hiring` (blocks applying until training_failed, BR-17); notice without the company. *Decision 37C: **Mark as deployed** → `hired`, only from `for_orientation` (or an old `for_hiring` row); "Deployed: {job}"; Deployed is final.*
  - **Not hired** → `not_hired`: a failed outcome (frees the applicant, blocks every vacancy of that company, BR-19) + applicant-pool entry `not_hired` now (S17's accepted rematch offer closes it) + neutral notice ending "You can apply to other jobs". S17's automatic rematch starts right after this commit (§3.7) and never undoes it.
  - A second decision, or an application that moved → 409.
  - *Decision 37C:* a not-hired or training-failed applicant leaves the Outcomes view (the history stays); a batch with no applicant left still shows its header and **Printable page**.
- **Fill:** when the vacancy's hired count reaches `slots_needed` (re-read under the vacancy lock), the same transaction sets the vacancy `filled` (from open, closed, or endorsing) and runs the close-out (§5.1) as the system with reason `close-out: vacancy filled`. **Endorsed applicants still waiting for the client's decision → `standby`** (pool, "will not go forward" notice); their endorsement item keeps outcome `pending` with remarks "vacancy filled". Archive is still refused while anyone is endorsed.
- **Training failed** (hired only) → `training_failed`: failed outcome (company block) + pool + neutral notice. *Decision 37C: only at **For training** (before Deployed), by endorsement item; the item's outcome becomes `not_hired` with remarks "Training failed"; pool `training_failed` (Returned by Client); no automatic rematch.*
- *Decision 37C:* at **fill**, applicants at For training, For requirements or For orientation → `standby` like the final interview (item outcome `pending`, remarks "vacancy filled").
- **Post-hiring details form: cut** (ROADMAP cut #2): no form, notice, or dashboard card; the hired applicant's next action is "Wait for the agency to contact you about the next steps".

### 4.6 Applicant pool and rematch *(S17)*
- **Not hired** (§4.5) starts the automatic rematch (§3.7); the outcome response says `rematch: offered` (job, company) / `no_match` / `failed`, shown as a toast.
- **Outcomes tab** (Endorsement Management): per endorsement item, the latest rematch offer from its pool entry (job, company, status) or "No offer"; for a not_hired item, **Run rematch again** (`POST /api/admin/applications/:id/rematch`, 409 while an offer is pending or once the applicant is no longer free). *Decision 37C (Oct 24): moved to the **Applicant Pool → Returned by Client** row (a not_hired entry with no pending or accepted offer and an active account; same endpoint with the entry's source application); not-hired rows no longer show on the Outcomes tab.* *Decision 39-2 (Oct 25, 2026): removed from the Applicant Pool too (route → 404); no manual rematch anywhere.*
- **Applicant Pool** (`/admin/talent-pool`, minimal, FR-POOL-01): active entries of applicants with no ongoing or hired application — name, reason, availability, added date, source job and company, latest offer (job, company, status). No tabs, search, filter, scores, or invitations.
- **Applicant**: a **Job offer** card/pop-up on the dashboard (job title, location, employment type, deadline) with **Accept** / **Decline**; accept → the application appears as "For endorsement".
- Manual HR invitations are deferred (ROADMAP §6); pooled applicants apply by themselves with rating reuse (BR-21).
- *Decision 37D (Oct 24, 2026):* a **search** box (name or email, `?q=` in the URL, kept when switching tabs) on both tabs, and an **Account** column: **Active** / **Inactive** badge, HR's reason while inactive, and **Deactivate** (dialog with a required **Reason**) / **Activate** (HR and admin). Deactivate = the whole applicant account (cannot sign in, like staff, decision 19): the entry's pending job offer or invitation expires, availability `unavailable`, pool matching and the rematch skip them; refused while an ongoing or hired application exists. Inactive rows stay on their tab and in search results. Activate reverses it (expired offers stay expired). *Decision 39-4 (Oct 25, 2026): the control moved to **Applicant Management** (§4.7) for every applicant; the pool's Account column is **read-only** (badge + reason, no buttons), and the old pool route returns 404.*
- *Phase 3 (decision 18):* the Applicant Pool page has two tabs (`?tab=`), **Waiting** (prescreen_failed, below_threshold, not_selected, dropped, did_not_pass, standby) and **Returned by Client** (not_hired, training_failed); the last column shows the latest offer **or invitation** with a kind badge.
- *Phase 3 (decision 17d):* the vacancy detail (any status but draft) has a **Pool invitations** tab: "Pool matching is running…" while the background run is going (polls every 3 s), else the last run (time in Philippine time, invited / skipped / failed); **Run pool matching again** while the vacancy is open; table of invitations (applicant, status, matching, invited, answered). The publish toast says "Vacancy published. Pool matching is running: see Pool invitations."
- *Phase 3 (answer 15):* the screening review sheet lists svc's matching warnings (e.g. the decision-12 whole-resume fallback) as notes under Matching details.

### 4.8 User Management *(Phase 4, decision 19; admin only. v2, decision 59: HR and admin, see the last bullet)*
- `/admin/users`: staff accounts (name, email, role, Active/Inactive, last sign-in); **Add HR account** (email, full name, password + confirm password; the admin shares it, VERA sends no email); **Edit** on every row, your own included (full name, new password + confirm; blank keeps the password; the email is shown, never editable; decision 22, Oct 19); **Deactivate** / **Activate** with a confirm. No Deactivate on your own row; the API also refuses deactivating the last active admin. HR never sees the nav item, and `/admin/users` sends HR home. *(Superseded by decision 59, below.)*
- *v2, decision 59:* the nav item and `/admin/users` are open to HR and the admin. One **User Management** heading; the admin has the tabs **Staff accounts** (the page above, admin only) and **Client accounts**; HR sees only the client accounts (never the staff list or `GET /api/admin/users`). Client accounts: name / email, company, status, last sign-in; **Add client account** (company, full name, email, password + confirm; asks first; the company never changes later), **Edit** (full name / password), **Deactivate / Activate** with the staff texts.
- *v2, decision 70:* after **Add company** succeeds (Company List; never after an edit), a confirm "Create a client account for {company}?": **Yes** → `/admin/users?tab=clients&addFor=<companyId>` (Add client account open, that company chosen, still changeable; `addFor` removed from the address); **Not now** → stays on the Company List. The company window's **Manage client accounts** link passes `addFor` too.
- *v2, item 82 (Dec 16, 2026; adviser revision):* the company window has a **Company logo** card (HR and admin): **Upload logo** / **Replace logo** → choose a PNG, JPG or WebP (≤ 1 MB, ≥ 64 × 64 px; checked in the browser first) → confirm "Save this logo for {company}?" → `PUT /api/admin/companies/:id/logo`; **Remove logo** → confirm → `DELETE`. The logo then shows on every staff company tile (Company List, the company window, Job Vacancies, Resume Screening, Endorsement Management) and in the client's own header (`GET /api/client/company/logo`); otherwise the initials. Applicants never see it (rule 4). A new company gets its logo after it is saved (not in the Add company form).
- *v2, item 80 (Dec 16, 2026; adviser revision):* a tab **Applicant accounts** (`?tab=applicants`) for HR and the admin (the admin: Staff · Client · Applicant accounts; HR: Client · Applicant accounts, so HR now has tabs too). One table, 20 per page (server paging, "Showing x–y of total", Previous / Next), most recently updated first: **Applicant** (photo + name), **Email**, **Current application** (job title → `/admin/vacancies/:id`, with the HR status label; or "Not applied to a job"), **Account** (Active, or Inactive + "Reason: …") and the actions menu (**⋯ Account actions for {name}**: the reason while inactive, **Deactivate / Activate account** = §4.7's decision 39-4 dialog and consequences, **Early reapply** = decision 52's dialog; the same menu component as the board cards). After a change the list refreshes. **Search** (name or email, debounced; `q`, written with replace), **Account** (All / Active / Inactive; `account`) and **Application** (All / With an application / Not applied to a job; `application=with|none` = any application / never applied) live in the address with `page`; a search or filter change starts again at page 1; unknown values are ignored. Every applicant with a confirmed profile is listed (Setup-only accounts are not). Loading, empty ("No applicant accounts yet"), no-match and error (Try again) states. Phones (below md): one card per applicant (name, email, current application, account) with a 44 px menu button.

### 4.7 Dashboard and Applicant Management *(S18)*
*Decision 74 (Dec 12, 2026): **Applicant Management is removed** (no nav item; `/admin/applicants` redirects to the board). Its features moved to the board (§4.9): the account control (Deactivate / Activate, same dialog and consequences as below), Early reapply, the search by name or email, and the applicants with no application (**Not applied to a job**). Dashboard tile links now: **Total applicants** → `/admin/endorsements?view=board`; **Deployed** → `/admin/reports?type=hires&from=2025-01-01&to=<today>` (the Deployed report over All time, decision 64). The text below is the record of S18 / 38 / 39-4.*

*Item 80 (Dec 16, 2026): the applicant accounts have a page again, **User Management → Applicant accounts** (`/admin/users?tab=applicants`, §4.8). `/admin/applicants` and `/:id` redirect there, and **Total applicants** → `/admin/users?tab=applicants`. The board keeps its account menu, Not applied to a job and Other jobs until item 81.*

*Item 81 (Dec 16, 2026): the board no longer has **Not applied to a job** or **Other jobs** (they are in User Management → Applicant accounts, §4.8); its cards keep the account menu (§4.9). The **For endorsement** tile → `/admin/endorsements` (the vacancy list; decision 71's `?view=outcomes` redirects there).*
- **Dashboard** (`/admin`, FR-ADM-01, read-only): 7 tiles in this order: Total applicants · For screening · For interview · For endorsement · Deployed · Applicant pool · Active vacancies (definitions in DATABASE_SCHEMA §6.5). *Decision 40-1 (Oct 25): the Waiting pool tile is no longer shown; the API still sends it and Applicant Management keeps its filter.*
  - Tile links (decision 38, Oct 24): Total applicants → `/admin/applicants` (all) · Waiting pool → `/admin/applicants?status=waitingPool` · For screening → `/admin/screening` (Resume Screening) · For interview → `/admin/interviews` (Interview Assessment) · For endorsement → `/admin/endorsements` (Endorsement Management; since decision 71 `/admin/endorsements?view=outcomes`, the Outcomes list) · Deployed → `/admin/applicants?status=hired` · Applicant pool → `/admin/talent-pool` (Applicant Pool) · Active vacancies → `/admin/vacancies`.
  - **Upcoming interviews:** the next 10 open interviews (applicant, job + company, time in Philippine time, status, interviewer), with **All interviews** → `/admin/interviews`. *Decision 40-2 (Oct 25): listed from the start of today (Philippine time), so an interview that already started today stays on the list until tomorrow (it was dropped the moment it started).*
  - Loading, empty ("No upcoming interviews"), and error (Try again) states.
- **Applicant Management** (`/admin/applicants`, FR-ADM-02, read-only except the account control):
  - One table: name + email, current application (job + company, or "No applications yet"), HR status label, last update, **Account** (decision 39-4).
  - *Decision 39-4 (Oct 25, 2026; moved from the Applicant Pool, decision 37D):* the **Account** column shows **Active** / **Inactive** (+ "Reason: …" while inactive) and **Deactivate** / **Activate** on every row (HR and admin). **Deactivate** opens a dialog with a required **Reason** (5–500 characters); when the row's current application is ongoing, a warning says it will be closed ("Application closed: no applicant pool entry, no company block"; interviews and document requests cancelled; with the client, the endorsement item is marked); a Deployed row says the application stays. On confirm: the ongoing application → `archived` (§5.1), a pool entry's pending offer or invitation expires (availability `unavailable`), the account becomes inactive and sign-in is blocked. Toasts: "{name}'s account is inactive and their application was closed." / "{name}'s account is inactive." / a warning when sign-in could not be blocked yet ("Deactivate again to retry"); a 409 ("changed meanwhile") stays in the dialog. **Activate** needs no reason: the account is active again, the reason cleared, the pool entry available; a closed application is not restored ("{name}'s account is active again."). The applicant gets no notice.
  - Search (name or email) and the status filter (the dashboard's tile labels) live in the URL with the page, so the Waiting pool and Deployed tiles open the same filtered list (the filter still offers all six tile filters). A new search or filter starts again at page 1.
  - The server pages the list, 20 per page: "Showing x–y of total", Previous / Next.
  - Empty, no-match and error states.
  - **No detail page** (cut, ROADMAP §6): rows do not link. HR sees an applicant's profile and documents in the Resume Screening review sheet (§4.2).

### 4.9 Application board *(v2, decision 58; HR and admin)*
*Item 89 (Dec 22, 2026; owner request; adds to item 85 below): on a desktop the board fits the window (its columns end at the window's bottom, at least 24rem; refitted on a resize and whenever something above it changes size) and each column scrolls its own cards, its name and count staying at the top; the dragged card is drawn above the page; the whole visible column is the drop target; only the column row auto-scrolls during a drag; after a move's confirmation the card is shown inside its own column, other columns keep their place, and a refetch scrolls nothing. Phones and the archived view are unchanged.*
*Item 85 (Dec 21, 2026; owner decision; supersedes item 81's **List \| Board** switch and the 6 s Undo in the table below):*
- *`/admin/endorsements/:vacancyId` **is** the board (no List view, no switch); any query replaces itself with the bare address (replace). An **archived** vacancy (the board API answers 404) shows its endorsements read-only: each batch with its Printable page; rank, type, final score, status, the client's decision, the stage tracker, final interview, instructions, remarks; no buttons, no board request.*
- ***Forward only:** a card goes only to a later column, and only where a row below allows it (Proceed, Training passed, For orientation, Mark as deployed, Closed: Not hired / Remove from endorsement / Training failed). An earlier column is always refused ("Stages only move forward."), even where `transition()` would allow it; the server refuses it too (409). While a card is dragged, each column or Closed zone it may not reach is `aria-disabled` and dimmed; a drop there shows the reason.*
- ***Every move asks first** (no Undo window): the three stage steps open the **Move** confirm — "Move {name} from {stage} to {stage}?" / "This can't be moved back on the board.", **Cancel** (focused first) · **Move** (disabled while the request runs); success → "{Name} moved to {stage}. They were notified in VERA."; an error closes it with the server's message (toast). Mark as deployed, Not hired, Remove from endorsement and Training failed open their existing dialog with the same sentence at the top (one dialog; errors stay inside it). While the confirmation is open the card is drawn in its target; Cancel / Escape / an error put it back and the focus returns to the card. Keyboard dragging, **Move to…** and the phone chips offer the same forward targets and the same confirmation.*
- *The List's features: header **Printable pages** (one item per batch, empty ones too); a card's **Details** (rank, type, decision, final interview in Philippine time, instructions, remarks, the batch with its Printable page, **Schedule final interview** for an old Endorsed row / **Change time**); an Endorsed card shows its final interview time; the fill sentence under the header's slots line.*
- *Removed: the List, the switch, the Undo, and the unreachable pre-endorsement rows below (Schedule interview, reused ratings, Evaluate, Notify, Drop, No-show; their own pages keep them).*

*Item 81 (Dec 16, 2026; adviser revision; supersedes decision 71's Board view and decision 74's Other jobs / Not applied below):*
- *The board is the **Board** view of each vacancy's endorsement page: `/admin/endorsements/:vacancyId?view=board` (the **List \| Board** switch, §4.5; switching replaces; switching to List or leaving the page sends a waiting move at once). No switch on an archived vacancy (the API answers 404 for it): `?view=board` there shows the List.*
- *One vacancy (the page's; `GET /api/admin/board?vacancyId=`), **endorsed applications only**: columns **Endorsed / Final interview · For training · For requirements · For orientation · Deployed · Closed** (collapsed). A card is shown when its stage is one of these; a **Closed** card only when it has an endorsement item (`itemId`): Not hired, Training failed, Removed, standby at fill or terminated after an endorsement; never a prescreen, screening or interview closure. Phones: the stage chips start on Endorsed / Final interview.*
- *Moves: the rows of the table below that start at **Endorsed / Final interview** or later (Proceed, Training passed, For orientation with the 6 s Undo; Mark as deployed; Closed: Not hired, Remove from endorsement, Training failed); everything else is refused with its reason. The earlier rows (Schedule interview, reused ratings, Evaluate, Notify, Drop, No-show) have no card on this board; those stages are worked in Resume Screening, Interview Assessment and the Ranking tab. Cards and their account menu are unchanged.*
- *Removed: the Vacancy / Client / City pickers, "N applicants · M slots", **Other jobs** and **Not applied to a job** (User Management → Applicant accounts, §4.8). The search (name or email) stays and is local (not in the address).*
- *`/admin/board?vacancyId=X` → `/admin/endorsements/X?view=board`; `/admin/board` without a vacancy → `/admin/endorsements` (replace; other params dropped). An old `/admin/endorsements?view=board&vacancyId=X` → the same vacancy page (replace).*

*Decision 74 (Dec 12, 2026; Applicant Management moved here):*
- *Cards also show the **email**, **Updated {date}** and an **Inactive** badge. Every card (locked ones too) has an **Account actions** menu (⋯; on phones a 44 px button beside the card): "Inactive: {reason}" while inactive, **Deactivate account** / **Activate account** (the §4.7 dialog: reason 5–500, the ongoing-application warning — here from the applicant's current application, which may be on another vacancy —, a 409 stays in the dialog, the same toasts; the board refreshes) and **Early reapply** (decision 52's dialog).*
- *The search is **Search name or email** and lives in the address (`search`). From 2 characters, **Other jobs** (under the filters) lists up to 10 matches whose current application is on another vacancy (name, email, job + vacancy status, Inactive); a row opens `?view=board&vacancyId=<id>&search=<text>`, or `?view=board&list=notApplied&search=<text>` when that application is not on a listed vacancy. Matches on the vacancy shown are not repeated; nothing is asked under 2 characters.*
- *The Vacancy picker's last choice **Not applied to a job** (`?list=notApplied`; Client and City hidden; choosing a vacancy leaves it): applicants with a confirmed profile and no application on an open, closed, endorsing or filled vacancy (never applied, or only on archived ones) — photo, name, email, Active / Inactive (+ reason), Deactivate / Activate, Early reapply; server pager (20, Previous / Next); loading, empty ("Everyone has applied to a job"), no-match and error states. The search searches this list on the server (page 1 again).*
*Decision 71 (Dec 12, 2026): the board is the **Board** view of Endorsement Management (`/admin/endorsements`, the default view; `/admin/board` redirects there with its query string). Everything below is unchanged; switching to the **Outcomes** view counts as leaving the page (a waiting move is sent at once). A vacancy's Outcomes page opens its board with **View on the board**.*
- **One vacancy at a time** (`GET /api/admin/board`): the newest open vacancy unless HR picks another (Vacancy; Client narrows the list; City / municipality = the applicant's city), "N applicants · M slots", a local name search. Columns: Applied (waiting pool, below threshold, prescreen failed) · Shortlisted · Initial interview · Evaluated · Endorsed / Final interview · For training · For requirements · For orientation · Deployed · Closed (collapsed; **Show** lists its cards read-only).
- **No new move and no new route:** a drop (or a **Move to…** choice) is resolved by `features/board/moves.js`, an allowlist of the HR actions below; the server still decides through `transition()` (§5.1).

| From → to | What happens |
|---|---|
| Endorsed / Final interview → For training; For training → For requirements; For requirements → For orientation | **6 s Undo**, then `POST /endorsement-items/:id/advance` (the stage notice). Nothing is sent before the 6 s end; **Undo** = nothing happened. One pending move at a time: another move, a filter change or leaving the page sends it at once; closing the tab sends nothing. A 409 / 422 → the card returns, the server's message, the board reloads |
| Shortlisted → Initial interview | the **Schedule interview** page (only when verified and no ratings on file) |
| Shortlisted → Evaluated | the review sheet's **Compute final score (reused ratings)** (only with ratings on file) |
| Initial interview → Evaluated | the evaluation page (after the interview time) |
| Evaluated → Endorsed / Final interview | the **Notify and endorse** dialog for that applicant (open, closed or endorsing vacancy) |
| For orientation → Deployed | the **Mark as deployed** dialog (may fill the vacancy and run the close-out) |
| → Closed (one drop zone per action) | Not hired · Remove from endorsement (Final interview) · Training failed (For training) · Drop (Shortlisted) · Mark no-show (Initial interview, after the time): their existing dialogs |
| anything else | **refused with the reason**: the shortlist is automatic (Applied → Shortlisted), cards return to Applied only through the shortlist or a new resume's matching, stages only move forward, one stage at a time, Deployed is final, a closed application does not move, and the system-only moves (§5.1: shortlist refresh, recompute below the threshold, close-out, account deactivation) |

- **Desktop:** drag with the mouse or the keyboard (Space or Enter picks up, arrows choose a stage, Space or Enter drops, Escape cancels; screen-reader announcements), or **Move to…** on the card. **Phones** (below `md`): stage chips and the stage's list; tap a card → **Move to…** with only the valid targets (or the reason when there is none).
- Not built: Board settings (A18), Undo after a move is sent (A4, A24). *(Item 85: no Undo at all; every move is confirmed first.)*

---

## 5. State machines

*(v2, decision 44 / A1)* While an application is `waiting_pool` or `shortlisted`, a new data version whose skills or work history changed recomputes its matching (svc `/match` before the transaction), then the threshold and the shortlist refresh run again. A locked shortlist slot keeps its place. From `interview_confirmed` on, nothing is recomputed. New screens:
- **Review extracted details** `/applicant/review` (from My Profile → Edit extracted data); *decision 66: removed (redirects to `/applicant`); the skills and jobs are reviewed only right after an upload (Setup step 3, the Replace resume review), so after Setup only a resume replace can recompute;*
- **Resume history** `/admin/screening/:vacancyId/:applicationId/history` (from the review sheet → Resume history).

### 5.1 Application
```mermaid
stateDiagram-v2
  [*] --> prescreen_failed: prescreen fails
  [*] --> below_threshold: score < threshold
  [*] --> waiting_pool: score >= threshold
  [*] --> for_endorsement: accepted rematch offer (BR-23, S17; source rematch only)
  waiting_pool --> shortlisted: shortlist refresh
  waiting_pool --> not_selected: vacancy filled / archived
  shortlisted --> waiting_pool: displaced (not locked)
  waiting_pool --> below_threshold: recompute below threshold (v2, decision 44)
  shortlisted --> below_threshold: recompute below threshold, not locked (v2, decision 44)
  shortlisted --> dropped: verification failed / request expired / HR drop
  shortlisted --> passed: all verified, reused ratings, final >= passing
  shortlisted --> did_not_pass: all verified, reused ratings, final < passing
  shortlisted --> not_selected: vacancy filled / archived
  shortlisted --> interview_confirmed: all verified, HR schedules (decision 37 - set at once, applicant notified)
  interview_scheduled --> interview_confirmed: old rows only - reschedule approved
  interview_scheduled --> dropped: old rows only - HR Mark no-show
  interview_scheduled --> not_selected: vacancy filled / archived
  interview_confirmed --> dropped: no-show
  interview_confirmed --> not_selected: vacancy filled / archived
  interview_confirmed --> passed: final >= passing
  interview_confirmed --> did_not_pass: final < passing
  passed --> endorsed: HR Notify = the endorsement (decision 39-3)
  passed --> standby: close-out (vacancy filled / archived)
  passed_awaiting_confirmation --> standby: old rows only - close-out
  for_endorsement --> archived: older rows only - removed before the endorsement (decision 37B - neutral)
  for_endorsement --> endorsed: HR Notify - accepted rematch offer (decision 39-3)
  for_endorsement --> standby: close-out
  endorsed --> final_interview_scheduled: same Notify transaction (decision 39-3); older rows - Schedule final interview
  endorsed --> not_hired: client declined before the final interview
  final_interview_scheduled --> for_training: proceed (decision 37C)
  final_interview_scheduled --> not_hired: did not proceed
  final_interview_scheduled --> archived: HR Remove (decision 39-3 - neutral)
  for_training --> for_requirements: training passed
  for_training --> training_failed: training failed
  for_training --> not_hired
  for_requirements --> for_orientation
  for_requirements --> not_hired
  for_orientation --> hired: mark as deployed
  for_orientation --> not_hired
  for_hiring --> hired: old rows only
  for_hiring --> not_hired: old rows only
```
*Decision 39-4 (Oct 25):* **every ongoing status → `archived`** when HR or the admin deactivates the applicant's account (Applicant Management, §4.7): reason "Account deactivated", HR actor, neutral (no pool entry, no company block, no rematch, no notice). Not drawn per state above, to keep the diagram readable; the allowed moves are in `statusMachine.js`. `hired` is not touched (only the account changes).
*Decision 37C (Oct 24):* `hired` (Deployed) is final: the `hired → training_failed` move is gone; nothing enters `for_hiring` any more. Every stage with the client (`final_interview_scheduled`, `for_training`, `for_requirements`, `for_orientation`, old `for_hiring`) also → `standby` at fill.
- Every application starts with prescreen and fresh matching (BR-20). There is no "→ `terminated`" any more: one ongoing application per applicant (BR-17) leaves nothing to terminate; the value stays for old rows.
- **Close-out** (BR-22, S15/S16): when a vacancy becomes `filled` or `archived`, `waiting_pool` / `shortlisted` / `interview_*` → `not_selected` and `passed` → `standby`. A cap-close or HR pause keeps the waiting pool.
  - *Sprint (S15, decided Oct 10, 2026):*
    - `passed_awaiting_confirmation` and `for_endorsement` also → `standby`. At **archive** `endorsed` stays (the client decides), and **archive is refused (409) while any application is `endorsed`**. At **fill** (S16) `endorsed` still waiting → `standby` too (item outcome stays `pending`, remarks "vacancy filled"). *Phase 2:* the same holds for `final_interview_scheduled` and `for_hiring` (with the client, decision pending): standby at fill, archive refused while any of the three exists. *Decision 37C:* and for `for_training`, `for_requirements`, `for_orientation`.
    - Close-out runs only inside the transaction that archives (S15: `closed → archived`, HR action) or fills (S16) the vacancy. Close never runs it.
    - Moves are recorded as the system (`changed_by` null) with reason `close-out: vacancy archived` / `close-out: vacancy filled`.
    - Every moved applicant gets an applicant-pool entry (`not_selected` / `standby`; an earlier active entry is closed) and a neutral notice: `not_selected` "Job closed: {job}…", `standby` "Kept in our applicant pool: {job}…". Both end with "You can apply to other jobs".
    - Their endorsement deadline is cleared. Pending document requests of not-selected applications are cancelled.
    - `not_selected` and `standby` are neutral (no company block) and not ongoing (the applicant is free, BR-17).
- Any open interview attempt is `cancelled` when its application is dropped or not selected.
- Applicant pool is entered from: `did_not_pass`, `standby` (close-out, or S16's endorsement without them), `not_hired`, `training_failed`, `not_selected` (close-out). Declined (`archived`) never enters the pool. *(Decision 39-3: no standby at the endorsement any more; passed applicants not notified reach standby at the close-out only. Removed (`archived`) never enters the pool.)*
- Outcome classes (ongoing / hired / failed / neutral): §3.6.

### 5.2 Vacancy
```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> open: publish (weights = 100)
  open --> closed: cap reached / HR pauses
  closed --> open: HR reopens (applications < cap; may raise the cap)
  open --> endorsing: first endorsement sent
  closed --> endorsing: first endorsement sent
  endorsing --> filled: hired (Deployed) = slots
  endorsing --> open: all failed, pool empty, HR reopens
  filled --> [*]
  draft --> archived
  closed --> archived
  filled --> archived: HR archives (decision 40-3 - status only, the close-out ran at the fill)
  archived --> closed: HR unarchives (decision 40-5 - published, Deployed below slots)
  archived --> filled: HR unarchives (decision 40-5 - Deployed = slots)
  archived --> draft: HR unarchives (decision 40-5 - never published)
```
*Sprint (S16, decided Oct 10, 2026):* endorse and fill are made by the endorsement flow, never by HR buttons (`domain/vacancyStatus.js → SYSTEM_MOVES`): Create endorsement moves an open, closed, or endorsing vacancy to `endorsing`; the hire that reaches the slots moves an open, closed, or endorsing vacancy (HR may have reopened it) to `filled` and closes it out in the same transaction. Archive (from draft or closed) is refused while anyone is `endorsed`.
*Decision 40-3 (Oct 25, 2026):* **filled → archived** is allowed too. The fill already closed the vacancy out, so archiving a filled vacancy changes only its status (its close-out finds nobody; Deployed applications, endorsement items, the pool and notices are untouched). The **Job Vacancies** list hides archived vacancies unless **Archived** is chosen in the status filter, and **Archive vacancies** archives several at once: a dialog lists only filled vacancies and closed ones with nobody with the client (checkboxes, **Select all**), archives each chosen one through the same single-vacancy action (one transaction each, close-out for closed ones), and shows a result per vacancy (archived, or not archived with the reason). The vacancy page keeps its single **Archive** button (now also on a filled vacancy).
*Decision 40-5 (Oct 25, 2026):* **archived is no longer final.** **Unarchive** (HR and admin, on the archived vacancy's page, with a confirmation) returns it to the status it would have now, never `open`: `draft` if it was never published (`posted_at` is empty; it is set at the first publish and never cleared), `filled` if its Deployed (`hired`) count equals the slots, otherwise `closed` (then **Reopen** as usual). Only the vacancy's status changes: applicants the archive's close-out moved stay `not_selected` / `standby`, expired invitations stay expired, and there is no notice, pool matching or rematch. Like every vacancy action it is not written to a status history (only `application_status_history` exists; no application moves). Archive itself is unchanged.

*v2, decision 59 — the client approval sub-state of a **draft*** (`job_vacancy.client_approval_status`; history in `vacancy_approval_event`). Only for a company that requires client approval; publish (`draft → open`) needs `approved`. The vacancy status machine itself is unchanged (`VACANCY_ACTIONS` pinned; the guard lives in `domain/clientApproval.js`).
```mermaid
stateDiagram-v2
  [*] --> not_sent
  not_sent --> pending: HR Send for approval
  changes_requested --> pending: HR Send for approval (after editing)
  pending --> approved: client Approve vacancy
  pending --> changes_requested: client Request changes (comment 5-1000)
  pending --> not_sent: take-back (client-visible edit, archive, flag off)
  approved --> not_sent: take-back (client-visible edit, archive, flag off)
  approved --> [*]: HR publishes (draft -> open)
```
A take-back writes exactly one `withdrawn` event (reason `edited | archived | flag_off`) and the client's notice; a `not_sent` or `changes_requested` draft writes none. Unarchive keeps `not_sent`. Published vacancies keep their state as a record.

### 5.3 Interview attempt
`pending_confirmation` → `confirmed` → `completed` (set by **Save evaluation**, S14) | `no_show`
*Decision 53 (v2):* the attempt carries its calendar event (`calendar_event_id`, `meeting_link_source` manual / google_meet, `reminders_minutes`). `rescheduled` keeps the event id as history while the new attempt takes the moved event; `cancelled` / `no_show` attempts have their event deleted after the commit. No status changes.
`pending_confirmation` → `reschedule_requested` → (HR) `rescheduled` + new attempt
*Phase 4 (decision 20):* `pending_confirmation | confirmed` → `reschedule_requested` (applicant, reason, max 2 requests per application) → approve: `rescheduled` + a new `pending_confirmation` attempt (a confirmed application goes back to `interview_scheduled`) · decline: back to `pending_confirmation` or `confirmed`.
`pending_confirmation` → `expired` (deadline) · any open → `cancelled` (application dropped or not selected)
*Decision 37 (Oct 24, notify only; replaces the confirmation):* a new attempt starts **`confirmed`** (= set; `confirmed_at` null, `confirm_due_at` = the interview time) → `completed` (Save evaluation) | `no_show` (after the interview time) | `reschedule_requested` (applicant, before the interview time, max 2) → approve: `rescheduled` + a new **`confirmed`** attempt · decline: back to `confirmed`. `pending_confirmation` and `expired` occur only on old rows.

---

## 6. Applicant-facing stage labels

Every final status except `hired` has the next action "You can apply to other jobs" (BR-18).

| Status | Label shown to applicant | Next action |
|---|---|---|
| prescreen_failed | Not shortlisted *(Phase 3, decision 17a)* | You can apply to other jobs |
| below_threshold | Not shortlisted | You can apply to other jobs |
| waiting_pool | Application received | — |
| shortlisted | Under review | Upload requested documents — with the deadline, only while a document request is pending; otherwise "Wait for the agency to review your application" |
| interview_scheduled | Interview scheduled | *(old rows only, decision 37)* Attend online interview — no deadline |
| interview_confirmed | Interview scheduled *(decision 37; was "Interview confirmed"; HR label "For interview")* | Attend online interview (the card offers Request reschedule before the interview time, up to 2 requests) |
| did_not_pass | Not selected (kept in applicant pool) | You can apply to other jobs |
| passed | Under final review | — |
| passed_awaiting_confirmation | Passed — for endorsement *(old rows only, decision 37B)* | Wait for agency update |
| for_endorsement / endorsed | For client interview | Wait for agency update |
| final_interview_scheduled *(Phase 2)* | Final interview scheduled | Attend the final interview (see your notifications for the date) |
| for_hiring *(Phase 2; old rows only, decision 37C)* | For hiring | Wait for agency update |
| for_training / for_requirements / for_orientation *(decision 37C)* | For training / For requirements / For orientation | Wait for agency update |
| hired | Deployed *(decision 37C; was "Hired")* | Wait for the agency to contact you about the next steps *(S16: the post-hiring details form is cut)* |
| not_hired / standby / training_failed | Kept in applicant pool | You can apply to other jobs |
| not_selected | Not selected (kept in applicant pool) | You can apply to other jobs |
| terminated | Closed (you continued with another job) — old rows only | You can apply to other jobs |
| dropped | Closed (no response) | You can apply to other jobs |
| archived | Application closed *(decision 39-3; was "Closed (not endorsed)": HR removed the applicant at the final interview; older rows: removed before the endorsement or declined)* | You can apply to other jobs |

---

## 7. Scheduled jobs (every 15 minutes, `apps/api/src/jobs`)

| Job | Does |
|---|---|
| `expire-document-requests` | pending requests past `due_at` → `expired`; application → `dropped`; refresh shortlist |
| `expire-interview-confirmations` | `pending_confirmation` past `confirm_due_at` → `expired`; application → `dropped`; refresh shortlist *(obsolete since decision 37: interviews are not confirmed)* |
| `expire-endorsement-confirmations` | `passed_awaiting_confirmation` with `action_due_at` in the past → `archived` *(obsolete since decision 37B: the endorsement is not confirmed)* |
| `expire-pool-invitations` | pending invitations past `due_at` → `expired` |
| `send-interview-reminders` | confirmed interviews within `interview_reminder_hours` and no reminder yet |
| `send-pending-emails` | notifications with `email_status = 'pending'` → send, retry failed up to 3 times *(v2, decision 55 core: built as `jobs/emailWorker.js`, every **15 s** when `JOBS_ENABLED=true` and the SMTP keys are set; one short transaction per email, 20 per run; rows pending over 24 h become failed)* |
| `purge-stale-drafts` | `resume_draft` older than 24 h → delete row + file |
