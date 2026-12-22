# VERA v2 — Panel feedback changes (decisions 41–61)

> Plan for the post-defense build. Status (Dec 8, 2026): **41–61 are built** (each decision's **Status** line; HANDOFF top section); 61's manual phone check (TC-215 to TC-222) waits for migrations 4–16. The owner's answers A1–A35 are in §0 (Dec 2, 2026); new open questions Q29–Q36 are in §C. Repo `VERA-v2`, branch `master`; v1 = tag `v1-defense` in github.com/Aenyxxx/VERA (never changed).
> Sources: `docs/design/v2/panel-feedback-mockups.pdf` (pages p1–p15) and `docs/design/v2/schedule-interview.png`; current code read on Dec 2, 2026 (`master` = `5070e52`).
> Rules: CLAUDE.md wins over older docs; ROADMAP §5 is superseded. Every DB change below is a **proposal**: nothing is written to `supabase/migrations/` until the owner answers yes to its exact table.column / bucket / setting list (session rule 4). FINAL_DESIGN_DECISIONS rows 41–61 are added **one by one, in the same task that builds each decision**, not ahead of the build (A35).
> Baseline suites at the start (v1): svc **151**, web **377** (39 files), api **821** (49 files). Now (Dec 5, after `1d61cd8`): svc **245**, web **604** (58 files), api **1,396** (78 files).

## 0. Answers already settled (Dec 2, 2026)

| # | Question | Answer |
|---|---|---|
| A1 | Resume edit / re-upload during an ongoing application (44 vs CLAUDE.md rule 5) | **Recompute before the interview.** While the application is `waiting_pool` or `shortlisted`, a new version re-runs matching from the stored data (no PDF re-send) and refreshes the shortlist (locked slots stay). From the first interview scheduled on, the score is frozen; HR sees the "changed after interview scheduled" flag. CLAUDE.md rule 5 and PRD are amended when 44 is built. |
| A2 | Client company shown to applicants (p5 cards, Apply dialog, `{client_name}` in the email template) | **Rule 4 stays.** Applicants never see the company. p5's company text is skipped; applicant email templates have no `{client_name}` (save refused if used). |
| A3 | Reapply "applies to" vs today's failed class | **Add a 4th option "any failed outcome"** (= today's set: did_not_pass, not_hired, training_failed, dropped) and make it the **default**. Options: any failed outcome · not hired or failed training · not hired · all previous applicants. |
| A4 | Kanban Undo | **Delayed commit.** Simple moves wait ~6 s behind an Undo toast before the request is sent (Undo = nothing happened, nothing emailed). Moves that need input open the existing dialog; Cancel is the undo. *(Item 85, owner decision Dec 21, 2026: the Undo is replaced by a confirmation before every move, forward only; FINAL_DESIGN_DECISIONS row 85.)* |
| — | 41 | Supabase custom SMTP (Brevo) + email OTP template; no separate plugin. |
| — | 44 | Later edits allowed (p6), each upload or edit = a version. |
| — | 55 | Start with delivery status **Sent / Failed** only. |
| — | 59 | Plan **only the data side**; UI later from a separate mockup. |
| A5 | Q1 Calendar account | **One agency Google account** (a consumer Gmail address), connected once in Settings; interviewers are added as guests when that setting is on. |
| A6 | Q2 Workspace or consumer Gmail | **Consumer Gmail.** The OAuth app stays External in **Testing** mode with the agency Gmail as its test user (no app verification). Refresh tokens expire after 7 days, so the owner **reconnects Calendar less than 7 days before the defense**. |
| A7 | Q3 Brevo sender | **Brevo is used only as the Supabase Auth custom SMTP** for the 6-digit sign-up code (41); its verified **single sender = the agency Gmail address**. **Decision 55's applicant emails do not use Brevo**: the API sends them through **Gmail SMTP with an App Password** of the same agency Gmail account, via **`nodemailer`** (new api dependency). Env `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (already in `apps/api/.env.example`); no `BREVO_API_KEY`. |
| A8 | Q4 Talent-pool opt-in | As proposed: a failed applicant who did not opt in still gets a pool entry (HR sees it); **RANK-05 pool matching does not invite them** and the reports' prospect pool (57) leaves them out; the rematch offer (RANK-04) is still made. |
| A9 | Q5 Location rule | As proposed: outside the vacancy's cities = **prescreen failure** (→ pool, notice), not an Apply block; a profile without a PSGC city must complete the address before the next apply. |
| A10 | Q6 PSGC / ZIP data | As proposed: PSA PSGC + a PHLPost ZIP list as committed JSON, for the **whole Philippines**; NCR = one province-level choice **"Metro Manila"**. |
| A11 | Q7 Reasons for leaving | As proposed: Still employed here · End of contract · Better opportunity · Resigned (personal reasons) · Relocation · Health reasons · Company closed / laid off · Other. |
| A12 | Q8 My Applications | A nav item **"My Applications"** opens the existing My applications card on My Profile; **no new page**. *(Item 76, Dec 15, 2026, adviser revision: the item and the phone tab **Applications** are removed; the card stays on My Profile and an old `#my-applications` link still scrolls to it.)* |
| A13 | Q9 Navigation | **Yes**: "Company Management" → **"Company List"**; new items **Application Board**, **Skills Bank**, **System Settings**; Competency profile reached from Interview Assessment. *(Application Board: no nav item since decision 71 (Dec 12, 2026); it is the Board view of Endorsement Management.)* *(Item 81, Dec 16, 2026, adviser revision: Endorsement Management has no Board tab; the board is the **Board** view of each vacancy's endorsement page (`/admin/endorsements/:vacancyId?view=board`, a List \| Board switch), showing only the endorsement stages. The nav items are unchanged.)* *(System Settings: no nav item since item 75 (Dec 15, 2026); it is the gear beside Log out.)* |
| A14 | Q10 Who edits | **HR and admin** edit the skills bank, job roles and templates, reapply rules, competency profile, email templates and calendar settings; **only the admin connects / disconnects Google Calendar**. |
| A15 | Q11 Report definitions | As proposed: Prospect pool = active, available pool entries (account active, opted in, A8) grouped by the job role of their last application's vacancy; date fields as defined in 57. |
| A16 | Q12 Photo and score sheet | As proposed: the packet (client) shows the photo; the score sheet (matching / final scores, client name) stays internal to HR. |
| A17 | Q13 Client approval | As proposed: `company.requires_client_approval` stays false for every company until the client UI exists; the create-client-account API is built with the UI, not now. |
| A18 | Q14 Board columns | As proposed: the column list in 58; no "Board settings" button. |
| A19 | Q15 Non-PDF resume in the packet | As proposed: cover note "Original resume: {file}"; JPG / PNG embedded as an image page; DOCX not rendered (HR downloads the original). |
| A20 | Q16 Which updates email | As proposed: only the notices VERA already shows the applicant; silent system moves (e.g. the shortlist refresh) send no email. |
| A21 | Q17 Completeness % | As proposed: equal weight per checklist item shown. |
| A22 | Q18 p11 score | Confirmed: WSM-01 section score (4.4 → 85.00), 2 dp everywhere. |
| A23 | Q19 p10 note | Confirmed: "Changes apply to new evaluations; saved ratings keep their wording." |
| A24 | Q20 Cut line | **Accepted**: 57 = **CSV export only, no saved reports** (no PDF export; `saved_report` removed from #21; *decision 64, Dec 12, 2026: for the Deployed report only, a list of the deployed applicants with its own CSV, and a print view of every report saved with the browser's Save as PDF*); 58 simplified (desktop drag + phone "Move to", no Undo window on dialog moves); 59 data only (#22 as listed, A33); 43's OCR moves to Day 9 morning if the Tesseract setup slips. |
| A25 | Q21 Mobile at sign-up | As proposed: kept in auth metadata and copied to `applicant.contact_number` at Setup; no SMS code. *(**Superseded** by decision 42 owner change 2, Dec 2, 2026: sign-up asks only email and password; the mobile is entered in Setup.)* |
| A26 | Q22 What counts as a version | As proposed: every confirmed-data save is a version (address and mobile included); matching is recomputed only when the skills or the work history change. |
| A27 | Q23 Tell the applicant about a score change | As proposed: no (applicants never see scores). |
| A28 | Q24 Consent / declaration in the DFD | **Draw them**: Applicant → 1.1 "Consent" → D1 and the "Declaration" flows Applicant → 4.0 / 5.0 → D1. |
| A29 | Q25 OCR language | As proposed: English only; Filipino resumes are still refused with a readable message. |
| A30 | Q26 Confirm exceptions | As proposed: confirm only actions that send or change data for someone else or submit a form; **Save draft**, **Mark all read**, filters and search have no confirm. |
| A31 | Q27 DFD stores | New store **D13 Skills Bank** (skills bank, incl. job roles and vacancy templates); saved reports would go in **D12** (not built, A24). |
| A32 | Q28 Default section weights | **A 30 / B 30 / C 40** (backfill of `competency_section.default_weight`). |
| A33 | 59 scope under the cut line (#22) | **Confirmed: #22 stays as listed**: enum `client_approval_status`, `company_user`, `company.requires_client_approval`, the `job_vacancy.client_approval_*` columns, and the publish guard. The default `false` means no behaviour change until the client UI exists. |
| A34 | 57 "Applications" report date field | `application.applied_at` in the chosen range. |
| A35 | When FINAL_DESIGN_DECISIONS gets rows 41–61 | One by one, **in the same task that builds each decision**; not now. |

## 1. Mockup conflicts found (follow the rule, not the picture)

| Where | Mockup shows | VERA v2 does |
|---|---|---|
| p5, p15 (jobs), p5 Apply dialog | company name on cards, "Search job title or company", "Cashier · Kabayan Mart · Baliuag" | no company (A2, rule 4); search = job title |
| schedule-interview.png template | "…position at {client_name}" | no company in applicant emails (A2) |
| schedule-interview.png email log | Delivered / Opened / Bounced | Sent / Failed (decision 55 start) |
| p11 score sheet | "Avg 4.4 · 88", scores 1 dp (78.0 / 84.4 / 81.2) | WSM-01 section % = (mean − 1)/4 × 100 → 4.4 gives **85.00**; 2 dp everywhere (ALGORITHM §4) |
| p10 note | "Adding or removing items changes the maximum score" | false under WSM-01 (section means): the max stays 100. Text replaced by "Changes apply to new evaluations; saved ratings keep their wording." |
| p2 | "PDF, JPG or PNG" | PDF, DOCX, JPG, PNG (decision 43) |
| p3 address | Street / Barangay text + City + Province | house no./street text; Province → City/Municipality → Barangay → ZIP dropdowns (decision 46) |
| p9 | 3 "applies to" options | 4 options, default "any failed outcome" (A3) |
| p13 toast | "Email and calendar invite sent · Undo" | Undo before sending (A4) |
| p13 | drag Applied → Shortlisted | refused: the shortlist is automatic (CLAUDE.md rule 3) |
| p1 | sign-up "Your details" lists consent on step 1 | 3 steps: details · privacy notice + consent + T&C (+ pool opt-in) · 6-digit code (decision 42) |

## 2. Decisions

Legend — **Size**: S ≈ ½ day, M ≈ 1 day, L ≈ 2 days (one developer with Claude). **DB**: proposed, needs a yes. Migration file names refer to §A.

---

### 41 — Brevo as Supabase Auth SMTP; 6-digit email code; sender "VERA" with logo

**Status: Built (Dec 2, 2026), app side.**
- Step 3 `features/auth/VerifyCodeStep.jsx`:
  - 6 boxes (paste fills all);
  - `verifyOtp({ email, token, type: "signup" })`, then `/applicant`;
  - "The code is wrong or has expired. Check it, or send a new code."; 429 has its own message;
  - **Resend code** via `resend({ type: "signup" })`, available 60 s after each send;
  - "Wrong email? Start over".
- `signUp` has no `emailRedirectTo`; `AuthCallback` stays for old links.
- **Not done by me:** the Supabase / Brevo dashboard settings (SMTP relay, Confirm signup template with `{{ .Token }}`, OTP length 6 / expiry, rate limit). This is the owner's checklist (the session summary, Dec 2, 2026).

**Current state**
- Sign-up uses a **confirmation link**, not a code: `apps/web/src/features/auth/SignUpForm.jsx:50-57` (`supabase.auth.signUp` with `emailRedirectTo: /auth/callback`); `apps/web/src/pages/auth/AuthCallback.jsx:17-40` exchanges the link (implicit + PKCE). No `verifyOtp` anywhere.
- `user_account` is created by `public.handle_confirmed_auth_user()` on email confirmation: `supabase/migrations/20261006000000_initial_schema.sql:138-159` (triggers `on_auth_user_created` / `on_auth_user_confirmed`).
- No email sending anywhere (`apps/api/src/domain/notify.js:2`: "Emails are deferred"). `SMTP_*`, `MAIL_FROM` exist in `apps/api/.env.example`, unused. No `supabase/config.toml` (hosted project; Auth settings live in the dashboard).

**Changes**
- Web: new `features/auth/VerifyCodeStep.jsx` — 6 boxes, `supabase.auth.verifyOtp({ email, token, type: 'signup' })`, **Resend code** (`supabase.auth.resend({ type: 'signup', email })`, 60 s cooldown), errors for wrong/expired code. `SignUpForm` drops `emailRedirectTo`. `AuthCallback` stays for old links.
- No API or DB change for the code itself (the existing trigger still creates `user_account` once the email is confirmed — a verified OTP sets `email_confirmed_at`).
- Logo for emails: public URL of `public-assets/vera-logo.png` (the bucket is created with this decision's migration, no longer in #18; decision 55 core). *(As built, 41 has no migration and no `public-assets` bucket exists: it comes with the HTML-email part of 55; the Supabase code email uses no hosted logo until then.)*

**Supabase Auth settings (dashboard, owner)**: Authentication → SMTP: enable custom SMTP, host `smtp-relay.brevo.com`, port 587, user + Brevo SMTP key, sender email = **the agency Gmail address** (Brevo-verified single sender, A7), **sender name "VERA"**. Email templates → *Confirm signup*: body uses `{{ .Token }}` (6-digit code), VERA logo `<img src>` = the public asset URL, footer "This is an automated message. Please do not reply to this email." Email OTP length 6, expiry 3600 s (or shorter, owner). Rate limits → emails per hour raised from the custom-SMTP default.

**ERD**: none. **DFD**: Figure 15 (1.1 Register Applicant): the "Confirmation Link" flow becomes "Verification Code" (Applicant → 1.1 "Code"). **Algorithm**: none.
**External setup**: Brevo account, used **only** for this Supabase Auth SMTP (A7); verified single sender = the agency Gmail address (no domain verification); SMTP key. No app env var (SMTP lives in Supabase).
**Tests**: web `SignUp.test.jsx` (code step renders after sign-up, verifyOtp called with the 6 digits, resend cooldown, wrong-code error); `AuthCallback` test unchanged.
**Size** S · **Depends on** 42 (same screen), 55 (shared sender/branding text).
**Answers**: A7 (Q3), A25 (Q21).

---

### 42 — 3-step sign-up with privacy notice, consent, T&C, optional talent-pool opt-in; consent evidence stored

**Status: Built (Dec 2, 2026).**
- **Wizard** (`SignUpForm.jsx`), steps 1–3:
  - **Step 1:** names, email, **mobile (required, owner)** and password. *(Superseded by owner change 2: email and password only.)*
  - **Step 2:** Data Privacy Notice / Terms tabs with versions; privacy + terms required; talent pool optional. *(Now the pop-up, owner change 1.)*
  - **Create account** asks first (49). The metadata holds `full_name` (owner: `user_account.full_name`), `first_name`, `last_name`, `mobile`, and `consent` (accepted flags, versions, sha-256 hashes, opt-in, user agent). *(Owner change 2: only `consent` now.)*
  - **Step 3:** the code (41).
- **Texts:** `packages/shared/src/legal.js` holds `PRIVACY_NOTICE` (p1 verbatim), `TERMS` (**drafted from VERA's rules; owner to review**) and `DECLARATION`, each v1.0 with a hash pinned by `apps/api/tests/legal.test.js`.
- **Migration:** `20261205000000_v2_applicant_consent.sql` (owner yes). Existing accounts: opt-in false, no consent rows.
- **Setup** pre-fills first / last name and the contact number from the metadata. *(Removed by owner change 2.)*
- **Talent pool:**
  - My Profile **Talent pool** card + `PATCH /api/applicant/consents/talent-pool` (consent row each change); `/api/me` returns `talentPoolOptIn`.
  - **RANK-05 skips applicants who did not opt in** (A8, first check, re-checked under the lock).
- **Owner change (Dec 2, 2026):** the profile's **contact number is required** on every save (Setup confirm, profile save; 7–20 characters). Older rows without one still load.
- **Owner change (Dec 2, 2026), sign-up layout:** one sign-up form (no stepper); **Create account** opens the **Data Privacy Notice and Consent** pop-up (`ConfirmDialog`, a bottom sheet on phones: the two tabs, the two required boxes, the optional talent pool; **Agree and continue**, disabled until both required boxes are ticked, and **Cancel**, which sends nothing and keeps the form filled). The pop-up replaces step 2 and the "Create your account?" confirm (it is the decision 49 confirmation); then the code screen (41). Same `signUp` payload; no API, database, trigger or DFD change.
- **Owner change 2 (Dec 2, 2026), sign-up fields:** the sign-up form asks only **Email, Password, Confirm password** (as v1; same password rule and mismatch check); the names and the contact number are entered in **Setup**, as in v1 (the contact number stays required on save). The metadata carries only the `consent` object (no `full_name` / `first_name` / `last_name` / `mobile`), so `user_account.full_name` stays null as in v1; Setup no longer pre-fills from sign-up (`withSignUpDetails` no longer used; `features/profile/signUpDetails.js` to be deleted). Amends A25 (mobile at sign-up). Pop-up, code screen and consent evidence unchanged; no API, database, trigger or DFD change.

**Current state**
- One form: email, password, confirm password, one consent checkbox (`SignUpForm.jsx:159-160`, "Data Privacy Act of 2012 (RA 10173)"); zod `features/auth/schemas.js:6-20` (`consent: z.literal(true)`). The consent time goes only into Supabase `user_metadata.privacy_consent_at` (`SignUpForm.jsx:50-57`); nothing in an app table. No Terms page. Names and mobile are typed later in Setup (`pages/applicant/Setup.jsx`).

**Changes**
- Web: `pages/auth/SignUp.jsx` becomes a 3-step wizard (p1 left rail "1 Your details · 2 Privacy notice and consent · 3 Verify your email"):
  1. First name, Last name, Email, Mobile number ("Used only for application updates."), Password, Confirm password (8+, letter + number, `PASSWORD_PATTERN`).
  2. Tabs **Data Privacy Notice / Terms and Conditions** (text in `packages/shared/src/legal.js`, `PRIVACY_NOTICE_VERSION = "1.0"`, `TERMS_VERSION = "1.0"`, "Version 1.0 · Updated Nov 2026"); checkboxes: privacy consent (required), T&C (required), "Keep my profile in the talent pool for future job openings" (optional). **Create account** (confirm dialog, 49) calls `signUp` with `data: { first_name, last_name, mobile, consent: { privacy_version, terms_version, talent_pool_opt_in, consented_at, user_agent } }`.
  3. 6-digit code (decision 41).
- DB: trigger function copies the metadata consent into `consent_record` when it creates `user_account`; Setup pre-fills first/last name and contact number from metadata.
- API: `GET /api/me` adds `talentPoolOptIn`; `PATCH /api/applicant/consents/talent-pool { optIn }` (applicant can change it later, "You can change this later") — inserts a new `consent_record` row (history kept).
- Pool use of the opt-in (A8): an applicant who did not opt in still gets a pool entry (HR sees it), but RANK-05 pool matching does not invite them and the reports' prospect pool (57) leaves them out; the rematch offer (RANK-04) is unchanged.

**DB (#19a `20261205000000_v2_applicant_consent.sql`, written and approved Dec 2, 2026; the list below is what it holds, with the owner's answers: no backfill, `granted` read from the form's flags, the hash checked by a pattern)**
- New enum `consent_kind` = `privacy_notice | terms | talent_pool | profile_declaration`.
- New table `consent_record`: `consent_record_id uuid pk default gen_random_uuid()`, `user_account_id uuid not null references user_account on delete cascade`, `kind consent_kind not null`, `granted boolean not null`, `document_version text` (null for talent_pool), `consent_text_hash text` (sha256 of the shown text), `source text not null check (source in ('signup','profile','apply'))`, `user_agent text`, `ip_address inet` (null when written by the trigger), `created_at timestamptz not null default now()`. Index `(user_account_id, kind, created_at desc)`. RLS on, no policies.
- `user_account.talent_pool_opt_in boolean not null default false` (current value; history in `consent_record`).
- Replace function `public.handle_confirmed_auth_user()` (same triggers): after the `user_account` insert, insert 3 `consent_record` rows from `raw_user_meta_data->'consent'` when present, set `talent_pool_opt_in`. Existing users: no rows (they consented under v1's checkbox; `privacy_consent_at` stays in auth metadata).

**ERD**: new entity `consent_record` (user_account 1–N); `user_account.talent_pool_opt_in`. **DFD**: Figure 15 1.1 Register Applicant writes **D1** (consent evidence), reads the notice versions; Context (Fig. 12) Applicant → "Consent" (drawn, A28). **Algorithm**: **RANK-05** gains one exclusion: an applicant who has not opted in is not invited (A8; registry row, §4 text and test). No score changes.
**External setup**: none. **Tests**: web wizard (step gating, both required boxes, opt-in optional, metadata payload); api `consents.test.js` (talent-pool toggle writes a row, role check, zod); a SQL test in `apps/api/tests` that the trigger text references `consent_record` (static check of the migration file, like `competency-rubric.test.js`); `poolMatching.test.js` / `invitations.test.js` (not opted in → not invited, A8).
**Size** M · **Depends on** 41, 49 (confirm dialog). **Answers**: A8 (Q4), A25 (Q21), A28 (Q24).

---

### 43 — Resume as PDF, DOCX, JPG, PNG; PyMuPDF / DOCX reader / OCR with per-word confidence; capture check (p2)

**Status: built (Dec 3, 2026).**
*(Decision 66, Dec 12, 2026: in Replace resume the Capture check now continues with **Check skills and jobs** to a review step (skills + jobs) before **Use this resume**; Setup's "Review extracted details" button leads to the review step, which now also has the jobs editor. See §44 / §45.)*
- **Migration** `20261206009500_v2_resume_formats.sql` (#19d, 43's part; owner yes):
  - `resume_extraction.extraction_source` (`pdf_text` | `docx` | `ocr`, default `pdf_text`);
  - `resume_extraction.ocr_confidence` (OCR only, enforced by a check);
  - the `resumes` bucket takes the 4 types; `documents` stays PDF only;
  - `resume.mime_type` (existing) is now written.
- **svc:**
  - EXT-01 validates by signature, and the extension must agree.
  - **EXT-05:** OCR (Tesseract 5, `eng`, `--psm 3`) with per-word confidence, low = `conf < 60`; scanned PDF pages are rendered at 300 dpi. *(Item 83 Part B, Dec 16, 2026, committed `9353775`: the image is cleaned first (greyscale, shadow flattening, contrast, 2× under 1500 px, sides ≤ 4000 px, deskew ±5°, light denoise) and a page with mean confidence < 70 is read again upright (orientation check) and as one block (`--psm 6`) on the first 2 OCR'd pages, the surer reading kept; flagged: scans and photos may read differently. Layout hints (font sizes, positions, word boxes) improve the personal fields only. `extractorVersion` 1.4.0. Details: FINAL_DESIGN_DECISIONS row 83.)*
  - **EXT-06:** DOCX text with the **standard library**. python-docx was dropped because Windows Application Control blocked its lxml dependency. The owner's safeguards: ≤ 500 entries, ≤ 20 MB per XML part, no DTD / entities.
  - `/extract` adds `source` and `ocr`.
  - **A mixed PDF (some pages OCR'd) is `ocr`** (owner), with the confidence of the OCR'd pages only.
  - **Text PDFs are byte-identical to before**, with the same scores (a snapshot test).
    *(Item 90, Dec 22, 2026: the text read from every file (rawText) is still byte-identical; the skills and experience sections now come from the canonical text (new step EXT-08, flagged: the owner approved the before / after score table) and the work history from EXT-07's rewrite; status: built, applied, waiting for the team's live test, not committed yet (committed `0ac4f14`, docs `e271b02`); see row 90.)*
  - Tesseract missing → a clear 400. `TESSERACT_CMD` is optional; there is a default Windows path.
- **Dependencies:**
  - `pytesseract` 0.3.13 and `Pillow` 13.0.0 (`packaging` was already installed).
  - New `apps/svc/requirements.lock.txt` (pip freeze; supersedes `private-notes/svc-v1-freeze.txt` for rebuilds).
  - A freeze diff before and after showed no other change.
- **API:**
  - `uploadResume` checks the 4 types by magic bytes; supporting documents stay `uploadPdf`.
  - The draft and the stored file keep the real extension and content type.
  - The parse response adds `capture`. `mime_type`, `extraction_source` and `ocr_confidence` are stored.
  - **Packet:** a JPG / PNG resume becomes an image page with "Original resume: {file}"; a DOCX becomes a note page (A19).
- **Web:**
  - The resume dropzones (Setup, Replace resume) take the 4 types.
  - **Capture check** (p2):
    - the file card;
    - "What we read" with low-confidence words highlighted;
    - a checklist (personal information, education, work experience, skills, plus the low-confidence item for OCR) with Completeness % (equal weight, A21);
    - scan tips for OCR;
    - Replace file.
  - Setup has 3 steps: Upload → Check your file → Review. "Reason for leaving" joins the checklist with decision 45.

**Current state (before 43)**
**Current state**
- PDF only end to end: web `components/shared/FileDropzone.jsx:70` (`accept="application/pdf,.pdf"`), `lib/files.js:1-7`; API `apps/api/src/middleware/upload.js:5,13-25` (mimetype + `%PDF` magic bytes, 10 MB); svc `apps/svc/app/validators/file_validator.py`, `validators/pdf.py`; text via `extractors/pdf_text.py:78-82` (`extract_page_text`, column-aware). No text → 400 "no selectable text" (`apps/svc/app/api/extract.py:35-39`). Buckets `resumes` / `documents` are 10 MB PDF-only (`initial_schema.sql:696-700`). `resume.mime_type` defaults to `application/pdf`. Packet merges the PDF resume pages (`apps/api/src/modules/endorsements/packet.js:112`).
- svc `requirements.txt` has no DOCX/OCR library; Pillow is not installed; no Tesseract binary on PATH.

**Changes**
- svc:
  - `validators/file_validator.py`: allow `.pdf .docx .jpg .jpeg .png` by magic bytes (`%PDF`, `PK\x03\x04` + `word/document.xml`, `FF D8 FF`, `89 50 4E 47`), 10 MB.
  - New `extractors/docx_text.py` (**EXT-06**): paragraphs + table cells in order via `python-docx`.
  - New `extractors/ocr.py` (**EXT-05**): image → Tesseract `image_to_data` (English, `--psm 3`) → words with confidence 0–100; scanned PDF = PDF pages with no text layer rendered at 300 dpi by PyMuPDF (`page.get_pixmap(dpi=300)`), then OCR. Low confidence = `conf < 60` (parameter `LOW_CONFIDENCE`, ALGORITHM §5).
  - `api/extract.py`: pick the extractor by type; response adds `source` (`pdf_text | docx | ocr`), `ocr: { meanConfidence, lowConfidenceWords: [{ text, confidence, page, line }] }`, `pageCount`. Same cleaning/sections pipeline after the text step. Non-English (English only, A29) or unreadable scans still 400 with a readable message.
- API: `middleware/upload.js` → `uploadResume` accepts the 4 types (magic bytes), keeps `uploadPdf` for supporting documents (decision 35 report: documents stay PDF); stores the real extension and `mime_type`. `resumes.service.parse` passes the file as is. **Packet**: a non-PDF resume is converted for the merge — DOCX/JPG/PNG resumes get a cover note "Original resume: {file}" and (JPG/PNG) the image embedded on one page with `pdf-lib`; DOCX is not rendered: HR downloads the original (A19).
- Web: `FileDropzone` `accept` per use (resume = 4 types); new **Capture check** screen (p2) in Setup and Replace resume: file card ("scanned PDF · 2 pages · uploaded …"), "What we read" text with low-confidence words highlighted (yellow), checklist (Personal information, Education, Work experience, Skills, Reason for leaving, N low-confidence words), Completeness % (equal weight per checklist item shown, A21), tips "For a cleaner scan", **Re-scan with higher quality** (= Replace file), **Review extracted details** → decision 44.
- Storage: `resumes` bucket `allowed_mime_types` adds `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `image/jpeg`, `image/png`.

**DB (proposed, #19d)**: `storage.buckets` row `resumes`: `allowed_mime_types` = the 4 types. `resume_extraction.extraction_source text not null default 'pdf_text' check (extraction_source in ('pdf_text','docx','ocr'))`, `resume_extraction.ocr_confidence jsonb null` (`{ mean, low: [...] }`).
**ERD**: 2 attributes on `resume_extraction`. **DFD**: Figure 13 5.0 Extract Resume Information: input "Resume File (PDF, DOCX, image)", output "Capture Check" to Applicant. **Algorithm**: new registry rows **EXT-05** (OCR + per-word confidence), **EXT-06** (DOCX text); EXT-01 renamed "File validation and PDF text extraction". Text PDFs give the **same text and the same scores** as today; scans (refused today) now get a score whose quality depends on OCR.
**External setup** *(as built: python-docx was dropped for the standard library, see the Status above; this line keeps the original proposal)*: install **Tesseract 5** (Windows: UB Mannheim installer) on every machine that runs the svc; env `TESSERACT_CMD` (path to `tesseract.exe`) in `apps/svc/.env`; pip `pytesseract`, `Pillow`, `python-docx` (new, flagged in §3).
**Tests**: svc `test_file_validator.py` (each type, fake extension refused), `test_docx_text.py` (fixture DOCX built in the test with python-docx), `test_ocr.py` (rendered PNG of known words → words + confidences; skipped with a clear reason when Tesseract is missing, plus a pure unit test of the confidence filter), `test_extract_endpoint.py` (+ docx, png, scanned pdf); api `upload.test.js` (magic bytes per type), `resumes.test.js` (mime stored); web `CaptureCheck.test.jsx`.
**Size** L · **Depends on** none (svc) → 44. **Answers**: A19 (Q15), A21 (Q17), A29 (Q25); OCR moves to Day 9 morning if the Tesseract setup slips (A24).

---

### 44 — Review and correct extracted data; every upload or edit = a version; HR history, diff, flag; matching recomputed (A1)

**Status: built (Dec 3, 2026).**
*(Decision 66, Dec 12, 2026, post-team-test revisions: skills and job content change **only in the review step right after an upload**. **Review extracted details** (`/applicant/review`, redirect to `/applicant`; My Profile → Edit extracted data) and `PUT /api/applicant/extracted` (404) are removed; My Profile shows the skills as read-only chips (`GET /extracted` kept). Saves that add a version are now confirm, resume replace, profile edit and employment save (reasons / gap notes only). Confirm and replace take the reviewed `skills` / `jobs`; `workHistoryEdited` = the reviewed job content differs from the file's jobs (`jobContentChanged`), so a review left as read keeps the stored text byte for byte. Replace now has its own review step and writes the reviewed jobs to `employment_history` (option A: the new file's jobs, reasons carried over by title + employer + start month, gap notes kept while their gap remains; a warning when the new list has fewer jobs). The M2(a) guard is the replace's own 409. No migration, no VERA-ALGO / status-machine / lock change; CLAUDE.md rule 5 amended.)*
- **Migration** `20261206011000_v2_applicant_data_versions.sql` (the rest of #19d; owner yes):
  - the enum, `applicant_data_version`, `applicant.current_data_version_id`, `application.data_version_id`;
  - **NO ACTION instead of RESTRICT** (owner): checked at statement end, so a cascading delete still works;
  - the v1 backfill with the `set_updated_at` trigger off (`initial_schema.sql:654`).
- **Owner answers (Dec 3, 2026):**
  - a locked slot below the threshold after a recompute **keeps its place** with the new score;
  - a new file that recomputes **becomes the application's resume** (unverified), shown to HR as **"New resume, needs verification"** on the screening row and the review sheet (computed: the application's resume was uploaded after it applied and is still pending).
- **Matching input:**
  - `match_sections` = the resume's stored sections **verbatim** for unedited data. This is proven byte for byte on the svc golden snapshot.
  - Changed chips → `skills` = the chips joined by ", ". The JS split equals svc `_lines`; one shared fixture passes both.
  - Edited job content (decision 45) → `experience` = one line per job.
  - Recompute when the input differs; svc is called before the transaction.
- **Saves that add a version:**
  - confirm (v1, upload, with the Setup chips);
  - profile edit (edit, never recomputes);
  - employment history save (edit);
  - Review extracted details save (edit);
  - resume replace (upload).
- **Applicant:**
  - Setup's review step has the **Skills** chips;
  - My Profile → **Edit extracted data** → `/applicant/review` (chips, education, contact, OCR words marked; declaration).
- **HR:**
  - **Resume history** page (tiles, flags, timeline, What changed, Download v1 / latest, Open latest resume);
  - screening rows: **Resume uploaded**, **Last changed**, and the badges **Changed after interview scheduled** / **New resume, needs verification**.
- **Status machine:** `waiting_pool → below_threshold`, `shortlisted → below_threshold` (recompute; unlocked only).
- **Not done:** bank mapping of the chips comes with 50 Part B. *(Done Dec 3, 2026: 50 Part B.)*
- **Audit follow-up (owner, Dec 5, 2026; commit `1d61cd8`):** M2(a) a save that would change the matching input (skills, work-history job content) is refused with 409 while a job offer or invitation is pending ("You have a pending job offer or invitation. Answer it first, then update your skills or work history."); M1 an accepted job invitation stores the applicant's current `data_version_id` (= the version it was matched on, because of M2(a)).

**Current state**
- First upload: Setup step 2 shows `ProfileForm` pre-filled from `extract.profile` and confirms (`apps/api/src/modules/applicant-profile/applicant-profile.service.js:26-54` inserts applicant + resume + `resume_extraction`, deletes `resume_draft`). Skills and experience are **not reviewable**; they stay as extracted text in `resume_extraction.sections`.
- Replacement: `resumes.service.js:72-102` (blocked while a pool invitation is pending; old resume archived; new resume starts `pending`). Ongoing applications keep `application.resume_id` (`initial_schema.sql:368`) and their matching (CLAUDE.md rule 5). Matching always reads stored sections (`applications.repository.js:8-18`).
- No version numbers, no diff, no change flag; screening list shows no upload/change dates.

**Changes**
- Data model: an **applicant data version** = a snapshot of everything the applicant confirmed: contact, address, education, skills (list, mapped to the bank, decision 50), employment history (decision 45), plus the resume file it came from. v1 = first confirm; each new file (**upload**) or each saved correction (**edit**) adds vN+1. Every confirmed-data save is a version, address and mobile included (A26).
- Applicant: **Review extracted details** page (after the capture check, and later from My Profile / My Documents → "Edit extracted data"): skills as chips (mapped / unmapped, add/remove), work history (decision 45 cards), education, contact; low-confidence words marked. Save = declaration dialog (49) → new version.
- Matching input: MAT-01 reads the **confirmed** sections: `skills` = confirmed skill phrases joined by ", "; `experience` = the original experience section text, or, when the applicant edited work history, one line per job "Title, Employer: duties". An unchanged upload gives **the same input as today** (the confirmed list is the MAT-01 split of the Skills section). Stored as `applicant_data_version.match_sections` (jsonb), so matching never re-reads the file.
- Recompute (A1): on a new version **whose skills or work history changed** (A26; an address or mobile edit recomputes nothing), under the vacancy lock, for the applicant's ongoing application in `waiting_pool` or `shortlisted` (not yet interviewed): call svc `/match` **before** the transaction, then update `matching_result`, `application.data_version_id`, re-check the threshold (below → `below_threshold` + pool, existing rules) and `refreshShortlist` (locked slots stay). From `interview_confirmed` on: no recompute; the application is flagged. The applicant is not told when a recompute changes the score (A27).
- HR: **Resume history** page `/admin/screening/:vacancyId/:applicationId/history` (p6): tiles First uploaded · Latest version · Changes since first upload (N across M edits) · Matching score ("Recomputed after vN" / "Frozen since interview"); timeline of versions; **What changed** table (field, before v1, now vN; strike-through / green); warning line; **Download v1**, **Download latest**, **Open latest resume** (short signed URLs). Screening list rows add **Resume uploaded** and **Last changed** ("Dec 1, 2026 · edited" / "· new file" / "No changes") and the flag badge "Changed after interview scheduled".
- Rule changes written into CLAUDE.md rule 5, PRD FR-PROF / BR, APP_FLOW when built.

**DB (proposed, #19d)**
- New enum `data_version_kind` = `upload | edit`.
- New table `applicant_data_version`: `data_version_id uuid pk`, `applicant_id uuid not null references applicant on delete cascade`, `version_number integer not null check (version_number > 0)`, `kind data_version_kind not null`, `resume_id uuid not null references resume on delete restrict`, `snapshot jsonb not null` (confirmed data), `match_sections jsonb not null` (`{ skills, experience, … }` for /match), `changed_fields jsonb not null default '[]'` (diff vs the previous version, computed by the API), `created_by uuid references user_account on delete set null`, `created_at timestamptz not null default now()`, `unique (applicant_id, version_number)`. Index `(applicant_id, created_at desc)`.
- `applicant.current_data_version_id uuid null references applicant_data_version on delete set null`.
- `application.data_version_id uuid null references applicant_data_version on delete restrict` (the version its matching used; null = v1-era rows, which keep `resume_id` + `resume_extraction`).
- Backfill: one v1 `upload` row per existing applicant from the current resume's extraction (`match_sections` = `resume_extraction.sections`), `applicant.current_data_version_id` set; `application.data_version_id` stays null for existing applications.
- "Changed after interview scheduled" is **computed** (a version newer than the application's first `interview_schedule.created_at`), not stored.

**ERD**: new entity `applicant_data_version` (applicant 1–N, resume 1–N, application N–1). **DFD**: Fig. 13 5.0 writes D5 "Data Version"; 6.0 (Fig. 17 6.2) re-reads D5 on a new version and rewrites D8 + D6 (shortlist refresh); HR reads "Resume History" from D5/D7. **Algorithm**: MAT-01 text changes (input = confirmed sections; same numbers for unedited uploads); RANK-02 runs after a recompute; ALGORITHM §4 MAT-01 + §8 Q&A "Can the applicant change the resume after applying?".
**External setup**: none. **Tests**: api `dataVersions.test.js` (v1 on confirm, v+1 on edit/upload, diff fields, recompute only in waiting_pool/shortlisted, frozen after interview, locked slot kept, below-threshold path, svc called before the transaction, flag), `resumes.test.js` updates; svc none (input format unchanged); web `ReviewExtracted.test.jsx`, `ResumeHistory.test.jsx`, screening list columns.
**Size** L · **Depends on** 43, 45, 50 (skill mapping), 49. **Answers**: A21 (Q17), A26 (Q22), A27 (Q23).

---

### 45 — Employment history with reason for leaving, gap note, total experience (p4)

**Status: built (Dec 3, 2026).**
*(Decision 66, Dec 12, 2026: the jobs are reviewed only right after an upload: Setup step 3's jobs editor (confirm inserts the reviewed list instead of the raw `workHistory`) and the Replace resume review (the reviewed list replaces the history). My Profile's card shows the jobs read-only (no Add a job / Remove, no job fields); **Edit** opens only Reason for leaving + Tell us more. `PUT /api/applicant/employment` writes only the reasons, the detail and the gap notes; a job added, removed or changed → 409 "Upload a new resume to change your work history."; title and employer may be empty there (an older row; owner D2(a)).)*
- **Migration** `20261206010000_v2_employment_history.sql` (#19d, 45's part; owner yes):
  - the two tables below, as proposed;
  - plus 3 integrity checks (owner yes): months on the 1st; `still_employed` only with no end month; a gap ends on or after its start.
- **Owner answers (Dec 3, 2026):**
  - **A reason is required for a previous job.** A current job (no end month) is always "Still employed here", and only a current job may have that reason.
  - **One Save for the whole list:** declaration (49), then one `PUT /api/applicant/employment` (kept rows updated with their `source`, removed rows deleted, new rows `applicant`; gap notes replaced; the declaration row in the same transaction).
  - The "Why we ask" note uses the p4 wording.
- **svc EXT-07:** `extractors/work_history.py`, `/extract` `workHistory`, never scored. The text-PDF identity snapshot gained only `workHistory`; `extractorVersion` is 1.2.0.
  - *(Item 90, Dec 22, 2026, owner decision (item 83 Part C, Phase 2). Status: built, applied, waiting for the team's live test, not committed yet (committed `0ac4f14`, docs `e271b02`). EXT-07 is rewritten and reads the canonical experience section (EXT-08): a title or employer only from evidence, blanks never guessed (a missing end is never "Present"), duties never a title or employer, internship / OJT entries are jobs (work immersion is not; owner words in `apps/svc/app/extractors/work_words.py`), more date forms (`rules.py`). The API keeps a 1.6.0 file's blank and future months, so Setup and Replace resume list them; filling only blanks is not an edit (`@vera/shared` `jobsChangedFromFile`); My Profile stays strict. `extractorVersion` 1.6.0; no migration. Details: FINAL_DESIGN_DECISIONS row 90, HANDOFF entry 90.)*
- **Setup:**
  - Confirm pre-fills the rows from `workHistory` (`source resume`; a current job is "Still employed here", a previous job has no reason yet).
  - The review step says how many jobs were found.
  - The Capture check adds **Reason for leaving** (shown when there are jobs; missing until the applicant fills it).
- **My Profile:** the **Employment history** card, under the Profile card.
- **Total experience and gaps:** total = merged months (inclusive, overlaps once, a current job runs to this month, Manila); gap = ≥ 2 months between merged jobs (not after the last job). Computed by `@vera/shared` `employmentSummary`, used by both the API and the web.
- **HR:** the review sheet's **Employment history** section (jobs, reasons, total, gaps with notes). Never in the client packet (56 decides the score sheet).
- **Not done:**
  - Existing (pre-45) applicants have no rows, so their card starts empty with Add a job.
  - Versions / recompute stay with 44.

**Current state**
- No structured work history anywhere: experience is the free text `resume_extraction.sections.experience` / `experience_text`. Total years: svc `apps/svc/app/matchers/rules.py:20-67` (`total_years`, merged date ranges) only when an experience section is detected (`algorithm.py:136`), stored in `resume_extraction.years_experience` and `matching_result.years_experience`, shown in screening, never scored (decision 11).

**Changes**
- svc (**EXT-07**, new `extractors/work_history.py`): from the experience section, entries `{ title, employer, start (YYYY-MM), end (YYYY-MM | null = present), duties }` using the existing `DATE_RANGE_RE`; returned in `/extract` as `workHistory`. Informational, never scored.
- Applicant page **Employment history** (p4, under My Profile): one card per job (Current job / Previous job *(item 88, Dec 22, 2026: no longer shown; a current job reads "Present", a job without a name is "Work history N"; Reason for leaving shows "(Required)")*, "From your resume" badge, Edit), **Reason for leaving** select (A11 list) + "Tell us more" (optional), **Add a job**, Summary (Total experience "6 yrs 9 mos", Jobs listed), **Gap in your history** card when a gap ≥ 2 months between jobs ("Needs a note", note optional), "Why we ask" note. Save = confirm + declaration (49) → new data version (44).
- Total experience = merged months of the entries (overlaps once), shown to HR on the review sheet and score sheet (56); `years_experience` stays the svc value for old rows.

**DB (proposed, #19d)**
- New table `employment_history`: `employment_id uuid pk`, `applicant_id uuid not null references applicant on delete cascade`, `job_title text not null`, `employer text not null`, `start_month date not null` (first of month), `end_month date null` (null = current), `reason_for_leaving text null check (reason_for_leaving in ('still_employed','end_of_contract','better_opportunity','resigned_personal','relocation','health','company_closed','other'))` (the A11 list in that order), `reason_detail text null check (char_length(reason_detail) <= 500)`, `duties text null`, `source text not null default 'resume' check (source in ('resume','applicant'))`, `sort_order smallint not null default 0`, `created_at`, `updated_at` (trigger `set_updated_at`), `check (end_month is null or end_month >= start_month)`.
- New table `employment_gap_note`: `gap_note_id uuid pk`, `applicant_id uuid not null references applicant on delete cascade`, `gap_start date not null`, `gap_end date not null`, `note text not null check (char_length(note) between 1 and 500)`, `created_at`, `unique (applicant_id, gap_start, gap_end)`.
- The current rows are the live data; each save also writes the snapshot into `applicant_data_version` (44).

**ERD**: 2 new entities (applicant 1–N). **DFD**: Fig. 13 5.0 / new flow Applicant → 5.0 "Employment History" → D5; HR reads it (6.0, 10.0). **Algorithm**: EXT-07 registered (informational; MAT-03 unchanged, still `S_exp = R`); if the applicant edits work history, MAT-01's experience input changes (44).
**External setup**: none. **Tests**: svc `test_work_history.py` (date formats, "Present", overlaps, no section → []); api `employment.test.js` (CRUD, zod, gap detection, total months, role checks); web `EmploymentHistory.test.jsx`.
**Size** M · **Depends on** 43 (extraction), 44 (versions), 49. **Answers**: A11 (Q7).

---

### 46 — Address: house no./street text; Province, City/Municipality, Barangay, ZIP dropdowns (PSGC)

**Status: Built (Dec 2, 2026).**
- **Migration:** `20261205006000_v2_applicant_address.sql` (#19c, owner yes): `applicant.province_code`, `city_code`, `barangay_code`, `barangay`, `zip_code` (check `^[0-9]{4}$`), index on `city_code`. No backfill; `v_applicant_profile` unchanged (readers join `applicant`).
- **Data (owner choices):** PSA **PSGC 3Q 2026** (published 30 Sep 2026; sheet "PSGC" saved as CSV UTF-8 into `scripts/psgc-source/`, git-ignored) → `scripts/build-psgc.mjs` → `apps/api/data/psgc/` (committed): 84 provinces (82 + **Metro Manila** `1300000000`, A10 + **Special Geographic Area (BARMM)**), 1,642 cities / municipalities, 42,010 barangays (~1.3 MB in all).
  - The 18 cities PSGC places outside any province (17 HUCs incl. Lucena, plus Isabela City) sit under their **geographic** province from `scripts/psgc-independent-cities.json` (VERA's mapping, owner-approved; City of Cotabato stays under its PSGC parent).
  - Manila's barangays are under the City of Manila, labelled with the district; the PSA footnote marker in "City of Lucenaa/" is removed (the build fails if that rule changes any other name).
- **ZIP:** a required 4-digit text box (owner): PHLPost has no reliable downloadable list, so there is no ZIP list or `/zips` endpoint.
- **API:**
  - `GET /api/geo/provinces`, `/provinces/:code/cities`, `/cities/:code/barangays` (any signed-in role; in memory; `Cache-Control` 1 day; malformed code 400, unknown 404).
  - Profile zod: the codes exist and nest; the names (province, city, barangay) are written from the codes; ZIP 4 digits.
  - Resume parse: the extracted province / city names pre-select the codes (name match; never scored). *(Item 83, Dec 16, 2026, adviser revision, item 9 of 9. Status: built, awaiting the owner's commit (Dec 16, 2026: code of Parts A + B committed as `9353775`; docs in the next commit); no migration: the svc also returns `barangay` and `zipCode`; `geo.data.js` `matchBarangay` pre-selects the barangay inside the matched city (`barangayCode`); the ZIP pre-fills as read; the address line no longer carries the barangay. The same item improves every personal field of the reader and DOCX text boxes (decision 43, EXT-06, flagged). Details: FINAL_DESIGN_DECISIONS row 83.)*
  - Apply: **400 `ADDRESS_INCOMPLETE`** until province, city, barangay and ZIP are set (A9), before matching.
  - HR review sheet and printable endorsement show "street, barangay, city, province ZIP".
- **Web:** House number / street, then Province → City / municipality → Barangay (children reset when a parent changes) and the ZIP code, on Setup and My Profile; My Profile banner **"Complete your address"** for older profiles; Apply shows the message and closes.
- **Open (Day 9):** `scripts/check-*.ps1` still send `city` / `province` text in profile bodies; they need the codes when the check scripts are edited.

**Current state**: `applicant.address_line text not null` ("house no. / street"), `city text not null`, `province text not null` (`initial_schema.sql:168-186`); zod `applicant-profile.schemas.js:15-36` (`addressLine` max 200); web `features/profile/ProfileForm.jsx:83-132` (free text). svc EXT-04 extracts `addressLine`, `city`, `province` (`extractors/profile.py:126-144`, province list `regex.py:368-392`).

**Changes**
- Data: PSGC (PSA) provinces, cities/municipalities, barangays as static JSON in `apps/api/data/psgc/` (codes + names for the **whole Philippines**; NCR = one province-level choice "Metro Manila", A10) and a ZIP list per city/municipality (PHLPost) in `apps/api/data/zip.json`. Not in the DB (read-only reference data, ~4 MB; loaded once by the API).
- API: `GET /api/geo/provinces`, `GET /api/geo/provinces/:code/cities`, `GET /api/geo/cities/:code/barangays`, `GET /api/geo/cities/:code/zips` (any signed-in role; cached). Profile zod: `provinceCode`, `cityCode`, `barangayCode` must exist and nest; names are written from the codes (never trusted from the client); `zipCode` must be in the city's list; `houseStreet` 1–200.
- Web: `ProfileForm` — House no./Street (text), then 4 dependent native selects (`SELECT_CLASS`); the extracted city/province pre-select by name match.
- Existing profiles: codes null → "Complete your address" banner; required before the next apply (A9).

**DB (#19c `20261205006000_v2_applicant_address.sql`, written and approved Dec 2, 2026; as proposed)**: `applicant.province_code text null`, `applicant.city_code text null`, `applicant.barangay_code text null`, `applicant.barangay text null`, `applicant.zip_code text null check (zip_code ~ '^[0-9]{4}$')`. Index `applicant(city_code)`. `address_line` keeps meaning house no./street; `city` / `province` keep the names. No row changes.
**ERD**: 5 attributes on `applicant`. **DFD**: none (same Profile flow; PSGC is reference data inside 5.0/4.0). **Algorithm**: none (EXT-04 name match only pre-fills; never scored).
**External setup**: download the PSGC publication (PSA) and a PHLPost ZIP list once; a script `scripts/build-psgc.mjs` converts them to JSON (committed). **Tests**: api `geo.test.js` (nesting, unknown code 400, names from codes), profile schema tests; web dependent selects test.
**Size** M · **Depends on** none → 47. **Answers**: A9 (Q5), A10 (Q6).

---

### 47 — Vacancy allowed cities; applicants outside are not shortlisted (reason shown); job list filters by city (p5)

**Status: built (Dec 2, 2026).**
- **Migration:** `20261206007000_v2_vacancy_cities.sql` (#20c, owner yes):
  - `job_vacancy_city`: `job_vacancy_id` cascade; `city_code` / `province_code` are 10-digit PSGC codes; `city_name` and `province_name` are written by the API from the PSGC data.
  - Primary key `(job_vacancy_id, city_code)`, index `job_vacancy_city_city_code_idx`, RLS on.
  - No backfill: older vacancies have no rows, which means **any location**.
- **Vacancy form:** **Deployment cities (optional)** in Qualifications (prescreen).
  - Choose a province, then tick cities / municipalities (with search). They show as chips "City of Baliwag, Bulacan", from any number of provinces. None means "Any location".
  - **Deployment location** follows the chosen cities ("Baliuag, Bulacan"; "A, B, Bulacan"; "A, Bulacan and N more") until HR types their own line. *(Decision 67, Dec 12, 2026: no input any more. The API writes the line from the cities with `@vera/shared` `deploymentLocationLine` on create and every draft save (the form previews it under the chips); no cities = empty (null; the applicant card shows "Any location"); a published vacancy keeps its line, since its cities are locked. Diff `private-notes/67.diff`.)*
  - Locked after publishing like every requirement. Vacancy detail shows the cities, or "Any location".
  - **Past postings carry their cities. Templates do not** (a template is per job role; cities depend on the client).
- **RANK-01 location condition:**
  - The applicant's `city_code` must be in the list. An empty list passes.
  - A profile without a city code fails a set list, with "Complete your address (city or municipality) in My Profile."
  - **"Your city or municipality is outside this job's area."** → `prescreen_failed` (applicant pool), named in the notice.
  - Pool matching (RANK-05), the rematch scan (RANK-04) and both offer accepts use the same RANK-01.
  - Algorithm docs and regenerated index / snippets updated.
- **Applicant Job Vacancies (p5):**
  - A **Filters** card: Province (with counts), City / Municipality (search + checkboxes with counts, "+ N open to any location"), Job role (51), Employment type. *(Decision 63, Dec 11, 2026: the counts are faceted (each applies every other active filter, incl. the title search, and leaves its own out; Province leaves out the cities too), so a count = the list total after that choice; place counts include the any-location jobs, and "+ N" became the note "Includes N open to any location" under Province; employment type = the fixed `EMPLOYMENT_TYPES`, exact. Diff `private-notes/63.diff`.)*
  - Active-filter chips with ×, **Clear all**, Sort (**Newest first** / Job title A–Z), "N vacancies". Filters live in the URL.
  - **Default = the applicant's province** (`province=any` = all provinces). Any-location jobs match every location filter (owner) and carry an "Any location" tag.
  - Owner addition: when the default province has no vacancies, the page says "No open vacancies in {province} right now." It shows "N vacancies in other provinces" when there are any, and a **Show all provinces** button.
  - Cards show location, employment type, slots and the posted date, never the company.
  - Job detail warns **"This job is outside your city"**; Apply stays available and the prescreen decides.
- **API:**
  - The vacancy body gains `cityCodes` (≤ 50, unique, known PSGC codes, else 400); the city rows are written in the vacancy's transaction. GET and `/:id/copy` return `cities`.
  - `GET /api/applicant/vacancies` gains `provinceCode`, `cityCodes`, `jobRoleId`, `employmentType` and `sort`; rows add `slotsNeeded` and `anyLocation`; `meta.facets` holds the counts. The detail adds `anyLocation` and `outsideYourCity`.
- **Phone filter sheet: built (61, Stage B, Dec 8, 2026; "Show N vacancies"). The "Want jobs closer to home?" tile: not built (cosmetic).**

**Current state (before 47)**: `job_vacancy.deployment_location text` free text (`initial_schema.sql:299`), form field `VacancyForm.jsx:129`; prescreen `apps/api/src/domain/prescreen.js:14-39` (age, gender, education, height; RANK-01); applicant list API `public-vacancies.repository.js:20-23` (search on title only, `features/jobs/api.js:9`, `pages/applicant/Jobs.jsx`).

**Changes**
- Vacancy form: **Deployment cities** multi-select (province → cities; empty = anywhere); `deployment_location` stays as the display line (auto-filled "Baliuag, Bulacan", editable).
- RANK-01 gains a 5th condition **location**: the applicant's `city_code` must be in the vacancy's list (unset list = passes). Fails → `prescreen_failed` like the others (→ applicant pool), notice names it "Your city or municipality is outside this job's area". Pool matching (RANK-05) and rematch (RANK-04) use the same RANK-01 → outside applicants are not invited/offered.
- Applicant job list (p5): left **Filters** card — Province, City/Municipality (search + checkboxes with counts), Job role (51), Employment type, chips, **Show N vacancies**, Clear all; Sort by (Newest first); "Want jobs closer to home?" tile. API `GET /api/applicant/vacancies?provinceCode=&cityCodes=&jobRoleId=&employmentType=&sort=`. Default filter = the applicant's province. Card shows "📍 Baliuag, Bulacan", slots, posted; **no company** (A2).
- Before applying, the job detail warns "This job is outside your city" (Apply still allowed, the prescreen decides) (A9).

**DB (proposed, #20 `v2_vacancy_catalog`; as built: #20c `20261206007000_v2_vacancy_cities.sql`)**: new table `job_vacancy_city`: `job_vacancy_id uuid not null references job_vacancy on delete cascade`, `city_code text not null`, `city_name text not null`, `province_code text not null`, `province_name text not null`, `primary key (job_vacancy_id, city_code)`; index `(city_code)`.
**ERD**: new entity `job_vacancy_city` (job_vacancy 1–N). **DFD**: Fig. 13 2.0 writes D3 "Deployment Cities"; Fig. 17 6.1 Check Prescreen reads D3 cities + D5 address; applicant job search reads D3 with filters. **Algorithm**: RANK-01 adds the location condition (registry row + §4 text + test); more applicants can be prescreened out; no score changes.
**External setup**: none. **Tests**: api `prescreen.test.js` (+ location pass/fail/unset list/old profile without code), `publicVacancies.test.js` (filters, counts, no company fields), `vacancies.test.js` (cities saved, codes validated); web `Jobs.test.jsx` filters, `VacancyForm` cities.
**Size** M · **Depends on** 46; 51 (job role filter). **Answers**: A9 (Q5).

---

### 48 — Profile photo upload (p3), shown on the endorsement form and the score sheet

**Status: Built (Dec 2, 2026).**
- **Migration:** `20261205005000_v2_applicant_photo.sql` (#19b, owner yes): `applicant.photo_path`, `applicant.photo_updated_at` (set and cleared together; path format `<applicant_id>/<uuid>.jpg|png`), private bucket `photos` (2 MB, JPEG / PNG). No backfill.
- **Applicant:**
  - My Profile **Profile photo** card (p3 text, drop zone "JPG or PNG · up to 2 MB · at least 400 × 400 px", **Upload photo** and **Remove**, each with a confirm).
  - The browser prepares the photo before upload (owner): drawn upright, EXIF/GPS removed, short side ≤ 1024 px, always saved as JPG.
  - Setup's photo is previewed locally and uploaded right after **Confirm profile**. If that upload fails, the profile stays saved and a warning says to add the photo on My Profile.
  - The My Profile header avatar shows the photo. *(Item 75, Dec 15, 2026, adviser revision: built only on the My Profile card until then; the top-bar avatar now shows it too and changes at once on upload, change or remove, with no reload. Web only.)*
- **API:**
  - `PUT` / `DELETE /api/applicant/profile/photo` and `GET /api/applicant/profile/photo/url` (own photo only).
  - `GET /api/admin/applicants/:applicantId/photo/url` (HR and admin).
  - Checks: multer 2 MB, magic bytes, ≥ 400 × 400 px from the header.
  - The old file is removed only after COMMIT; if the transaction fails, the new file is removed.
- **HR:** the photo is in the avatar disc on Applicant Management, Applicant Pool, Interview Assessment, Ranking, the shortlist rows and Outcomes (`photoUrl` signed in one storage call per list). The review sheet and the evaluation page load it through the staff route.
- **Client (A16):** the photo is top-right on the endorsement packet cover (pdf-lib; a missing or unreadable photo never blocks the packet) and in each candidate profile on the printable endorsement.
- **Score sheet (56):** will reuse the staff route.
- **Open item (owner):** the manual erase procedure (`private-notes/ERASE_USER_PROCEDURE.sql` and `ERASE_RUNBOOK.md`, owner-maintained) must also delete `photos/<applicant_id>/` from Storage. Deleting the account rows does not remove the files.


**Current state**: `ProfilePhotoPicker.jsx:8-12` (decision 35) previews only (object URL, never uploaded); `ProfileCard.jsx` shows initials (decision 31/35). No photo column; no bucket. Packet cover `packet.js:60` (`coverLines`) has no photo; printable endorsement page `pages/admin/EndorsementPrint.jsx`.

**Changes**
- Applicant: My Profile photo card (p3): avatar, "A clear, front-facing photo… It appears on your endorsement form", drop zone **JPG or PNG · up to 2 MB**, **Upload photo**, **Remove** (confirm). Setup's local preview becomes a real upload after the profile exists.
- API: `PUT /api/applicant/profile/photo` (multer 2 MB, magic bytes JPEG/PNG, stored `photos/<applicantId>/<uuid>.<ext>`, old file deleted after commit), `DELETE …/photo`, `GET …/photo/url` (short signed URL; staff route `GET /api/admin/applicants/:id/photo/url`).
- Packet cover (`packet.js`): photo top-right (pdf-lib `embedJpg/embedPng`), still no scores beyond decision 25; printable endorsement page and score sheet (56) show it; HR lists use it in the avatar disc.

**DB (#19b `20261205005000_v2_applicant_photo.sql`, written and approved Dec 2, 2026; adds two checks: the path format and both columns set together)**: `applicant.photo_path text null`, `applicant.photo_updated_at timestamptz null`. Storage bucket **`photos`**: private, `file_size_limit` 2 MB, `allowed_mime_types` `image/jpeg, image/png`.
**ERD**: 2 attributes on `applicant`. **DFD**: Fig. 13 5.0 / D7 Applicant Documents gets "Profile Photo"; Fig. 20 11.3 reads the photo for the Endorsement Packet. **Algorithm**: none.
**External setup**: none. **Tests**: api `profilePhoto.test.js` (types, 2 MB, magic bytes, role, replace deletes old), `packet.test.js` (photo embedded when present, absent otherwise); web upload/remove.
**Size** S · **Depends on** 49. **Answers**: A16 (Q12): the packet (client) shows the photo.

---

### 49 — Confirmation dialog on every submission; declaration on profile save (p3, p5)

**Status: Part A built (Dec 2, 2026); Part B built (Dec 2, 2026).**
- *(Item 72, Dec 12, 2026, post-team-test revisions; web only, no API change: the vacancy form (new + draft), the company form, the email template editor, the footer dialog and applicant Setup keep an unsaved draft in sessionStorage per user and record and offer it with **Restore draft?** (Restore / Discard). Restore only fills the fields: every confirm and the declaration above still ask before anything is saved, and the server checks the save as before. Cleared on a successful save, on Discard and on every sign-out path. FINAL_DESIGN_DECISIONS row 72.)*
- **Part B:**
  - Profile confirm, profile save and apply send `declarationAccepted: true`.
  - Without it the API answers **400** ("Confirm the declaration first."), nothing written.
  - With it, a `consent_record` (`profile_declaration`, `DECLARATION` v1.0 + hash, source `profile` / `apply`, user agent, IP) is written in the **same transaction**. Profile edit now runs in a transaction.
- The Part A / Part B notes below are kept as the record.
- **Part A (UI only):**
  - Shared `components/shared/useConfirmedSubmit.js` and `DeclarationDialog.jsx` (p3 text; Confirm stays disabled until "I have read the declaration and I agree." is ticked).
  - `ConfirmDialog` gains `cancelLabel` and `confirmDisabled`, and stops submit propagation, so a confirm inside a form never re-submits it.
  - The declaration on Setup **Confirm profile**, My Profile **Save changes** and **Apply**. Apply's "Submit your application?" lists only what exists today: saved profile, current resume with its upload date, applicant type, attached documents, and "You will see HR's updates in VERA". The employment history (45), confirmed skills (44) and email line (55) are added by those decisions.
  - A confirm on every submit in the list below, plus **Edit interview time** and **Approve reschedule** (the same dialog as Schedule interview).
  - Nothing new is sent or stored.
- **Part B (with decision 42 / migration #19):** the API requires `declarationAccepted: true` on profile, apply and employment saves and writes a `consent_record` (`profile_declaration`).
- **Not confirmed:**
  - Save draft, Mark all read, filters and search (A30).
  - Job offer / invitation **Accept**: the pop-up is already the yes/no question, and Decline already asks again.
  - Sign up: 42 rebuilds it with its own confirm.
  - Log in.
  - The resume-reading steps (only a draft; the confirm comes at Confirm profile / Use this resume).
- **Board exception (A4, for 58):** simple drag moves use the delayed-commit Undo toast instead of a confirm; moves that need input open their existing dialog, where Cancel is the undo. *(Item 85, Dec 21, 2026: no exception any more: every board move is confirmed first, forward only; FINAL_DESIGN_DECISIONS row 85.)*

**Current state**: `components/shared/ConfirmDialog.jsx:12-23` (props `open, onOpenChange, title, description, confirmLabel, destructive, pending, error, onConfirm, children`). Used by evaluation save, Notify, vacancy status actions, Outcomes, screening reject/request/drop/compute, interviews decline/no-show, users, applicant account, job offer decline, logout. **No confirm today**: profile save (`ProfileCard.jsx:51`), Setup confirm (`Setup.jsx:55`), Apply (`ApplyDialog.jsx:133`), Replace resume (`ReplaceResumeDialog.jsx:24`), Upload document (`UploadDocumentDialog.jsx:39`), vacancy create/update (`VacancyEdit.jsx:68`), Schedule interview (`ScheduleInterviewDialog.jsx:128`), Request reschedule, Company create/edit (`CompanyFormDialog.jsx:93`), Create HR (`CreateHrDialog.jsx:42`), Edit staff, Verify document (`ReviewSheet.jsx:395`), Withdraw request (`ReviewSheet.jsx:587`), Run pool invitations (`PoolInvitationsTab.jsx:78`), Mark all read.

**Changes**
- New shared `components/shared/useConfirmedSubmit.js` (form `handleSubmit` → opens `ConfirmDialog` with a summary → submits) and `DeclarationDialog.jsx` (p3: "I hereby declare… authorize Confiable Manpower Solutions Inc. to verify…", checkbox "I have read the declaration and I agree.", **Go back** / **Confirm and save**; bottom sheet on phones, p15).
- Every submit listed above goes through a confirm, except **Save draft**, **Mark all read**, filters and search (A30: confirm only actions that send or change data for someone else or submit a form). Apply dialog (p5): "Submit your application?" with the checklist (profile and employment history · resume uploaded {date} · extracted skills you confirmed) and "After you submit, you cannot change your application. You will get an email when HR updates it." (no company, A2).
- Declaration: on Setup confirm, profile save, employment history save, review-extracted save, Apply. Each accepted declaration writes a `consent_record` (`kind = profile_declaration`, `source = 'profile' | 'apply'`, version `DECLARATION_VERSION`) through the API call that saves (one transaction).

**DB**: uses `consent_record` (#19, decision 42); no extra change. **ERD**: none beyond 42. **DFD** (drawn, A28): Fig. 13 5.0 / 4.0 "Declaration" flow Applicant → D1. **Algorithm**: none.
**Tests**: web — every listed form: submit opens the confirm, Cancel sends nothing, Confirm sends once (tests updated to click through; assertions kept); declaration checkbox required; api — profile/apply/employment endpoints require `declarationAccepted: true` (400 otherwise) and write the consent row.
**Size** M (many files, simple) · **Depends on** none (foundation, Day 1) · 42 for storage. **Answers**: A28 (Q24), A30 (Q26).

---

### 50 — Skills bank: categories, aliases, applicant counts, unmapped resume terms; vacancy skills chosen from the bank (p7, p14)

**Status: Part A built (Dec 2, 2026); Part B built (Dec 3, 2026).**
*(Decision 69, Dec 12, 2026: the UI label "Also read as" is now **"Other names on resumes"**, with helper text and an example; the API messages say "another name for" instead of "read as" / "alias"; the import CSV header stays `aliases`; no identifier, column, route or MAT-06 change.)*
- **Migration:** `20261206000000_v2_skills_bank.sql` (#20a, owner yes): `skill_category`, `skill`, `skill_alias`, `job_vacancy_skill` (unique names / wording ignoring case, a used skill cannot be deleted, named FK `job_vacancy_skill_skill_fk`, RLS). No seed rows. **No `audit_log`** (owner: stays planned for 54 / 55).
- **Skills Bank page** `/admin/skills` (nav item before Recruitment Reports, A13; HR and admin, A14):
  - tiles Skills in the bank · Categories · Vacancies using them · Vacancies not linked to the bank;
  - table Skill (+ "Also read as") · Category · **Used by vacancies** (until job roles exist, 51) · Status · Edit; search (name or wording), category and status filters, server paging;
  - side panel: name, category (or a new one), "Also read as" chips, the vacancies using it; Save asks first; **Delete only when unused, else Deactivate / Activate**;
  - **Import list** (CSV `skill, category, aliases`; wordings split by `;` or `|`): preview of every line (new skill, new wording, already in the bank, skipped with the reason), then import after a confirm; lines with a problem are skipped.
- **Rules (API, ignoring case, under one advisory lock):** skill names unique; wording unique across the bank; wording is never a skill name (its own included); a skill is never named like existing wording.
- **Vacancy form:** Required skills = **clickable chips from the bank** (owner): with an empty search every active skill shows grouped by category (click adds, click again removes); typing searches name or wording; chosen skills in order above; "+ Add a skill to the bank" opens the panel. The API writes `required_skills` from the names, one per line, so **the svc input and the scores are unchanged** (no algorithm change). Locked after publishing as before. A vacancy made before the bank shows **"Not linked to the bank"** with its typed text (a draft picks from the bank before saving).
- **`seed:demo`:** adds "Retail" + the 8 demo skills (insert-only) and links newly created demo vacancies (identical `required_skills` text).
- **Part B (built Dec 3, 2026, on decision 44's data versions):**
  - **Migration** `20261206012000_v2_applicant_skills.sql` (#20e, Part B's tables only; owner yes): `applicant_skill`, `unmapped_skill_term`; RLS on, no policies.
  - **MAT-06** (`packages/shared/src/skillMapping.js`; the EXT-02 map ported to `standardize.js` and cross-checked with svc by a shared fixture):
    - key = lowercase(trim(EXT-02(text)));
    - **only an ALIAS hit** replaces the chip with the skill's name in the matching input;
    - a **NAME hit** (case / spacing / EXT-02 spelling) keeps the chip's own text but is recorded and labelled mapped (owner);
    - active skills only; a name wins a key shared with an alias.
  - **When it maps:** only on saves that build the skill list (owner): confirm, resume replace, Review extracted details. Profile and employment saves keep the previous mapping (A26).
  - **Never retroactive:** the Review-terms decisions change the bank only.
  - **Identity:** with an empty bank, no hit, or name hits only, `match_sections` is byte-identical on both golden resumes and svc is not called. An alias hit changes that version only, and 44's recompute applies.
  - **Counts:** `applicant_skill` = the skills of the latest mapping version (Skills Bank **Applicants** / **Talent pool** columns, tile **Applicants with skills**). Unmapped terms: tile **Unmapped resume terms · Need review**; occurrences grow only when a term is new for the applicant.
  - **Skills Bank page:**
    - **Job role** filter (templates or vacancies of the role, 51);
    - panel **Applicants with this skill** (top 5, View all → Applicant Management `?skill=`) *(decision 74, Dec 12, 2026: Applicant Management is removed; **Show all (N)** expands the list in the panel, `limit` up to 200; the API's `skillId` filter stays)*;
    - **Review terms** sheet (Need review / Ignored / Mapped): Map to a skill (50A rules) / Add as new skill / Ignore, each asking first.
  - **Applicant chips:** labelled "Skills bank", "→ Cash handling" or "Not in the bank" (`POST /api/applicant/skills/lookup`). *(Item 88, Dec 22, 2026, owner request; status: built, applied, not committed yet (committed `84931ef`, docs `657f0a2`): the labels are gone; a chip shows the skill name only (an OCR-unsure one amber, with one line above the chips) and the web no longer calls the lookup, which stays in the API. FINAL_DESIGN_DECISIONS row 88; TC-397 to TC-406.)*

**Current state**: vacancy skills are typed text, one per line: `job_vacancy.required_skills text not null` (`initial_schema.sql:289`), form `VacancyForm.jsx:160` ("One skill per line."); svc splits on commas/lines (MAT-01, `algorithm.py:127-147`); EXT-02 standardizes a 7-entry map (`apps/svc/app/standardizers/resume.py`). No skill table, no applicant skill list.

**Changes**
- HR page **Skills Bank** `/admin/skills` (p7; nav item, A13; HR and admin edit, A14): tiles (Skills in the bank / categories, Job roles using them, Applicants with skills, Unmapped resume terms "Need review"); table Skill · Category · Used by job roles · Applicants · Talent pool · edit; search, category and job-role filters, paging; side panel: Skill name, **Also read as (resume wording)** chips + add, Delete (only if unused, else deactivate), Save; "Applicants with this skill" (top matches, View all → Applicant Management filtered); "N resume terms not in the bank" → **Review terms** (map to a skill = becomes an alias, add as new skill, or ignore). **Import list** (CSV: skill, category, aliases; preview + confirm).
- *(As built, see the Status above: the MAT-06 block is in `packages/shared/src/skillMapping.js`, and only an **alias** hit changes the chip; a name hit keeps the chip's text. The proposal below is kept as written.)*
- Mapping (**MAT-06**, new registry row, `apps/api/src/domain/skillMapping.js`): a resume skill phrase whose normalized text (lowercase, trimmed, EXT-02 standardized) equals a skill name or alias becomes the canonical skill name; others stay as written and are counted as unmapped terms. Runs when the data version is built (44), so `match_sections.skills` holds canonical names.
- Vacancy form: **Required skills** = chips picked from the bank (search, + Add skill opens the bank add); `required_skills` text is written from the chosen names (one per line), so the svc input format is unchanged.
- Applicant counts: from `applicant_skill` (current data version), talent pool = with an active pool entry.

**DB (proposed, #20)**
- `skill_category`: `skill_category_id uuid pk`, `name text not null`, `sort_order smallint not null default 0`, unique index on `lower(name)`.
- `skill`: `skill_id uuid pk`, `name text not null`, `skill_category_id uuid not null references skill_category on delete restrict`, `is_active boolean not null default true`, `created_by uuid references user_account on delete set null`, `created_at`, `updated_at`; unique index `lower(name)`.
- `skill_alias`: `skill_alias_id uuid pk`, `skill_id uuid not null references skill on delete cascade`, `alias text not null`, unique index `lower(alias)`; check alias ≠ any skill name (API).
- `job_vacancy_skill`: `job_vacancy_id uuid references job_vacancy on delete cascade`, `skill_id uuid references skill on delete restrict`, `sort_order smallint not null default 0`, `primary key (job_vacancy_id, skill_id)`.
- `applicant_skill`: `applicant_id uuid references applicant on delete cascade`, `skill_id uuid references skill on delete cascade`, `data_version_id uuid references applicant_data_version on delete cascade`, `primary key (applicant_id, skill_id)` (rebuilt on each version).
- `unmapped_skill_term`: `term text primary key` (normalized), `display_term text not null`, `occurrences integer not null default 1`, `status text not null default 'new' check (status in ('new','mapped','ignored'))`, `mapped_skill_id uuid null references skill on delete set null`, `first_seen_at`, `last_seen_at`.
- Seed: none in the migration (HR imports); the demo seed script adds Cashier/Store Crew skills (`seed:demo`, insert-only).
- Existing vacancies keep their typed `required_skills`; they show "Not linked to the bank" until edited.

**ERD**: 6 new entities. **DFD**: new store **D13 Skills Bank** (A31; also holds the job roles and vacancy templates of 51); 2.0 Manage Company and Job Profiles reads/writes it; 5.0 reads it for mapping; HR → 2.0 "Skill, Category, Alias"; Fig. 15 1.5 or a new 2.x. **Algorithm**: **MAT-06** added; scores change for resumes whose skill wording is an alias (an alias hit becomes an exact phrase → cosine ≈ 1.0); ALGORITHM §4 MAT-01/MAT-06, §5 parameter "Alias mapping", §6 worked example unchanged (no aliases in the fixture), §8 Q&A.
**External setup**: none. **Tests**: api `skillMapping.test.js` (exact, case, standardization, unmapped list), `skills.test.js` (CRUD, unique, delete refused when used, import, counts), `vacancies.test.js` (skills from bank → `required_skills` text); web `SkillsBank.test.jsx`, vacancy chips.
**Size** L · **Depends on** none (before 44 and 51). **Answers**: A14 (Q10), A31 (Q27).

---

### 51 — Job role templates and past postings in New vacancy (p14)

**Status: built (Dec 2, 2026)**, with the System Settings page shell (p8).
- **Migration:** `20261206005000_v2_job_roles_templates.sql` (#20b, owner yes):
  - `job_role` (name unique ignoring case);
  - `vacancy_template` (unique name per role ignoring case, `section_weights` jsonb object, `usage_count`);
  - `vacancy_template_skill` (ordered, named FK `vacancy_template_skill_skill_fk` restrict);
  - `job_vacancy.job_role_id` (FK restrict, indexed; null for older rows) and `job_vacancy.created_from_template_id` (FK set null);
  - RLS on, no policies. **No reapply columns** (52 adds them), no seed rows.
- **System Settings** `/admin/settings` (p8 layout; HR and admin, A14). Nav: **last item, after Recruitment Reports** (owner; decision 34's "Reports is last" is now second-to-last). *(Item 75, Dec 15, 2026, adviser revision. Status: built; web only, no migration, VERA-ALGO block, status-machine or lock change. System Settings is no longer a nav item (HR / admin sidebar: 10 items, Recruitment Reports last again); it is the gear button "System settings" beside **Log out** in the sidebar and the phone drawer, for HR and admin, highlighted on every tab. The route and the page are unchanged.)*
  - The tab bar has only **"Job roles and skills"**. 52 / 53 / 55 add their tabs; no placeholder tabs.
  - **Job roles card:** table Job role · Templates · Vacancies · Status; Add job role; Rename; Deactivate / Activate. Each change asks first. No delete.
  - **Vacancy templates card** (owner: templates are managed here; p14 "Manage templates" links to it): table Template · Job role · Skills · Used · Status; search; Add / Edit in a dialog; Deactivate / Activate.
    - The dialog fields: Job role, Template name, Description, Key responsibilities, Experience requirement, Minimum education, weights A / B / C (must total 100), skills from the bank (the decision 50 picker).
  - A **"Manage skills in the Skills Bank"** link.
- **New vacancy = a chooser, then the form** (owner):
  - **Step 1 (p14):** a **Templates** card with tabs:
    - **Job role:** active templates of active roles: "Cashier · 2 skills", "Used 6 times".
    - **Past postings:** up to 50 non-draft vacancies, newest first: "Cashier · Kabayan Mart, Oct 2026", "Past posting · Baliuag · 3 slots", "Closed Oct 30".
    - Search and **Manage templates**.
  - **Vacancy preview** with "From template / past posting: X", "N fields filled" and **"Autofilled · editable"** tags.
    - Company: "Not in the template. Choose a company." Slots needed: "Enter for this vacancy."
  - The step-1 buttons: **Start blank**, **Use this template** (or **Use this posting**) and **Continue to vacancy form**.
  - **Step 2:** the existing vacancy form, filled. The company and slots are never filled. "Back to templates" returns to step 1. Save draft / Save and publish stay in step 2 (no Save draft on step 1).
- **Job role on every vacancy:**
  - The form has a required **Job role** select. A draft keeps a role deactivated later, shown as "(inactive)". It is locked after publishing, like the other requirements. *(Decision 67, Dec 12, 2026: helper text "Groups this job for templates, the applicants' Job role filter and reports. The job posting shows the Job title." Employment type became a required select of `EMPLOYMENT_TYPES`.)*
  - Vacancy detail shows Job role ("—" for older vacancies).
  - A template fills the job title with the role name (editable).
- **"Save as a new template"** (form, new and draft) saves the form's role, description, responsibilities, experience, education, weights and skills under a name. It never saves the company, slots or screening settings. *(Decision 68, Dec 12, 2026, post-team-test revisions; web only: the button is enabled only when a template can be saved (an active job role, at least one skill, weights = 100%), following the form as HR edits it; otherwise "A template needs an active job role, at least one skill and weights that total 100%." under it. The name dialog is unchanged. FINAL_DESIGN_DECISIONS row 68.)*
- **API:**
  - `/api/admin/job-roles` (GET `?status`, POST, PATCH `/:id`, PATCH `/:id/status`);
  - `/api/admin/vacancy-templates` (GET `?search&jobRoleId&status`, GET `/:id`, POST, PATCH `/:id`, PATCH `/:id/status`); the template schema has no company, slots or status keys, so they are dropped;
  - `GET /api/admin/vacancies/past-postings?search`;
  - `GET /api/admin/vacancies/:id/copy`: role (only while active), title, posting text, experience, education, weights and active skills; **never** company, slots, status or screening settings.
  - The vacancy body gains `jobRoleId` (required: active, or the draft's own) and `createdFromTemplateId` (create only). The template must be active, and its `usage_count` goes up by 1 **in the same transaction**, right after the vacancy insert.
  - Skills Bank: a skill used by a template cannot be deleted either ("used by N vacancies and M templates").
- **`seed:demo`:** adds the job roles "Cashier" and "Store Crew" (insert-only, reused if present) and sets them on newly created demo vacancies. No demo templates.
- **Algorithm:** none. A template only fills the form; matching and scoring read the vacancy.

**Current state (before 51)**: `/admin/vacancies/new` opens an empty `VacancyForm` (`pages/admin/VacancyEdit.jsx:85`, max-w-5xl); defaults from `GET /api/admin/vacancies/defaults` (threshold, cap multiplier). No job role field, no templates.

**Changes**
- **New vacancy** page (p14): left **Templates** card with tabs **Job role** (templates: "Cashier · standard — Retail counter role, 5 skills — Used 6 times") and **Past postings** (the company's/all earlier vacancies, "Closed Oct 30"), search, **Manage templates**; right **Vacancy preview** with "Autofilled · editable" tags (Company is never in a template: "Not in the template. Choose a company."), Job role, Job title, Description, Required skills (bank chips), Reapply after (52), Minimum education, Competency weights, Slots needed ("Enter for this vacancy"); "Save my changes as a new template"; **Start blank**, **Use this template**, **Save draft**, **Continue to vacancy form**.
- Job role = a list HR and admin manage (A14; Settings → "Job roles and skills" tab, p8); vacancy gets `job_role_id` (used by the applicant filter 47 and reports 57).
- Template = role + description, responsibilities, skills (bank), experience text, min education, section weights, reapply values (52). Past posting copy = same fields from a vacancy (never slots, company, status).

**DB (proposed, #20)**
- `job_role`: `job_role_id uuid pk`, `name text not null`, `is_active boolean not null default true`, `created_at`; unique `lower(name)`.
- `vacancy_template`: `vacancy_template_id uuid pk`, `job_role_id uuid not null references job_role on delete restrict`, `name text not null`, `job_description text`, `key_responsibilities text`, `experience_requirement text`, `min_education_level education_level null`, `section_weights jsonb null` (`{A,B,C}` total 100, checked by the API), `reapply_wait_value smallint null`, `reapply_wait_unit reapply_wait_unit null`, `reapply_applies_to reapply_scope null`, `usage_count integer not null default 0`, `is_active boolean not null default true`, `created_by uuid references user_account on delete set null`, `created_at`, `updated_at`; unique `(job_role_id, lower(name))`.
- `vacancy_template_skill`: `vacancy_template_id uuid references vacancy_template on delete cascade`, `skill_id uuid references skill on delete restrict`, `sort_order smallint`, pk `(vacancy_template_id, skill_id)`.
- `job_vacancy.job_role_id uuid null references job_role on delete restrict` (required by the API for new vacancies; old rows null), `job_vacancy.created_from_template_id uuid null references vacancy_template on delete set null`.

**ERD**: 3 new entities + 2 FKs on job_vacancy. **DFD**: 2.0 reads/writes "Job Role Template" (D13 Skills Bank, A31). **Algorithm**: none.
**Tests**: api `templates.test.js`, `jobRoles.test.js`, vacancy create with role/template (usage_count +1); web `NewVacancy.test.jsx` (template fills, company never filled, past posting copy).
**Size** M · **Depends on** 50, 52 (reapply fields). **Answers**: A14 (Q10), A31 (Q27).

---

### 52 — Reapply rule per client, default, per-vacancy override, optional early reapply with reason (p9); replaces the fixed 1 year (A3)

**Status: built (Dec 2, 2026)**, superseding decision 5.

**Migration:** `20261206009000_v2_reapply_rules.sql` (#20d, owner yes):
- enums `reapply_wait_unit`, `reapply_scope`, `reapply_counts_from`;
- `company_reapply_rule`;
- six `job_vacancy.reapply_*` columns, whose defaults are today's rule (every existing vacancy behaves exactly as before);
- five nullable `vacancy_template.reapply_*` columns, all set or all null;
- `reapply_exception`, with one unused exception per applicant and client;
- the `system_setting` row `default_reapply_rule`.

**Rule:**
- **wait:** 1–120 months or years;
- **applies to:** any failed result (default), not hired or training failed, not hired only, or every finished application (owner: failed or neutral);
- **counts from:** the result date (default) or the application date;
- **allow one early reapply:** off by default.

**System Settings → "Reapply rules" (p9):**
- A Default row, then each client, showing the client's own rule or a "Default rule" badge.
- **Edit rule** opens a dialog; saving asks first.
- For a client with its own rule, **Use the default rule** asks first, then removes it.

**Vacancy form → "Reapply rule":**
- The badge **"Using the {client} rule"** or "Using the default rule", with a summary.
- **Override for this vacancy** opens the fields, starting from the client's rule.
- A non-overridden rule is copied on the server from the client's current rule when the vacancy is saved.
- Locked after publishing (owner). Vacancy detail shows the rule (client rule or override).
- Templates may carry a rule (optional; it becomes the vacancy's override).
- **Past postings copy the rule only when it was overridden** (owner). Otherwise the new client's rule applies.

**RANK-06:**
- One SQL fragment (`domain/eligibility.js` → `reapplyBlock`, the scope map passed as one jsonb parameter) is used by:
  - apply and its re-check;
  - the job list, counts and detail;
  - pool matching (RANK-05);
  - the rematch scan (RANK-04);
  - both offer accepts.
- The JS mirror (`blocksReapply`, `reapplyOpensOn`, months clamped like Postgres) gives HR the date, and the tests prove the defaults equal v1.
- **Applicants still only see blocked jobs hidden / 404** (no "apply again on" date: it would tie the job to the client).

**Early reapply:**
- An **Early reapply** row action on Applicant Management and the Applicant Pool opens a dialog. *(Decision 74, Dec 12, 2026: Applicant Management is removed; the action is in each board card's **Account actions** menu and on the **Not applied to a job** list, and stays on the Applicant Pool.)*
- The dialog lists the applicant's clients with "Can apply again on {date}" and whether the client rule allows early reapply.
- HR picks an allowed client, writes a reason (5–500 characters) and confirms.
- The applicant's next application to that client uses it up: apply, invitation accept or rematch accept, in the same transaction.

**Current state (before 52)**: **Current state**: `apps/api/src/domain/eligibility.js:15` `COMPANY_BLOCK_YEARS = 1` (constant), `atFailedCompany()` :24 (`status_changed_at > now() - 1 year`, failed = `APPLICATION_OUTCOME.FAILED` did_not_pass, not_hired, training_failed, dropped, `packages/shared/src/statuses.js:111`), `notAtFailedCompany()` :37; used by apply (`applications.repository.js:39`), the job list/detail (`public-vacancies.repository.js:25,32,49`), pool matching (`invitations.repository.js:42`) and rematch (`rematch.repository.js:78`). Decision 5 (FINAL_DESIGN_DECISIONS) = fixed 1 year.

**Changes**
- Rule = **wait** (value + unit months/years) · **applies to** (`any_failed` default · `not_hired_or_training_failed` · `not_hired` · `all_previous`) · **counts from** (`result_date` = the status change date of that application, or `application_date` = `applied_at`) · **allow one early reapply with a reason** (bool).
- Where: **Default** (system_setting `default_reapply_rule`: 1 year, any_failed, result_date, early off) → **per client** rule (Settings → Reapply rules, p9, "Edit rule" panel; HR and admin, A14) → **copied into each new vacancy** (vacancy form "Reapply after", "Applies to", badge "Using the {client} rule", **Override for this vacancy**).
- Check (**RANK-06**, new registry row, `domain/eligibility.js` → `reapplyBlock(vacancyRule)` SQL fragment): an applicant is blocked from vacancy V if they have an earlier application at V's company whose status is in V's `applies_to` set and `now() < from_date + wait`. Same fragment in apply, job list/detail (hidden or "You can apply again on {date}"), pool matching, rematch (RANK-04/05 text updated). Existing v1 rows: every vacancy gets 1 year + any_failed = today's behaviour.
- Early reapply: HR action on Applicant Management / pool row "Allow early reapply" (company, reason 5–500, confirm) when the rule allows it; one use, consumed by the next application to that company. *(Since decision 74: board card menu / Not applied list / pool row.)*

**DB (proposed, #20)**
- New enums `reapply_wait_unit` = `month | year`; `reapply_scope` = `any_failed | not_hired_or_training_failed | not_hired | all_previous`; `reapply_counts_from` = `result_date | application_date`.
- `company_reapply_rule`: `company_id uuid primary key references company on delete cascade`, `wait_value smallint not null check (wait_value between 1 and 120)`, `wait_unit reapply_wait_unit not null`, `applies_to reapply_scope not null`, `counts_from reapply_counts_from not null default 'result_date'`, `allow_early_reapply boolean not null default false`, `updated_by uuid references user_account on delete set null`, `updated_at`.
- `job_vacancy.reapply_wait_value smallint not null default 1 check (> 0)`, `job_vacancy.reapply_wait_unit reapply_wait_unit not null default 'year'`, `job_vacancy.reapply_applies_to reapply_scope not null default 'any_failed'`, `job_vacancy.reapply_counts_from reapply_counts_from not null default 'result_date'`, `job_vacancy.reapply_allow_early boolean not null default false`, `job_vacancy.reapply_rule_overridden boolean not null default false` (defaults = today's rule for every existing row).
- `reapply_exception`: `reapply_exception_id uuid pk`, `applicant_id uuid not null references applicant on delete cascade`, `company_id uuid not null references company on delete cascade`, `reason text not null check (char_length(reason) between 5 and 500)`, `granted_by uuid not null references user_account on delete restrict`, `granted_at timestamptz not null default now()`, `used_application_id uuid null references application on delete set null`, `used_at timestamptz null`; partial unique index `(applicant_id, company_id) where used_at is null`.
- `system_setting` row `default_reapply_rule` = `{"waitValue":1,"waitUnit":"year","appliesTo":"any_failed","countsFrom":"result_date","allowEarly":false}`.

**ERD**: 2 new entities, 6 attributes on job_vacancy. **DFD**: Fig. 15 1.5 Manage System Settings writes "Reapply Rules" (D12 + D2); 4.0 Process Job Application and 3.0 (Fig. 16 3.1) read the vacancy rule; HR → 4.0 "Early Reapply Approval". **Algorithm**: **RANK-06** registered; RANK-04 / RANK-05 text "not at a company where the applicant failed within 1 year" → "not blocked by the vacancy's reapply rule (RANK-06)"; decision 5 superseded. No score changes; who may apply/be invited changes only when HR changes a rule.
**Tests**: api `eligibility.test.js` (every scope × unit × counts_from, boundary dates, exception consumed once, v1 defaults equal today's results), `reapplyRules.test.js` (settings CRUD, copy on vacancy create, override), `applications.test.js`, `publicVacancies.test.js`, `invitations.test.js`, `rematch.test.js` (same fragment); web Settings tab + vacancy fields.
**Size** M · **Depends on** 51 (vacancy form fields), settings page (53/55 share it). **Answers**: A3, A14 (Q10).

---

### 53 — Google Calendar: event in HR's calendar, auto Meet link for the initial online interview, invite with the notice, update on reschedule; final interview face to face has no link; settings page (p8, schedule-interview.png); shown on the dashboard

**Status: built (Dec 5, 2026), in two stages (A: connection, OAuth, settings tabs, .ics builder; B: interviews, cancel paths, notices, email invite, Join link, the Schedule interview page).**
- **Migration** `20261206013000_v2_interviews.sql` (#21, 53's part only; owner yes): `google_calendar_connection` (one row, 6 checks, RLS on, no policies), `interview_schedule.calendar_event_id`, `meeting_link_source`, `calendar_synced_at`, `reminders_minutes` (4 checks; existing rows: manual, no event, no reminders), `system_setting` rows `calendar_settings`, `interview_default_reminders`. **Not yet applied.**
- **Owner choices (plan, Dec 5, 2026):** Edit time and Approve use the same page as Schedule (the 560px dialog is gone); `calendar_settings` has no `timeZone` (fixed Asia/Manila) and no `updateOnEdit` (always kept in sync); the interviewer as a guest → `sendUpdates=all` (Google emails the interviewer; the applicant is never an attendee); the default duration is on the Interview defaults tab; Send test invite = a 15-minute event tomorrow 9:00 PH with the signed-in staff member as the guest.
- **OAuth (admin only, A14):** scopes `calendar.events` + `openid email` (no calendar list: the Calendar select shows the primary calendar); a one-time 32-byte `state` (10 minutes, in memory, minted for an authenticated admin) + PKCE S256; `access_type=offline` + `prompt=consent`; the callback (`GET /api/admin/integrations/google/callback`, mounted before the admin area, rate-limited 10 / min) re-reads the admin, refuses a missing refresh token or calendar permission, redirects with a short reason (`state_expired`: "The connection timed out. Start the connection again."). The refresh token is AES-256-GCM encrypted (`TOKEN_ENCRYPTION_KEY`); access tokens live in memory only; a reconnect clears `last_error`.
- **Order of calls (owner):** Meet = Google BEFORE the transaction (failure → 502 `CALENDAR_UNAVAILABLE`, nothing written; a transaction that fails afterwards deletes the new event or moves the patched one back); **own link while connected = the event AFTER the commit, best effort** (owner change 1: own-link scheduling never fails because of Google); every cancel path (close-out at archive / fill, 39-4 deactivation, no-show) commits first and deletes LAST (after the ban / the rematch / the read-back), concurrently (`Promise.allSettled`, 10 s each), never throwing (last_error + log `{ code, eventIds }`). An approved reschedule moves the event to the new attempt; the rescheduled row keeps its `calendar_event_id` as history (owner: no false "manual"); every cancel / sync / compare-and-set acts on live attempts only and nothing looks an attempt up by event id.
- **Checks before Google, again under the locks:** Schedule = shortlisted, fully verified, no ratings on file, active interviewer (a refused request never creates an event); Edit = `assertOpen`; Approve = `assertRescheduleRequested`; a race on the event id → 409 "The calendar was just updated for this interview. Reload and try again.".
- **Q29 (email wording):** the wrapper stays and the JS `TEMPLATES` stay the one source of wording; the two interview notices (owner-approved text) carry the interviewer's name (a missing name → "your interviewer"; never their email) and the meeting link, so the email has them. The page shows a read-only preview (`POST /api/admin/interviews/email-preview`); no template select, no editor, no no-reply checkbox, no separate Send.
- **Q30 (.ics):** looked up at send time by `application_id` + type inside a savepoint (owner: a failed lookup sends the email without the invite and logs `{ notificationId, code }`). REQUEST only on the newest interview notice of a live attempt; none when a newer notice exists, the attempt ended or `inviteWithNotice` is off; CANCEL on `not_selected` only after an earlier interview email was sent. UID `interview-{applicationId}@vera`; SEQUENCE = interview notices before it; UTC times; VALARMs from the reminders; never the company.
- **Web:** System Settings → **Google Calendar** (status, Connect / Change account / Reconnect / Disconnect for the admin, options, Send test invite, invite preview) and **Interview defaults**; the **Schedule interview** page (`/admin/screening/:vacancyId/:applicationId/schedule`, `/admin/interviews/:vacancyId/:interviewId/edit|approve`), one column on phones; the Dashboard **Join** link.
- **Not built (out of 53):** the Email log card and HTML email / Join button (55 remainder); a calendar list.

**Current state**: `interview_schedule` (`initial_schema.sql:471-492`): `meeting_link text not null` (online only), `duration_minutes`, `interviewer_id`, `reminder_sent_at` (unused); API requires an https link (`apps/api/src/modules/interviews/interviews.schemas.js:16`); web `features/interviews/ScheduleInterviewDialog.jsx:152-180` (date, time PH, duration, interviewer, meeting link; 560 px dialog). Schedule → `shortlisted → interview_confirmed` at once (`interviews.service.js:85-127`). Final interview: `endorsement_item.client_interview_at` + `final_interview_details` (no link). Dashboard upcoming: `dashboard.repository.js:52`. No Google code or dependency.

**Changes**
- Settings → **Google Calendar** tab (p8): Connect / Change account / Disconnect (OAuth 2.0, one agency Gmail account, A5; **admin only**, A14; HR and admin edit the other calendar settings), status "Connected · connected {date} by {name} · token valid", Calendar select, Default duration, Time zone (Philippine Time), checkboxes: Create a Google Meet link automatically · Send the calendar invite together with the interview notification · Update the invite when HR edits the interview time · Add the interviewer as a guest; **Send test invite**; **Save settings** (confirm); right **Invite preview** (no company). **Interview defaults** tab: default duration, default reminders (e.g. 1 day, 30 min, 10 min).
- Schedule interview page (schedule-interview.png, replaces the 560 px dialog with a page `/admin/screening/:vacancyId/:applicationId/schedule`): Interview details (Date, Time PH, Duration, Interviewer, Reminders chips + Add), **Meeting link: Created automatically** with "Use my own meeting link instead"; "Invites are sent from {calendar account}, set in System Settings"; **Sent together in one step** list; right **Email to the applicant** (template select, subject, message with merge fields, "Attach the calendar invite (.ics) and the Join button", sender line "Sent from {agency Gmail}" (no separate no-reply address, A7), **Send** = confirm); bottom **Email log** (55).
- API `lib/googleCalendar.js` (plain `fetch`, no SDK): token refresh, `events.insert` with `conferenceData.createRequest` (`conferenceDataVersion=1`), attendees = interviewer (if the setting is on), `sendUpdates=none` (VERA's own email carries the invite), reminders overrides; `events.patch` on Edit time / approved reschedule; `events.delete` on cancel/no-show/deactivation. Called **before** the DB transaction (like svc); a failure → 502 with "Google Calendar is not reachable. Use your own meeting link or try again." and nothing written. With "Use my own link" or no connection, the typed link is required (today's path).
- `.ics` (`lib/ics.js`, RFC 5545 `METHOD:REQUEST`, UID = event id, SEQUENCE bumps on update) attached to the applicant email (55).
- Final interview stays face to face: no event, no link; its email has the schedule and details only.
- Dashboard **Upcoming interviews**: "Join" link (Meet) per row.

**DB (proposed, #21 `v2_interviews`)**
- `google_calendar_connection` (one row): `connection_id smallint primary key default 1 check (connection_id = 1)`, `account_email text not null`, `refresh_token_encrypted text not null` (AES-256-GCM with `TOKEN_ENCRYPTION_KEY`), `calendar_id text not null default 'primary'`, `scopes text not null`, `connected_by uuid references user_account on delete set null`, `connected_at timestamptz not null default now()`, `last_ok_at timestamptz`, `last_error text`.
- `interview_schedule.calendar_event_id text null`, `interview_schedule.meeting_link_source text not null default 'manual' check (meeting_link_source in ('manual','google_meet'))`, `interview_schedule.calendar_synced_at timestamptz null`, `interview_schedule.reminders_minutes smallint[] not null default '{}'`.
- `system_setting` rows: `calendar_settings` `{"autoMeet":true,"inviteWithNotice":true,"updateOnEdit":true,"addInterviewerGuest":false,"timeZone":"Asia/Manila","defaultDurationMinutes":30}`, `interview_default_reminders` `[1440,30,10]`.

**ERD**: new entity `google_calendar_connection`; 4 attributes on `interview_schedule`. **DFD**: new external entity **Google Calendar** (Context Fig. 12; Diagram 0 Fig. 14): 9.0 → Google Calendar "Calendar Event Request", Google Calendar → 9.0 "Event + Meet Link"; 9.1 / 9.3 in Fig. 19; 1.5 (Fig. 15) "Calendar Connection" → D12. **Algorithm**: none.
**External setup**: Google Cloud project; enable **Google Calendar API**; OAuth consent screen **External, Testing mode**, test user = the agency Gmail (consumer Gmail, no app verification, A6); refresh tokens expire after 7 days, so the admin reconnects Calendar less than 7 days before the defense; OAuth client (Web) with redirect `{API}/api/admin/integrations/google/callback`; env `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `TOKEN_ENCRYPTION_KEY` (32-byte base64) in `apps/api/.env`.
**Tests**: api `googleCalendar.test.js` (fetch mocked: insert/patch/delete payloads, Meet request, token refresh, encryption round trip, error → 502 with nothing written), `ics.test.js` (UID, SEQUENCE, PH time → UTC), `interviews.test.js` (auto link, own link, no connection, reschedule patches, final interview no event); web Settings tab, Schedule page.
**Size** L · **Depends on** 55 (email + .ics attachment), 49. **Answers**: A5 (Q1), A6 (Q2), A14 (Q10).

---

### 54 — Competency profile editable: item labels, add item, section weights, edit log; saved ratings keep their wording (p10)

**Status: built (Dec 5, 2026), in two stages** (A: migration, API, scoring / reuse, tests, committed `398f4d9`; B: the page, EvaluationForm, VacancyForm, docs).
- **Migration** `20261206014000_v2_competency_profile.sql` (#20e rest; owner yes 2026-12-05; **not applied**): `competency_section.default_weight` (backfill A 30 / B 30 / C 40, A32, with a guard), `competency_rating.competency_label` (backfilled from `competency.competency_name`, then not null), `audit_log` (4 checks, index, RLS on, no policies).
- **Owner choices (plan, Dec 5, 2026):** HR and admin (A14); A23's note; Move up / Move down buttons instead of drag (no new dependency); a removed item's name is never reused (409); the evaluation POST carries the profile version: a changed profile → 409 "The competency profile changed. Reload the form."; with the current version a missing item → 400 "Rate every item before saving." and an item outside the profile → 422 "This item is not part of the competency profile." (owner change at batch 3).
- **Q31 → WSM-03 on the source's own items:** reuse, the rematch scan and its accept and the packet read the source interview's own ratings (`listSourceRatings`, grouped by the section each item was rated in; `buildReusedEvaluation`, a second WSM-03 block), never the active profile. Byte-identical on every existing score: golden pins and a 2,000-result sweep digest written BEFORE the change and never edited. The old 422 "source lacks an active item" became "no rating in section X" (cannot happen: each section keeps one item).
- **Q32 → weights:** a template's or past posting's weights first, else the profile's default weights (`GET /api/admin/vacancies/defaults` → `sectionWeights`, pre-filled by the form); each vacancy keeps its own.
- **Q33 → HR and admin (A14 wins);** PRD FR-ADM-04, TRD §6.3 / §14 and APP_FLOW §1.3 updated. `audit_log` came with 54: area `competency_profile` only (55 adds `email_template`).
- **API:** `GET` / `PUT /api/admin/competency-profile`, `GET …/log` (`competencies.service.js`): one save per page under only the exclusive profile lock, a stale page → 409, renames in two steps (`'~tmp:' || competency_id`), one `audit_log` row per change (`item_added`, `item_renamed`, `item_removed`, `items_reordered`, `default_weights_changed`). Evaluate takes the shared profile lock after the application lock and writes `competency_label` in the rating insert (the only writer of `competency_rating`).
- **Web:** `/admin/interviews/competency-profile` (Competency profile button on Interview Assessment): section cards (rename, Add item, Remove, Move up / down), Section weights, Edit log, Discard / Save with a confirm listing every change, 409 Reload; one column on phones. EvaluationForm rates any number of items, sends the version and offers **Reload the form** on the 409. VacancyForm starts at the default weights.
- **Not done here:** the score sheet reads `competency_label` (56); the check scripts s14 / s15 / s16 / s17 / p2 need `profileVersion` (Day 9).


**Current state**: sections and 15 items seeded by `supabase/migrations/20261007000000_competency_profile_rubric.sql:33-88,136-155` (`competency_section`, `competency.section_id`, `job_section_weight` total-100 deferred trigger); items also hard-coded in `packages/shared/src/competencies.js:5` (`COMPETENCY_SECTIONS`, names only; a test checks they match the DB); evaluation zod fixes 15 (`apps/api/src/modules/evaluations/evaluations.schemas.js:5` `ITEM_COUNT`); ratings stored by item id `competency_rating.competency_id … on delete restrict` (`initial_schema.sql:496`); rubric read from DB `competencies.repository.js:7` (`GET /admin/competencies`); form `features/evaluations/EvaluationForm.jsx:235`. WSM-01 `packages/shared/src/scoring.js:22-46` already works for any number of items per section.

**Changes**
- Page **Competency profile** `/admin/competency-profile` (p10, reached from Interview Assessment, A13; HR and admin edit, A14): per section A/B/C: items as editable fields with drag handle (order), edit, delete (= deactivate), **Add item**; "Default weight N%"; side **Section weights** (default A/B/C, must total 100, copied into new vacancies; each vacancy keeps its own); **Edit log** (who, when, what: renamed / added / removed / weights changed); **Discard changes** / **Save competency profile** (confirm with a summary of changes).
- Rules: sections stay A/B/C (3, fixed); each section keeps **≥ 1 active item**; deleting an item = `is_active = false` (ratings keep it); the evaluation form rates **all active items**; the API validates the submitted item ids = the active set at save (changed meanwhile → 409 "The competency profile changed. Reload the form.").
- Saved ratings keep their wording: `competency_rating.competency_label` written at rating time; the score breakdown, packet (`packet.js:60`), printable page and score sheet read the label from the rating, not from `competency`.
- WSM-03 (reuse) is unchanged: the source interview's own ratings give each section's mean, whatever items it had. The item count in a section only changes how many ratings are averaged.
- `@vera/shared` `COMPETENCY_SECTIONS` becomes the **seed default** only (the DB-equality test is replaced by "seed matches the default"); `ITEM_COUNT` removed.

**DB (proposed, #20)**
- `competency_section.default_weight numeric(5,2) not null default 0 check (default_weight between 0 and 100)`; backfill A 30 / B 30 / C 40 (the worked example's weights; confirmed, A32); total-100 check in the API.
- `competency.is_active` (exists) now used; `competency.sort_order` (exists) now editable.
- `competency_rating.competency_label text null`; backfill from `competency.competency_name`, then `set not null`.
- New table `audit_log` (shared with settings, 52/53/55): `audit_log_id uuid pk`, `area text not null` (`competency_profile | system_setting | reapply_rule | email_template | skills_bank`), `entity_id text null`, `action text not null`, `before_value jsonb null`, `after_value jsonb null`, `actor_id uuid references user_account on delete set null`, `created_at timestamptz not null default now()`; index `(area, created_at desc)`.

**ERD**: `competency_section.default_weight`, `competency_rating.competency_label`, new entity `audit_log`. **DFD**: Fig. 15 1.4 Manage Competency Profile writes D4 (items, weights) and the log; 10.0 reads D4 active items. **Algorithm**: WSM-01 formula unchanged; ALGORITHM §4 WSM-01 "3 sections, 15 items" → "3 sections, the active items (15 by default)"; §5 Rubric row; WSM-03 note (reuse across profile versions); worked example unchanged. Numbers change only when HR changes the items (a section's mean is over a different set).
**Tests**: api `competencyProfile.test.js` (rename, add, deactivate, ≥ 1 per section, weights total, log rows, role), `evaluations.test.js` (active-set validation, 409 on change, label stored, reuse with an older item set), `scoring.test.js` unchanged numbers; `competency-rubric.test.js` updated; web page + EvaluationForm with 4/5 items.
**Size** M · **Depends on** 49; settings shell. **Answers**: A14 (Q10), A23 (Q19), A32 (Q28).

---

### 55 — Applicant email on every application update; editable templates; fixed footer; email log (Sent / Failed)

**Status: Built. Core Dec 2, 2026; remainder Dec 6, 2026 (not committed yet; no migration; the templates API writes `audit_log`, so it needs file 14 `20261206014000` applied).**
- **Item 65 (post-team-test revisions, Dec 12, 2026; no migration): the footer is editable.** It supersedes "fixed footer" below. One `system_setting` key `email_footer` (none saved = the default text from code; Restore default deletes it), HR and admin, plain text 1–500, no placeholders, never `{client_name}` (the shared rule + `renderEmail`; no DB check without a migration), audited in area `email_template` (entity `email_footer`). The editor's preview follows the draft and is the email as sent (the server's `renderEmail`, the saved footer); "Reset to default" is now **Restore default**; the helper says `{message}` is the system notice shared with the in-app notice. Subject + body stay the only template fields (Q29 stands).
- **Decision 73 (owner, Dec 12, 2026, after the team test; changes Q29, the template rule below and item 65). Status: built (Dec 13, 2026); no migration, VERA-ALGO block, status-machine or lock change** (core `private-notes/73.diff`, web `73-web.diff`). HR and the admin edit the **whole** applicant email: `{message}` is optional in the subject and body (no DB check or trigger required it; a test pins that no migration does). Each type may use `{title} {message} {first_name} {link}` plus its **detail placeholders** (`@vera/shared` `EMAIL_DETAIL_PLACEHOLDERS`; the owner's list only; values the worker reads without a migration, never a company column, rule 4): `{job_title}` (all 27 types); `{interview_time}` (interview_scheduled, interview_rescheduled, reschedule_declined: the latest attempt; endorsement_notice, final_interview_scheduled, final_interview_rescheduled: `endorsement_item.client_interview_at`); `{meeting_link}`, `{interviewer}` (the 3 interview types); `{document_name}` (document_requested); `{response_deadline}` (document_requested, job_invitation, rematch_offer); times in the notices' format ("Dec 9, 2026, 9:00 AM (Philippine time)"). Unknown → 400 "Unknown placeholder {x}. Use …" (the type's names); another type's → 400 "{x} is not available in this email."; `{client_name}` refused everywhere. Without `{message}`: the warning "This email will not include the notice details (job, time, link). Applicants still see them in VERA." in the editor and the Save confirm (not a block). Values are read at send time (owner: the current state) by `EMAIL_DETAILS_SQL`, only when the template uses a detail placeholder (default templates: the same queries as before), in a savepoint, before the `.ics` lookup; the endorsement item is one row picked with the board's order (pending first; `endorsement_item.application_id` is unique today, so this only matches the board); a missing value renders "" (never "undefined"). **A lookup error is a failed attempt** (owner): not sent, `email_attempts` + 1, still pending, failed after 3 with `email_error` `DETAILS_LOOKUP_FAILED` (Email log); the log holds only `{ notificationId, code }`. The worker, the template preview and the Schedule interview preview call the same `renderEmail`. Unchanged: the in-app notice text, the `.ics` invite, the default templates (byte for byte), the footer. FINAL_DESIGN_DECISIONS row 73; TC-283 to TC-286 (TC-157 reworded).
- **Email templates** (System Settings, `?tab=email-templates`; HR and admin, A14):
  - edit the subject and body of each of the 27 applicant email types: only {title} {message} {first_name} {link}, the body keeps {message}, never {client_name} *(decision 73: plus the type's detail placeholders; {message} optional, with a warning)*;
  - server preview with sample values, **Reset to default**, **Turn off** / **Turn on** (Off: the pending emails of that type are not sent; the toast gives the count);
  - every change writes one `audit_log` row (area `email_template`).
- **Email log** (`?tab=email-log`): Pending / Sent / Failed / Expired with the error code; filters by delivery, Philippine dates, vacancy, application and applicant; server paging; **Export CSV** (the same filters, no Email column: data minimization, owner).
- **Links:** **Email log** on the screening review sheet and on the Schedule interview page (one application).
- Q29 stands: a template only wraps the in-app notice; the wording stays in `domain/notify.js`. The `.ics` invite was built in 53. *(Decision 73, Dec 12, 2026: a template no longer has to wrap the notice; the notice wording still stays in `domain/notify.js`.)*
- **Owner answers (Dec 6, 2026):**
  - **HTML email: not built.** Plain text stays. The smallest later path is a CID-embedded logo + escaped text, with no bucket.
  - **Retry: not built.** Failures are almost always configuration, and the 24-hour rule would expire a retried row.
  - **No index:** the log scans a thesis-sized `notification` table.
- **Built (core):**
  - The outbox in `notify()`: `pending` in the same insert, only for applicants and only for types with an active template.
  - `lib/mailer.js` (nodemailer 10.6.2 over Gmail SMTP, plain text, fixed footer, `{client_name}` refused).
  - `jobs/emailWorker.js`: one short transaction per email (owner), 20 per run every 15 s, only with `JOBS_ENABLED=true` + SMTP set; failed after 3 attempts.
  - Migration #18 (below).
- **Owner answers this session:**
  - Templates **wrap the in-app notice** (subject `{title}`, body `Hello {first_name},` + `{message}` + link). No vars column; today's JS `TEMPLATES` stay the one source of wording. *(Decision 73: still the default text; {message} is now optional and the per-type detail placeholders need no vars column.)*
  - Pending rows older than **24 h** are not sent (`failed`, "expired before sending").
- **Not yet:** the Settings → Email templates tab (+ `audit_log`), the email log page, the `.ics` attachment (53), the logo / HTML email (`public-assets`).

**Current state**: in-app notices only: `apps/api/src/domain/notify.js:24` (`TEMPLATES`), `messageFor` :258, `notify()` :267, `notifyStaff()` :282; types `packages/shared/src/notifications.js:3-54`; `notification` table (`initial_schema.sql:598`) already has `email_status` (`not_required | pending | sent | failed`), `email_sent_at`, `email_error`; `JOBS_ENABLED` env exists. No email code.

**Changes**
- Outbox: `notify()` sets `email_status = 'pending'` for **applicant** notices whose type has an active email template (staff notices stay in-app; only notices VERA already shows the applicant, so silent system moves such as the shortlist refresh send nothing, A20); written in the same transaction as the status change.
- Sender worker `apps/api/src/jobs/emailWorker.js` (runs when `JOBS_ENABLED=true`, every 15 s): `select … for update skip locked` pending rows (limit 20) → render the template (merge fields `{applicant_name} {job_title} {date} {time} {interviewer} {meeting_link} {details}`; **no `{client_name}`**, A2) → **Gmail SMTP via `nodemailer`** (`lib/mailer.js`, A7: one transport to `SMTP_HOST` / `SMTP_PORT` (`smtp.gmail.com`, 465 implicit TLS by default (the code's `SMTP_PORT` default, TRD §12) or 587 STARTTLS), `SMTP_USER` = the agency Gmail, `SMTP_PASS` = its App Password, From = `MAIL_FROM`; no Brevo) → `sent` + `email_sent_at`, or `failed` + `email_error` (short, no PII) after 3 attempts. Attachments: `.ics` for interview notices (53).
- Footer appended by the code (not editable): "This is an automated message. Please do not reply to this email." + "Confiable Manpower Solutions Inc."; logo from `public-assets` (later part: the core sends plain text without a logo).
- Settings → **Email templates** tab (HR and admin, A14): list per notification type, subject + body editor with merge-field help, preview with sample data, Save (confirm, audit_log), Reset to default. Templates seeded from today's `TEMPLATES` texts.
- **Email log** (schedule-interview.png bottom; also Settings): Sent · Applicant · Update · Delivery (Sent / Failed + error tooltip), filter by vacancy/applicant/date, **Export** (CSV).

**DB (#18 `v2_foundation`, approved by the owner Dec 2, 2026; file `supabase/migrations/20261204010000_v2_foundation.sql`)**
- `email_template`:
  - `template_key text primary key` (= notification type);
  - `subject text not null check (char_length(subject) between 1 and 200)`;
  - `body text not null check (char_length(body) between 1 and 5000)`;
  - `is_active boolean not null default true`;
  - `updated_by uuid references user_account on delete set null`;
  - `updated_at` (trigger `set_updated_at`);
  - check `email_template_no_client_name`;
  - RLS on, no policies.
- **Seed:** 27 rows, one per applicant notice type sent today (`APPLICANT_EMAIL_TYPES`).
- `notification.email_attempts smallint not null default 0`, check 0–10.
- **Dropped from the plan (smaller option, owner yes):**
  - `notification.email_template_key`: the key is `notification_type`.
  - The pending index: `notification_email_pending_idx` already exists.
- **Moved to their first user:**
  - `audit_log` → #20 with 54, or the templates tab.
  - Bucket **`public-assets`** → with 41 or the HTML-email part of 55.
  - `system_setting` rows → #20 (`default_reapply_rule`, 52) and #21 (`calendar_settings`, `interview_default_reminders`, 53).

**ERD**: new entity `email_template`; 2 attributes on `notification`. **DFD**: every process that notifies the Applicant now also sends "Email" (label change on the existing notice flows: "Notice + Email"); 1.5 Manage System Settings writes "Email Template" to D12; HR reads "Email Log" from D12/notifications. **Algorithm**: none.
**External setup**: **no Brevo here** (Brevo is only the Supabase Auth SMTP of 41, A7). The agency Gmail account with 2-Step Verification on and an **App Password** for VERA; env `SMTP_HOST` (`smtp.gmail.com`), `SMTP_PORT` (465 default; 587 also works), `SMTP_USER` (the agency Gmail), `SMTP_PASS` (the App Password), `MAIL_FROM` (`VERA <agency Gmail>`), all already in `apps/api/.env.example`, plus `JOBS_ENABLED=true` in `apps/api/.env`; no `BREVO_API_KEY`, `MAIL_FROM_NAME` or `MAIL_NOREPLY_FROM`. Gmail sends about 500 messages a day per account (§4 Risk 4). **New dependency**: `nodemailer` (api), §3.
**Tests**: api `mailer.test.js` (nodemailer transport mocked: message fields, .ics attachment, footer always present, no client name), `emailWorker.test.js` (pending → sent/failed, retries, skip locked query text, staff notices not emailed), `emailTemplates.test.js` (CRUD, `{client_name}` refused, audit row), `notify.test.js` (pending set for applicant types); web templates tab + log.
**Size** L · **Depends on** none (Day 1 foundation). **Answers**: A7 (Q3), A14 (Q10), A20 (Q16).

---

### 56 — Score sheet with photo, work experience and reason for leaving; PDF and print (p11)

**Status: built (Dec 6, 2026), one stage; no migration** (core diffs reviewed in `private-notes/56-batch1.diff`, `56-batch2.diff`).
- **API** `modules/score-sheet/`:
  - `GET /api/admin/applications/:id/score-sheet` (the page's data) and `…/score-sheet.pdf` (pdf-lib, never stored, `Cache-Control: no-store`, `<Last>_<First>_<Job>_ScoreSheet.pdf`);
  - admin area only (HR and admin; applicants 403); 409 "This application has no evaluation yet."; any status otherwise (a record, like the Ranking).
- **Version (owner, audit M8):**
  - cutoff = this application's first interview (`min(interview_schedule.created_at)`), else (reused ratings, an accepted rematch offer) `final_evaluation.computed_at`;
  - the latest version at or before it; none that old → v1, printed **"Version 1 (recorded after the interview)"** ("… after the evaluation"); no version at all → the live rows, "Current data (no data version on file)";
  - name and mobile from that version's profile, the email from the account; total experience counted to the cutoff month.
- **Scores (A22):** only the stored ones: `final_evaluation` matching / interview / final and `section_scores` (stored by evaluate, reuse and the rematch accept), the vacancy's weights. "Avg" = the 1-dp mean of the shown ratings (display only, no VERA-ALGO block). Tests prove Σ w · S / 100 of the shown values = the stored interview (worked example 77.50, Juan 80.00 / 83.33, reuse 76.67).
- **Ratings:** the ratings source's own rows with `competency_label` (decision 54), by section in item order; reused ratings show the original interview's rows and "Ratings reused from the {job} ({client}) interview of {date} (WSM-03); interview score weighted for this vacancy."
- **PDF text:** the packet's `safeText`, `wrap`, `drawPhoto`, `filePart` (now exported, no logic change): WinAnsi only, so "Peña" prints as it is and a character outside WinAnsi prints "?"; a missing photo never blocks.
- **Web:** `/admin/interviews/:vacancyId/:applicationId/score-sheet` without the admin layout (Print shows only the sheet); the sheet + **Sheet contents** checklist from `xl` (one column on phones); **Download PDF**, **Print**, **Open evaluation**. Sheet no. = `CS-` + the first 8 hex digits of the application id.
- **Owner answers (Dec 6, 2026):** evaluations are final, so **Edit ratings** shows only on the "No evaluation yet" state while the interview can be rated; entry points = a **Score sheet** link on every Ranking row and the evaluation page header (Interview Assessment lists open interviews only); section headers print the vacancy weight (as p11).

**Current state**: no score sheet; `features/ranking/ScoreBreakdownDialog.jsx:71` (screen only); packet `packet.js:60,112` (client cover, decision 25: no section scores/weights); printable endorsement list `pages/admin/EndorsementPrint.jsx` (browser print).

**Changes**
- Page **Competency score sheet** `/admin/interviews/:vacancyId/:applicationId/score-sheet` (p11; HR only, internal): header (agency logo, "Confiable Manpower Solutions Inc. Competency Score Sheet", Sheet no. = `CS-` + short application number, Printed date); applicant block (photo 48, name, position, client, initial interview date/time, interviewer, mobile/email); **Work experience** table (company, position, period, reason for leaving) + "Total experience · Matched skills"; the rated items per section with the stored labels (54) and 1–5 boxes; per section "Avg x.x · S%" with **S = WSM-01 section score** (2 dp); Matching · Interview (WSM) · Final (2 dp); signature lines (Interviewer signature, Date). Side "Sheet contents" checklist. Buttons **Edit ratings** (to the evaluation page while still editable), **Download PDF**, **Print**.
- PDF: `GET /api/admin/applications/:id/score-sheet.pdf` (pdf-lib, same content, never stored). Print: the page's print CSS (no shell).
- Work experience comes from the application's data version (44) so later edits do not change a printed sheet's history (the sheet says which version).
- **Owner decision (Dec 5, 2026, audit M8):** the source is **the applicant's latest data version at or before the first interview was scheduled** (`interview_schedule.created_at` of the first attempt), not `application.data_version_id`: reason-for-leaving and gap-note edits make a version without a recompute, so `application.data_version_id` can be older, and it is null for applications made before 44. With no interview (reused ratings, WSM-03), the latest version at or before the evaluation. The sheet prints that version's number.

**DB**: none. **ERD**: none. **DFD**: Fig. 10.0 (no Level 2) gains output "Score Sheet" to HR, reads D5 employment history + photo, D8, D9. **Algorithm**: none (shows stored WSM-01/FIN-01 values; mockup's 88 / 1 dp corrected, §1).
**Tests**: api `scoreSheet.test.js` (staff only, 409 if not evaluated, content lines, labels from ratings, PDF bytes start `%PDF`); web page renders values and 2 dp.
**Size** M · **Depends on** 44, 45, 48, 54. **Answers**: A16 (Q12): internal to HR; A22 (Q18).

---

### 57 — Reports: endorsed and prospect pool by job role; report builder (filters, group by, columns); CSV export (p12); replaces the placeholder (cut line A24: no saved reports, no PDF export)

**Status: built (Dec 6, 2026), one stage; no migration** (core diffs reviewed in `private-notes/57-batch1.diff`, `57-batch2.diff`; owner fixes after review: `c.company_name`, the average over the scored items, the Client option = `companyName`).
**Decision 64 (Dec 12, 2026; post-team-test revisions, owner decision Dec 11) supersedes A24 for the Deployed report only:** the Deployed report lists the deployed applicants (full name, job title, client, deployed day) on screen, in its own CSV (`GET /api/admin/reports/deployed[.csv]`) and in a print view of any report (`/admin/reports/print`, browser Save as PDF; no PDF file). Every other report stays aggregate with no applicant data; no saved reports. The list uses the Deployed count's own FROM / WHERE (`reportBase`), so its rows = the Deployed total. New date preset **All time** (from 2025-01-01). Core diff reviewed in `private-notes/64.diff`; details in FINAL_DESIGN_DECISIONS row 64.
- **API** `modules/reports/` (HR and admin; applicants 403): `GET /api/admin/reports` and `GET /api/admin/reports/export.csv`, the same query `type, from, to, companyId?, jobRoleId? (uuid | none), cityCode? (10 digits | none), groupBy, columns`. **GET, not the planned POST /run:** read-only, the filters live in the URL like the Email log, and `api.download` is GET-only.
- **Definitions (Q34, A15, A34)**, one whitelisted SQL per type (`reports.repository.js`; only constants + `$n` parameters; zod allows only the shared keys), dates = Philippine calendar days:
  - **Endorsed applicants** = endorsement items whose batch (`endorsement.status = sent`) was sent in the range (`e.sent_at`; `endorsement_item` has no `created_at`, the batch's `sent_at` is written in the same Notify transaction). Every item counts once, whatever happened later.
  - **Prospect pool** = free (`freePoolEntry`), `available` pool entries of active, opted-in accounts (A8), **now** (From / To do not narrow it; the Month group uses `tp.added_at`). The vacancy = the applicant's **last** application (latest `applied_at`, ties `application_id desc`) through a **LEFT JOIN LATERAL**, so an entry without an application row is kept ("No job role" / "No client"; owner).
  - **Deployed** (hires) = applications with status `hired` whose `status_changed_at` is in the range.
  - **Applications** = every application with `applied_at` in the range.
  - **Avg final score** = Σ the endorsed items' stored `final_score` ÷ the items **with** a score, summed in hundredths and rounded once, 2 dp half-up (A22); never a mean of the group means.
  - **Deployed "% of endorsed"** = a whole percent, half-up; it may exceed 100 (hires in the range from earlier endorsements) and is shown as is.
- **Group by** Job role · Client · City · Month; ticked Job role / Client columns split the rows. **"No job role"** = vacancies made before 51 (complete totals). **City = the applicant's city on the profile** (`applicant.city_code`), for every type: each applicant counts once (a vacancy may list many cities), it fits the prospect pool, it matches RANK-01; profiles before 46 = **"No city on profile"**. Totals = tiles = the sum of the rows.
- **Web** `/admin/reports`: the Report builder (right panel from `xl`, first on phones; Week / Month / Year of 40-4 → the presets This week · This month · This year in Philippine time, default this month), the report in the URL, tiles (Endorsed applicants, Prospect pool "Active in talent pool", Deployed "N% of endorsed", Avg final score "Endorsed only"), the chart "Endorsed and prospect pool by job role" (HTML/CSS, blue + orange checked with the dataviz validator), the table with a Total row, **Export CSV** (`lib/csv.js`: BOM, quoted cells, formula guard; no applicant data at all). Export PDF / Excel and `features/reports/sampleData.js` removed. Skipped (A24): Saved reports, Save report, Export PDF.
- **Tests:** api `reports.test.js` (53), `reports-columns.test.js` (static column check; the migration parser moved to `tests/helpers/migrationColumns.js`, shared with `email-log-columns.test.js`); web `Reports.test.jsx` (17, rewritten), `params.test.js`, `MetricTile.test.jsx`, `DataTable.test.jsx`.

**Current state**: `pages/admin/Reports.jsx` (period tabs, tiles, charts, table) on fixed `features/reports/sampleData.js:53` (`SAMPLE_PERIODS`; decisions 34, 40-4); `ReportCharts.jsx` (HTML/CSS); Export PDF / Excel enabled with no handler (`Reports.jsx:66-75`). No reports API.

**Changes**
- Page **Custom reports** (p12): **Report builder** card — Report type (Endorsed applicants · Prospect pool · Hires · Applications), From / To, Client, Job role, City/Municipality, Group by (Job role · Client · City · Month), Columns (Job role, Client, Endorsed, Prospect pool, Hired, Avg final score), **Run report**; tiles (Endorsed applicants, Prospect pool, Hired "% of endorsed", Avg final score "Endorsed only"); bar chart "Endorsed and prospect pool by job role" (two series, existing chart style; dataviz palette check); table with totals; **Export CSV**. p12's **Saved reports** list, **Save report** and **Export PDF** are skipped (cut line, A24).
- API `modules/reports/`: `POST /api/admin/reports/run` (zod definition; whitelisted SQL per type and group, parameterized, no free SQL), `POST /api/admin/reports/export.csv`. Definitions (A15): Endorsed = endorsement items created in range; Prospect pool = active `talent_pool` entries (available, account active, opted in, A8) grouped by the job role of their source application's vacancy; Hired = `hired` in range; Applications = `application.applied_at` in range (A34); Avg final = mean stored `final_score` of endorsed items.
- `sampleData.js` and its tests removed; USER_GUIDE §9 / HANDOFF "Reports = placeholder" lines updated.

**DB**: none (the proposed `saved_report` table is removed from #21 by the cut line, A24).
**ERD**: none. **DFD**: new process or 12.4 Monitor Applications extended: HR → "Report Definition", reads D3, D6, D8, D10, D11, → HR "Report / CSV Export"; no saved-report store (if saved reports are added later, they go in D12, A31). **Algorithm**: none.
**Tests**: api `reports.test.js` (each type × group SQL against fake queries, date bounds PH time, CSV escaping, role), web builder (runs, the CSV export calls the API); old sample-data tests replaced with real-data tests (assertions at least as strict).
**Size** L (smaller after the cut, A24) · **Depends on** 51 (job role), 47 (city). **Answers**: A8 (Q4), A15 (Q11), A24 (Q20).

---

### 58 — Application board (Kanban): drag to move stages, email on every move, undo; only moves the status rules allow (p13, p15)

**Status: built (Dec 6, 2026), one stage; no migration, no status-machine change, no new write route** (core diffs reviewed in `private-notes/58-batch1.diff`, `58-batch2.diff`, then `58-fix.diff`: Drop was refused on a shortlisted card by the endorsement-item guard; the announcements moved to `features/board/announcements.js`).
- *(Decision 71, Dec 12, 2026, post-team-test revisions; web only, no API change: the board is the **Board** view of Endorsement Management (`/admin/endorsements`, tabs **Board** (default) · **Outcomes**, `?view=board | outcomes`), unchanged inside (its own picker over every published vacancy, moves, Undo, dialogs, phone chips; `features/board/BoardView.jsx`, no heading of its own). `/admin/board` redirects to `/admin/endorsements?view=board&…` keeping the query string (replace). No **Application Board** nav item; the phone tab **Board** became **Endorsements** (61). A vacancy's Outcomes page has **View on the board** (not for an archived vacancy). FINAL_DESIGN_DECISIONS row 71; TC-261 to TC-265. The text below is decision 58 as built.)*
- *(**Decision 74**, Dec 12, 2026, owner correction of the team-test revision "Application Board Removal and Kanban Integration": the duplicate section removed is **Applicant Management** (`/admin/applicants`), not the board; decision 71 stays as built. **Status: built (Dec 12, 2026); no migration, VERA-ALGO block, status-machine or lock change** (API diff `private-notes/74.diff` + `74-fix.diff`, web `74-web.diff`). Sidebar 11 items; `/admin/applicants` and `/admin/applicants/:id` redirect to `/admin/endorsements?view=board` (replace; query params dropped). **Cards** + `applicantId`, `email`, `lastUpdate`, `accountStatus`, `deactivationReason`, `currentApplication` (staff only; this replaces "No email … reasons" below for the email and HR's deactivation reason): email, "Updated {date}", **Inactive** badge, and an **Account actions** menu on every card ("Inactive: {reason}", Deactivate / Activate account with decision 39-4's dialog and API unchanged, Early reapply of 52). **Search name or email** (in the address); from 2 characters **Other jobs** (matches on other vacancies, from `GET /api/admin/applicants`, each opening its vacancy with the search kept, or Not applied). Vacancy picker **Not applied to a job** (`?list=notApplied`): applicants with no application on a listed vacancy (never applied, or only archived vacancies). `GET /api/admin/applicants` stays (+ `notApplied`, rows + `vacancyId` / `vacancyStatus`; the current application prefers a listed vacancy among finished ones). Dashboard: Total applicants → the board, Deployed → the Deployed report (All time). FINAL_DESIGN_DECISIONS row 74; TC-273 to TC-282.)*
- *(Item 81, Dec 16, 2026, adviser revision; web only, no API, migration or status-machine change. Status: built: Endorsement Management (`/admin/endorsements`) has **no Board tab**; it is the vacancy list. The board is the **Board** view of each vacancy's endorsement page (a **List \| Board** switch, `?view=board`; none on an archived vacancy) and shows **only the endorsement stages** of that vacancy: Endorsed / Final interview · For training · For requirements · For orientation · Deployed · Closed (Closed = endorsed applications only, `itemId`). The moves, Undo, dialogs, account menu and phone chips for these stages are unchanged; the Vacancy / Client / City pickers, "N applicants · M slots", **Not applied to a job** and **Other jobs** are removed (User Management → Applicant accounts, item 80); Applied, Shortlisted, Initial interview and Evaluated are on no board. `/admin/board?vacancyId=X` → `/admin/endorsements/X?view=board`, else → `/admin/endorsements`. FINAL_DESIGN_DECISIONS row 81; TC-325 to TC-332.)*
- *(Item 85, Dec 21, 2026, owner decision; web + API tests only, no API source, migration or status-machine change. Status: built, applied, not committed yet (committed `7db6032`, docs `d7ba038`): each vacancy's endorsement page **is** the board (no **List \| Board** switch; any query replaces itself; an archived vacancy shows its endorsements read-only). Cards move **forward only** (an earlier column is refused on the board and by the server; unreachable targets look disabled while dragging) and **every move is confirmed first**, replacing A4's 6 s Undo: the stage steps open a Move confirm ("Move {name} from {stage} to {stage}? This can't be moved back on the board.", focus on Cancel, Move disabled while it runs); Mark as deployed / Not hired / Remove / Training failed open their existing dialog with that sentence. The List's features: a **Printable pages** menu and each card's **Details** (rank, final interview, instructions, remarks, Schedule final interview / Change time). Removed: the List, the switch, the Undo (`usePendingMove.js`), the unreachable pre-endorsement actions in `moves.js`. FINAL_DESIGN_DECISIONS row 85; TC-374 to TC-385.)*
- *(Item 89, Dec 22, 2026, owner request; web only, no API, migration or status-machine change. Status: built, applied, not committed yet (committed `84931ef`, docs `657f0a2`): on a desktop the board fits the window (`--board-h`, refitted on a resize and on any size change above it, less the row's own scrollbar; at least 24rem) and each column scrolls its own cards in item 86's box (shared `ScrollBox`), the header and count staying visible; the dragged card is drawn in a `DragOverlay` above the page; the whole visible column is the drop target; only the column row auto-scrolls; after a move's confirmation the card is revealed inside its own column only; phones and the archived view unchanged. FINAL_DESIGN_DECISIONS row 89; TC-407 to TC-415.)*
- **API** `modules/board/` (read-only; HR and admin, applicants 403): `GET /api/admin/board?vacancyId&companyId&cityCode` → `{ vacancy, vacancies, clients, cities, applicantCount, columns }`.
  - **One vacancy at a time** (slots, the shortlist and Notify are per vacancy). Without `vacancyId`: the newest open vacancy (of the client when chosen), else the newest open / closed / endorsing / filled one, else `vacancy: null` ("No published vacancy yet"). A draft, archived or unknown vacancy → 404.
  - Client narrows the vacancy list; City = **the applicant's city** (as in 57), choices from the vacancy's applicants (PSGC names).
  - Card: photo, name, type, applied date, status, matching and final score, `nextStep`, the open interview attempt, the endorsement item, badges (Below threshold, Prescreen failed, New resume needs verification, Changed after interview scheduled, Docs verified, Docs requested, Invite sent, Awaiting client). **No email, phone, address, city, reasons, remarks or message bodies.**
- **Columns (A18)** in `@vera/shared` `board.js`: Applied (waiting pool, below threshold, prescreen failed) · Shortlisted · Initial interview · Evaluated (passed, accepted job offer, old awaiting rows) · Endorsed / Final interview · For training · For requirements · For orientation (+ old For hiring) · Deployed · Closed (collapsed). Every status is in exactly one column (test).
- **Moves** (`features/board/moves.js`, Q35): an **allowlist of 13 existing HR actions**, each with its existing route; the server still decides through `transition()`.
  - **Simple, 6 s Undo (A4):** *(item 85: replaced by the Move confirm; nothing is sent before **Move**)* Proceed, Training passed, For orientation (`/endorsement-items/:id/advance`). Nothing is sent during the window; one pending move at a time (a second move, a filter change or leaving the page sends it at once; closing the tab sends nothing, said in the toast). Then "{Name} moved to {stage}. They were notified in VERA." (owner: the email depends on the active template).
  - **Page:** Schedule interview, Compute final score (reused ratings) (the review sheet), Evaluate.
  - **Dialog (A24, Cancel is the undo):** Notify and endorse, Mark as deployed, Not hired, Remove from endorsement, Training failed, Drop, Mark no-show: the existing dialogs, exported, unchanged. Dragged to Closed, the card's closing actions are separate drop zones.
  - **Refused with the reason:** the automatic shortlist, backward, one stage at a time, the old rows, and the card guards (verify first, ratings on file, the interview time, the vacancy status, the endorsement item).
  - A 409 / 422 after the commit: the server's message, the board refetched.
- **Web:** `/admin/board`, nav item **Application Board** after Resume Screening (A13), phone tab **Board** (61) (since decision 71: Board view of Endorsement Management; the address redirects, the nav item is gone, the tab is **Endorsements**) *(item 81, Dec 16, 2026: the Board view of each vacancy's endorsement page, endorsement stages only; Endorsement Management has no Board tab; `/admin/board?vacancyId=X` → `/admin/endorsements/X?view=board`)*; desktop drag (dnd-kit pointer + keyboard sensor: Space, arrows between stages, Space, Escape; screen-reader announcements) and **Move to…** on every movable card; phones (below `md`): stage chips + list, tap a card → **Move to…** with only the valid targets.
- **Dependency:** `@dnd-kit/core` **6.3.1** (exact; with its own `@dnd-kit/accessibility` 3.1.1 and `@dnd-kit/utilities` 3.2.2).
- **Tests:** api `board.test.js`, `board-columns.test.js` (every column of the sent SQL, the decision 44 fragments included), `shared-enums.test.js`; web `moves.test.js` (every action's route found in the API source, pages in `app/routes.jsx`, nothing the status machine forbids, the exact system-only list), `announcements.test.js`, `Board.test.jsx`, `BottomNav.test.jsx`.
- **Skipped:** Board settings (A18); Undo after a move is sent; drag Applied → Shortlisted (the shortlist is automatic).

**Current state**: no board; statuses move only through `apps/api/src/domain/statusMachine.js:24-69` (`MOVES`) and `transition()` :109; HR actions in screening (`screening.service.js:329-348` drop), interviews (`interviews.service.js:85-127`), evaluations (`evaluations.service.js:134-160`), ranking Notify (`ranking.service.js:80-143`), outcomes (`endorsements.service.js:119-257`). No drag-and-drop package.

**Changes**
- Page **Application board** `/admin/board` (p13; nav item **Application Board**, A13): filters Vacancy, Client, City; "24 applicants · 3 slots"; search applicant; columns (A18): Applied (waiting pool / not shortlisted) · Shortlisted · Initial interview · Evaluated · Endorsed / Final interview · For training · For requirements · For orientation · Deployed (+ closed outcomes collapsed). Card: initials/photo, name, job, date, matching %, badge (Below threshold, Resume edited, Docs verified, Docs requested, Invite sent, Awaiting client).
- Drag rules (`features/board/moves.js` maps column pairs to the **existing** API action; the server still decides through `transition()`):
  - allowed + no input → delayed commit (A4): Undo toast ~6 s, then the existing endpoint (e.g. `/endorsement-items/:id/advance`), then the email (55).
  - allowed + needs input → opens the existing dialog/page (Schedule interview → 53 page; Evaluated → evaluation page; Endorse → Notify dialog; Not hired → outcome dialog; Drop → drop dialog). Cancel = undo.
  - not allowed → the card snaps back with the reason ("The shortlist is automatic", "Evaluate first"…).
- Phones (p15): stage chips + list; **tap a card → "Move to…"** sheet with only the valid targets.
- Board settings (p13 button): skipped (A18).
- Cut line (A24): the simplified board = desktop drag + phone "Move to"; no Undo window on moves that open a dialog (Cancel is the undo).

**DB**: none (reads existing tables; `GET /api/admin/board?vacancyId=` new read endpoint). **ERD**: none. **DFD**: none (a new view over D6; moves use the existing processes 6.0–12.0). **Algorithm**: none.
**External setup**: none. **New dependency**: `@dnd-kit/core` (web) — §3.
**Tests**: web `moves.test.js` (every column pair → action / dialog / refusal, mirrors `MOVES`), `Board.test.jsx` (drag via keyboard sensor, Undo cancels the request, dialog path, phone "Move to"); api `board.test.js` (grouping, filters, role, no extra fields).
**Size** L · **Depends on** 49, 53, 55. **Answers**: A18 (Q14), A24 (Q20).

---

### 59 — Client accounts created by HR; client approves a vacancy before it is posted or pooled (DATA SIDE ONLY; UI later)

**Status: built (Dec 6, 2026), two stages; the owner lifted A24's "data side only" and A17's "API later" for 59 and added the client screen (`docs/design/v2/client-approve-vacancies.pdf`).** Migrations **`20261206015000_v2_client_role.sql`** (#17 renamed, the enum value alone) and **`20261206016000_v2_client_accounts.sql`** (#22 changed: `not_sent | pending | approved | changes_requested`, `client_approval_decided_*`, `vacancy_approval_event` instead of `client_rejection_reason`), **written, NOT applied** (DATABASE_SCHEMA §7 files 15–16). The text below "Current state" is the original plan; where it differs, this Status wins.
- **Stage A (API, `72b7a45`; core diffs `private-notes/59-batch1..3.diff`):** role `client` (`@vera/shared` `ROLES.CLIENT`, never staff); `/api/admin/client-accounts` (HR and admin; Supabase first, then one transaction; compensation delete; `CLIENT_ACCOUNT_ORPHAN`); `/api/client/vacancies` (list with tab counts, the whitelisted client view, approve, request changes; every query scoped to `company_user`; 404 outside it); Send for approval; the publish guard (409 "Waiting for client approval."); the three take-backs (`edited`, `archived`, `flag_off`) with one `withdrawn` event each; the company flag route; 4 in-app notice types; `seed:demo` never creates or publishes a vacancy of a company that requires approval; lock order company → job_vacancy → applicant → application.
- **Stage B (web + docs; core diff `private-notes/59-batch4.diff`, reviewed twice):**
  - `homePathFor` client → `/client`; `RequireRole(['client'])` + `ClientLayout` (one sidebar item, no bottom bar; header = company name + "Client"; bell → `/client/notifications`); the staff and applicant guards send a client to `/client` (no guard code change).
  - **Approve job vacancies** (`/client`): tabs with counts, list, detail, comment box, **Request changes** / **Approve vacancy** (each asks first), read-only Approved / Sent back, notice links open the right tab, phones list → detail with Back to list.
  - HR: Company List **Client approval** column; drawer **Requires client approval** (Turn on / off with the owner's confirm texts; the toast after Turn off uses the response's `withdrawn`: "Client approval turned off." / "… 1 vacancy taken back." / "… N vacancies taken back."); vacancy **Client approval** card (Send for approval, latest comment, history); Publish and Save and publish disabled with "Waiting for client approval."; the form warning and the locked company select; draft badges ("Not sent to the client" only when the company requires approval).
  - **User Management** for HR and admin: one heading; the admin's tabs **Staff accounts** (moved unchanged into `StaffAccountsTab.jsx`) and **Client accounts**; HR sees only the client accounts (never `GET /api/admin/users`). Add client account lists every company (`useAllCompanies`, pages of 100, no API change).
  - Owner answers this session: the Turn off count is not known before the change (no API change); Q36 answered (below).
  - *(Decision 70, Dec 12, 2026, post-team-test revisions; web only, no API change: after **Add company** succeeds, the confirm "Create a client account for {company}?" (**Yes** / **Not now**). Yes opens `/admin/users?tab=clients&addFor=<companyId>`, where **Add client account** opens once with that company chosen (still changeable; the param is then removed from the address; an unknown id chooses nothing). The company window's **Manage client accounts** link passes `addFor` too. Roles unchanged. FINAL_DESIGN_DECISIONS row 70; TC-235 to TC-238.)*
  - *(Item 82, Dec 16, 2026, adviser revision, item 8 of 9. Status: built, awaiting the owner's commit; migration `20261206017000_v2_company_logo.sql` (owner yes and verified Dec 16): HR and the admin upload, replace and remove a **company logo** in the company window (**Company logo** card; each asks first; PNG / JPG / WebP, ≤ 1 MB, ≥ 64 × 64 px, the API checks the bytes). Private bucket `logos`, 10-minute signed links only. Shown on the staff company tiles and in the **client's own header** (its company only); initials otherwise. Never to an applicant (rule 4; static scans of the API and the applicant area). FINAL_DESIGN_DECISIONS row 82; TC-333 to TC-343.)*
  - *(Decision 68, Dec 12, 2026, post-team-test revisions; web only, no API change: on the vacancy form, a company that requires client approval gets **Save and send for approval** in place of the disabled Save and publish until the draft is approved (disabled with "Waiting for client approval." while pending). It asks first ("Send {job} to {company} for approval?"), saves the draft (POST / PATCH), then POSTs `send-for-approval` as its own request (lock order unchanged). A failed send keeps the draft and opens it with "Saved as a draft, but not sent for approval: {reason}"; no active client account adds **Add a client account** (`addFor`, decision 70). The vacancy page's card and Publish are unchanged. FINAL_DESIGN_DECISIONS row 68; TC-239 to TC-242.)*
- **Not built (known limitations, USER_GUIDE §4.24):** a manual take-back button; client-account and flag changes in `audit_log`; a guard on Reopen; client emails.
- **Tests:** api 2,180 / 103 (Stage A); web 872 / 74 (Stage B: guards, Header, navigation, ApproveVacancies, ClientArea, Users, Companies, ClientApprovalCard, VacancyForm, Notifications, `useAllCompanies`). Test cases TC-195 to TC-214.

**Current state**: roles `admin | hr | applicant` (`packages/shared/src/roles.js`, enum `user_role` `initial_schema.sql:11`); companies are not users (FINAL_DESIGN_DECISIONS "Client companies are not users"); HR creates staff only (`users.service.js:42`); publish = `draft → open` in `domain/vacancyStatus.js:13`, pool matching starts on publish (RANK-05).

**Changes (data + API guard only; no screens)**
- Role `client` (one company per client user). HR creates the account later (UI in a separate mockup); the create-client-account API is built with the UI phase, not now (A17).
- Vacancy approval: a vacancy of a company that **requires client approval** cannot be published until approved: new vacancy approval state `not_required | pending | approved | rejected`; `vacancyStatus.publish` checks it (409 "Waiting for client approval"); pool matching runs only after publish, so "posted or pooled" is covered.
- Flag `company.requires_client_approval` (default false, and false for every company until the client UI exists, A17), so nothing changes until the UI exists.
- RLS: unchanged rule 6 (browser never reads tables; the client will use the API).

**DB (proposed, #17 enum value + #22 `v2_client_accounts`)**
- #17: `alter type public.user_role add value 'client'` (alone, committed first).
- `company_user`: `user_account_id uuid primary key references user_account on delete cascade`, `company_id uuid not null references company on delete restrict`, `created_by uuid references user_account on delete set null`, `created_at`.
- `company.requires_client_approval boolean not null default false`.
- New enum `client_approval_status` = `not_required | pending | approved | rejected`.
- `job_vacancy.client_approval_status client_approval_status not null default 'not_required'`, `job_vacancy.client_approval_requested_at timestamptz null`, `job_vacancy.client_approved_at timestamptz null`, `job_vacancy.client_approved_by uuid null references user_account on delete set null`, `job_vacancy.client_rejection_reason text null check (char_length(client_rejection_reason) <= 500)`.
- `handle_confirmed_auth_user()` already reads the role from `app_metadata.vera_role` → `client` works without change.

**ERD**: new entity `company_user` (user_account 1–1, company 1–N); 5 attributes on job_vacancy; `company.requires_client_approval`. **DFD**: **major**: Client becomes a system user (Context Fig. 12: Client → "Vacancy Approval", ← "Vacancy for Approval"); 2.0 Manage Company and Job Profiles: new sub-flow "Client Approval"; 1.3 Manage User Accounts creates client accounts; FINAL_DESIGN_DECISIONS "Client companies are not users" superseded. **Algorithm**: none.
**Tests**: api `vacancyStatus.test.js` (publish blocked while pending/rejected when required; unchanged when not required), `companies.test.js` (flag), migration static test (enum value alone in its file).
**Size** M (data + guard) · **Depends on** none; UI later. **Answers**: A17 (Q13), A24 (Q20: data only), A33 (#22 as listed, confirmed).

---

### 60 — Full-width layout, no empty areas

**Status: Built (Dec 2, 2026).** As planned, with two choices: Setup keeps `max-w-4xl` until 42 / 43 / 46 / 48 rebuild it, and the applicant job description gets `max-w-prose`. The `--container-content` token is removed. The rules are in UI_REDESIGN §6; FINAL_DESIGN_DECISIONS row 60.

**Current state**: `apps/web/src/layouts/AppShell.jsx:31` `<main className="mx-auto w-full max-w-content flex-1 p-4 md:p-6">` and footer :34 (`--container-content: 1440px`, `index.css:92`); page caps `VacancyEdit.jsx:85` (max-w-5xl), `Setup.jsx:65` (max-w-4xl), auth pages 440 px; most pages single column; UI_REDESIGN §2.3 "content max-w-content 1440px".

**Changes**: remove the 1440 px cap from `main` and the footer; pages use the v2 mockup grids (main column + right side panel from `xl`, e.g. Skills Bank, Resume history, Capture check, Settings, Score sheet, Reports); forms use 2–3 column field grids from `lg`; tables stretch; long text keeps a readable measure inside its card (`max-w-prose` on paragraphs only). Print pages and the auth card keep their widths. UI_REDESIGN §2.3 / §3.1 updated (v2 rules section), its "visual only / no new dependency" rule replaced by the v2 rules for the v2 build.
**DB / ERD / DFD / Algorithm**: none. **Tests**: AppShell test (no max-w-content), existing page tests unchanged. **Size** S · **Depends on** none (Day 1).

---

### 61 — Mobile view fixes (p15)

**Status: Built.** Shell part Dec 2, 2026; remainder Stage A (DataTable cards) Dec 7, 2026, Stage B (Filters sheet) and Stage C (p15 fixes) Dec 8, 2026. No migration. The manual 360 / 390 / 768 px check (TC-215 to TC-222) is runnable now (migrations applied Dec 8, 2026).
- **Shell part (web only):**
  - Bottom tab bar below `md` (`layouts/BottomNav.jsx`): applicant Profile · Jobs · Applications · Documents; HR / admin Home · Screening · Reports. **Board is added by decision 58**; until then the tab is left out (no page yet). *(Built with 58, Dec 6, 2026: Home · Screening · Board · Reports.)* *(Decision 71, Dec 12, 2026: **Home · Screening · Endorsements · Reports**; Endorsements (`/admin/endorsements`, Handshake icon) takes Board's slot and opens Endorsement Management on its Board view.)* *(Item 76, Dec 15, 2026: applicant **Profile · Jobs · Documents**; the Applications tab is removed.)*
  - Active tab highlighted with `aria-current`; tabs at least 56px; safe-area inset; content column padded so nothing hides behind the bar. The drawer keeps every item.
  - A12: "Applications" and a new sidebar item **My Applications** link to `/applicant#my-applications`, which scrolls My Profile to the existing card; My Profile and My Applications are never active together (`isNavItemActive`). *(Item 76, Dec 15, 2026: both links are removed; `isNavItemActive` matches by path only, so My Profile is active on `/applicant` with or without the hash; `Dashboard.jsx` keeps the `#my-applications` target and scroll for old links.)*
  - ConfirmDialog (and DeclarationDialog through it) opens as a **bottom sheet below `sm`** (`lib/useMediaQuery.js`), same props.
  - Every dialog is sized with **100dvh** (base `DialogContent`; CompanyFormDialog, ScheduleInterviewDialog and ScoreBreakdownDialog no longer use `vh`).
- **Remainder, Stage A (web only, Dec 7, 2026; shared diff reviewed in `private-notes/61-stageA.diff`):**
  - `DataTable` gets an optional `mobileCard` prop: below `md` (`BELOW_MD_QUERY`, now exported by `lib/useMediaQuery.js`; Board imports it) one card per row instead of the table, with the same loading / empty / no-match / error states, client pager and server `footer`; no sort buttons and no Total row in card mode. Without the prop a table is unchanged on every width.
  - Of the five pages named below, only **Applicant Management** and **Email log** render `DataTable`; both pass `mobileCard` (Applicant Management: full-width Deactivate / Activate and Early reapply, 44 px, the table's aria-labels). Resume Screening (shortlist rows), the Board (58's phone view) and the HR Job list (vacancy cards) were already card layouts. Every other table keeps its sideways scroll.
- **Remainder, Stage B (web only, Dec 8, 2026; shared diff reviewed in `private-notes/61-stageB.diff`):**
  - New shared `components/shared/FiltersSheet.jsx`: a 44 px **Filters** button (accessible name "Filters, N active", a count pill) that opens a bottom sheet titled Filters (`100dvh`, the fields scroll, the buttons stay in view): **Clear all** (disabled with nothing active; the sheet stays open) and the main button ("Show N vacancies") that only closes it. No Apply step: the fields change the filters at once, as on desktop.
  - Used only by the applicant **Job Vacancies** page (owner answer): below `md` the left Filters card is gone; the chips row always shows and ends with the Filters button; the sheet holds `JobFilters` (new `inSheet` option: the same fields without the card and its heading). One `JobFilters` per layout, so its ids stay unique. Desktop unchanged.
  - Board and Email log keep their fields on phones: **phone filters sheet possible later (not in 61)**.
- **Remainder, Stage C (web only, Dec 8, 2026; `ShortlistRow.jsx` diff reviewed in `private-notes/61-stageC.diff`):**
  - Job Vacancies count line (p15 screen 2): `features/jobs/text.js` `vacancyCountLine(total, placeNames)` names only the cities the applicant chose: "5 vacancies in Baliuag, Marilao"; three or more "… and N more"; none → "5 vacancies". Never the default province, never a company.
  - Resume Screening rows (p15 screen 5): below `sm` **Uploaded** and **Last change** as labelled values (the change in warning text); same data, no API change; from `sm` the decision 44 one-liner as before.
  - p15 screens 1, 3 and 4 were already built (42, 48 / 49 + the shell, 58). The mockup items not built and why: UI_REDESIGN §5 "Found in p15". Manual check: test-cases §6c TC-215 to TC-222.
- **Not in 61 (possible later):** a phone Filters sheet on the Board and the Email log; cards for the other tables (they scroll sideways inside their card); decision 47's "Want jobs closer to home?" tile.

**Current state**: drawer below 1200 px (`AppShell.jsx:17-26`, `--breakpoint-desktop: 75rem`), hamburger `Header.jsx:39-41`; tables only scroll sideways (`components/shared/DataTable.jsx:71`); dialogs `max-h-[calc(100dvh-2rem)]` in some, `100vh` in `CompanyFormDialog` / `ScheduleInterviewDialog`; no bottom navigation; no card fallback for tables.

**Changes** (p15): **bottom tab bar** below `md` — applicant: Profile · Jobs · Applications (= **My Applications**) · Documents; HR: Home · Screening · Board · Reports (the drawer keeps every item); navigation (A12, A13): the applicant's new nav item **My Applications** opens the existing My applications card on My Profile (no new page) *(removed by item 76, Dec 15, 2026, with the Applications tab)*; "Company Management" → **"Company List"**; new staff items **Application Board**, **Skills Bank**, **System Settings**; Competency profile is reached from Interview Assessment; `DataTable` gets a `mobileCard` render prop used by Resume Screening, Applicant Management, Board, Job list, Email log; filters become chips + a **Filters** sheet; dialogs become bottom sheets on phones (declaration, confirms); all dialogs `100dvh`; 44 px targets; no horizontal page scroll at 360 px (manual check on the 5 p15 screens + DevTools widths 360/390/768).
**DB / ERD / DFD / Algorithm**: none. **Tests**: web `BottomNav.test.jsx` (items per role, active item), DataTable card mode, sheet variant of ConfirmDialog. **Size** M · **Depends on** 60, 58 (board phone view), 47 (filters). **Answers**: A12 (Q8), A13 (Q9).

---

### 62 — Detail panels open as a large centered dialog (owner change after 61)

**Status: Built (Dec 8, 2026).** Web only; no API, migration or algorithm change. Shared diff reviewed in `private-notes/62-batch1.diff`.
- **Owner request (Dec 8, 2026):**
  1. The right-side drawers no longer open at the side. On desktop they open as a large dialog in the middle of the screen: wide, at most about 90dvh tall, with a fixed header (title and close) and only the content scrolling. On phones they open full screen.
  2. No wide grey scrollbar next to the panel.
- **Where the scrollbar came from:**
  - Each drawer scrolled as a whole (`overflow-y-auto` on the Sheet popup), so Windows drew a ~17px native bar along the panel's full height, beside the header.
  - base-ui's scroll lock (`@base-ui/utils` `useScrollLock`) keeps a gutter at the window's right edge on Windows. The overlay does not cover it, so with a right drawer it sat right beside the panel.
- **Built:**
  - New shared `components/shared/DetailDialog.jsx` (base-ui Dialog). From `sm` it is centered: `max-w-4xl`, `max-h-[90dvh]`, rounded. Below `sm` (`PHONE_QUERY`) it is full screen (`h-dvh`). The header (the panel's own `SheetHeader`) and the close button sit outside the scrolling body. Only the body scrolls, with a thin muted scrollbar.
  - Escape, the overlay, the focus trap and focus return are base-ui's, as before.
  - Page scrollbar: owner answer "dialog only". The page's own scrollbar and the lock's gutter stay at the window edge, away from the centered dialog. There is no global CSS change.
- **Owner correction (Dec 8, 2026): the sidebar scrollbar.** The grey bar the owner meant was in the **left navigation sidebar**: a wide native scrollbar beside the nav items, above Log out. The nav list (`layouts/Sidebar.jsx`, the `ul` with `overflow-y-auto`) scrolls when the items do not fit.
  - The list keeps scrolling (mouse wheel, touch, and keyboard focus moving to an item) but shows no scrollbar.
  - This uses a new `scrollbar-none` utility, defined once in `index.css` (`scrollbar-width: none` + `::-webkit-scrollbar { display: none }`) and used only on that list.
  - One Sidebar serves the desktop sidebar and the phone menu drawer, so both are fixed.
  - Log out stays outside the list, always in view. Nothing else in the app changes.
- **Converted (all four right-side Sheets):**
  - the company detail (`CompanyDetailSheet`, Company List);
  - the applicant review (`ReviewSheet`, Resume Screening);
  - the skill panel (`SkillPanel`, Skills Bank and the vacancy form's "add skill");
  - Review terms (`ReviewTermsSheet`, Skills Bank).

  The content, titles, accessible names, URLs (the company and the review follow the URL) and Escape / close behaviour are unchanged. Confirms opened from inside a dialog open on top of it and return focus to their button inside it.
- **Unchanged:**
  - the phone navigation drawer (left `sheet`);
  - the decision 61 bottom sheets (FiltersSheet, MoveToSheet, ConfirmDialog / DeclarationDialog on phones, the Email template preview on phones);
  - `components/ui/sheet.jsx`.
- **Tests:**
  - new `DetailDialog.test.jsx` (6);
  - `Companies.test.jsx`: layout assertions and a new test, the confirm on top with focus return;
  - `ScreeningVacancy.test.jsx`: the 480px drawer test replaced by the centered-dialog test, plus a new test, the confirm on top with focus return.
  - `AppShell.test.jsx` +3 (the sidebar correction): desktop sidebar and phone menu drawer (the list keeps `overflow-y-auto`, has `scrollbar-none`, Log out outside it); only the nav list uses the utility.
- **Docs:** UI_REDESIGN §6 rules 8 and 14; FINAL_DESIGN_DECISIONS row 62; USER_GUIDE; test-cases TC-223 to TC-227; a superseded note in DESIGN.md and UI_GUIDELINES.
- **Manuscript (owner):** retake the screenshots of the four panels.

---

## 3. Library choices

| Need | Choice | Why | Installed? |
|---|---|---|---|
| OCR | **Tesseract 5 via `pytesseract`** (+ **`Pillow`**) in apps/svc; scanned PDF pages rendered by **PyMuPDF** (`get_pixmap(dpi=300)`) | `image_to_data` gives **per-word confidence** directly (decision 43); English model; standard, citable in Chapter 3. EasyOCR (torch already present) gives line boxes, not words, and downloads ~100 MB of models; PaddleOCR is heavier | **NEW**: `pytesseract`, `Pillow` (pip; Pillow is not in the venv); **Tesseract binary** (system install, both machines). PyMuPDF installed |
| DOCX | **`python-docx`** in apps/svc *(as built: the standard library, `zipfile` + `xml.etree`; python-docx's lxml was blocked by Windows Application Control, decision 43 Status)* | pure Python, reads paragraphs and tables in order; extraction stays in the svc (rule: svc owns extraction) | **NEW** (pip) → not used |
| Google Calendar | **no SDK**: `fetch` (Node 24) to the Calendar REST API + OAuth token endpoint; own `lib/ics.js` | three calls (insert/patch/delete) and one token refresh; `googleapis` is very large for that; readable code for the panel | nothing new |
| Email (app) | **Gmail SMTP with an App Password via `nodemailer`** (`lib/mailer.js`; A7) | the agency's own Gmail account, no second email provider; nodemailer is the standard Node SMTP client (STARTTLS, .ics attachments, message id) | **NEW**: `nodemailer` (api) |
| Email (auth) | **Brevo SMTP relay set in Supabase Auth**, single sender = the agency Gmail (A7) | decision 41: Supabase custom SMTP + OTP template; Brevo is used for nothing else | nothing new (dashboard) |
| Kanban drag and drop | **`@dnd-kit/core`** in apps/web | keyboard and touch sensors, screen-reader announcements (accessibility rule), small, no DOM reparenting; native HTML5 DnD has no touch/keyboard support; `react-beautiful-dnd` is archived | **Installed** 6.3.1, exact (58; pointer + keyboard sensors used, no touch dragging: phones use Move to) |
| PDF (score sheet; no report PDF, A24) | **`pdf-lib`** | already used for the packet | installed (api) |
| CSV | hand-written escaping | trivial | nothing new |
| PSGC / ZIP | data files from PSA and PHLPost converted by a script | reference data, no library | nothing new |

New dependencies to approve: `pytesseract`, `Pillow`, `python-docx` (svc) · `@dnd-kit/core` (web) · `nodemailer` (api) · Tesseract binary (system). *(Installed so far: `pytesseract` 0.3.13, `Pillow` 13.0.0, `nodemailer` 10.6.2, Tesseract 5; python-docx not used; `@dnd-kit/core` 6.3.1 with 58, exact, plus its own `@dnd-kit/accessibility` 3.1.1 and `@dnd-kit/utilities` 3.2.2.)*

## 4. Risks (ranked)

1. **Scope vs time.** ≈ 27.5 developer-days in 8 build days. The cut line is accepted (A24); Days 7–8 stay the tightest, and without it Days 9–10 would get eaten.
2. **Algorithm and thesis consistency.** New or changed registered steps (EXT-05/06/07, MAT-06, RANK-01 location, RANK-05 opt-in exclusion (A8), RANK-06, MAT-01 input from confirmed data, WSM-01 variable items) change who passes and some matching numbers; ALGORITHM.md, the worked-example tests, Chapter 3 and the defense handout must move together (rule 11). Alias mapping and OCR change scores only for affected resumes; unedited text PDFs keep today's numbers (to be pinned by a test).
3. **Google OAuth in "Testing" mode** (chosen, A6: consumer Gmail): refresh tokens expire after 7 days and only the test user (the agency Gmail) can connect. The admin must **reconnect Calendar less than 7 days before the defense**; an expired token shows as not connected and HR falls back to its own meeting link. Meet creation needs a real user calendar (no plain service account).
4. **Email deliverability**: (a) **sign-up codes** go through Brevo with a **gmail.com single sender** (A7). Brevo's servers are not authorized (SPF / DKIM) for gmail.com, so codes **may land in spam** (or be refused), which blocks sign-up; check Brevo's current rules for free-mail senders when setting it up, and test a sign-up before the defense. Brevo free-tier and Supabase custom-SMTP rate limits apply. (b) **Applicant emails** go through **Gmail SMTP** (A7): about **500 messages a day** per Gmail account, after which Gmail refuses until the limit resets (rows end `failed`). Enough for the demo, not for real volume.
5. **Rule 5 change (A1)**: recompute + shortlist refresh on edit touches the locked-slot logic and the resume-replacement race (HANDOFF §4); needs careful locking (vacancy row lock, svc before the transaction).
6. **OCR quality and setup**: Tesseract on both Windows machines; slow scans hit the 60 s svc timeout; poor scans give low scores (the capture check must make this visible). *(Item 83 Part B, Dec 16, 2026: measured worst case 25.1 s for 10 photographed pages; the second reading runs on the first 2 OCR'd pages only. An image-only resume of about 34 clean scanned pages would still reach the 60 s; an optional page cap is an item 83 Part C follow-up.)*
7. **Editable competency profile**: removes the fixed-15 assumptions in shared, zod, tests and check scripts (s14 compares 15 ratings); WSM-03 reuse across item sets must stay explainable.
8. **Status-machine safety on the board**: every drag must go through the existing endpoints; a client-side move table that drifts from `MOVES` would show wrong targets (test mirrors `MOVES`). *(58, Q35: an allowlist checked against `MOVES` and the API routes instead of a mirror.)*
9. **Privacy**: photos, OCR text, consent evidence, email logs are PII; no PII in logs (rule 9), signed URLs only, `public-assets` must never hold applicant files. The Gmail App Password (`SMTP_PASS`) and the Google refresh token are secrets: `.env` and the encrypted column only.
10. **Manuscript load**: new external entity (Google Calendar), Client as a user (59), new stores, many ERD entities; the redraw list grows (Day 10).

## 5. Per-decision summary

| Decision | Size | DB | Depends on |
|---|---|---|---|
| 41 Brevo SMTP + 6-digit code — **built (Dec 2, 2026); dashboard settings: owner** | S | no (Supabase settings) | 42, 55 |
| 42 3-step sign-up + consent evidence — **built (Dec 2, 2026)** | M | yes (`20261205000000_v2_applicant_consent.sql`) | 41, 49 |
| 43 PDF/DOCX/JPG/PNG + OCR + capture check — **built (Dec 3, 2026)** | L | yes (`20261206009500_v2_resume_formats.sql`) | — |
| 44 Review, versions, diff, flag, recompute — **built (Dec 3, 2026)** | L | yes (`20261206011000_v2_applicant_data_versions.sql`) | 43, 45, 49 (50 Part B maps the chips later) |
| 45 Employment history — **built (Dec 3, 2026)** | M | yes (`20261206010000_v2_employment_history.sql`) | 43, 49 (44 later snapshots it) |
| 46 PSGC address — **built (Dec 2, 2026)** | M | yes (`20261205006000_v2_applicant_address.sql`) | — |
| 47 Vacancy cities + location prescreen + job filters — **built (Dec 2, 2026)** | M | yes (`20261206007000_v2_vacancy_cities.sql`) | 46, 51 |
| 48 Profile photo — **built (Dec 2, 2026)** | S | yes (`20261205005000_v2_applicant_photo.sql`) | 49 |
| 49 Confirm on every submit + declaration — **Part A and Part B built (Dec 2, 2026)** | M | uses 42's table (Part B) | 42 |
| 50 Skills bank + alias mapping — **Part A built (Dec 2, 2026); Part B built (Dec 3, 2026)** | L | yes (`20261206000000_v2_skills_bank.sql`; Part B `20261206012000_v2_applicant_skills.sql`) | — |
| 51 Job roles, templates, past postings + System Settings shell — **built (Dec 2, 2026)**; reapply fields with 52 | M | yes (`20261206005000_v2_job_roles_templates.sql`) | 50, 52 |
| 52 Reapply rules (RANK-06) — **built (Dec 2, 2026)**; supersedes decision 5 | M | yes (`20261206009000_v2_reapply_rules.sql`) | 51 |
| 53 Google Calendar + Meet + settings — **built (Dec 5, 2026)** | L | yes (`20261206013000_v2_interviews.sql`) | 55, 49 |
| 54 Editable competency profile — **built (Dec 5, 2026)** | M | yes (`20261206014000_v2_competency_profile.sql`) | 49 |
| 55 Applicant emails, templates, log — **built** (core Dec 2, remainder Dec 6, 2026; HTML email and Retry not built, owner; since decision 73: the whole email is editable) | L | yes (#18 written) | — |
| 56 Score sheet PDF/print — **built (Dec 6, 2026)** | M | no | 44, 45, 48, 54 |
| 57 Reports builder + CSV export (A24) — **built (Dec 6, 2026)** | L | no (`saved_report` cut, A24) | 47, 51 |
| 58 Application board — **built (Dec 6, 2026)** (since decision 71: Board view of Endorsement Management; since decision 74: it also holds Applicant Management's features; since item 81, Dec 16, 2026: the Board view of each vacancy's endorsement page, endorsement stages only, no Board tab, no Applicant Management features) | L | no | 49, 53, 55 |
| 59 Client accounts + client approval — **built (Dec 6, 2026)**, with the client page (A24's data-only cut lifted by the owner) | M | yes (15–16, not applied) | — |
| 60 Full width — **Built (Dec 2, 2026)** | S | no | — |
| 61 Mobile — **built** (shell Dec 2, 2026; table cards Dec 7, Filters sheet and p15 fixes Dec 8, 2026) | M | no | 60, 58, 47 |

Total ≈ 3 S + 10 M + 8 L ≈ **27.5 developer-days** against **8 build days** (§B): see §4 Risk 1. The estimate is from before the cut line (A24), which trims 57, 58 and 59.

## A. All proposed DB changes, grouped into migrations (numbering by plan; **apply in filename order**)

The rows below keep the plan's numbers (#17–#22), which are **not** the apply order. Apply the written files in **filename order**, as listed in `docs/DATABASE_SCHEMA.md` §7 and the HANDOFF (12 files, `20261204010000` … `20261206012000`; applied: unknown, owner to confirm). A new file must sort after the last written one (`20261206012000`).

Each file needs the owner's yes before it is written; the owner applies it in the Supabase SQL Editor; verification queries go into DATABASE_SCHEMA §7.

| # | File (proposed) | Contents | Used from |
|---|---|---|---|
| 17 | ~~`20261204000000_v2_enum_values.sql`~~ → **`20261206015000_v2_client_role.sql`** (renamed, Q36; written Dec 6, 2026, not applied) | `alter type user_role add value 'client'` (alone; Postgres needs it committed before use) | Day 8 (59) |
| 18 | `20261204010000_v2_foundation.sql` (**written Dec 2, 2026; owner yes**) | `email_template` (+ 27 seed rows, RLS, `{client_name}` check); `notification.email_attempts`. *(Smaller than first planned: `email_template_key` and the pending index dropped; `audit_log`, the `system_setting` rows and `public-assets` moved to their first user, see below and decision 55)* | Day 1 |
| 19a | `20261205000000_v2_applicant_consent.sql` (**written Dec 2, 2026; owner yes**) | enum `consent_kind`; `consent_record` (RLS); `user_account.talent_pool_opt_in` (default false, no backfill); `handle_confirmed_auth_user()` replaced (also writes the 3 sign-up consent rows; triggers unchanged) | Day 2 (41, 42, 49 Part B) |
| 19b | `20261205005000_v2_applicant_photo.sql` (**written Dec 2, 2026; owner yes**) | `applicant.photo_path`, `applicant.photo_updated_at` (checks: path format, set together); new private bucket `photos` (2 MB, jpeg/png) | Day 2 (48) |
| 19c | `20261205006000_v2_applicant_address.sql` (**written Dec 2, 2026; owner yes**) | `applicant.province_code, city_code, barangay_code, barangay, zip_code` (ZIP check `^[0-9]{4}$`), index `applicant_city_code_idx` | Day 2 (46) |
| 19d (43) | `20261206009500_v2_resume_formats.sql` (**written Dec 3, 2026; owner yes**; sorts after #20d) | `resume_extraction.extraction_source` (check), `resume_extraction.ocr_confidence` (OCR only, check); bucket `resumes` mime types (PDF, DOCX, JPG, PNG) (decision 43) | Day 5 (43) |
| 19d (45) | `20261206010000_v2_employment_history.sql` (**written Dec 3, 2026; owner yes**; sorts after 19d (43)) | `employment_history` (A11 reason check, `source` resume/applicant, 3 integrity checks), `employment_gap_note` (unique per applicant + gap); RLS on, no policies (decision 45) | Day 6 (45) |
| 19d (44) | `20261206011000_v2_applicant_data_versions.sql` (**written Dec 3, 2026; owner yes; #19d complete**) | enum `data_version_kind`; `applicant.current_data_version_id`; `applicant_data_version` (+ v1 backfill); `application.data_version_id` | Day 6 (44) |
| 20a | `20261206000000_v2_skills_bank.sql` (**written Dec 2, 2026; owner yes**) | `skill_category`, `skill`, `skill_alias`, `job_vacancy_skill` (decision 50 Part A; no seed rows, no `audit_log`) | Day 3 (50 Part A) |
| 20b | `20261206005000_v2_job_roles_templates.sql` (**written Dec 2, 2026; owner yes**) | `job_role`, `vacancy_template`, `vacancy_template_skill`; `job_vacancy.job_role_id, created_from_template_id` (decision 51; no reapply columns, no seed rows) | Day 3 (51) |
| 20c | `20261206007000_v2_vacancy_cities.sql` (**written Dec 2, 2026; owner yes**) | `job_vacancy_city` (decision 47; no backfill: no rows = any location) | Day 4 (47) |
| 20d | `20261206009000_v2_reapply_rules.sql` (**written Dec 2, 2026; owner yes**) | enums `reapply_wait_unit`, `reapply_scope`, `reapply_counts_from`; `company_reapply_rule`; `job_vacancy.reapply_*` (6 columns, defaults = today's rule); `vacancy_template.reapply_*` (5, nullable); `reapply_exception`; `system_setting` row `default_reapply_rule` (decision 52) | Day 4 (52) |
| 20e (50 Part B) | `20261206012000_v2_applicant_skills.sql` (**written Dec 3, 2026; owner yes**) | `applicant_skill`, `unmapped_skill_term` (decision 50 Part B) | Day 6 |
| 20e (rest) | `20261206014000_v2_competency_profile.sql` (**written Dec 5, 2026; owner yes 2026-12-05**; sorts after #21) | `competency_section.default_weight` (+ backfill A 30 / B 30 / C 40, A32, with a guard); `competency_rating.competency_label` (+ backfill, then not null); `audit_log` (moved from #18; 4 checks, index, RLS) | Day 7 (54) |
| 21 | `20261206013000_v2_interviews.sql` (**written Dec 5, 2026; owner yes**; renamed from the planned `20261208000000` so it sorts right after `20261206012000`) | `google_calendar_connection`; `interview_schedule.calendar_event_id, meeting_link_source, calendar_synced_at, reminders_minutes`; `system_setting` rows `calendar_settings`, `interview_default_reminders` (moved from #18) (`saved_report` removed by the cut line, A24) | Day 7 |
| 22 | ~~`20261208010000_v2_client_accounts.sql`~~ → **`20261206016000_v2_client_accounts.sql`** (written Dec 6, 2026, not applied; changed for the client screen, owner yes) | `company_user`; `company.requires_client_approval`; enum `client_approval_status` = **`not_sent | pending | approved | changes_requested`**; `job_vacancy.client_approval_status, client_approval_requested_at, client_approval_decided_at, client_approval_decided_by` (+ a state CHECK); **`vacancy_approval_event`** (append-only: `sent | approved | changes_requested | withdrawn` + reason `edited | archived | flag_off`, the comment) instead of `client_rejection_reason` (needs #17 committed) | Day 8 |

All new tables: RLS on, no policies (rule 6); `updated_at` trigger where mutable; DATABASE_SCHEMA §2–§4 and the ERD updated in the same change.

## B. 10-day build order (Day 1 = first build day)

Each day = one or more tasks (plan → approval → build → tests → lint → changed files). Days 9–10 are reserved.

| Day | Build | Migration applied (after yes) |
|---|---|---|
| 1 | **Foundations**: 60 full width; 61 shell part (bottom tab bar, sheet variant of ConfirmDialog, `100dvh`); 49 shared `useConfirmedSubmit` + `DeclarationDialog` and the confirm on every existing form; 55 core (outbox in `notify()`, Gmail SMTP mailer via nodemailer (A7), worker, footer, templates seeded) | #18 |
| 2 | 41 + 42 sign-up wizard, OTP, consent evidence (**built Dec 2, 2026**, with 49 Part B); 48 profile photo (**built Dec 2, 2026**); 46 PSGC address (data files + geo API + form; **built Dec 2, 2026**) | #19a, #19b, #19c (written); #19d was written on Days 5–6 |
| 3 | 50 skills bank (+ MAT-06 mapping, import; **Part A built Dec 2, 2026**, MAT-06 with 44); 51 job roles + templates + past postings; settings page shell (tabs) (**built Dec 2, 2026**) | #20a, #20b (written), #20c |
| 4 | 47 vacancy cities + RANK-01 location + applicant job filters (**built Dec 2, 2026**); 52 reapply rules (RANK-06, settings tab, vacancy fields, early reapply) (**built Dec 2, 2026**) | #20c, #20d (written), #20e |
| 5 | 43 svc multi-format extraction (EXT-05 OCR, EXT-06 DOCX) + capture check screen (**built Dec 3, 2026**; OCR did not slip) (OCR moves to Day 9 morning if the Tesseract setup slips, A24); 45 svc work-history extraction (EXT-07) (**built Dec 3, 2026**) | — |
| 6 | 44 review extracted data, versions, diff, HR resume history, recompute before interview (**built Dec 3, 2026**); 45 employment history page (**built Dec 3, 2026**) | — |
| 7 | 53 Google Calendar (OAuth, settings tab, schedule page, Meet, .ics, reschedule sync, dashboard Join); 55 templates tab + email log; 54 competency profile page | #21 |
| 8 | 56 score sheet (page + PDF); 57 reports builder + CSV export (no saved reports, no PDF; A24); 58 board, simplified (desktop drag + phone "Move to"; A24); 59 data side only (A24); 61 remaining mobile cards | #17, #22 |
| 9 | 43's OCR in the morning if it slipped from Day 5 (A24). **Full test**: `pnpm test`, `pnpm lint`, `pnpm algo:check` / `algo:map` / `algo:snippets`; edit check scripts (s11–s18, p1–p4 + new `check-v2-*.ps1` for email outbox, reapply, recompute, board moves) — owner runs them on a throwaway reset; manual mobile pass (p15 widths) | — |
| 10 | **Docs and manuscript alignment**: PRD, TRD (env, deps), APP_FLOW (§5 moves, new screens), DATABASE_SCHEMA + ERD, ALGORITHM §2/§4/§5/§8 (EXT-05/06/07, MAT-06, RANK-01, RANK-06, WSM-01 rubric text), UI_REDESIGN v2 rules, USER_GUIDE, FINAL_DESIGN_DECISIONS diagram table (rows 41–61 are already added by each decision's build task, A35; Day 10 only checks them), CHANGELOG v2, HANDOFF; DFD/Use Case/ERD redraw list | — |

Day 8 is overfull and Days 1–7 are tight (≈ 27.5 developer-days of work in 8 days; §4 Risk 1). **Cut line accepted (A24, Dec 2, 2026):** build the **simplest version** of 57 (CSV only, no saved reports, no PDF export; `saved_report` removed from #21), 58 (phone "Move to" + desktop drag, no Undo window on dialog moves), 59 (data only; **#22 stays as listed**, confirmed A33: enum, `company_user`, `company.requires_client_approval`, the `job_vacancy.client_approval_*` columns and the publish guard; the default `false` means no behaviour change until the client UI exists), and move 43's OCR to Day 9 morning if Tesseract setup slips.

## C. Open questions (1–28 answered Dec 2, 2026: §0 A5–A32; 29–36 open, from the Dec 5 audit)

1. **Calendar account**: one agency Google account connected in Settings (p8, "hr.interviews@…", interviewer added as a guest) or each HR's own calendar (decision text "HR's calendar")? *Proposed: one agency account.* **→ Answered: A5.**
2. Is the agency on **Google Workspace** (Internal OAuth app) or consumer Gmail (Testing mode, 7-day tokens, or app verification)? **→ Answered: A6.**
3. **Brevo sender**: can `confiablemanpower.ph` be verified (SPF/DKIM), or use a Brevo-verified single sender? Which address is the no-reply sender? **→ Answered: A7.**
4. **Talent-pool opt-in** (42): if unchecked, does a failed applicant still get a pool entry, and are they skipped by pool matching (RANK-05) and the rematch (RANK-04)? Counted in "Prospect pool" (57)? *Proposed: entry kept for HR, skipped by RANK-05 invitations and the reports' prospect pool; rematch still offered (it is the applicant's own ongoing process).* **→ Answered: A8.**
5. **Location rule** (47): prescreen failure (→ pool, notice) as proposed, or block Apply up front? Old profiles without a PSGC city: must they complete the address before applying? *Proposed: prescreen; address required before the next apply.* **→ Answered: A9.**
6. **PSGC / ZIP data**: OK to use the PSA PSGC publication and a PHLPost ZIP list as committed JSON? NCR as one "Metro Manila" province-level choice? **→ Answered: A10.**
7. **Reason-for-leaving list** (45): proposed Still employed here · End of contract · Better opportunity · Resigned (personal reasons) · Relocation · Health reasons · Company closed / laid off · Other. **→ Answered: A11.**
8. **My Applications** (mockup nav, p15 bottom bar): new page, or the existing My applications card on My Profile? **→ Answered: A12.**
9. **Navigation**: rename "Company Management" → "Company List" (mockups)? New items Application Board, Skills Bank, System Settings; Competency profile reached from Interview Assessment? **→ Answered: A13.**
10. **Who edits** the skills bank, templates, reapply rules, competency profile, email templates and calendar settings: HR and admin, or admin only (mockups show HR Staff)? **→ Answered: A14.**
11. **Report definitions** (57): confirm "Prospect pool" = active, available pool entries by the job role of their last application, and the date field for each report type. **→ Answered: A15.**
12. **Photo and score sheet audience**: the packet (client) gets the photo; the score sheet (with matching/final scores, client name) stays internal to HR — confirm. **→ Answered: A16.**
13. **Client approval** (59): keep `company.requires_client_approval = false` for every company until the client UI exists? Build the "create client account" API now or with the UI? **→ Answered: A17.**
14. **Board columns** (58): the list in 58 OK? "Board settings" button skipped? **→ Answered: A18.**
15. **Packet with a non-PDF resume** (43): DOCX resumes cannot be merged without a converter; OK to add a cover note "Original resume: file.docx" (and embed JPG/PNG as image pages)? Or require HR to download the original separately? **→ Answered: A19.**
16. **"Every application update" emails** (55): only notices that VERA already shows the applicant (not silent system moves like the shortlist refresh)? *Proposed: yes.* **→ Answered: A20.**
17. **Completeness %** (p2 capture check, p3 profile): define the fields counted. *Proposed: equal weight per checklist item shown.* **→ Answered: A21.**
18. Mockup p11 "Avg 4.4 · 88" corrected to WSM-01 (85.00) and 2 dp — confirm. **→ Answered: A22.**
19. Mockup p10 note about "maximum score" replaced (§1) — confirm. **→ Answered: A23.**
20. **Cut line** (§B): accept the simplified 57 / 58 / 59 and the Day 9 fallback for OCR? **→ Answered: A24.**
21. **Mobile number at sign-up** (42): stored in auth metadata and copied to `applicant.contact_number` at Setup — OK? Should the code be sent by SMS later (not planned)? **→ Answered: A25.**
22. **What counts as a version** (44): every profile save (address, mobile) or only resume data (file, skills, work history, education)? p6's diff includes Mobile number → *proposed: every confirmed-data save; recompute only when skills or work history change.* **→ Answered: A26.**
23. Should the applicant be told when an edit changed their matching score (they never see scores today)? *Proposed: no.* **→ Answered: A27.**
24. **Consent/declaration evidence in the DFD**: draw it (D1 flows) or keep it implicit? **→ Answered: A28.**
25. **OCR language**: English only (CLAUDE.md "English PDFs") — confirm; Filipino resumes still refused. **→ Answered: A29.**
26. **Confirm exceptions** (49): Mark all read, filters, search, Save draft — no confirm? *Proposed: confirm only actions that send or change data for someone else or submit a form; Save draft and Mark all read excluded.* **→ Answered: A30.**
27. **New DFD stores**: put the skills bank, templates and saved reports inside D3 / D12, or add D13 Skills Bank and D14 Reports? **→ Answered: A31.**
28. **Default section weights** (54): A 30 / B 30 / C 40 (p10, the worked example) as the backfill? **→ Answered: A32.**
29. **53 / 55 email wording** (audit M8): 53's schedule page and 55's template editor plan merge fields `{applicant_name} {job_title} {date} {time} {interviewer} {meeting_link}` and a template select, but the built templates only wrap the in-app notice (`{title} {message} {first_name} {link}`; owner: no vars column, the JS `TEMPLATES` are the one source of wording). Keep the wrapper and show the composed notice as read-only text, or add per-type merge fields? *Decide in 53's plan.* **→ Answered in 53 (Dec 5, 2026): keep the wrapper; the notice carries the interviewer and the link; read-only preview (53 Status).** *(Decision 73, Dec 12, 2026, owner after the team test: the wrapper is no longer required. HR and the admin edit the whole email; {message} is optional (a warning without it); per-type detail placeholders {job_title} {interview_time} {meeting_link} {interviewer} {document_name} {response_deadline}, read at send time, no vars column, no migration; the JS `TEMPLATES` stay the notice wording and the Schedule interview preview stays read-only (55 Status).)*
30. **53 `.ics` attachment**: the worker sends notification rows, which do not point at an interview. Look the interview up by `application_id` + type at send time, or store the event id on the notification? *Decide in 53's plan.* **→ Answered in 53 (Dec 5, 2026): looked up at send time (savepoint); REQUEST / none / CANCEL rules in 53 Status.**
31. **54 rating reuse after an item is added**: WSM-03 reuse today refuses (422) a source interview that lacks a rating of an active item; once HR adds an item, every older interview lacks it. Reuse the source's own items (the plan's "WSM-03 unchanged"), so the 422 rule changes? *Decide in 54's plan.* **→ Answered in 54 (Dec 5, 2026): the source's own items (grouped by section); the 422 is only "no rating in section X"; every existing score byte-identical (golden tests).**
32. **54 default weights vs templates**: the competency profile's default section weights are "copied into new vacancies", but 51's templates and past-posting copies also carry weights. Order: template / past posting first, else the profile default? *Decide in 54's plan.* **→ Answered in 54 (Dec 5, 2026): yes; copied by the form from `/vacancies/defaults`; each vacancy keeps its own weights.**
33. **54 who edits, and `audit_log` order**: A14 says HR and admin; PRD FR-ADM-04, TRD and APP_FLOW still say admin only (A14 is assumed to win). `audit_log` (#20e rest) is also needed by 55's templates tab: whichever of 54 / 55 remainder is built first adds it. *Confirm in 54's plan.* **→ Answered in 54 (Dec 5, 2026): HR and admin (A14 wins; PRD / TRD / APP_FLOW updated); `audit_log` added by 54's migration (area `competency_profile` written now).**
34. **57 report definitions**: Prospect pool grouped by the job role of the **last** application's vacancy (A15) or the **source** application's vacancy (57 text)? Vacancies made before 51 have no job role: a "No job role" group? The City filter: the vacancy's deployment cities or the applicant's city? *Decide in 57's plan.* **→ Answered in 57 (Dec 6, 2026): the LAST application (latest `applied_at`, ties `application_id desc`, LEFT JOIN LATERAL); a "No job role" group; City = the applicant's city on the profile ("No city on profile"), for every report type (57 Status).**
35. **58 board moves**: the status machine now has system-only moves (`waiting_pool` / `shortlisted` → `below_threshold`, recompute, decision 44). The board's move table must refuse them, so its test cannot simply mirror `MOVES`. *Confirm in 58's plan.* **→ Answered in 58 (Dec 6, 2026): the move table is an allowlist of 13 existing HR actions (each with its existing route), not a mirror of `MOVES`; every other status-machine move is system-only and refused on the board (the shortlist refresh, a recompute below the threshold, the close-out to not_selected / standby, account deactivation, reschedule approval, the final-interview time); `moves.test.js` checks the routes, that nothing forbidden is allowed, and the exact system-only list (a change to `MOVES` fails it).**
36. **59 migration name and a client login**: #17 `20261204000000_v2_enum_values.sql` sorts before the written files and must be renamed (after `20261206012000`, before #22). And until the client UI exists, what does a `client` login see (`STAFF_ROLES` and the web redirect know only admin / hr / applicant)? *Decide in 59's plan.* **→ Answered in 59's plan (Dec 6, 2026):** #17 is `20261206015000_v2_client_role.sql` (after `20261206014000`, before #22 = `20261206016000`); a client login sees only its own page, **Approve job vacancies** (`/client`) and its notifications; `STAFF_ROLES` stays admin / hr, and every other page sends a client to `/client`.
