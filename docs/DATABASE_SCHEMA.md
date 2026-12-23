# VERA — Database Schema

> **Source of truth:** `supabase/migrations/20261006000000_initial_schema.sql`
> If this document and the SQL disagree, the SQL wins. Update both in the same PR.
> Related: [PRD](./PRD.md) · [TRD](./TRD.md) · [APP_FLOW](./APP_FLOW.md)

---

## 1. Conventions

| Rule | Example |
|---|---|
| Table names are **singular** snake_case | `application`, `supporting_document` |
| Primary key is `<table>_id`, type `uuid` (default `gen_random_uuid()`) | `application_id` |
| `user_account_id` **equals** `auth.users.id` (Supabase Auth) | — |
| Timestamps are `timestamptz`, named `*_at` | `created_at`, `verified_at`, `due_at` |
| Every mutable table has `updated_at`, maintained by a trigger | `set_updated_at()` |
| Scores are `numeric(5,2)` on a **0–100** scale | `matching_score = 72.50` |
| Status columns use Postgres **enums** | `application_status` |
| Age is **never stored**; it is computed from `birthdate` | `v_applicant_profile.age` |
| Ranks are **never stored**; they are computed with window functions | see §6 |
| Files live in Supabase Storage; tables store the **path** only | `resumes/<applicant_id>/<uuid>.pdf`; v2 decision 48: `photos/<applicant_id>/<uuid>.jpg` (private bucket `photos`, 2 MB, JPEG / PNG); v2 item 82: `logos/<company_id>/<uuid>.png` (private bucket `logos`, 1 MB, PNG / JPEG / WebP) |
| Schema changes = **new migration file**. Never edit an applied migration | — |

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
  user_account ||--o| applicant : "has profile"
  user_account ||--o| resume_draft : "pending upload"
  applicant ||--o{ resume : uploads
  resume ||--|| resume_extraction : "parsed into"
  applicant ||--o{ supporting_document : uploads
  applicant ||--o{ document_request : "is asked for"

  company ||--o{ job_vacancy : requests
  user_account ||--o| company_user : "client of (v2, decision 59)"
  company ||--o{ company_user : "client accounts"
  job_vacancy ||--o{ vacancy_approval_event : "approval rounds (v2, decision 59)"
  user_account |o--o{ vacancy_approval_event : "acted"
  skill_category ||--o{ skill : "groups (v2, decision 50)"
  skill ||--o{ skill_alias : "also read as"
  job_vacancy ||--o{ job_vacancy_skill : "requires (ordered)"
  job_vacancy ||--o{ job_vacancy_city : "deploys to (v2, decision 47)"
  company ||--o| company_reapply_rule : "reapply rule (v2, decision 52)"
  applicant ||--o{ reapply_exception : "early reapply"
  company ||--o{ reapply_exception : "at client"
  application |o--o{ reapply_exception : "used by"
  skill ||--o{ job_vacancy_skill : "required by"
  job_role ||--o{ vacancy_template : "has templates (v2, decision 51)"
  vacancy_template ||--o{ vacancy_template_skill : "lists (ordered)"
  skill ||--o{ vacancy_template_skill : "used by"
  job_role ||--o{ job_vacancy : "classifies"
  vacancy_template ||--o{ job_vacancy : "started from"
  competency_section ||--o{ competency : groups
  job_vacancy ||--o{ job_section_weight : weights
  competency_section ||--o{ job_section_weight : "weighted in"

  applicant ||--o{ application : submits
  job_vacancy ||--o{ application : receives
  resume ||--o{ application : "snapshot used"
  application ||--o{ application_status_history : logs
  application ||--o| matching_result : scored
  application ||--o{ interview_schedule : "attempts (max 3)"
  application ||--o{ competency_rating : rated
  competency ||--o{ competency_rating : "rated on"
  application ||--o| final_evaluation : "final score"

  job_vacancy ||--o{ endorsement : "batches"
  endorsement ||--o{ endorsement_item : contains
  application ||--o| endorsement_item : "endorsed as"
  application ||--o| post_hiring_details : "if hired"

  applicant ||--o{ talent_pool : "pooled (one active)"
  talent_pool ||--o{ pool_invitation : invited
  job_vacancy ||--o{ pool_invitation : "invites to"

  user_account ||--o{ notification : receives
  user_account ||--o{ consent_record : "gives (v2, decision 42)"
  user_account |o--o{ email_template : "last edited"
  user_account |o--o{ google_calendar_connection : "connected (v2, decision 53)"
  user_account |o--o{ audit_log : "acted (v2, decision 54)"

  applicant ||--o{ applicant_data_version : "versions (v2, decision 44)"
  resume ||--o{ applicant_data_version : "file of"
  applicant_data_version |o--o{ application : "matched on"
  applicant ||--o{ employment_history : "jobs (v2, decision 45)"
  applicant ||--o{ employment_gap_note : "gap notes"
  applicant ||--o{ applicant_skill : "has (v2, decision 50 Part B)"
  skill ||--o{ applicant_skill : "held by"
  applicant_data_version ||--o{ applicant_skill : "built by"
  skill |o--o{ unmapped_skill_term : "mapped to"
```
*`email_template` (v2, decision 55, migration #18) is keyed by `template_key` = `notification.notification_type`; it has no foreign key to `notification`.*
*`applicant` gains two attributes in v2 (decision 48, `20261205005000`): `photo_path`, `photo_updated_at`; no new entity or relationship (the file is in the `photos` bucket).*
*`company` gains one attribute in v2 (item 82, `20261206017000`): `logo_path`; no new entity or relationship (the file is in the `logos` bucket).*
*`applicant` gains five more (decision 46, `20261205006000`): `province_code`, `city_code`, `barangay_code`, `barangay`, `zip_code`. The PSGC lists are reference JSON in the API (`apps/api/data/psgc/`), not tables, so no new entity.*
*`google_calendar_connection` (v2, decision 53, `20261206013000`) is one row (`connection_id = 1`): the agency's Google account; `connected_by` → `user_account` (set null).*
*`audit_log` (v2, decision 54, `20261206014000`) records who changed a shared setting (`actor_id` → `user_account`, set null); `entity_id` is text (an item id or a section code), with no foreign key.*
*`company_user` (v2, decision 59, `20261206016000`) links a client account (`user_account.role = client`) to its one company (pk = `user_account_id`, cascade; `company_id` restrict; `created_by` set null). `vacancy_approval_event` is the append-only history of the client approval rounds (`job_vacancy_id` cascade; `actor_id` → `user_account`, set null).*
*v2 attributes on existing entities: `company.requires_client_approval`, `job_vacancy.client_approval_status`, `client_approval_requested_at`, `client_approval_decided_at`, `client_approval_decided_by` → `user_account` (set null) (59); `competency_section.default_weight`, `competency_rating.competency_label` (54); `interview_schedule.calendar_event_id`, `meeting_link_source`, `calendar_synced_at`, `reminders_minutes` (53); `resume_extraction.extraction_source`, `ocr_confidence` (43); `applicant.current_data_version_id`, `application.data_version_id` (44); `user_account.talent_pool_opt_in` (42); `job_vacancy.job_role_id`, `created_from_template_id` (51) and the six `reapply_*` columns (52); `notification.email_attempts` (55).*

---

## 3. Table reference

### 3.1 Accounts

**`user_account`** — one row per Supabase Auth user, created by trigger **only after the email is confirmed**.
- `role` ∈ `admin | hr | applicant | client`. Set from `auth.users.raw_app_meta_data.vera_role` (only the service role can write app_metadata). Default `applicant`. *(v2, decision 59, `20261206015000_v2_client_role.sql`: `client` = a client company's account, made only by HR / admin in User Management → Client accounts; it is never staff.)*
- `auth_provider` ∈ `email | google`. `full_name` is for staff. *(v2, decision 42 owner change 2: sign-up sends no names, so applicants' `full_name` stays null, as in v1.)*
- *v2, decision 42 / A8 (migration `20261205000000_v2_applicant_consent.sql`):* **`talent_pool_opt_in boolean not null default false`**, the applicant's current talent-pool choice (sign-up box, then the My Profile toggle). RANK-05 pool invitations go only to `true`. Existing accounts: false.

**`consent_record`** (v2, decisions 42 / 49 Part B) — append-only consent evidence.
- **Columns:**
  - `consent_record_id` pk; `user_account_id` → `user_account` **on delete cascade**;
  - `kind consent_kind` (`privacy_notice | terms | talent_pool | profile_declaration`); `granted boolean`;
  - `document_version` (1–20, e.g. `1.0`); `consent_text_hash` (sha-256 hex of the text shown, from `@vera/shared` `legal.js`);
  - `source` ∈ `signup | profile | apply`; `user_agent` (≤ 500); `ip_address inet` (null from the trigger); `created_at`.
  - Index `(user_account_id, kind, created_at desc)`. RLS on, no policies.
- **Writers:**
  - the auth trigger at email confirmation (3 rows, source `signup`: privacy notice, terms, talent pool);
  - `PATCH /api/applicant/consents/talent-pool` (`talent_pool`, source `profile`);
  - profile confirm / save (`profile_declaration`, `profile`) and apply (`profile_declaration`, `apply`), each in the same transaction as the change.
- **Trigger:** `handle_confirmed_auth_user()` keeps its account insert (role from `app_metadata.vera_role`, provider, `full_name`, `on conflict do nothing`). It adds the consent rows only when it created the account and the metadata has a `consent` object. All reads are defensive (no failing cast), so a crafted payload never blocks a confirmation.
- No `username` / `password_hash`: Supabase Auth owns credentials.
- *Decision 39-4 (Oct 25, 2026; migration `20261025000000_account_deactivation_reason.sql`):* **`deactivation_reason text null`**: HR's reason while an **applicant** account is inactive (set by Deactivate on Applicant Management, null again on Activate; HR / admin only, never sent to the applicant; length 5–500 checked by zod, no DB constraint). The migration backfilled it from the active (else latest) `talent_pool.remarks` of applicants inactive at the time and cleared those remarks, so the reason has one home. Staff accounts do not use it.

**`company_user`** (v2, decision 59, `20261206016000_v2_client_accounts.sql`) — the one company of a client account.
- **Columns:** `user_account_id` pk → `user_account` **on delete cascade**; `company_id` → `company` **on delete restrict** (index `company_user_company_idx`); `created_by` → `user_account` (set null); `created_at`. RLS on, no policies.
- One company per client account; the company never changes (to move a client, deactivate the account and add a new one).
- The API checks `user_account.role = client` together with the row: a client account without a row (an orphan, USER_GUIDE §7) is refused on every client route (403) and is not listed. After a client account is created: `select count(*) from company_user cu join user_account u using (user_account_id) where u.role <> 'client'` returns 0.

### 3.2 Applicant side

**`applicant`** — the confirmed profile. Created only when the applicant confirms the auto-filled card.
- Fields: names, `suffix`, `contact_number`, `birthdate`, `gender`, `height_cm` (optional), `address_line`, `city` (municipality), `province`, `education_level`.
- Age: `v_applicant_profile.age`.
- *v2, decision 46 (migration `20261205006000_v2_applicant_address.sql`):* the address is **`address_line`** (house number / street, typed) + **`province_code`**, **`city_code`**, **`barangay_code`** (PSGC 10-digit codes chosen from the dropdowns) + **`barangay`** (name) + **`zip_code`** (4 digits, typed; check `applicant_zip_code_format`). Index `applicant_city_code_idx` (decision 47 matches vacancy cities on it).
  - `city`, `province` and `barangay` hold the **names written by the API from the codes** (`apps/api/data/psgc/`, PSA PSGC 3Q 2026); a name sent by the client is ignored.
  - **`province_code` is VERA's placement, not always a PSGC parent:** for NCR it is the synthetic **`1300000000` "Metro Manila"** (A10); for highly urbanized and other independent cities (18, e.g. Angeles, Cebu City, Lucena, Isabela City) it is the **geographic** province from `scripts/psgc-independent-cities.json` (VERA's owner-approved mapping), although PSGC places those cities outside any province; for the BARMM Special Geographic Area it is `1999900000` "Special Geographic Area (BARMM)". `city_code` and `barangay_code` are always real PSGC codes.
  - Older profiles have the codes null: the API refuses apply (400 `ADDRESS_INCOMPLETE`) until they are set (A9). **`v_applicant_profile` does not include these columns** (same reason as the photo below): readers join `public.applicant` (apply check, HR review sheet, printable endorsement).
- *v2, decision 48 (migration `20261205005000_v2_applicant_photo.sql`):* **`photo_path text null`** (the profile photo in the private Storage bucket `photos`, `<applicant_id>/<uuid>.jpg|png`, checked by `applicant_photo_path_format`) and **`photo_updated_at timestamptz null`** (when it was uploaded). Both are null (no photo, initials shown) or both are set (`applicant_photo_set_together`). The API replaces the file first, then the row under a row lock, and removes the old file after COMMIT; the browser only ever gets 10-minute signed URLs. **`v_applicant_profile` does not include these columns** (it expanded `a.*` when it was created and was not recreated): queries that need the photo join `public.applicant` (e.g. the printable endorsement).

**`resume_draft`** — holds an uploaded PDF + svc extraction between *upload & parse* and *confirm*. One row per user, replaced on every parse, deleted on confirm. Used for first setup **and** resume replacement.

**`resume`** — the applicant's resume versions. Exactly **one** `is_current = true` per applicant (partial unique index).
- Replacing *(Phase 4, decision 16, `resumes.service.replaceResume`)*: the old resume always gets `is_current=false, archived_at=now()` (row and file kept); the new one is inserted with its `resume_extraction` in the same transaction.
- *v2, decision 44 (amends the next point):* while an application is `waiting_pool` / `shortlisted`, a replace is a data version (upload) that recomputes its matching and makes the new file `application.resume_id` (pending, "New resume, needs verification"); from the interview on the application keeps its resume. *(Audit M2(a), Dec 5, 2026: skills or work-history edits that change the matching input are also refused while an offer or invitation is pending; `domain/dataVersions.js`.)*
- Replacement is **allowed during active applications**: every `application.resume_id` keeps pointing at the resume it was sent with, and HR screening, verification, interview scheduling and reused-ratings checks read **that** resume (`screening.repository.js` → `findApplicationResume`). New applications, pool matching and rematch read the current resume. Blocked while the applicant has a pending `pool_invitation` (rematch offer or job invitation), which stores matching from the current resume.
- A new resume starts with `verification_status = 'pending'` (verification reset). Verification stays per resume row, so verifying an archived resume for its application never touches the new one.

**`applicant_skill`** *(v2, decision 50 Part B; migration `20261206012000_v2_applicant_skills.sql`)* — applicant N–M skill.
- **Columns:** `applicant_id`, `skill_id` (both cascade), `data_version_id` (the version that built it, cascade); primary key `(applicant_id, skill_id)`.
- **Contents:** the bank skills (MAT-06 name or alias hits) of the applicant's latest version that **built the skill list** (confirm, resume replace; Review extracted details until decision 66 removed it, Dec 12, 2026).
- **Rebuilt** on each such version. Profile and employment saves leave it as it is. **Never retroactive** (no backfill; HR's bank edits do not touch it).
- **Read by:** the Skills Bank counts and "Applicants with this skill", and Applicant Management `?skillId=`. It is never matching input.
- *(v2, item 79, Dec 16, 2026; no schema change)* **Also read by** the applicant job list and job detail (`public-vacancies.repository.js`, joined to `job_vacancy_skill` by the signed-in user's `user_account_id`): **Recommended for you** first, "Matches N of M required skills", the job page's checks. Display and order only, never matching input. Because it is MAT-06 of the applicant's current version, the recommendation is **not retroactive**, like MAT-06: an alias added after an applicant's upload counts from their next upload. An applicant whose only version is the pre-bank backfilled v1 has no rows: no Recommended group, and no "Upload a resume…" line either (that version has skills).

**`unmapped_skill_term`** *(v2, decision 50 Part B)* — resume skill terms no bank name or alias matched.
- **Columns:**
  - `term` (primary key; normalized: EXT-02, trimmed, lowercase; ≤ 100), `display_term` (as first written);
  - `occurrences` (+1 when a version holds the term and the applicant's previous version did not);
  - `status` (`new` | `mapped` | `ignored`), `mapped_skill_id` (on delete set null);
  - `first_seen_at` / `last_seen_at`.
- **Review terms:** map (the display term becomes the skill's alias, 50A rules), add as a new skill, or ignore.
- **Status changes:** a `mapped` term seen unmapped again (its alias removed) goes back to `new`; `ignored` stays.

**`applicant_data_version`** *(v2, decision 44; migration `20261206011000_v2_applicant_data_versions.sql`)* — applicant 1–N, resume 1–N.
- **One row per confirmed save:** `version_number` (unique per applicant), `kind` (`data_version_kind`: `upload` = a new file, `edit` = corrected data), `resume_id` (NO ACTION, checked at statement end), `created_by`, `created_at`.
- **`snapshot`:** the profile card, the skills (null = a backfilled v1 not reviewed yet: the resume's phrases), the employment history and gap notes, the resume, and `matchBasis`.
- **`match_sections`:** the exact sections svc `/match` receives. Unedited data = `resume_extraction.sections` byte for byte.
- **`changed_fields`:** field keys changed vs the previous version.
- **Links:** `applicant.current_data_version_id` = the latest version (on delete set null); `application.data_version_id` = the version its matching used (NO ACTION; null = before decision 44).
- **Recompute (A1):** a version whose `match_sections` differ, while the application is `waiting_pool` / `shortlisted`, replaces `matching_result` (`computed_at`), sets `data_version_id` (and `resume_id` for a new file) and re-checks the threshold.
- **Computed flags, not stored:** "Changed after interview scheduled" = a version newer than the application's first `interview_schedule.created_at`; "New resume, needs verification" = the application's resume was uploaded after `applied_at` and is `pending`.

**`employment_history`** *(v2, decision 45; migration `20261206010000_v2_employment_history.sql`)* — applicant 1–N: the applicant's jobs (live data; each save is snapshotted in `applicant_data_version`, decision 44).
- **Job:** `job_title`, `employer` (`''` allowed only for a resume row not yet corrected); `start_month` / `end_month` (dates on the 1st; `end_month` null = current job, `end_month ≥ start_month`); `duties`.
- **Reason:** `reason_for_leaving` (A11: `still_employed`, `end_of_contract`, `better_opportunity`, `resigned_personal`, `relocation`, `health`, `company_closed`, `other`; `still_employed` only when `end_month` is null); `reason_detail` ≤ 500.
- **`source`:** `resume` = pre-filled at Setup from the svc's `workHistory` (EXT-07), kept when the applicant edits the row; `applicant` = added on My Profile.
- **Order and stamps:** `sort_order`; `created_at` / `updated_at` (`set_updated_at`).
- **Writes:** the API sets the reason rule (a previous job needs one of the 7 other reasons) and saves the whole list with the declaration (`consent_record`, source `profile`).

**`employment_gap_note`** *(v2, decision 45)* — applicant 1–N: `gap_start` / `gap_end` (first / last month of a gap of ≥ 2 months between jobs) and `note` (1–500), unique per applicant + gap. Replaced on each save; a note must match a gap of the saved jobs.
- Neither table is part of any score.
- HR reads both on the review sheet; the client packet never does. *(Item 92, Dec 24, 2026: the packet is removed. The score sheet PDF HR sends the client shows the jobs and reasons for leaving of the data version at the first interview (`applicant_data_version`; the live `employment_history` rows only when the applicant has no version); gap notes are not on it. No schema change.)*

**`resume_extraction`** — 1:1 with `resume`. Stores `standardized_text`, `sections` (jsonb), `skills_text`, `experience_text`, `years_experience`, `extracted_profile` (for audit of the auto-fill), `warnings`. Matching runs from this row, so the PDF is never re-sent to the svc. *(v2, decision 44: matching now runs from `applicant_data_version.match_sections`; for unedited data that is this row's `sections`, byte for byte.)* *(Item 83, Dec 16, 2026: `extracted_profile` (jsonb, the svc's `profile`) now also holds `barangay` and `zipCode` (`""` when not found) for extractions made from then on, and `extractor_version` is `1.3.0`. No migration: it is the same jsonb column; older rows keep their 13 keys. It is still only the audit of the auto-fill, never read by matching.)* *(Item 83 Part B, Dec 16, 2026: no schema change. Extractions made from then on store `extractor_version` `1.4.0`; `extracted_profile` keeps the same 15 keys. The layout hints (font sizes, positions, label pairs) are never stored. For an OCR'd file, `ocr_confidence` is the summary of the reading OCR kept (after the cleanup and, for a low-confidence page, the surer of the second readings).)*
- *v2, decision 43 (migration `20261206009500_v2_resume_formats.sql`):* **`extraction_source`** = how the text was read:
  - `pdf_text`: the PDF's text layer; every extraction before 43; the default.
  - `docx`.
  - `ocr`: Tesseract on a JPG / PNG, or on any scanned page of a PDF. A mixed PDF is `ocr`.
- **`ocr_confidence`** = `{ meanConfidence, lowConfidenceWords: [{ text, confidence, page, line }] }`, OCR only. The check `resume_extraction_ocr_check` refuses it with any other source.
- **`resume.mime_type`** (existing) is written from the stored file's type: `application/pdf`, the DOCX type, `image/jpeg` or `image/png`.
- The **`resumes`** bucket accepts those 4 types; **`documents`** stays PDF only.

**`supporting_document`** — per applicant (not per application), so verification carries across applications. `document_type` cannot be `resume`. **Types written (decision 29, no migration):** only `certificate`, `diploma`, `other`; the API's zod schema refuses the older enum values, which stay in the enum unused (§4). Re-upload: the old row gets `is_current=false, replaced_at`. **Delete rule (Oct 19, decision 28; no migration):** in the same upload transaction, after the request fulfilment, the replaced row is **deleted** when it is still `pending` (HR never verified or rejected it) and **no foreign key references it**. Every FK to `supporting_document` is checked explicitly in `documents.repository.js → deleteUnusedDocuments`: `application_document.supporting_document_id` (on delete restrict), `document_request.target_document_id` and `document_request.fulfilled_document_id` (both on delete **set null**, so the database alone would not stop the delete). A new FK to this table must be added to that check. Otherwise the row stays (not current, hidden from the applicant). Its storage file is removed after the commit (a failure is logged with ids, never rolled back).
- **Verification is stored per applicant document** (`resume`, `supporting_document`), never per application or vacancy: a document verified once stays verified for every later application (rating reuse, rematch) until the applicant re-uploads it, which starts the new row at `pending` (FR-DOC-04).
- **Fully verified** (FR-SCR-06, S12): the application's resume (`application.resume_id`; decision 16 — the current one for every application made since the last replacement) and every current supporting document are `verified` and no `document_request` of the application is `pending`. There is no per-vacancy list of required types; HR requests anything missing (`apps/api/src/domain/verification.js` → `isFullyVerified`).
- **"New upload to verify"** (S12 marker for HR): a current document that is `pending` and either replaced an earlier copy (same type; for certificate/other the same label) or fulfilled a request (`screening.repository.js` → `NEW_UPLOAD`).

**`application_document`** *(Phase 4, decision 16, `20261021010000`)* — the supporting documents the applicant chose to attach when applying: `(application_id, supporting_document_id)` primary key, `attached_at`. Application deleted → links deleted (cascade); a linked document is never deleted (restrict; the Oct 19 re-upload delete skips linked rows). Only records what was sent with the application; verification stays per document (above). RLS on, no policies.

**`document_request`** — HR asks for a document or a new copy, with a mandatory `reason` and a `due_at` = now + `system_setting.response_deadline_days`. `document_type='resume'` means resume re-upload *(still not requestable by HR: the applicant replaces the resume in My Documents (decision 16), and the request flow was not extended)*. HR requests only `certificate`, `diploma`, or `other` (decision 29, same zod gate). A request aimed at a copy marks that copy `reupload_requested`. Uploading the requested type fulfils it (`fulfilled_document_id`). *Sprint:* no automatic expiry; after the deadline HR drops manually (FR-SCR-05).

### 3.3 Companies and vacancies

**`company`** — client company (name, industry, description, website) + contact person (name, position, email, number). Name unique (case-insensitive).
- *v2, decision 59 (`20261206016000`):* **`requires_client_approval boolean not null default false`**: the company's vacancies need its client's approval before they are published (HR's "Requires client approval" in the company drawer). Every existing company is `false`. Turning it off takes back every draft of the company that is pending or approved (one `withdrawn` event each, reason `flag_off`), in the same transaction.
- *v2, item 82 (migration `20261206017000_v2_company_logo.sql`; owner yes Dec 16, 2026):* **`logo_path text null`**: the company logo in the private Storage bucket `logos` (1 MB; PNG, JPEG or WebP), `<company_id>/<uuid>.png|jpg|webp`, checked by `company_logo_path_format`; null = no logo, the initials avatar is shown. Every existing company has no logo. HR and the admin upload, replace and remove it in the company window; the API stores the new file first, then sets the path under the company row lock (removing the new file if that write fails), and removes the old file after COMMIT. The browser only ever gets 10-minute signed URLs, and only on staff routes and the company's own client route. **Rule 4: no applicant route, email, notification or printable page reads `logo_path`.** No `logo_updated_at`: `company.updated_at` (trigger `set_updated_at`) already moves when the path changes, and every signed URL is new.

**`competency_section`** — the 3 Competency Profile sections: `section_code` A (Communication and Interpersonal Skills), B (Personal Effectiveness Skills and Traits), C (Job Specific Skills and Experience). *(migration 20261007000000, S9b)*

*v2, decision 54 (migration `20261206014000_v2_competency_profile.sql`):* **`default_weight numeric(5,2) not null default 0`** (check 0–100, `competency_section_default_weight_check`): the section's default weight, copied by the vacancy form into a new vacancy unless a template or past posting brings its own (V2 Q32); backfilled **A 30 / B 30 / C 40** (A32, with a guard that refuses anything but 3 sections totalling 100). The total of 100 is checked by the API. The 3 sections themselves stay fixed (code and name).

**`competency`** — the 15 Competency Profile **items** (`section_id`, `sort_order`): A = Oral Communication/Listening, Co-Worker Relations/Teamwork, Customer Relations; B = Problem Solving, Time Management, Quality, Initiative and Perseverance, Personal Integrity, Adaptability, Stress Tolerance, Self-Development, Commitment; C = Experience, Education / Training, Technical Skills. Seeded by the migration and `supabase/seed.sql`.
- *v2, decision 54:* those 15 are the **seed default**. HR and the admin edit the profile (`PUT /api/admin/competency-profile`): rename (`competency_name`), add (a new row), remove (`is_active = false`, never a delete: ratings keep it) and reorder (`sort_order`); each section keeps 1–20 active items; `section_id` never changes (an item cannot move to another section, so reused ratings keep their section). `competency_name_key` (unique on `lower(competency_name)` over every row, removed ones included) means a removed item's name is never reused (API 409); renames run in two steps (`'~tmp:' || competency_id`, then the names) so a swap never trips it.

**Skills bank** *(v2, decision 50 Part A, migration `20261206000000_v2_skills_bank.sql`; HR and admin, A14)*:
- **`skill_category`**: `name` (1–60, unique ignoring case, `skill_category_name_key`), `sort_order`. A category in use cannot be deleted (`skill` → `on delete restrict`); there is no category delete in the app.
- **`skill`**: `name` (1–100, unique ignoring case, `skill_name_key`), `skill_category_id`, `is_active` (an inactive skill stays on the vacancies that use it but is not offered for new picks), `created_by` → `user_account` (set null).
- **`skill_alias`**: "Also read as" resume wording (1–100, unique ignoring case across the bank, `skill_alias_alias_key`); deleted with its skill (cascade). Used to read resumes in Part B (MAT-06, decision 44).
- **`job_vacancy_skill`** `(job_vacancy_id, skill_id)` pk + `sort_order`: the vacancy's required skills in the chosen order. `job_vacancy` → cascade; `skill` → **restrict** (`job_vacancy_skill_skill_fk`): a used skill cannot be deleted, only deactivated.
- **Rules the database alone cannot hold** (checked by `skills.service.js` under `pg_advisory_xact_lock(hashtext('vera.skills_bank'))`): wording is never a skill name (its own included), and a skill is never named like existing wording.
- No seed rows: HR adds skills or uses Import list; `seed:demo` adds "Retail" and the 8 demo skills (insert-only). RLS on, no policies.
- Part B (built Dec 3, 2026, migration #20e `20261206012000_v2_applicant_skills.sql`): `applicant_skill`, `unmapped_skill_term` (§3.2).

**Reapply rules** *(v2, decision 52, migration `20261206009000_v2_reapply_rules.sql`; supersedes decision 5; RANK-06)*:
- **The rule** has four parts:
  - wait: `*_wait_value` 1–120, `*_wait_unit` `month` | `year`;
  - applies to (`reapply_scope`): `any_failed` | `not_hired_or_training_failed` | `not_hired` | `all_previous` (every finished application, failed or neutral);
  - counts from (`reapply_counts_from`): `result_date` = `status_changed_at` | `application_date` = `applied_at`;
  - allow one early reapply.
- **Default:** `system_setting` `default_reapply_rule` (jsonb `{waitValue, waitUnit, appliesTo, countsFrom, allowEarly}`; 1 year, any_failed, result_date, false).
- **`company_reapply_rule`:** one row per client (cascade). No row means the default rule.
- **`job_vacancy.reapply_*`:** the vacancy's own copy, written by the API when a draft is saved.
  - It is the client's current rule, or HR's override (`reapply_rule_overridden` true).
  - The column defaults (1 / `year` / `any_failed` / `result_date` / false / false) are the old 1-year rule, so every vacancy made before 52 behaves exactly as before.
  - Locked after publishing.
- **`vacancy_template.reapply_*`:** an optional rule. All five are set, or all null (check `vacancy_template_reapply_check`).
- **`reapply_exception`:** HR's early reapply for an applicant at a client.
  - Columns: reason 5–500, `granted_by` (restrict), `used_at`, `used_application_id`.
  - At most one unused per applicant and client (`reapply_exception_open_key`, a partial unique index).
  - The next application to that client sets `used_at`, in the application's transaction.
- RLS on, no policies.

**`job_vacancy_city`** *(v2, decision 47, migration `20261206007000_v2_vacancy_cities.sql`)*: a vacancy's deployment cities.
- **Columns:** `job_vacancy_id` (cascade) + `city_code` (primary key), `city_name`, `province_code`, `province_name`.
  - The codes are 10-digit PSGC codes from decision 46. The names are written by the API from the PSGC data, never from the client.
  - The province is the geographic one, as on `applicant.province_code` (VERA's HUC mapping; Metro Manila = `1300000000`).
  - Index on `city_code`.
- **No rows = any location** (every vacancy made before 47).
- **RANK-01** compares `applicant.city_code` with this list. The applicant job list filters and counts by it; an any-location vacancy matches every location filter.
- Written with the vacancy (create, draft edit) in one transaction and locked after publishing. RLS on, no policies.

**Job roles and vacancy templates** *(v2, decision 51, migration `20261206005000_v2_job_roles_templates.sql`; Settings → Job roles and skills; HR and admin, A14; DFD store D13, A31)*:
- **`job_role`**: `name` (1–100, unique ignoring case, `job_role_name_key`), `is_active`, `created_by` → `user_account` (set null). No delete in the app: a deactivated role is not offered for new vacancies or templates, and the ones that use it keep it.
- **`vacancy_template`**: a job role's reusable posting.
  - Columns: `job_role_id` (restrict), `name` (1–100, unique per role ignoring case, `vacancy_template_name_key`), `job_description` / `key_responsibilities` (≤ 5000), `experience_requirement` (≤ 3000), `min_education_level`, `section_weights` (jsonb object `{"A":30,"B":30,"C":40}`; total 100 checked by the API), `usage_count` (≥ 0), `is_active`, `created_by`.
  - **There is no column for a company, slots or a status**, so none can be stored.
  - The reapply fields come with decision 52.
- **`vacancy_template_skill`** `(vacancy_template_id, skill_id)` pk + `sort_order`: the template's bank skills in order. The template → cascade; `skill` → **restrict** (`vacancy_template_skill_skill_fk`). A skill used by a template cannot be deleted either: the Skills Bank counts vacancies and templates.
- No seed rows: `seed:demo` adds the job roles "Cashier" and "Store Crew" (insert-only). RLS on, no policies.

**`job_vacancy`** — the manpower request as a posting.
- *v2, decision 51:* **`job_role_id`** → `job_role` (restrict, index `job_vacancy_job_role_idx`).
  - The API requires it on every new vacancy and every draft save: an active role, or the draft's own role if it was deactivated later.
  - It is null for vacancies made before 51 and locked after publishing. Decisions 47 (filters) and 57 (reports) group by it.
- *v2, decision 51:* **`created_from_template_id`** → `vacancy_template` (set null): the template the vacancy started from (null = blank or a past posting).
  - It is written on create only. The template's `usage_count` goes up by 1 in the same transaction.
- `deployment_location` is written by the API from the deployment cities (decision 67).
- *v2, decision 50 Part A:* `required_skills` is **written by the API from the chosen bank skills** (their names in order, one per line), so the matching input keeps its format. Vacancies made before the bank keep their typed text and have no `job_vacancy_skill` rows ("Not linked to the bank"); a draft must pick from the bank on its next save, and after publishing the skills stay locked as before.
- Matcher inputs: `required_skills` (one per line), `experience_requirement` (title on line 1, duties after). `min_years_experience` is **unused since decision 11** (Oct 13, 2026: no minimum years; never read or written by the API, keeps its default 0) and is kept only so a rollback to the pre-team-test tag still runs; it is dropped in the final cleanup migration after the last clone rehearsal (ROADMAP).
- Prescreen (hard filters): `min_age`, `max_age`, `gender_requirement`, `min_education_level`, `min_height_cm`.
- Pipeline config: `slots_needed`, `shortlist_per_group` (**generated** = slots × 2), `application_cap` (≥ slots × 4), `endorsement_count` (≥ slots), `matching_threshold` (default 40), `passing_score`.
- `status` ∈ `draft | open | closed | endorsing | filled | archived`. Applicants only see `open`; they never see `company`.
- *v2, decision 59 (`20261206016000`):* the **current** client approval state, written together with `vacancy_approval_event` under the vacancy lock:
  - **`client_approval_status client_approval_status not null default 'not_sent'`** (`not_sent | pending | approved | changes_requested`); `client_approval_requested_at`, `client_approval_decided_at` (timestamptz) and `client_approval_decided_by` → `user_account` (set null).
  - CHECK `job_vacancy_client_approval_check`: `not_sent` = all three null; `pending` = requested set, decision null; `approved` / `changes_requested` = requested and decided set.
  - Partial index `job_vacancy_client_approval_idx (company_id, client_approval_status) where client_approval_status <> 'not_sent'` (HR badges, the client's tab counts).
  - Publish of a draft whose company requires approval needs `approved` (409 "Waiting for client approval."). A take-back (draft edited in a client-visible field, archived, or the company flag turned off) resets a pending or approved draft to `not_sent` with the times cleared. Templates and past postings never carry the state.
- *Phase 3 (decision 17, `20261020010000`):* `pool_matched_at` (timestamptz, the last pool-matching run finished) and `pool_match_summary` (jsonb `{ invited, skipped, failed, finishedAt }`), written by the background run after a publish or **Run pool matching again** (TRD §6.3).

**`vacancy_approval_event`** (v2, decision 59, `20261206016000`) — append-only history of client approval rounds (the API only inserts; no route updates or deletes a row).
- **Columns:** `approval_event_id` pk; `job_vacancy_id` → `job_vacancy` (cascade); `action` text (CHECK `vacancy_approval_event_action_check`: `sent | approved | changes_requested | withdrawn`); `withdraw_reason` text (CHECK `vacancy_approval_event_reason_check`: `edited | archived | flag_off` on `withdrawn` only, else null); `comment` text (CHECK `vacancy_approval_event_comment_check`: required 5–1000 on `changes_requested`, optional 1–1000 on `approved`, null otherwise); `actor_id` → `user_account` (set null: HR for sent / withdrawn, the client for approved / changes_requested); `created_at`.
- Index `vacancy_approval_event_vacancy_idx (job_vacancy_id, created_at desc)`. RLS on, no policies.

**`job_section_weight`** — one row per vacancy × section with `weight` (%, 0–100; 0 allowed). A **deferred constraint trigger** enforces that a vacancy's weights total exactly 100 (or 0 while a draft has none). The API additionally requires 100 before publishing and stores all 3 sections once any weight is set. Replaces `job_competency` (dropped in S9b; old weights were summed into sections).

### 3.4 Pipeline

**`application`** — one per applicant × vacancy (**unique**, so no re-applying).
- **One ongoing application per applicant** (BR-17, migration 20261008000000): partial unique index `application_one_ongoing_per_applicant` on `applicant_id` where the status is ongoing (`waiting_pool` … `endorsed`) or `hired`. The API checks first; the index stops simultaneous applies.
- `applicant_type` from the radio button; `resume_id` = the resume used at apply time.
- `application_source` = `direct | talent_pool | rematch` (talent_pool = applied through an invitation; `rematch` added in 20261010000000 for S17's accepted rematch offers, which start at `for_endorsement` and never occupy a shortlist slot: RANK-02 leaves them out of the occupied count, BR-23). `source_application_id` is not used for rating reuse; reuse is recorded on `final_evaluation.ratings_source_application_id` (BR-21).
- `verification_started_at` locks the applicant's shortlist slot (§6.2): set once (`where verification_started_at is null`) by HR's **first** verify, reject, or document-request action on that application (FR-SCR-03). A locked slot = `status = 'shortlisted' and verification_started_at is not null`; the shortlist refresh never displaces it. An applicant whose documents were already verified stays unlocked until HR acts.
- `action_due_at` is the deadline for the applicant's pending action on the application itself (endorsement confirmation). Document requests, interviews, and invitations carry their own deadlines. *Decision 37B (Oct 24, 2026; **no migration, no ERD change**): the endorsement is no longer confirmed, so `action_due_at` is never written any more (Notify moves `passed → for_endorsement` directly) and the API no longer reads it; the column stays (old rows; the close-out still clears it). `passed_awaiting_confirmation` occurs only on old rows; `archived` now means "removed from the endorsement by HR" (neutral; decision 39-3: removed at the final interview). The new notification types `endorsement_notice` / `endorsement_removed` need no migration (`notification_type` is text).*
- Every status change is written to **`application_status_history`** by trigger. The API sets `SET LOCAL vera.actor_id = '<uuid>'` per transaction so `changed_by` is recorded (null = system job).

**`matching_result`** — 1:1 with application. `matching_score` (0–100), sub-scores, matched/missing skills, `weights` used (`{"skills":1,"experience":0}` for first-time, `{"skills":0.5,"experience":0.5}` for experienced), `model_name`.

**`interview_schedule`** — one row per attempt; `attempt_number` 1–3 (original + max 2 reschedules). Only one open attempt per application (partial unique index `interview_one_open_per_application`; the API turns a violation into 409). `meeting_link` required (online only). `confirm_due_at` default now + 3 days.
- *Sprint (S13):* the API sets `confirm_due_at` = min(now + `response_deadline_days`, `scheduled_at`); HR's **Edit time** updates the open attempt in place (`attempt_number` stays 1 while reschedule requests are deferred); Mark no-show sets `expired` (unconfirmed) or `no_show` (confirmed). Status parameters are cast to `public.interview_status` in SQL.
- *Decision 37 (Oct 24, 2026; **no migration, no ERD change**):* interviews are **notify only**. A new attempt is inserted with `status = 'confirmed'` (= the interview is set; existing enum value reused) and the application moves `shortlisted → interview_confirmed`; `confirmed_at` stays **null** (the applicant never confirmed). `confirm_due_at` stays NOT NULL but is **no confirmation deadline** any more: Schedule, Edit time and an approved reschedule write the interview time into it, and no query treats it as a deadline (the applicant status panel no longer reads it; the applicant list no longer returns it; Mark no-show on a set attempt uses `scheduled_at` only). `pending_confirmation` and `interview_scheduled` remain only on old rows (their old no-show rule still reads `confirm_due_at`).
- *v2, decision 53 (migration `20261206013000_v2_interviews.sql`):*
  - **`calendar_event_id text null`**: the attempt's Google Calendar event in the agency calendar (1–1024 characters; null = no event: not connected, or an own-link event not created yet / Google failed).
  - **`meeting_link_source text not null default 'manual'`** (`manual` | `google_meet`, check `interview_schedule_link_source_check`): `google_meet` = VERA created the Meet link with the event; check `interview_schedule_meet_has_event`: a `google_meet` row always has an event id.
  - **`calendar_synced_at timestamptz null`**: when the event last matched the row (insert / patch).
  - **`reminders_minutes smallint[] not null default '{}'`**: at most 5, each 0..10080, no nulls (check `interview_schedule_reminders_check`); the Google event's reminders and the .ics VALARMs.
  - Existing rows: `manual`, no event, no reminders (no backfill). An approved reschedule copies the event id to the new attempt; the `rescheduled` row keeps it as history (owner). Every cancel, sync and compare-and-set acts on **live** attempts only, and nothing looks an attempt up by `calendar_event_id`.
- The initial migration's comments on `interview_confirmed` ("other applications terminated") and `terminated` are out of date: confirming an interview does not touch any other application, because an applicant has at most one ongoing application (BR-17). Applied migrations are not edited.

**`competency_rating`** — rating 1–5 for **every one of the 15 items**, per application. Reuse source for talent-pool applicants (`v_latest_competency_rating`).
- *v2, decision 54:* one row per **active item at the time of the interview** (15 by default). **`competency_label text not null`**: the item's wording when it was rated (backfilled from `competency.competency_name`, then not null), written by the only writer, `insertRatings`, from `competency.competency_name` in the same insert under the evaluation's shared profile lock. The evaluation page, the packet and the score sheet (56) read the label, never the current name. Reuse (WSM-03) groups the source's own rows by their item's section.

**`final_evaluation`** — 1:1 with application.
- `interview_score` = two-level WSM (ALGORITHM.md §4 WSM-01): section % = (mean item rating − 1) / 4 × 100, then Σ section weight × section % / 100 → 0–100; computed by the API.
- `section_scores` (jsonb) = `{"A": 83.33, "B": 75, "C": 75}` used for that score.
- `overall_rating` = **generated** 1–5 band of `interview_score` (80 / 60 / 40 / 20; WSM-02), informational only.
- `final_score` = **generated** `(matching_score + interview_score) / 2`.
- `passed` = **generated** `final_score >= passing_score` (snapshot).
- `ratings_source_application_id` = the application whose 15 `competency_rating` rows were used: itself (interviewed), or for a reused evaluation (BR-21, WSM-03) the **original interviewed application**. Resolved as: the applicant's most recent completed `final_evaluation` → its `ratings_source_application_id` → that application's ratings; a reused evaluation has no ratings of its own, so a chain of reuses always points back to the interview.
- *Sprint (S14):* written only by `POST /api/admin/applications/:id/evaluation[/reuse]`. The unique constraints `final_evaluation_application_id_key` and `competency_rating_application_id_competency_id_key` turn a double submit into 409 (any other violation stays a 500). The API reads back `final_score`, `passed`, and `overall_rating` and rolls back if they differ from its JS result; `passed` decides the status. No migration was needed.

**`endorsement` / `endorsement_item`** — an endorsement batch per vacancy sent to the company email, with the generated PDF form and XLSX summary. Each item stores `rank_at_endorsement`, `final_score`, and the client `outcome` (`pending | hired | not_hired`) recorded by HR. `client_interview_at` is **the client's final interview time** (decision 14, Phase 2: set by Schedule final interview and sent to the applicant; until Oct 2026 it was optional and recorded with the outcome), and `final_interview_details` (added in 20261019010000) holds HR's instructions for the applicant (never the company name). *Decision 37C (Oct 24):* the outcome stays `pending` through For training, For requirements and For orientation (the stage is the application status); **Deployed** writes `hired`; **Training failed** writes `not_hired` with `outcome_remarks` "Training failed" (no new enum value). *Decision 39-3 (Oct 25, 2026; **no migration, no ERD change**): the batch and its items are written by **Notify** (one batch per Notify, each item with `client_interview_at` + `final_interview_details`); there is no Create endorsement. **Remove** at the final interview keeps the item's outcome `pending` and sets `outcome_remarks` "Removed from endorsement" (like the close-out's "vacancy filled"; no enum change); the application becomes `archived`.*

**`post_hiring_details`** — training schedule, pre-employment requirements, orientation, deployment details, `training_status`.

- *Phase 4 (decision 20, `20261021000000`):* `application.reschedule_requests` (smallint 0–2, default 0) counts the applicant's interview reschedule requests, approved or declined. A request sets the open attempt to `reschedule_requested` (with `reschedule_reason`); approve sets it to `rescheduled` and inserts the next attempt (`attempt_number` + 1, at most 3); decline puts it back to `pending_confirmation` or `confirmed`. The one-open index already includes `reschedule_requested`.

### 3.5 Talent pool

**`talent_pool`** — `pool_reason` ∈ `did_not_pass | standby | not_hired | training_failed | not_selected | prescreen_failed | below_threshold | dropped` (`not_selected` added in 20261008000000; the last three in Phase 3, `20261020000000`: screening failures and drops enter the pool, decision 17 / answer 4). HR's pool view has two tabs (decision 18, `POOL_TABS`): **Waiting** = prescreen_failed, below_threshold, not_selected, dropped, did_not_pass, standby; **Returned by Client** = not_hired, training_failed. At most **one active entry** per applicant (`removed_at is null`). `availability` ∈ `available | invited | reapplied | unavailable`.
- *Decision 37D (Oct 24, 2026; **no migration, no ERD change**):* HR / admin deactivate an applicant's account from the Applicant Pool. The existing, until now unused, `remarks` holds HR's deactivation reason (HR only; null again on Activate) and `availability = 'unavailable'` (also unused until now) marks the entry while the account is inactive; the account itself is `user_account.account_status = 'inactive'` (as for staff). Pool matching (`listPoolCandidates`: account active and availability not unavailable; the invite re-check `isPoolEntryActive`: availability not unavailable) and the rematch (`findRematchSource.accountStatus`) skip it. Deactivation expires the entry's pending `pool_invitation` (either kind). A new entry (a later application ending) starts with `remarks` null and `available`, but an inactive applicant cannot apply, so this does not happen while inactive.
  - *Superseded in part by decision 39-4 (Oct 25, 2026):* the control moved to Applicant Management, and the reason now lives in `user_account.deactivation_reason` (§3.1); `talent_pool.remarks` is no longer written by the account control (the migration moved existing reasons and cleared them). `availability = 'unavailable'` keeps its 37D meaning.

**`pool_invitation`** — *S17 (decided Oct 10, 2026): the automatic rematch offer (PRD BR-23).* Manual HR invitations stay deferred (ROADMAP §6); the table is reused instead of the planned `rematch_run` / `rematch_candidate` tables (lean sprint version).
- One row per offered vacancy: `talent_pool_id` = the applicant's active pool entry (`not_hired`), `job_vacancy_id`, `status` ∈ `pending | accepted | declined | expired` (`invitation_status`), `invited_by` null = the system, `invited_at`, `due_at` (now + `response_deadline_days`, shown, not enforced), `responded_at`.
- Added in `20261011000000_rematch_offer.sql`: `applicant_type` (carried over), `matching` (jsonb `{ match, weights, matchingScore }` from svc /match, so the accept never calls svc), `matching_score`, `section_scores`, `interview_score`, `final_score`, `ratings_source_application_id` (the original interview, WSM-03 chain), `application_id` (set on accept). Both new foreign keys are ON DELETE SET NULL.
- `unique (talent_pool_id, job_vacancy_id)`: a re-run never offers a declined / expired vacancy again. Partial unique index `pool_invitation_one_pending on (talent_pool_id) where status = 'pending'`: one pending offer per pool entry (23505 → 409).
- **No svc call inside a transaction:** the scan (svc `/match` per vacancy) runs after the `not_hired` commit; one short transaction then writes the offer. A failed accept re-check commits the expiry first.
- **Accept** locks job_vacancy → applicant, re-checks everything, then creates the application (`source = 'rematch'`, `for_endorsement`) with a `matching_result` from the offer's `matching` and a `final_evaluation` whose `ratings_source_application_id` is the original interview; the offer becomes `accepted`, the pool entry is closed (`removed_at`, availability `reapplied`). A failed re-check sets `expired` (committed) and availability back to `available`; **decline** sets `declined` and availability `available`. While an offer is pending the pool entry's availability is `invited`.
- `final_evaluation.computed_by` is null for an accepted offer (computed by the system at accept).
- **`application_source`** `rematch` was added in S15 (`20261010000000`).
- Migration `20261011000000` applied and verified on the project database (Oct 10, 2026; check-s17 84/84).
- *Phase 3 (decision 17, `20261020010000`):* `kind` (`invitation_kind`: `rematch_offer` default, every older row; `job_invitation` = an invitation from pool matching on publish). A job invitation stores `applicant_type` (the pool entry's **source** type, answer 7), `matching` and `matching_score` (computed at publish; accept makes no svc call), `due_at` (shown, not enforced); `interview_score`, `final_score`, `ratings_source_application_id` stay null. `pool_invitation_one_pending` is unchanged and now means **one pending row of either kind** per pool entry; `unique (talent_pool_id, job_vacancy_id)` means an entry is never invited to the same vacancy twice. Accept → a normal application (`source = 'talent_pool'`, `waiting_pool`) with a `matching_result` from the invitation, then the shortlist refresh; decline → `declined`, availability `available`. When the vacancy leaves `open`, its pending job invitations become `expired` (availability `available`) in the same transaction (`domain/invitationExpiry.js`); rematch offers are not touched.

### 3.6 Notifications and settings

**`notification`** — in-app feed + email outbox (`email_status` ∈ `not_required | pending | sent | failed`). Types are catalogued in TRD §9.
- *Decision 55 core (v2, migration #18 `20261204010000_v2_foundation.sql`):*
  - `notify()` sets `email_status = 'pending'` in the same insert when the user is an applicant and the type has an active `email_template`; staff notices stay `not_required`.
  - **`email_attempts smallint not null default 0`** (check 0–10): the email worker's send attempts. After 3 the row is `failed`.
  - `email_error` holds only a short code (e.g. `EAUTH 535`, or "expired before sending" for a row pending more than 24 h), never the SMTP message.
  - `email_sent_at` is set when the email is sent. The existing partial index `notification_email_pending_idx` serves the worker.

**`email_template`** (v2, decision 55, migration #18) — the applicant email for one notification type.
- **Columns:**
  - `template_key text` **pk** = `notification.notification_type`;
  - `subject text` (1–200);
  - `body text` (1–5000);
  - `is_active boolean default true`;
  - `updated_by uuid` → `user_account` **on delete set null**;
  - `updated_at` (trigger `set_updated_at`).
- **Checks:** check `email_template_no_client_name` refuses `{client_name}` in the subject or body (rule 4, answer A2).
- **Seed:** 27 rows (every applicant notice `notify()` sends; no staff `hr_*` type).
  - Subject `{title}`.
  - Body `Hello {first_name},\n\n{message}\n\nSee it in VERA: {link}`: the email repeats the in-app notice.
  - *Decision 73 (Dec 12, 2026): no constraint change.* This is the default text only; HR and the admin may now save a subject and body without `{message}` and with the type's detail placeholders (`{job_title}` …; rules in `@vera/shared` `emailTemplates.js`, filled by the email worker at send time). The table keeps only its length checks and `email_template_no_client_name`; no check or trigger ever required `{message}`.
  - The API always appends the footer: the saved `system_setting` `email_footer` (item 65), else the default ("This is an automated message. Please do not reply to this email." / "Confiable Manpower Solutions Inc.").
- RLS on, no policies.

**`system_setting`** — key/value (jsonb): `response_deadline_days` (3), `max_reschedules` (2), `interview_reminder_hours` (24), `default_matching_threshold` (40), `default_cap_multiplier` (8); *v2, decision 52:* `default_reapply_rule` (System Settings → Reapply rules); *v2, decision 53:* `calendar_settings` (`{"autoMeet":true,"inviteWithNotice":true,"addInterviewerGuest":false,"defaultDurationMinutes":30}`; no time-zone key: always Asia/Manila) and `interview_default_reminders` (`[1440,30,10]`), both edited by HR and the admin (A14).
- *Item 65 (post-team-test revisions, Dec 12, 2026; **docs only, no migration**):* `email_footer`: a jsonb **string**, the footer under every applicant email; HR and the admin edit it (System Settings → Email templates). **No row = the default `EMAIL_FOOTER`** from `@vera/shared`; the API creates the row on the first save (`insert … on conflict (setting_key) do update`, `updated_at = now()`; the table has no trigger) and **deletes it on Restore default**. No seed row. The table needs no change: `setting_key` is free text with no check, trigger or enum (initial schema; only RLS was added). No DB check refuses `{client_name}` here (that would need a migration): the API's `emailFooterErrors` and `renderEmail` do. The email worker reads it per email (`setting_value #>> '{}'`). `supabase/scripts/reset-all-for-final-test.sql` keeps `system_setting`, so a custom footer survives that reset (Restore default brings the default back).

**`audit_log`** (v2, decision 54, migration `20261206014000_v2_competency_profile.sql`) — who changed a shared setting, when, and what; shared with decision 55's email templates later.
- **Columns:** `audit_log_id` pk; `area` (check `audit_log_area_check`: `competency_profile`, `system_setting`, `reapply_rule`, `email_template`, `skills_bank`); `entity_id text` (1–100 or null, `audit_log_entity_id_check`); `action` (`^[a-z][a-z_]{2,39}$`, `audit_log_action_check`); `before_value` / `after_value jsonb` (at least one, `audit_log_has_value`); `actor_id` → `user_account` (set null); `created_at`. Index `audit_log_area_created_idx (area, created_at desc)`. RLS on, no policies.
- *Item 65:* the footer's changes use area `email_template`, entity `email_footer`, actions `footer_updated` / `footer_reset` (before / after `{ footer }`; before = the text in use until then, the default when none was saved). No constraint change: the area is allowed and both actions match `audit_log_action_check`.
- **Written now (decision 54):** area `competency_profile` only, one row per change of a save (same `created_at`): `item_added` / `item_renamed` / `item_removed` (entity = competency_id; `{section, position, name}`), `items_reordered` (entity = section code; `{order: [names]}`), `default_weights_changed` (no entity; `{A, B, C}`). Read by `GET /api/admin/competency-profile/log` (the p10 Edit log).

**`google_calendar_connection`** (v2, decision 53, migration `20261206013000_v2_interviews.sql`) — the ONE agency Google account (A5).
- **Columns:** `connection_id smallint` pk (always 1, check `google_calendar_connection_single`), `account_email` (3–320), `refresh_token_encrypted` (`v1:<iv>:<tag>:<ciphertext>` base64, AES-256-GCM with `TOKEN_ENCRYPTION_KEY`, check `google_calendar_connection_token_format`), `calendar_id` (default `primary`), `scopes`, `connected_by` → `user_account` (set null), `connected_at`, `last_ok_at`, `last_error` (a short code ≤ 200, e.g. `invalid_grant` = Reconnect needed, `unreachable 503`; never a token or a message).
- **Writers:** the OAuth callback (admin only; Connect / Change account replace the row, clear `last_error`), Disconnect (deletes it), every Google call (`last_ok_at` / `last_error`). The token is never returned to a route or logged.
- RLS on, no policies. The other keys have no settings screen (seeded values); System Settings (decision 51) holds job roles, templates and reapply rules.

---

## 4. Enums

| Enum | Values |
|---|---|
| `user_role` | admin, hr, applicant, client (v2, decision 59, `20261206015000`, alone in its file) |
| `client_approval_status` | not_sent, pending, approved, changes_requested (v2, decision 59, `20261206016000`; `@vera/shared` `CLIENT_APPROVAL_STATUS`) |
| `education_level` (ordered) | elementary < junior_high < senior_high < vocational < college_undergraduate < college_graduate < postgraduate |
| `vacancy_status` | draft, open, closed, endorsing, filled, archived |
| `applicant_type` | first_time, experienced |
| `application_source` | direct, talent_pool, rematch (added in 20261010000000) |
| `application_status` | prescreen_failed, below_threshold, waiting_pool, shortlisted, interview_scheduled, interview_confirmed, did_not_pass, passed, passed_awaiting_confirmation, for_endorsement, endorsed, hired, not_hired, training_failed, standby, terminated, dropped, archived, not_selected (added in 20261008000000; re-added idempotently by 20261010010000, which the real database needed), final_interview_scheduled, for_hiring (Phase 2, 20261019000000; both ongoing), for_training, for_requirements, for_orientation (decision 37C, 20261024000000; all ongoing; `hired` is shown as **Deployed** and `for_hiring` is kept for old rows only) |
| `verification_status` | pending, verified, rejected, reupload_requested |
| `consent_kind` | privacy_notice, terms, talent_pool, profile_declaration (v2, decisions 42 / 49 Part B, 20261205000000; `@vera/shared` `CONSENT_KIND`) |
| `data_version_kind` | upload, edit (v2, decision 44, 20261206011000) |
| `reapply_wait_unit` | month, year (v2, decision 52, 20261206009000) |
| `reapply_scope` | any_failed, not_hired_or_training_failed, not_hired, all_previous (v2, decision 52) |
| `reapply_counts_from` | result_date, application_date (v2, decision 52) |
| `document_type` | resume, transcript_of_records, diploma, nbi_clearance, police_clearance, barangay_clearance, valid_id, birth_certificate, certificate, medical_certificate, other. **In use (decision 29):** applicants upload and HR requests only `certificate`, `diploma`, `other` (`resume` only as the never-used resume request). The other values stay in the enum unused: Postgres cannot drop an enum value, and recreating the type was not worth the risk (no migration) |
| `interview_status` | pending_confirmation, confirmed, reschedule_requested, rescheduled, completed, no_show, expired, cancelled |
| `pool_reason` | did_not_pass, standby, not_hired, training_failed, not_selected (added in 20261008000000; re-added idempotently by 20261010010000), prescreen_failed, below_threshold, dropped (Phase 3, 20261020000000) |
| `invitation_kind` | rematch_offer, job_invitation (Phase 3, 20261020010000) |

**Active** application statuses (counted as "in progress"; they no longer block resume replacement, decision 16): `waiting_pool, shortlisted, interview_scheduled, interview_confirmed, passed, passed_awaiting_confirmation, for_endorsement, endorsed, final_interview_scheduled, for_hiring, for_training, for_requirements, for_orientation` — function `is_active_application_status()` (final_interview_scheduled and for_hiring added by 20261019010000, the three stages by 20261024010000 (decision 37C); each rebuilt `application_one_ongoing_per_applicant` and `application_active_idx` with them).

**Outcome classes** (BR-17..BR-19, decided Oct 7, 2026; `APPLICATION_OUTCOME` in `@vera/shared`):

| Class | Statuses | Effect |
|---|---|---|
| ongoing | the 13 active statuses above (8 + Phase 2's two + decision 37C's three) | blocks applying (one ongoing application at a time) |
| hired | hired (shown as Deployed) | blocks applying; *decision 37C:* Deployed is final (training failed comes before it, at For training) |
| failed | did_not_pass, not_hired, training_failed, dropped | frees the applicant **and** blocks every vacancy of that company for them (the agency or client assessed and rejected them, or they did not follow through). *v2, decision 52: for how long, and which results count, is the vacancy's reapply rule (RANK-06, §6.6); the default is this class for 1 year* |
| neutral | prescreen_failed, below_threshold, not_selected, standby, archived, terminated | frees the applicant; no company block |

---

## 5. Changes from the existing ERD (Chapter 3)

| Existing | Now | Why |
|---|---|---|
| `user_account.username`, `password_hash` | removed | Supabase Auth stores credentials; duplicating hashes is a security risk |
| `user_account.date_created` | `created_at` (+ `updated_at`) | one timestamp convention |
| `applicant.address`, `city`, `province` | `address_line`, `city`, `province` | matches the profile card (house/street, municipality, province) |
| — | `applicant.education_level` | needed for prescreening and the profile card |
| `applicant.height` | `height_cm` (optional) | unit in the name; optional prescreen |
| `applicant.status` | removed | status belongs to each **application**; dashboards derive counts |
| `applicant.registration_date` | `created_at` / `profile_confirmed_at` | convention |
| `company.user_account_id` | `created_by` | it records who added the company, not ownership |
| — | `company.description`, `website`, `contact_person_position` | required by the spec and the UI mockups |
| `job_profile` | **`job_vacancy`** | matches UI and PRD wording; column set expanded (prescreen + pipeline config) |
| `job_profile.number_of_vacancy` | `slots_needed` (+ generated `shortlist_per_group`) | clarity |
| `job_profile.required_qualifications` | split into prescreen columns | machine-checkable hard filters |
| — | `resume_draft` | supports "confirm before saving" without re-uploading |
| `resume.resume_file` | `file_path`, `original_filename`, `file_size_bytes`, verification columns | storage path + resume verification/reset |
| `supporting_documents` | `supporting_document` | singular naming; adds `is_current`, `replaced_at` |
| — | `document_request` | request with reason + 3-day deadline |
| `matching_result.rank_number` | removed | ranks change constantly; computed by query |
| `interview_schedule.interview_date` + `interview_time` | `scheduled_at` (timestamptz) | one column, timezone-safe |
| `interview_schedule.attendance_status` | `status` + `attempt_number`, `confirm_due_at` | confirmation, max 2 reschedules |
| `interview_grading` (per schedule) | **`competency_rating`** (per application, all competencies) | enables talent-pool reuse with new weights |
| `final_evaluation.wsm_score`, `composite_score`, `rank_number`, `pass_status` | `interview_score`, generated `final_score`, generated `passed` | formula enforced in the DB |
| `endorsement` (per application) + `client_interview` | `endorsement` (batch) + `endorsement_item` | one email per company per vacancy; company interview handled outside VERA |
| `talent_pool.failed_stage`, `reason` | `pool_reason` enum + `remarks`, `removed_at` | consistent reasons; one active entry |
| — | `pool_invitation`, `application_status_history`, `system_setting` | invitations, audit trail, HR-adjustable deadlines |
| `notification.read_status`, `date_sent` | `is_read`, `read_at`, `email_status`, `created_at` | in-app + email outbox |
| — | `user_account.deactivation_reason` (decision 39-4, Oct 25) | HR's reason for any inactive applicant account (one home; was `talent_pool.remarks`, which only pool entries had). ERD: attribute only on `user_account`, no new entity or relationship || "Client companies are not users" | `user_role` + `client`; **`company_user`**; `company.requires_client_approval`; `job_vacancy.client_approval_status`, `client_approval_requested_at`, `client_approval_decided_at`, `client_approval_decided_by`; **`vacancy_approval_event`** (v2, decision 59, `20261206015000` + `20261206016000`) | the client approves a vacancy before it is published; one company per client account; the history keeps every round. ERD: 2 new entities, 5 attributes |

---

## 6. Key queries (patterns the API must use)

### 6.1 Prescreen (in the API, before inserting the application)

*v2, decision 47:* a fifth condition, **location**, is checked in JS (`domain/prescreen.js`): when the vacancy has rows in `job_vacancy_city`, `applicant.city_code` must be one of them (no rows = any location). The SQL below shows the four v1 conditions.

```sql
select
  (j.min_age is null or p.age >= j.min_age)
  and (j.max_age is null or p.age <= j.max_age)
  and (j.gender_requirement = 'any' or j.gender_requirement::text = p.gender::text)
  and (j.min_education_level is null or p.education_level >= j.min_education_level)
  and (j.min_height_cm is null or (p.height_cm is not null and p.height_cm >= j.min_height_cm))
  as passes
from public.v_applicant_profile p, public.job_vacancy j
where p.applicant_id = $1 and j.job_vacancy_id = $2;
```

### 6.2 Shortlist refresh (run after every new application, drop, or expiry)

Per vacancy and per `applicant_type`:
1. `quota = shortlist_per_group`.
2. `occupied` = applications of that group in `shortlisted` **with** `verification_started_at` not null, **plus** every application of that group already past screening that has not been removed (`interview_scheduled`, `interview_confirmed`, `passed`, `did_not_pass`, `passed_awaiting_confirmation`, `for_endorsement`, `endorsed`, `standby`, `hired`, `not_hired`, `training_failed`, `archived`, and since Phase 2 `final_interview_scheduled`, `for_hiring`). Every application of the group counts, including invitations and applications whose ratings will be reused (BR-21; the old talent-pool exclusion was removed in S11b).
3. `candidates` = applications of that group in `waiting_pool` **or** unlocked `shortlisted`, ordered by `matching_score desc, applied_at asc, application_id asc` (sorted in JS, `selectShortlist`).
4. The top `quota - occupied` candidates become `shortlisted`; the rest of the unlocked `shortlisted` go back to `waiting_pool`.

Run it inside one transaction with `select ... for update` on the vacancy row so two requests cannot shortlist concurrently.

> Drops **before** the evaluation (verification failed, no response, interview expired/no-show) free a slot and the next in line moves up. After evaluation, slots are not refilled automatically (see PRD §9 open decision D1).

### 6.3 Interview score (WSM) for an application

```sql
-- $1 = application being evaluated, $2 = application whose ratings are used (same id, or the pooled one)
-- Exact hundredths, half-up (Postgres round() on numeric); same steps as apps/api/src/domain/scoring.js (S14).
with section_pct as (
  select c.section_id,
         round((sum(cr.rating) - count(*))::numeric * 2500 / count(*)) as pct_hundredths   -- section % × 100
  from public.competency_rating cr
  join public.competency c on c.competency_id = cr.competency_id
  where cr.application_id = $2
  group by c.section_id
)
select round(sum(round(w.weight * 100) * sp.pct_hundredths) / 10000) / 100 as interview_score
from public.application a
join public.job_section_weight w on w.job_vacancy_id = a.job_vacancy_id
join section_pct sp on sp.section_id = w.competency_section_id
where a.application_id = $1;
```

Every interview rates all 15 items (the evaluation endpoint refuses fewer), so the source application always has them; the API computes the same numbers in JS (`packages/shared/src/scoring.js`) and refuses a source without all 15 ratings (422). *(v2, decision 54 (V2 Q31): the query above already groups the **source's own** ratings by `c.section_id`; the JS now does the same (`buildReusedEvaluation`, WSM-03), so a reuse no longer looks at the active profile. Items can be added or removed later, so the count per section may differ between interviews; each section always has at least one rating. The only 422 left: a source with no rating in a section.)*

Worked example without tables (should return **77.50**):
```sql
with ratings (section, rating) as (values
  ('A',5),('A',4),('A',4),
  ('B',4),('B',4),('B',4),('B',4),('B',5),('B',4),('B',3),('B',4),('B',4),
  ('C',4),('C',4),('C',4)),
weights (section, weight) as (values ('A', 30.00), ('B', 30.00), ('C', 40.00)),
pct as (select section, round((sum(rating) - count(*))::numeric * 2500 / count(*)) as h from ratings group by section)
select round(sum(round(w.weight * 100) * p.h) / 10000) / 100 as interview_score
from pct p join weights w using (section);
```

### 6.4 Final ranking for a vacancy (combined groups)

```sql
select a.application_id, a.applicant_type, a.status, fe.matching_score, fe.interview_score, fe.final_score, fe.passed,
       rank() over (order by fe.final_score desc, fe.matching_score desc, a.applied_at asc) as final_rank
from public.application a
join public.final_evaluation fe using (application_id)
where a.job_vacancy_id = $1
  and a.status in ('passed', 'did_not_pass', 'passed_awaiting_confirmation', 'for_endorsement', 'endorsed', 'standby');
```

### 6.5 Dashboard counts

*S18, decided Oct 11, 2026 (PRD FR-ADM-01).* There are 8 tiles, each defined once in `packages/shared/src/dashboard.js` (`DASHBOARD_TILES`). `apps/api/src/modules/dashboard/dashboard.repository.js → countTiles` counts all of them in **one statement** (one snapshot), with the status sets bound as `$1–$7`. Below is the same statement with the sets written out, so it can be run in the SQL Editor (TC-63; `scripts/check-s18.ps1` prints it from the API's own tile definitions):

```sql
select
  (select count(*)::int from public.applicant)                                         as "applicants",
  (select count(distinct a.applicant_id)::int from public.application a
    where a.status = any(array['waiting_pool']::public.application_status[]))           as "waitingPool",
  (select count(distinct a.applicant_id)::int from public.application a
    where a.status = any(array['shortlisted']::public.application_status[]))            as "forScreening",
  (select count(distinct a.applicant_id)::int from public.application a
    where a.status = any(array['interview_scheduled','interview_confirmed']::public.application_status[])) as "forInterview",
  (select count(distinct a.applicant_id)::int from public.application a
    where a.status = any(array['for_endorsement','endorsed','final_interview_scheduled','for_hiring',
                               'for_training','for_requirements','for_orientation']::public.application_status[])) as "forEndorsement",
  (select count(distinct a.applicant_id)::int from public.application a
    where a.status = any(array['hired']::public.application_status[]))                  as "hired",
  (select count(*)::int from public.talent_pool tp
    where tp.removed_at is null
      and not exists (select 1 from public.application b
                       where b.applicant_id = tp.applicant_id
                         and b.status = any(array['waiting_pool','shortlisted','interview_scheduled','interview_confirmed',
                                                  'passed','passed_awaiting_confirmation','for_endorsement','endorsed',
                                                  'final_interview_scheduled','for_hiring',
                                                  'for_training','for_requirements','for_orientation',
                                                  'hired']::public.application_status[])))      as "applicantPool",
  (select count(*)::int from public.job_vacancy v
    where v.status = any(array['open','closed','endorsing']::public.vacancy_status[]))   as "activeVacancies";
```

| Tile | Counts | Bound from |
|---|---|---|
| Total applicants | every `applicant` row (confirmed profile), applied or not | — |
| Waiting pool · For screening · For interview · For endorsement · Hired | distinct applicants with an application in the tile's `statuses` | `$1`–`$5` |
| Applicant pool | active pool entries whose applicant has no ongoing or hired application (`BLOCKS_APPLYING_STATUSES`) | `$6` |
| Active vacancies | vacancies in `open`, `closed` (cap reached or HR pause; keeps its waiting pool, BR-22), `endorsing` | `$7` |

*Dashboard page (checked against the code Dec 24, 2026, with item 91's docs):* the API and `@vera/shared` (`DASHBOARD_TILES`, `DASHBOARD_TILE_ORDER`) still count and send all **8** tiles; the statement and the table above stay true for the API (check-s18 reads them back). The HR Dashboard page shows **7**: **Waiting pool** is not shown (decision 40-1, `apps/web/src/pages/admin/Dashboard.jsx` `SHOWN_TILES`), and the **Hired** tile reads **Deployed** (decision 37C, web text only, `apps/web/src/features/dashboard/tileLabels.js`; the key `hired`, `?status=hired` and the counted statuses stay).

- **Status tiles:** every status they use is ongoing or hired, so `application_one_ongoing_per_applicant` allows one such application per applicant. `distinct` is only defensive. `passed` and `passed_awaiting_confirmation` are counted in no tile, and neither is any final status. `draft`, `filled` and `archived` vacancies are not active.
- **Applicant pool:** the condition is `apps/api/src/domain/pool.js → freePoolEntry(alias, blockingParam)`, the same fragment used by `GET /api/admin/pool` (S17 pool page) and the Applicant Management `applicantPool` filter. `removed_at is null` alone is not enough: an active entry stays behind when the applicant applies elsewhere (ROADMAP S17, note from S15). `talent_pool_one_active_entry` allows one active entry per applicant, so `count(*)` counts applicants.
- **No filtering:** real counts; test data (`ZZ Check` vacancies, throwaway accounts) is counted like anything else.
- **Applicant Management list** (`applicants.repository.js`): the current application is picked with `distinct on (a.applicant_id) … order by a.applicant_id, (a.status = any(<BLOCKS_APPLYING_STATUSES>)) desc, a.updated_at desc, a.application_id desc`. Each status filter keeps the applicants whose current application is in the tile's set, and `applicantPool` uses `freePoolEntry`. So the list total for a filter equals that tile (check-s18 compares them on the real data).
- **Upcoming interviews:** `interview_schedule.status in ('pending_confirmation','confirmed','reschedule_requested')`, application `interview_scheduled` / `interview_confirmed`, `scheduled_at >= (date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila')` (decision 40-2: from midnight today, Philippine time; was `scheduled_at >= now()`, which dropped an interview the moment it started), `order by scheduled_at, interview_schedule_id limit 10`. Query only; no schema change.

---

### 6.6 Apply eligibility (BR-17, BR-19; v2 decision 52: RANK-06 replaces the fixed 1 year below)

*v2, decision 52:* the BR-19 query below is replaced by the RANK-06 fragment (`apps/api/src/domain/eligibility.js → reapplyBlock`). It is used in the same places, plus pool matching and both accepts, and reads the vacancy's own rule. $2 is the scope → statuses map as one jsonb parameter:
```sql
and not exists (
  select 1
    from public.application fa
    join public.applicant fp on fp.applicant_id = fa.applicant_id
    join public.job_vacancy fv on fv.job_vacancy_id = fa.job_vacancy_id
   where fp.user_account_id = $1
     and fv.company_id = v.company_id
     and fa.status::text = any(array(select jsonb_array_elements_text($2::jsonb -> v.reapply_applies_to::text)))
     and (case v.reapply_counts_from when 'application_date' then fa.applied_at else fa.status_changed_at end)
         > now() - (case v.reapply_wait_unit when 'month' then make_interval(months => v.reapply_wait_value)
                                             else make_interval(years => v.reapply_wait_value) end)
     and not (v.reapply_allow_early and exists (
           select 1 from public.reapply_exception re
            where re.applicant_id = fp.applicant_id and re.company_id = v.company_id and re.used_at is null)))
```
With the column defaults (any_failed, result_date, 1 year, no early reapply) this is the v1 query below exactly.

**v1 (decision 5, superseded):**

```sql
-- BR-17: the applicant's ongoing or hired application (API: 409); the unique index
-- application_one_ongoing_per_applicant enforces the same rule in the database.
select a.status, v.job_title
from public.application a join public.job_vacancy v using (job_vacancy_id)
where a.applicant_id = $1
  and a.status = any($2::public.application_status[])   -- ongoing statuses + 'hired'
limit 1;

-- BR-19: leave out vacancies of companies where this user has a FAILED application
-- (did_not_pass, not_hired, training_failed, dropped) from the LAST YEAR (decision 5, Oct 13, 2026).
-- The failed date is status_changed_at: failed statuses are final, so it is when the application failed.
-- Only job_vacancy.company_id is compared: no company table, no company columns reach the applicant.
select v.job_vacancy_id, v.job_title
from public.job_vacancy v
where v.status = 'open'
  and not exists (
    select 1
    from public.application fa
    join public.applicant fp on fp.applicant_id = fa.applicant_id
    join public.job_vacancy fv on fv.job_vacancy_id = fa.job_vacancy_id
    where fp.user_account_id = $1
      and fv.company_id = v.company_id
      and fa.status = any($2::public.application_status[])     -- failed statuses
      and fa.status_changed_at > now() - make_interval(years => 1));   -- COMPANY_BLOCK_YEARS
```
One fragment (`apps/api/src/domain/eligibility.js → atFailedCompany`), used by `GET /api/applicant/vacancies` (list and detail), `POST /api/applicant/applications` (pre-check and under-lock re-check), the rematch scan (`listRematchVacancies`), and the rematch accept re-check. Read-only audit: `select count(*) from public.application where status in ('did_not_pass','not_hired','training_failed','dropped') and status_changed_at <= now() - interval '1 year';` → failed applications that no longer block.

### 6.7 Pool-matching candidates (Phase 3, decision 17)
Run once per pool-matching run, outside any transaction (`invitations.repository.js → listPoolCandidates`); each candidate is then prescreened, matched by svc, and re-checked under the locks before the invite.
```sql
select tp.talent_pool_id, p.applicant_id, p.user_account_id, sa.applicant_type   -- the entry's SOURCE type (answer 7)
from public.talent_pool tp
join public.applicant p on p.applicant_id = tp.applicant_id
join public.application sa on sa.application_id = tp.source_application_id
where tp.removed_at is null
  and not exists (select 1 from public.application b                          -- BR-17: ongoing or hired
                  where b.applicant_id = tp.applicant_id and b.status = any($2::public.application_status[]))
  and not exists (select 1 from public.pool_invitation pi                     -- one pending row of either kind
                  where pi.talent_pool_id = tp.talent_pool_id and pi.status = $3)
  and not exists (select 1 from public.pool_invitation pi                     -- never invited to this vacancy
                  where pi.talent_pool_id = tp.talent_pool_id and pi.job_vacancy_id = $1)
  and not exists (select 1 from public.application x                          -- never applied here
                  where x.applicant_id = tp.applicant_id and x.job_vacancy_id = $1)
  and not <atFailedCompany(p.user_account_id, $4)>;                           -- BR-19, 1 year (§6.6)
```
The exact text lives in the repository; the fragments are `freePoolEntry` (`domain/pool.js`) and `atFailedCompany` (`domain/eligibility.js`). *v2: `atFailedCompany` is replaced by RANK-06's `reapplyBlock` (decision 52, §6.6), and the query also requires `user_account.talent_pool_opt_in` (decision 42 / A8, re-checked under the applicant lock).*

### 6.8 Report queries (decision 57; read-only, no schema change)
`apps/api/src/modules/reports/reports.repository.js` builds ONE query per report type from constants only: the type's base (below), the group map (Job role `v.job_role_id, jr.name` · Client `v.company_id, c.company_name` · City `p.city_code` + "city, province" · Month `to_char(<event> at time zone 'Asia/Manila', 'YYYY-MM')`), then the shared filters; every value is a parameter. The dated types add `<event> >= ($n::date at time zone 'Asia/Manila') and <event> < (($n+1::date + 1) at time zone 'Asia/Manila')`.
```sql
-- Endorsed applicants (event e.sent_at; Avg final = sum(final_score) / count(final_score), 2 dp, in the service)
select <group>, count(*)::int as "count", count(ei.final_score)::int as "scored",
       coalesce(sum(ei.final_score * 100), 0)::bigint as "finalCents"
  from public.endorsement_item ei
  join public.endorsement e on e.endorsement_id = ei.endorsement_id
  join public.application a on a.application_id = ei.application_id
  join public.applicant p on p.applicant_id = a.applicant_id
  join public.job_vacancy v on v.job_vacancy_id = a.job_vacancy_id
  join public.company c on c.company_id = v.company_id
  left join public.job_role jr on jr.job_role_id = v.job_role_id
 where e.status = $1::public.endorsement_status            -- 'sent'
   and <PH range on e.sent_at> and <filters>
 group by <group>;

-- Prospect pool (no date range: a snapshot; Month = tp.added_at)
select <group>, count(*)::int as "count"
  from public.talent_pool tp
  join public.applicant p on p.applicant_id = tp.applicant_id
  join public.user_account u on u.user_account_id = p.user_account_id
  left join lateral (select la.job_vacancy_id from public.application la
                      where la.applicant_id = tp.applicant_id
                      order by la.applied_at desc, la.application_id desc limit 1) last on true
  left join public.job_vacancy v on v.job_vacancy_id = last.job_vacancy_id
  left join public.company c on c.company_id = v.company_id
  left join public.job_role jr on jr.job_role_id = v.job_role_id
 where <freePoolEntry('tp', $1)>                          -- BLOCKS_APPLYING_STATUSES
   and tp.availability = $2::public.pool_availability      -- 'available'
   and u.account_status = $3::public.account_status        -- 'active'
   and u.talent_pool_opt_in                                -- A8
   and <filters>
 group by <group>;

-- Deployed: from public.application a (+ the same joins) where a.status = $1 ('hired') and <PH range on a.status_changed_at>
-- Applications: from public.application a (+ the same joins) where <PH range on a.applied_at>

-- <filters> (aliases v, p):
--   and ($c::uuid is null or v.company_id = $c::uuid)
--   and (not $nr::boolean or v.job_role_id is null)   and ($r::uuid is null or v.job_role_id = $r::uuid)
--   and (not $nc::boolean or p.city_code is null)     and ($k::text is null or p.city_code = $k::text)
```
- `endorsement_item` has no `created_at`; its batch's `sent_at` is written in the same Notify transaction (decision 39-3).
- City = the applicant's `city_code` (decision 46), so each record is in one group; null = "No city on profile". `job_role_id` null = "No job role" (vacancies before 51); a pool entry without an application has no vacancy, so it is "No job role" / "No client".
- `tests/reports-columns.test.js` checks every column named here against the migrations.
- **Deployed list** (decision 64; HR and admin; the only report query that selects applicant data). `reportBase(type, filters)` returns the type's FROM, WHERE (its own conditions + the PH range + `<filters>`) and values; the counts and this list both use it, so the list has exactly the rows the Deployed count counts:
```sql
select trim(concat_ws(' ', p.first_name, p.middle_name, p.last_name, p.suffix)) as "applicantName",
       v.job_title as "jobTitle", c.company_name as "client",
       to_char(a.status_changed_at at time zone 'Asia/Manila', 'YYYY-MM-DD') as "deployedOn"
  from public.application a (+ the Deployed joins)
 where a.status = $1 ('hired') and <PH range on a.status_changed_at> and <filters>
 order by a.status_changed_at desc, a.application_id;
```
  No email, phone, address or ids. The inner joins are on NOT NULL keys and the job role is a LEFT join (one row per application), and `hired` is final (decision 37C), so `status_changed_at` is the deployment time.

## 7. Applying this schema to your existing Supabase project

**v2 migrations: apply in filename order** (audit H1, Dec 5, 2026). Each one is written and approved by the owner. **Applied status: all 17 files are applied on the v2 project (all 16 until Dec 16, 2026; file 17 since then). Files 1–3: owner verified Dec 5, 2026. Files 4–16 (`20261205006000` … `20261206016000`, 13 files): applied and verified by the owner on Dec 8, 2026, in filename order; every verification result below matched its expected line (data counts 0).** The API code needs all 16. *Item 82 (Dec 16, 2026) adds file 17 (`20261206017000_v2_company_logo.sql`), not yet applied (superseded: applied Dec 16, 2026, see the next note; item 82 committed as `dd7e9bd`); the item 82 API code needs it too.* *(Dec 16, 2026: file 17 applied and verified by the owner; its result matched the expected line.)* Order in the SQL Editor, each followed by its verification block below (the blocks are in the same order):

| # | File | Decision | Needs first | Applied |
|---|---|---|---|---|
| 1 | `20261204010000_v2_foundation.sql` (#18) | 55 core | — | **yes** (Dec 5, 2026) |
| 2 | `20261205000000_v2_applicant_consent.sql` (#19a) | 42, 49 Part B | — | **yes** (Dec 5, 2026) |
| 3 | `20261205005000_v2_applicant_photo.sql` (#19b) | 48 | — | **yes** (Dec 5, 2026) |
| 4 | `20261205006000_v2_applicant_address.sql` (#19c) | 46 | — | **yes** (Dec 8, 2026) |
| 5 | `20261206000000_v2_skills_bank.sql` (#20a) | 50 Part A | — | **yes** (Dec 8, 2026) |
| 6 | `20261206005000_v2_job_roles_templates.sql` (#20b) | 51 | 5 (`vacancy_template_skill` → `skill`) | **yes** (Dec 8, 2026) |
| 7 | `20261206007000_v2_vacancy_cities.sql` (#20c) | 47 | — | **yes** (Dec 8, 2026) |
| 8 | `20261206009000_v2_reapply_rules.sql` (#20d) | 52 | 6 (alters `vacancy_template`) | **yes** (Dec 8, 2026) |
| 9 | `20261206009500_v2_resume_formats.sql` (#19d, 43) | 43 | — | **yes** (Dec 8, 2026) |
| 10 | `20261206010000_v2_employment_history.sql` (#19d, 45) | 45 | — | **yes** (Dec 8, 2026) |
| 11 | `20261206011000_v2_applicant_data_versions.sql` (#19d, 44) | 44 | — | **yes** (Dec 8, 2026) |
| 12 | `20261206012000_v2_applicant_skills.sql` (#20e, 50 Part B) | 50 Part B | 5 and 11 (`applicant_data_version`) | **yes** (Dec 8, 2026) |
| 13 | `20261206013000_v2_interviews.sql` (#21, 53's part) | 53 | — | **yes** (Dec 8, 2026; written Dec 5, 2026; owner yes) |
| 14 | `20261206014000_v2_competency_profile.sql` (#20e rest, 54) | 54 | — | **yes** (Dec 8, 2026; written Dec 5, 2026; owner yes 2026-12-05) |
| 15 | `20261206015000_v2_client_role.sql` (#17, renamed: V2 Q36) | 59 | — | **yes** (Dec 8, 2026; written Dec 6, 2026; owner yes 2026-12-06) |
| 16 | `20261206016000_v2_client_accounts.sql` (#22, changed for the client screen) | 59 | 15 committed first (uses `'client'`) | **yes** (Dec 8, 2026; written Dec 6, 2026; owner yes 2026-12-06) |
| 17 | `20261206017000_v2_company_logo.sql` (item 82, adviser revision 8 of 9) | item 82 | — | **yes** (Dec 16, 2026; owner verified; written Dec 16, 2026; owner yes Dec 16, 2026) |

**Before file 4 (done, owner, Dec 8, 2026):** v1 moved to its own Supabase project "Vera-v1"; the former shared project, where files 1–3 were already applied, now belongs to v2 only.


Your current project already has `user_account` and `applicant` (old columns). It only holds test data, so the simplest path is:

1. Back up anything you want to keep (`Table Editor → Export`).
2. Drop the old `public` tables (and any test users in `auth.users`).
3. Run `supabase/migrations/20261006000000_initial_schema.sql`, then `supabase/migrations/20261007000000_competency_profile_rubric.sql`, then `supabase/migrations/20261008000000_one_ongoing_application.sql`, then `supabase/migrations/20261010000000_application_source_rematch.sql`, then `supabase/migrations/20261010010000_close_out_values.sql`, then `supabase/migrations/20261010020000_one_ongoing_index_repair.sql`, then `supabase/migrations/20261011000000_rematch_offer.sql`, then `supabase/seed.sql` (SQL Editor, or `supabase db push` with the CLI).

**Verifying the S9b rubric migration** (run after `20261007000000_competency_profile_rubric.sql`):
```sql
-- 1. Sections and items: A 3, B 9, C 3
select s.section_code, count(c.competency_id) as items
from public.competency_section s left join public.competency c on c.section_id = s.competency_section_id
group by s.section_code order by s.section_code;

-- 2. The 15 items in order
select s.section_code, c.sort_order, c.competency_name
from public.competency c join public.competency_section s on s.competency_section_id = c.section_id
order by c.sort_order;

-- 3. The old table is gone (expect NULL)
select to_regclass('public.job_competency');

-- 4. Every vacancy's section weights total 0 or 100 (expect no rows)
select job_vacancy_id, sum(weight) from public.job_section_weight group by job_vacancy_id having sum(weight) not in (0, 100);
-- and the converted weights, e.g. Cashier → A 30 / B 30 / C 40
select v.job_title, s.section_code, w.weight
from public.job_section_weight w
join public.job_vacancy v using (job_vacancy_id)
join public.competency_section s using (competency_section_id)
order by v.job_title, s.section_code;

-- 5. New final_evaluation columns and their expressions
select column_name, data_type, is_generated, generation_expression
from information_schema.columns
where table_schema = 'public' and table_name = 'final_evaluation'
  and column_name in ('section_scores', 'overall_rating', 'final_score', 'passed');

-- 6. Rounding: expect 78.41 and 4
select round((79.31 + 77.50) / 2, 2) as final_score,
       case when 77.50 >= 80 then 5 when 77.50 >= 60 then 4 when 77.50 >= 40 then 3 when 77.50 >= 20 then 2 else 1 end as overall_rating;
```
Then run the §6.3 worked-example query (expect 77.50).

**Verifying the S11b migration** (run after `20261008000000_one_ongoing_application.sql`):
```sql
-- 1. New enum values (expect one row each)
select enumlabel from pg_enum where enumtypid = 'public.application_status'::regtype and enumlabel = 'not_selected';
select enumlabel from pg_enum where enumtypid = 'public.pool_reason'::regtype and enumlabel = 'not_selected';

-- 2. The one-ongoing index and its predicate
select indexdef from pg_indexes where schemaname = 'public' and indexname = 'application_one_ongoing_per_applicant';

-- 3. No applicant has more than one ongoing-or-hired application (expect no rows)
select applicant_id, count(*) from public.application
where status in ('waiting_pool','shortlisted','interview_scheduled','interview_confirmed','passed',
                 'passed_awaiting_confirmation','for_endorsement','endorsed','hired')
group by applicant_id having count(*) > 1;

-- 4. The rating-reuse comment is in place
select col_description('public.final_evaluation'::regclass,
  (select attnum from pg_attribute where attrelid = 'public.final_evaluation'::regclass and attname = 'ratings_source_application_id'));
```

**Verifying the S15 migrations** (run after `20261010000000_application_source_rematch.sql` and `20261010010000_close_out_values.sql`, then restart `pnpm dev`):
```sql
-- 1. Every enum value S15 writes (expect 5 rows, present = true on each)
select t.typname, v.value, exists (
         select 1 from pg_enum e where e.enumtypid = t.oid and e.enumlabel = v.value) as present
from (values ('application_source', 'rematch'), ('application_status', 'not_selected'),
             ('pool_reason', 'not_selected'), ('pool_reason', 'standby'),
             ('interview_status', 'cancelled')) as v (typname, value)
join pg_type t on t.typname = v.typname and t.typnamespace = 'public'::regnamespace
order by t.typname, v.value;

-- 2. No application uses 'rematch' yet (expect 0)
select count(*) from public.application where application_source = 'rematch';

-- 3. The S11b index is in place (20261008000000, repaired by 20261010020000; expect one row whose predicate lists
--    the 8 ongoing statuses + hired).
select indexdef from pg_indexes where schemaname = 'public' and indexname = 'application_one_ongoing_per_applicant';
```

**Verifying the S11b repair** (run after `20261010020000_one_ongoing_index_repair.sql`, then restart `pnpm dev`):
```sql
-- 1. The unique index and its predicate (expect one row:
--    CREATE UNIQUE INDEX application_one_ongoing_per_applicant ON public.application USING btree (applicant_id)
--    WHERE (status = ANY (ARRAY['waiting_pool', ..., 'endorsed', 'hired']::application_status[])))
select indexdef from pg_indexes where schemaname = 'public' and indexname = 'application_one_ongoing_per_applicant';

-- 2. It is valid and unique (expect indisunique = true, indisvalid = true)
select i.indisunique, i.indisvalid from pg_index i
where i.indexrelid = 'public.application_one_ongoing_per_applicant'::regclass;

-- 3. No applicant has more than one ongoing-or-hired application (expect no rows)
select applicant_id, count(*) from public.application
where status in ('waiting_pool','shortlisted','interview_scheduled','interview_confirmed','passed',
                 'passed_awaiting_confirmation','for_endorsement','endorsed','hired')
group by applicant_id having count(*) > 1;

-- 4. The rating-reuse comment is in place (expect the "Application whose 15 competency_rating rows…" text)
select col_description('public.final_evaluation'::regclass,
  (select attnum from pg_attribute where attrelid = 'public.final_evaluation'::regclass and attname = 'ratings_source_application_id'));
```

**Verifying the S17 migration** (run after `20261011000000_rematch_offer.sql`, then restart `pnpm dev`):
```sql
-- 1. The new pool_invitation columns (expect 8 rows)
select column_name, data_type from information_schema.columns
where table_schema = 'public' and table_name = 'pool_invitation'
  and column_name in ('applicant_type', 'matching', 'matching_score', 'section_scores', 'interview_score',
                      'final_score', 'ratings_source_application_id', 'application_id')
order by column_name;

-- 2. One pending offer per pool entry (expect one row with "WHERE (status = 'pending'::invitation_status)")
select indexdef from pg_indexes where schemaname = 'public' and indexname = 'pool_invitation_one_pending';

-- 3. The two new foreign keys are ON DELETE SET NULL (expect confdeltype = 'n' twice)
select conname, confdeltype from pg_constraint
where conrelid = 'public.pool_invitation'::regclass and contype = 'f'
  and conname in ('pool_invitation_ratings_source_application_id_fkey', 'pool_invitation_application_id_fkey');
```
**Verifying the Phase 2 migrations** (decisions 14/15; run `20261019000000_final_interview_values.sql`, then `20261019010000_final_interview.sql`, then these, and only then restart `pnpm dev` with the Phase 2 code — the new API sends the new values in its ongoing-status lists):
```sql
-- 1. The last two labels are final_interview_scheduled, for_hiring
select enumlabel from pg_enum where enumtypid = 'public.application_status'::regtype order by enumsortorder;

-- 2. Expect t, t, f
select public.is_active_application_status('final_interview_scheduled'),
       public.is_active_application_status('for_hiring'), public.is_active_application_status('hired');

-- 3. Both index definitions list final_interview_scheduled and for_hiring (the unique one also 'hired')
select indexname, indexdef from pg_indexes
 where schemaname = 'public' and indexname in ('application_one_ongoing_per_applicant', 'application_active_idx');

-- 4. Expect 2 rows
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'endorsement_item'
   and column_name in ('client_interview_at', 'final_interview_details');

-- 5. Juan unchanged: expect endorsed / pending / null
select a.status, i.outcome, i.client_interview_at
  from public.application a join public.applicant p using (applicant_id) join public.user_account u using (user_account_id)
  left join public.endorsement_item i using (application_id)
 where u.email = 'juan@vera.test' and a.job_vacancy_id = 'dc4c5084-7d53-4da9-933e-e6ec91f492db';
```
`notification.notification_type` is plain text, not an enum: the Phase 2 notification types need no migration.

**Verifying the Phase 3 migrations** (decisions 17/18; run `20261020000000_pool_reason_values.sql`, then `20261020010000_job_invitation.sql`, then these, and only then restart `pnpm dev` with the Phase 3 code — the new API sends the new pool reasons and reads `kind`):
```sql
-- 1. pool_reason ends with prescreen_failed, below_threshold, dropped
select enumlabel from pg_enum where enumtypid = 'public.pool_reason'::regtype order by enumsortorder;

-- 2. invitation_kind = rematch_offer, job_invitation
select enumlabel from pg_enum where enumtypid = 'public.invitation_kind'::regtype order by enumsortorder;

-- 3. Every existing row is a rematch offer (expect one row: rematch_offer, n; or no row)
select kind, count(*) from public.pool_invitation group by kind;

-- 4. The one-pending index is unchanged (expect ... WHERE (status = 'pending'::invitation_status))
select indexdef from pg_indexes where schemaname = 'public' and indexname = 'pool_invitation_one_pending';

-- 5. Expect 2 rows
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'job_vacancy' and column_name in ('pool_matched_at', 'pool_match_summary');
```
`application_source` already has `talent_pool` (initial schema); the Phase 3 notification types need no migration.

**Verifying the Phase 4 migration** (decision 20; run `20261021000000_reschedule_requests.sql`, then these, then restart `pnpm dev` with the Phase 4 code — the API reads `reschedule_requests`):
```sql
-- 1. Expect: reschedule_requests | smallint | 0 | NO
select column_name, data_type, column_default, is_nullable from information_schema.columns
 where table_schema = 'public' and table_name = 'application' and column_name = 'reschedule_requests';

-- 2. Expect one CHECK: ((reschedule_requests >= 0) AND (reschedule_requests <= 2))
select pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.application'::regclass and pg_get_constraintdef(oid) like '%reschedule_requests%';

-- 3. Expect 0 (nobody has a request yet)
select count(*) from public.application where reschedule_requests <> 0;

-- 4. Expect '2'
select setting_value from public.system_setting where setting_key = 'max_reschedules';

-- 5. Expect ... WHERE (status = ANY (ARRAY['pending_confirmation'::interview_status, 'confirmed'::interview_status, 'reschedule_requested'::interview_status]))
select indexdef from pg_indexes where schemaname = 'public' and indexname = 'interview_one_open_per_application';
```
User Management (decision 19) needs no migration: `user_account.account_status`, `created_by` and the auth trigger exist since the initial schema.

**Verifying the Phase 4 Part C migration** (decision 16; run `20261021010000_application_document.sql`, then these, then restart `pnpm dev` with the Part C code — apply writes `application_document`):
```sql
-- 1. Expect 3 rows: application_id uuid NO | supporting_document_id uuid NO | attached_at timestamp with time zone NO now()
select column_name, data_type, is_nullable, column_default from information_schema.columns
 where table_schema = 'public' and table_name = 'application_document' order by ordinal_position;

-- 2. Expect: t (RLS on)
select relrowsecurity from pg_class where oid = 'public.application_document'::regclass;

-- 3. Expect 0 (no policies: API only, rule 6)
select count(*) from pg_policies where schemaname = 'public' and tablename = 'application_document';

-- 4. Expect 3 rows: PRIMARY KEY (application_id, supporting_document_id);
--    FOREIGN KEY (application_id) REFERENCES application(application_id) ON DELETE CASCADE;
--    FOREIGN KEY (supporting_document_id) REFERENCES supporting_document(supporting_document_id) ON DELETE RESTRICT
select pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.application_document'::regclass order by contype desc;

-- 5. Expect 1 row: application_document_document_idx ... (supporting_document_id)
select indexdef from pg_indexes where schemaname = 'public' and indexname = 'application_document_document_idx';

-- 6. Expect 0 (new table)
select count(*) from public.application_document;
```

**Verifying the decision 37C migrations** (client-outcome stages, approved Oct 24 as C-a; run `20261024000000_outcome_stage_values.sql`, then `20261024010000_outcome_stages.sql`, then these, and only then restart `pnpm dev` with the Unit C code — the API sends the new values in its ongoing-status lists). Applied and verified by the owner on Oct 24:
```sql
-- 1. The last three labels are for_training, for_requirements, for_orientation (after for_hiring)
select enumlabel from pg_enum where enumtypid = 'public.application_status'::regtype order by enumsortorder;

-- 2. Expect t, t, t, f
select public.is_active_application_status('for_training'), public.is_active_application_status('for_requirements'),
       public.is_active_application_status('for_orientation'), public.is_active_application_status('hired');

-- 3. Both index definitions list the three stages (the unique one also 'hired', last)
select indexname, indexdef from pg_indexes
 where schemaname = 'public' and indexname in ('application_one_ongoing_per_applicant', 'application_active_idx');

-- 4. The unique index is unique and valid (expect t, t)
select i.indisunique, i.indisvalid from pg_index i
 where i.indexrelid = 'public.application_one_ongoing_per_applicant'::regclass;

-- 5. No row uses the new statuses yet (expect 0)
select count(*) from public.application where status in ('for_training', 'for_requirements', 'for_orientation');
```
`notification.notification_type` is plain text: the new notice types `for_training`, `for_requirements`, `for_orientation` need no migration. The endorsement item's outcome for Training failed reuses `endorsement_outcome = not_hired` (remarks "Training failed"); no enum change.

**Verifying the decision 39-4 migration** (applicant deactivation reason, approved Oct 25; run `20261025000000_account_deactivation_reason.sql`, then these, then restart `pnpm dev` with the Unit 4 code):
```sql
-- 1. The column: text, nullable, no default
select column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public' and table_name = 'user_account' and column_name = 'deactivation_reason';

-- 2. Who has a reason: only inactive applicants; never staff, never active accounts
select role, account_status, count(*) as accounts, count(deactivation_reason) as with_reason
  from public.user_account
 group by role, account_status
 order by role, account_status;

-- 3. Inactive applicants without a reason (no pool remark to copy); ids only, no names
select u.user_account_id
  from public.user_account u
 where u.role = 'applicant' and u.account_status = 'inactive' and u.deactivation_reason is null;

-- 4. No pool entry of an inactive applicant still holds a remark (the reason has one home)
select count(*) as remarks_left
  from public.talent_pool tp
  join public.applicant p on p.applicant_id = tp.applicant_id
  join public.user_account u on u.user_account_id = p.user_account_id
 where u.account_status = 'inactive' and tp.remarks is not null;
```
Results on Oct 25, 2026: 1) one row `text`, `YES`, null; 2) admin 1, hr 1, applicant 6, all active, `with_reason` 0 everywhere (no inactive applicants, so nothing was backfilled); 3) no rows; 4) `remarks_left` 0.

**Verifying migration #18 `v2_foundation`** (v2, decision 55 core: applicant email outbox; approved by the owner Dec 2, 2026). Run `20261204010000_v2_foundation.sql` in the SQL Editor **before** starting the new API code: `notify()` reads `email_template`, so without it every notice insert fails. Then run:
```sql
select (select count(*) from public.email_template)                                        as templates,        -- 27
       (select count(*) from public.email_template where template_key like 'hr\_%')         as staff_templates,  -- 0
       (select relrowsecurity from pg_class where oid = 'public.email_template'::regclass)  as rls_on,           -- true
       (select data_type || '/' || is_nullable || '/' || column_default
          from information_schema.columns
         where table_schema = 'public' and table_name = 'notification' and column_name = 'email_attempts') as attempts_col; -- smallint/NO/0
```
Expected: `27`, `0`, `true`, `smallint/NO/0`. After a test application with `JOBS_ENABLED=true` and SMTP set, `select email_status, email_attempts, email_error from public.notification order by created_at desc limit 5` shows `sent` (applicant) and `not_required` (staff).

**Verifying `20261205000000_v2_applicant_consent.sql`** (v2, decisions 42 / 49 Part B; approved by the owner Dec 2, 2026). Run it in the SQL Editor **before** starting the new API code: the API writes `consent_record` and reads `talent_pool_opt_in`. Then run:
```sql
select (select count(*) from pg_type where typname = 'consent_kind')                               as enum_ok,       -- 1
       (select relrowsecurity from pg_class where oid = 'public.consent_record'::regclass)          as rls_on,        -- true
       (select data_type || '/' || is_nullable || '/' || column_default from information_schema.columns
         where table_schema = 'public' and table_name = 'user_account' and column_name = 'talent_pool_opt_in') as opt_in_col, -- boolean/NO/false
       (select count(*) from public.consent_record)                                                  as consent_rows,  -- 0
       (select count(*) from public.user_account where talent_pool_opt_in)                           as opted_in,      -- 0
       (select prosrc like '%consent_record%' from pg_proc where proname = 'handle_confirmed_auth_user') as trigger_writes_consent; -- true
-- After one test sign-up: 3 rows (privacy_notice true 1.0 · terms true 1.0 · talent_pool as ticked), source 'signup'
select kind, granted, document_version, source from public.consent_record where user_account_id = '<new user id>' order by kind;
```
Expected: `1`, `true`, `boolean/NO/false`, `0`, `0`, `true`; after a sign-up, 3 rows. After Setup's Confirm profile: one more row `profile_declaration` / `profile`; after applying: `profile_declaration` / `apply`.

**Verifying `20261205005000_v2_applicant_photo.sql`** (v2, decision 48; approved by the owner Dec 2, 2026). Run it in the SQL Editor **before** starting the new API code: the API reads and writes `applicant.photo_path` and uses the `photos` bucket. Then run:
```sql
select (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'applicant'
           and column_name in ('photo_path', 'photo_updated_at'))                                   as photo_cols,    -- 2
       (select count(*) from pg_constraint
         where conname in ('applicant_photo_path_format', 'applicant_photo_set_together'))          as photo_checks,  -- 2
       (select public::text || '/' || file_size_limit || '/' || array_to_string(allowed_mime_types, ',')
          from storage.buckets where id = 'photos')                                                 as photos_bucket, -- false/2097152/image/jpeg,image/png
       (select count(*) from public.applicant where photo_path is not null)                         as with_photo;    -- 0
```
Expected: `2`, `2`, `false/2097152/image/jpeg,image/png`, `0`. After one upload on My Profile, `with_photo` is `1` and Storage shows one file under `photos/<applicant_id>/`; after a replace still one file; after Remove, `0` and no file. **Erasing an applicant by hand** (owner's procedure) must also delete `photos/<applicant_id>/` from Storage.

**Verifying `20261205006000_v2_applicant_address.sql`** (v2, decision 46; approved by the owner Dec 2, 2026). Run it in the SQL Editor **before** starting the new API code: the API reads and writes the address codes. Then run:
```sql
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'applicant'
          and column_name in ('province_code', 'city_code', 'barangay_code', 'barangay', 'zip_code')) as address_cols, -- 5
       (select count(*) from pg_constraint where conname = 'applicant_zip_code_format')                 as zip_check,    -- 1
       (select count(*) from pg_indexes where schemaname = 'public' and indexname = 'applicant_city_code_idx') as city_idx, -- 1
       (select count(*) from public.applicant where city_code is null)                                  as to_complete;  -- = existing applicants
```
Expected: `5`, `1`, `1`, and `to_complete` = the number of applicants (no backfill). After a Setup with the new form, the row holds the three codes, the names written from them (e.g. `City of Malolos`, `Bulacan`, the barangay) and the ZIP.

**Verifying `20261206000000_v2_skills_bank.sql`** (v2, decision 50 Part A; approved by the owner Dec 2, 2026). Run it in the SQL Editor **before** starting the new API code: vacancy create / edit now writes `job_vacancy_skill`. Then run:
```sql
select (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('skill_category', 'skill', 'skill_alias', 'job_vacancy_skill'))            as tables,        -- 4
       (select count(*) from pg_class where relrowsecurity
          and oid in ('public.skill_category'::regclass, 'public.skill'::regclass,
                      'public.skill_alias'::regclass, 'public.job_vacancy_skill'::regclass))            as rls_on,        -- 4
       (select count(*) from pg_indexes where schemaname = 'public'
          and indexname in ('skill_category_name_key', 'skill_name_key', 'skill_alias_alias_key'))       as unique_names,  -- 3
       (select count(*) from public.skill)                                                               as skills;        -- 0 until import / seed:demo
```
Expected: `4`, `4`, `3`, `0`. After `pnpm --filter api seed:demo` on a reset database: 8 skills in "Retail", and each demo vacancy has 4 `job_vacancy_skill` rows whose names, in `sort_order`, equal its `required_skills` lines.

**Verifying `20261206005000_v2_job_roles_templates.sql`** (v2, decision 51; approved by the owner Dec 2, 2026).
- Run it in the SQL Editor **before** starting the new API code: vacancy create / edit now writes `job_role_id`, and New vacancy reads the templates.
- Then run:
```sql
select (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('job_role', 'vacancy_template', 'vacancy_template_skill'))                 as tables,        -- 3
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'job_vacancy'
          and column_name in ('job_role_id', 'created_from_template_id'))                               as vacancy_cols,  -- 2
       (select count(*) from pg_constraint where conname in ('job_vacancy_job_role_fk', 'job_vacancy_template_fk',
          'vacancy_template_skill_skill_fk'))                                                            as fks,           -- 3
       (select count(*) from pg_class where relrowsecurity and oid in ('public.job_role'::regclass,
          'public.vacancy_template'::regclass, 'public.vacancy_template_skill'::regclass))              as rls_on,        -- 3
       (select count(*) from public.job_vacancy where job_role_id is null)                               as without_role;  -- = existing vacancies
```
- **Expected:** `3`, `2`, `3`, `3`, and `without_role` = the number of existing vacancies (no backfill).
- **After `pnpm --filter api seed:demo` on a reset database:** the job roles "Cashier" and "Store Crew" exist, and each demo vacancy has its role.
- **After creating a vacancy from a template:** `job_vacancy.created_from_template_id` = the template, and that template's `usage_count` went up by 1.

**Verifying `20261206007000_v2_vacancy_cities.sql`** (v2, decision 47; approved by the owner Dec 2, 2026).
- Run it in the SQL Editor **before** starting the new API code: vacancy create / edit and the applicant job list now read and write `job_vacancy_city`.
- Then run:
```sql
select (select count(*) from information_schema.tables
          where table_schema = 'public' and table_name = 'job_vacancy_city')                            as tbl,        -- 1
       (select count(*) from pg_indexes where schemaname = 'public'
          and indexname in ('job_vacancy_city_pkey', 'job_vacancy_city_city_code_idx'))                 as idx,        -- 2
       (select relrowsecurity from pg_class where oid = 'public.job_vacancy_city'::regclass)            as rls_on,     -- true
       (select count(*) from public.job_vacancy_city)                                                   as city_rows;  -- 0
```
- **Expected:** `1`, `2`, `true`, `0`.
- **After a draft is saved with the city "City of Baliwag":**
  - one row: `0301403000`, `City of Baliwag`, `0301400000`, `Bulacan`;
  - an applicant whose `city_code` is another city gets `prescreen_failed` with "Your city or municipality is outside this job's area."

**Verifying `20261206009000_v2_reapply_rules.sql`** (v2, decision 52; approved by the owner Dec 2, 2026).
- Run it in the SQL Editor **before** starting the new API code. Every eligibility query now reads `job_vacancy.reapply_*` and `reapply_exception`.
- Then run:
```sql
select (select count(*) from pg_type where typname in ('reapply_wait_unit', 'reapply_scope', 'reapply_counts_from')) as enums,         -- 3
       (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('company_reapply_rule', 'reapply_exception'))                                          as tables,        -- 2
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'job_vacancy'
          and column_name like 'reapply\_%')                                                                         as vacancy_cols,  -- 6
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'vacancy_template'
          and column_name like 'reapply\_%')                                                                         as template_cols, -- 5
       (select count(*) from public.job_vacancy where reapply_wait_value <> 1 or reapply_wait_unit <> 'year'
          or reapply_applies_to <> 'any_failed' or reapply_counts_from <> 'result_date' or reapply_allow_early)     as changed,       -- 0
       (select setting_value->>'waitUnit' from public.system_setting where setting_key = 'default_reapply_rule')    as default_unit;  -- year
```
- **Expected:** `3`, `2`, `6`, `5`, `0`, `year`. Every existing vacancy holds the old 1-year rule, so nothing changes until HR changes a rule.
- **After giving a client a 6-month rule and saving a new draft for it:** that vacancy's `reapply_wait_value` = 6, `reapply_wait_unit` = `month`, `reapply_rule_overridden` = false.
- **After HR allows an early reapply and the applicant applies to that client:** the `reapply_exception` row has `used_at` and `used_application_id`.

**Verifying `20261206009500_v2_resume_formats.sql`** (v2, decision 43; approved by the owner Dec 3, 2026).
- Run it in the SQL Editor **before** starting the new API code. The API writes `extraction_source` / `ocr_confidence` and uploads DOCX / JPG / PNG resumes.
- Then run:
```sql
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'resume_extraction'
          and column_name in ('extraction_source', 'ocr_confidence'))                                       as cols,      -- 2
       (select count(*) from pg_constraint
         where conname in ('resume_extraction_source_check', 'resume_extraction_ocr_check'))                as checks,    -- 2
       (select array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'resumes')            as resumes,   -- the 4 types
       (select array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'documents')          as documents, -- application/pdf
       (select count(*) from public.resume_extraction where extraction_source <> 'pdf_text')                 as non_pdf;   -- 0
```
- **Expected:** `2`, `2`, `application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png`, `application/pdf`, `0`.
- **After an applicant confirms a profile from a phone photo:** the extraction has `extraction_source = 'ocr'` and an `ocr_confidence` object, and the resume has `mime_type = 'image/jpeg'`.

**Verifying `20261206010000_v2_employment_history.sql`** (v2, decision 45; approved by the owner Dec 3, 2026).
- Run it in the SQL Editor **before** starting the new API code. Confirm writes `employment_history` rows, and My Profile reads them.
- Then run:
```sql
select (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('employment_history', 'employment_gap_note'))                               as tables,   -- 2
       (select count(*) from pg_class where relname in ('employment_history', 'employment_gap_note')
          and relrowsecurity)                                                                            as rls_on,   -- 2
       (select count(*) from pg_policies where tablename in ('employment_history', 'employment_gap_note'))  as policies, -- 0
       (select count(*) from pg_constraint where conname in ('employment_history_months_check',
          'employment_history_first_of_month_check', 'employment_history_still_employed_check',
          'employment_gap_note_unique', 'employment_gap_note_months_check'))                             as checks,   -- 5
       (select count(*) from pg_trigger where tgname = 'set_updated_at'
          and tgrelid = 'public.employment_history'::regclass)                                           as trigger,  -- 1
       (select count(*) from public.employment_history)                                                  as job_rows; -- 0
```
- **Expected:** `2, 2, 0, 5, 1, 0`.
- **After a new applicant confirms a profile** from a resume with jobs: one row per job with `source = 'resume'` (a current job has `still_employed`).
- **After Save on My Profile:** a new `consent_record` row (`profile_declaration`, source `profile`).

**Verifying `20261206011000_v2_applicant_data_versions.sql`** (v2, decision 44; approved by the owner Dec 3, 2026).
- Run it in the SQL Editor **before** starting the new API code. Every save reads and writes versions, and matching reads `match_sections`.
- The backfill switches off `set_updated_at` on `applicant` (`20261006000000_initial_schema.sql:654`) while it sets `current_data_version_id`.
- Then run:
```sql
select (select count(*) from pg_type where typname = 'data_version_kind')                                as enum_kind,         -- 1
       (select relrowsecurity from pg_class where relname = 'applicant_data_version')                    as rls_on,            -- true
       (select count(*) from public.applicant a
          where exists (select 1 from public.resume r where r.applicant_id = a.applicant_id and r.is_current)
            and a.current_data_version_id is null)                                                       as without_version,   -- 0
       (select count(*) from public.applicant_data_version where version_number = 1)                     as v1_rows,           -- = applicants with a resume
       (select count(*) from public.applicant_data_version v
          join public.resume_extraction x on x.resume_id = v.resume_id
         where v.match_sections is distinct from x.sections)                                            as changed_inputs,    -- 0
       (select count(*) from public.application where data_version_id is not null)                      as linked_apps;       -- 0
```
- **Expected:** `1, true, 0, N, 0, 0`.
- **After an applicant edits skills** (Review extracted details): v2 (`edit`, `changed_fields = ["skills"]`). If the application was `waiting_pool` / `shortlisted`, its `matching_result.computed_at` moves and `data_version_id` points to v2. *(Decision 66, Dec 12, 2026: skills and job content change only at the review after an upload, so check this with a resume replace whose review changed the chips or a job: v2 is `upload`, `changed_fields` includes `skills` / `employment` / `resume`, `employment_history` holds the reviewed jobs, and `application.resume_id` is the new file. A reasons-only Employment history save gives v2 `edit` with `changed_fields = ["employment"]` and no recompute.)*

**Verifying `20261206012000_v2_applicant_skills.sql`** (v2, decision 50 Part B; approved by the owner Dec 3, 2026).
- Run it in the SQL Editor **before** starting the new API code. Confirm, replace and the Review-extracted save write `applicant_skill` and `unmapped_skill_term`.
- Then run:
```sql
select (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('applicant_skill', 'unmapped_skill_term'))                                  as tables,    -- 2
       (select count(*) from pg_class where relname in ('applicant_skill', 'unmapped_skill_term')
          and relrowsecurity)                                                                            as rls_on,    -- 2
       (select count(*) from pg_policies where tablename in ('applicant_skill', 'unmapped_skill_term'))    as policies,  -- 0
       (select count(*) from public.applicant_skill)                                                     as app_skills, -- 0 (never retroactive)
       (select count(*) from public.unmapped_skill_term)                                                 as terms;     -- 0
```
- **Expected:** `2, 2, 0, 0, 0`.
- **After an applicant saves skills** in Review extracted details: one `applicant_skill` row per bank skill hit (with that version's id), and new terms in `unmapped_skill_term` (status `new`). *(Decision 66: the same after a Setup confirm or a resume replace, the only saves that build the skill list now.)*

**Verifying `20261206013000_v2_interviews.sql`** (v2, decision 53; approved by the owner Dec 5, 2026).
- Run it in the SQL Editor **before** starting the new API code: scheduling writes the four `interview_schedule` columns, and System Settings reads the two settings and the connection.
- Then run:
```sql
select (select count(*) from information_schema.tables
          where table_schema = 'public' and table_name = 'google_calendar_connection')                       as tbl,         -- 1
       (select relrowsecurity from pg_class where oid = 'public.google_calendar_connection'::regclass)       as rls_on,      -- true
       (select count(*) from pg_policies
          where schemaname = 'public' and tablename = 'google_calendar_connection')                          as policies,    -- 0
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'interview_schedule'
          and column_name in ('calendar_event_id', 'meeting_link_source', 'calendar_synced_at', 'reminders_minutes')) as cols,  -- 4
       (select count(*) from pg_constraint where conname in ('interview_schedule_link_source_check',
          'interview_schedule_meet_has_event', 'interview_schedule_event_id_check', 'interview_schedule_reminders_check')) as checks, -- 4
       (select count(*) from public.interview_schedule
          where meeting_link_source <> 'manual' or calendar_event_id is not null or reminders_minutes <> '{}') as changed,     -- 0
       (select count(*) from public.system_setting
          where setting_key in ('calendar_settings', 'interview_default_reminders'))                         as settings,    -- 2
       (select count(*) from public.google_calendar_connection)                                             as connections; -- 0
```
- **Expected:** `1, true, 0, 4, 4, 0, 2, 0`.
- **After the admin connects:** one row, `calendar_id = primary`, `refresh_token_encrypted` starts `v1:`, `last_error` null.
- **After HR schedules with the Meet link:** the attempt has `meeting_link_source = google_meet`, an event id and `meeting_link` = `https://meet.google.com/…`.

**Verifying `20261206014000_v2_competency_profile.sql`** (v2, decision 54; approved by the owner on 2026-12-05).
- Run it in the SQL Editor **before** starting the API code of decision 54: rating inserts write `competency_label`, and the Competency profile page and `/vacancies/defaults` read `default_weight` and `audit_log`.
- Then run:
```sql
select (select string_agg(section_code || ' ' || default_weight, ', ' order by sort_order) from public.competency_section) as defaults,
       (select sum(default_weight) from public.competency_section)                                                 as weight_total,
       (select is_nullable from information_schema.columns where table_schema = 'public'
          and table_name = 'competency_rating' and column_name = 'competency_label')                             as label_nullable,
       (select count(*) from public.competency_rating r join public.competency c using (competency_id)
          where r.competency_label <> c.competency_name)                                                         as label_mismatch,
       (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'audit_log') as audit_tbl,
       (select relrowsecurity from pg_class where oid = 'public.audit_log'::regclass)                              as rls_on,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'audit_log')                 as policies,
       (select count(*) from pg_constraint where conname in ('competency_section_default_weight_check', 'audit_log_area_check',
          'audit_log_action_check', 'audit_log_entity_id_check', 'audit_log_has_value'))                          as checks,
       (select count(*) from pg_indexes where schemaname = 'public' and indexname = 'audit_log_area_created_idx')  as idx,
       (select count(*) from public.audit_log)                                                                   as log_rows;
```
- **Expected:** `A 30.00, B 30.00, C 40.00 · 100.00 · NO · 0 · 1 · true · 0 · 5 · 1 · 0`.
- **After HR saves the profile** (e.g. renames an item): one `audit_log` row (`competency_profile`, `item_renamed`, before / after names), the item's `competency_name` changed, no name starting with `~tmp:`.
- **After an evaluation:** each new `competency_rating` row has `competency_label` = the item's name at that moment.

**Verifying `20261206015000_v2_client_role.sql`** (v2, decision 59; approved by the owner on 2026-12-06).
- Run it alone in the SQL Editor (it commits the enum value; Postgres cannot use a new value in the transaction that adds it), **before** `20261206016000` and before the API code of decision 59 runs.
- Then run:
```sql
select count(*) as client_role
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'user_role' and t.typnamespace = 'public'::regnamespace and e.enumlabel = 'client';
```
- **Expected:** `1`.

**Verifying `20261206016000_v2_client_accounts.sql`** (v2, decision 59; approved by the owner on 2026-12-06; needs file 15 committed).
- Run it in the SQL Editor after file 15, before starting the API code of decision 59 (publish, the vacancy pages and the company drawer read the new columns).
- Then run:
```sql
select (select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum e join pg_type t on t.oid = e.enumtypid
          where t.typname = 'client_approval_status' and t.typnamespace = 'public'::regnamespace)          as approval_values,
       (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('company_user', 'vacancy_approval_event'))                                   as tables,
       (select count(*) from pg_class where relnamespace = 'public'::regnamespace
          and relname in ('company_user', 'vacancy_approval_event') and relrowsecurity)                   as rls_on,
       (select count(*) from pg_policies where schemaname = 'public'
          and tablename in ('company_user', 'vacancy_approval_event'))                                    as policies,
       (select count(*) from information_schema.columns where table_schema = 'public'
          and table_name = 'job_vacancy' and column_name like 'client\_approval\_%')                      as vacancy_cols,
       (select count(*) from information_schema.columns where table_schema = 'public'
          and table_name = 'company' and column_name = 'requires_client_approval')                        as company_col,
       (select count(*) from pg_constraint where conname in ('job_vacancy_client_approval_check',
          'vacancy_approval_event_action_check', 'vacancy_approval_event_reason_check',
          'vacancy_approval_event_comment_check'))                                                        as checks,
       (select count(*) from pg_indexes where schemaname = 'public' and indexname in ('company_user_company_idx',
          'job_vacancy_client_approval_idx', 'vacancy_approval_event_vacancy_idx'))                       as idx,
       (select count(*) from public.company where requires_client_approval)                               as requiring,
       (select count(*) from public.job_vacancy where client_approval_status <> 'not_sent')               as changed,
       (select count(*) from public.vacancy_approval_event)                                               as events;
```
- **Expected:** `not_sent,pending,approved,changes_requested · 2 · 2 · 0 · 4 · 1 · 4 · 3 · 0 · 0 · 0`.
- **After a client account is created** (User Management → Client accounts): one `company_user` row, and `select count(*) from public.company_user cu join public.user_account u using (user_account_id) where u.role <> 'client'` returns `0`.
- **After Send for approval:** the vacancy is `pending` with `client_approval_requested_at` set, and one `vacancy_approval_event` row `sent`.

**Verifying `20261206017000_v2_company_logo.sql`** (v2, item 82; approved by the owner on Dec 16, 2026).
- Run it in the SQL Editor **before** starting the API code of item 82 (the company window, the company avatars and the client header read `company.logo_path` and use the `logos` bucket).
- Then run:
```sql
select (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'company' and column_name = 'logo_path') as logo_col,     -- 1
       (select count(*) from pg_constraint where conname = 'company_logo_path_format')             as logo_check,   -- 1
       (select public::text || '/' || file_size_limit || '/' || array_to_string(allowed_mime_types, ',')
          from storage.buckets where id = 'logos')                                                  as logos_bucket, -- false/1048576/image/png,image/jpeg,image/webp
       (select count(*) from public.company where logo_path is not null)                            as with_logo;    -- 0
```
- **Expected:** `1 · 1 · false/1048576/image/png,image/jpeg,image/webp · 0`.
- **After one upload** in the company window: `with_logo` is `1` and Storage shows one file under `logos/<company_id>/`; after a replace still one file; after Remove logo, `0` and no file.
- **Result (owner, Dec 16, 2026, v2 project):** `logo_col 1 · logo_check 1 · logos_bucket false/1048576/image/png,image/jpeg,image/webp · with_logo 0`, matching the expected line.
- **Final-test reset** (`supabase/scripts/reset-all-for-final-test.sql`, item 82): empty the `logos` bucket in the dashboard with the other four first; the script refuses to run while any file is left in the five buckets.

**Checking the document types (decision 29; no migration, read-only)** — run once before the final test:
```sql
-- Expect 0 rows on the reset database. Later, only certificate / diploma / other may appear;
-- any other value would be legacy data (still shown with its label, but it cannot be re-uploaded as that type).
select 'supporting_document' as source, document_type::text, count(*) from public.supporting_document group by 2
union all
select 'document_request', document_type::text, count(*) from public.document_request group by 2;
```

4. Create the admin account with the seed script (TRD §7).

If you must keep data, write a new migration that `ALTER`s the old tables instead (rename `address → address_line`, drop `status`/`registration_date`, add `education_level`, etc.).

---

## 8. Concurrency and row locks

**One global lock order** for every transaction that locks more than one row (`select … for update`):

```
company  →  job_vacancy  →  applicant  →  application
```

*v2, decision 59:* `company` is the new first level. Only the client-approval flag (`for no key update`), publish and Send for approval (`for share`) lock a company row; everyone else starts at `job_vacancy` as before. `for share` and `for no key update` conflict, so a flag change and a publish or send of the same company serialize; the foreign-key `key share` lock taken by vacancy inserts conflicts with neither.

A transaction may skip a level, but never locks an earlier level after a later one. Two transactions therefore always wait in the same direction and cannot deadlock. Every lock site has a comment pointing here.

| Transaction | Locks, in order | Code |
|---|---|---|
| Apply (S11/S11b) | job_vacancy (`lockVacancy`) → applicant (`lockApplicant`) → inserts the application; the shortlist refresh re-takes the same vacancy lock | `applications.service.js` |
| Verify / reject resume or document (S12) | job_vacancy → application | `screening.service.js` → `withShortlistedApplication` |
| Document request (S12) | job_vacancy → application | same |
| Drop (S12) | job_vacancy → applicant → application, then `refreshShortlist` (vacancy already held) | `screening.service.js` → `dropApplication` |
| Data version save + recompute (v2, decision 44) | job_vacancy (only when recomputing) → applicant (`lockForVersion`, first in the save) → application (`lockApplicationForRecompute`), then `refreshShortlist`; svc `/match` ran before the transaction | `domain/dataVersions.js` |
| Schedule interview / edit time / applicant confirm (S13) | job_vacancy → application; the attempt is read again after the application lock. *Decision 53:* a Meet change calls Google **before** the transaction (no lock held); inside it, the attempt's `calendar_event_id` is re-read and must equal the first read (else 409 "The calendar was just updated…"); a transaction that fails afterwards deletes / moves back the event | `interviews.service.js` |
| Own-link calendar event after the commit (decision 53, owner change 1) | **Exception: no lock.** After the schedule / edit / approve commits, `calendar.repository.setAttemptEvent` writes the new event id in ONE statement: `update … set calendar_event_id = $2, calendar_synced_at = now() where interview_schedule_id = $1 and calendar_event_id is not distinct from $3 and status = any(live)` (compare-and-set). Safe because every other writer of the attempt holds the application lock and changes `status` or `calendar_event_id`, so a concurrent edit, cancel or no-show makes it a no-op; the new event is then deleted again | `modules/calendar/calendarSync.js` → `syncOwnLinkEvent` |
| Calendar cleanup after a cancel (decision 53) | none: the archive / fill close-out, the 39-4 deactivation and the no-show return the cancelled attempts' event ids from their own transaction; the Google deletes run **after** the commit (and after the ban / the rematch / the read-back), concurrently, best effort | `calendarSync.deleteEvents` |
| Mark no-show (S13) | the Drop transaction above (job_vacancy → applicant → application); its `checkLocked` hook re-reads and closes the attempt under those locks | `interviews.service.js` → `markNoShow` |
| Evaluate (S14) | job_vacancy → applicant (the `talent_pool` entry is per applicant) → application; the latest attempt (with `scheduled_at <= now()`) and the application's matching/passing scores are read again after the application lock; then `competency_rating` × 15, `final_evaluation`, attempt → `completed`, status change, pool entry. *Decision 54:* right **after the application lock**, the profile lock **shared** (`pg_advisory_xact_lock_shared(hashtext('vera.competency_profile'))`), then the active items re-read and compared with the form's `profileVersion` and ids (different → 409); `competency_rating` × the active items, each with its `competency_label` read in the same insert | `evaluations.service.js` → `evaluateApplication` |
| Competency profile save (decision 54) | **only** the profile lock, **exclusive** (`pg_advisory_xact_lock(hashtext('vera.competency_profile'))`), taken first; then the profile is read and compared with the page's version (different → 409) and `competency`, `competency_section` and `audit_log` are written. **No** job_vacancy, applicant or application row is locked, and no row lock at all. Why it cannot deadlock with Evaluate: Evaluate takes its row locks first and the profile lock last, and the save holds the profile lock while waiting for nothing else; so either the save waits for running evaluations (shared) to commit, or an evaluation waits at its last lock for the save to commit (then re-reads the profile and answers 409 when it changed). Evaluate inserts its ratings (which reference `competency`) only while it holds the shared lock, so it never touches `competency` while a save is running | `competencies.service.js` → `saveProfile` |
| Reuse ratings (S14) | job_vacancy → applicant → application; verification, the WSM-03 source lookup, and the scores are read again after the application lock; then `final_evaluation`, status change, pool entry. *Decision 54:* scored on the source interview's own ratings (`listSourceRatings`), never the active profile, so it takes no profile lock | `evaluations.service.js` → `reuseRatings` |
| Notify (S15) | job_vacancy → every selected application in one statement, ascending id (`order by a.application_id for update of a`); no applicant row (no pool entry). Vacancy status and places left are read under the vacancy lock; each application's status after its lock. *Decision 39-3: the same transaction writes the endorsement batch and items, both status moves, the notices, the vacancy status (endorsing) and, for an open job, the job-invitation expiry (vacancy already held); the place check runs after the application locks (only passed rows take a new place)* | `ranking.service.js` → `notifyApplicants` |
| ~~Applicant confirm / decline endorsement (S15)~~ | *Removed by decision 37B (Oct 24): no applicant answer* | — |
| ~~Remove from endorsement (decision 37B)~~ *(removed by decision 39-3)* | job_vacancy → application (no applicant row: no pool entry is written); the status is read again after the application lock (only `for_endorsement`; a Create endorsement or close-out that won → 409) | `endorsements.service.js` → `removeFromEndorsement` |
| Remove at the final interview (decision 39-3; replaces the row above) | job_vacancy → applicant → application (`lockItemApplication`; status `final_interview_scheduled` and the item outcome `pending` re-read under the lock), then the item's remarks and the status move | `endorsements.service.js` → `removeFromEndorsement(itemId)` |
| Archive + close-out (S15; fill in S16) | job_vacancy (the archive's `lockVacancy`, held by the caller) → every affected applicant in one statement, ascending id → every affected application in one statement, ascending id (`for update of a`), level by level; statuses read again under the application locks, then moved one by one in application-id order as the system | `vacancies.service.js` → `changeVacancyStatus` → `domain/closeOut.js` → `closeOutVacancy` |
| Create endorsement (S16) | job_vacancy → every affected applicant (for_endorsement + passed) in one statement, ascending id → every affected application, ascending id (`for update of a`); statuses re-read; endorsed moves as HR, standby moves as the system; vacancy → endorsing *(removed by decision 39-3: Notify writes the batch)* | `endorsements.service.js` → `createEndorsement` |
| Client decision (S16), incl. the fill | job_vacancy → this applicant **plus, when the hire will fill (hired count + 1 ≥ slots, read under the vacancy lock), every applicant `closeOutCandidates(…, "filled")` returns**, in one statement, ascending id → the endorsed application (status and item outcome re-read) → on fill, `closeOutVacancy` (its applicant locks are then already held, so no applicant is locked after an application) | `endorsements.service.js` → `recordOutcome` |
| Training failed (S16; decision 37C: by item, only at For training) | job_vacancy → applicant (pool entry) → application (status and item outcome re-read under the lock); the item outcome is written only while the application lock is held | `endorsements.service.js` → `markTrainingFailed` |
| Final interview / stage advance (Phase 2; decision 37C replaces For hiring) | job_vacancy → applicant → application (status and item outcome re-read under the lock); the endorsement item is written only while the application lock is held | `endorsements.service.js` → `scheduleFinalInterview`, `advanceStage` |
| Vacancy edit / publish / close / reopen (S9) | job_vacancy. *Decision 59:* publish locks the company first (below); a draft edit that changes a client-visible field takes the approval back under the same vacancy lock (`withdrawApproval`, reason `edited`) | `vacancies.service.js` |
| Client approval flag on / off (decision 59, `PATCH /companies/:id/client-approval`) | company `for no key update` → (off only) the company's drafts in `pending` / `approved`, one statement, `order by job_vacancy_id for update` (the state is re-read under the lock) → the company update → one `withdrawn` event per vacancy (reason `flag_off`) + the client notices | `companies.service.js` → `setClientApproval`; `domain/clientApproval.js` |
| Publish (decision 59) | read `company_id` (no lock) → company `for share` → job_vacancy (`lockVacancy`); a different `company_id` under the lock → 409 "This vacancy changed meanwhile. Reload and try again."; then the guard (`publishBlockReason`) | `vacancies.service.js` → `changeVacancyStatus` |
| Send for approval (decision 59) | the same as Publish (company `for share` → job_vacancy); then the state check, `pending`, one `sent` event, the client notices | `vacancies.service.js` → `sendForApproval` |
| Approve / Request changes (decision 59, client) | job_vacancy only, scoped to the client's company (`where job_vacancy_id = $1 and company_id = $2 for update`); compare-and-set on `draft` + `pending` | `client-vacancies.service.js` |
| Archive of a draft (decision 59) | job_vacancy (the archive's lock); a pending or approved draft is taken back (reason `archived`) under it | `vacancies.service.js` → `changeVacancyStatus` |
| Rematch scan + offer (S17) | the scan (reads + svc `/match` per vacancy) runs with **no transaction**; then one transaction: applicant only (`lockApplicant`; no vacancy row is changed) → source, pool entry, BR-17, and pending offer re-read → insert `pool_invitation` (the `pool_invitation_one_pending` index is the last line) → pool availability `invited` → notices | `rematch.service.js` → `runRematch` |
| Rematch accept (S17) | job_vacancy (`lockVacancy`) → applicant (`lockApplicant`) → offer re-read; re-checks (vacancy status, endorsement count, BR-17, BR-19, applied, profile, scores) under these locks → inserts the application, `matching_result`, `final_evaluation`; offer `accepted`; pool entry closed. A failed re-check commits offer `expired` + availability + notice instead (then 409) | `rematch.service.js` → `answerOffer` |
| Pool-matching invite (Phase 3) | the run (candidate query, prescreen, svc `/match` per entry, 15 s timeout) has **no transaction**; then one transaction per invite: job_vacancy (`lockVacancy`; not open → the run stops) → applicant (`lockApplicant`) → re-check free entry, no pending row, not applied → `pool_invitation` + availability `invited` + notice | `invitations.service.js` → `runPoolMatching` |
| Job invitation accept / decline (Phase 3) | job_vacancy → applicant → invitation re-read; accept re-checks under these locks, inserts the application, then the shortlist refresh (vacancy already held) and the cap close-out | `invitations.service.js` → `answerInvitation` |
| Invitation expiry when a vacancy leaves open (Phase 3) | job_vacancy only, already held by the close / cap close / endorse / fill transaction. **Exception:** the vacancy's pending job invitations and their pool entries are updated without the applicant lock; safe because every other writer of a job invitation (invite, accept, decline) takes the same vacancy lock first, and the compare-and-set on `status = 'pending'` turns a late answer into a 409 | `domain/invitationExpiry.js` |
| Reschedule request / approve / decline (Phase 4) | job_vacancy → application; the attempt is re-read under the application lock and written only while it is held (compare-and-set on its status); approve inserts the next attempt and, for a confirmed application, uses `transition()` | `interviews.service.js` → `requestReschedule`, `approveReschedule`, `declineReschedule` |
| Resume replace (Phase 4, decision 16) | applicant only (`lockApplicant`), the same row apply, rematch offers and pool-matching invites lock; the pending-offer check is repeated under it, then archive old → insert new resume + extraction → delete draft. No vacancy or application row is touched. Known narrow window: a rematch scan or pool-matching run that called svc with the old resume **before** the replace committed can still insert its offer **after** it (its own re-checks do not compare resume ids); the stored matching is then from the previous resume. Accepted for the demo (seconds-wide, needs a publish or not-hired at that moment). *v2, decision 44: the replace is a data version; when it recomputes a `waiting_pool` / `shortlisted` application it follows the "Data version save + recompute" row above (job_vacancy → applicant → application)* | `resumes.service.js` → `replaceResume` |
| Supporting-document upload / re-upload (Oct 19, decision 28) | applicant only (`lockApplicant`), the same row apply locks before it checks and links current documents; then retire the old row → insert the new one → fulfil requests (+ staff notices) → `deleteUnusedDocuments` (the replaced row, if pending and unreferenced). So an apply either links the old copy first (the delete then keeps it) or sees it already not current (422). Known narrow window: an HR document request (job_vacancy → application, no applicant lock) that targets the old copy in the same instant gets `target_document_id` set to null by the FK and becomes a plain request for that type | `documents.service.js` → `uploadDocument` |
| Apply with attached documents (Phase 4, decision 16) | unchanged apply order (job_vacancy → applicant); the attached ids are checked against the applicant's current documents after the applicant lock, the links written after the application insert | `applications.service.js` → `applyToVacancy` |
| Deactivate staff (Phase 4) | the active **admin** `user_account` rows only, in id order (`for update`), so two admins deactivating each other cannot both pass the last-admin check; never combined with the job_vacancy order (no other row is locked). The Supabase ban runs after the commit | `users.service.js` → `changeAccountStatus` |
| Applicant account status (decision 39-4, Applicant Management; replaces the 37D row below) | the ongoing application's **job_vacancy** (if any) → **applicant** (`lockApplicant`) → **application**, the usual order; the ongoing application is re-read under the locks (changed → 409). Then `transition(→ archived)`, live interviews cancelled, pending document requests withdrawn, `refreshShortlist` under the same vacancy lock (waiting / shortlisted / agency interview), the endorsement item remarks (with the client), the pool entry's pending offer / invitation expired + availability, `user_account` status + reason. A free or Deployed applicant locks the applicant row only. The Supabase ban runs after the commit; the unban runs before the transaction | `applicants.service.js` → `changeApplicantAccountStatus` |
| ~~Applicant account status from the pool (decision 37D)~~ *(superseded by decision 39-4; route removed)* | applicant only (`lockApplicant`), the same row every `pool_invitation` writer locks (offer, invite, accept, decline); the entry and (deactivate) the BR-17 blocking check are re-read under it, then the pending offer / invitation → expired (compare-and-set), the entry's availability + remarks, `user_account.account_status`. No vacancy or application row. The Supabase ban runs after the commit; the unban runs before the transaction | `rematch.service.js` → `changePoolAccountStatus` |
| Rematch decline (S17) | job_vacancy → applicant → offer re-read → offer `declined` (compare-and-set on `status = 'pending'`) → availability `available` → staff notice | `rematch.service.js` → `answerOffer` |

- Screening actions take the **vacancy** lock first because the shortlist refresh locks the same row: a refresh can never demote an application in the moment HR locks it.
- Status writes use `statusMachine.transition`, whose `UPDATE … WHERE status = <read status>` turns a stale read into a 409 instead of overwriting.
- `interview_schedule` rows are written only while their **application** row is locked, so they need no lock of their own: a confirm and a no-show on the same interview queue on the application lock, and the second one re-checks and gets 409 (S13). The same holds for an evaluation and a no-show (S14): whichever commits first wins, the other sees `completed` / `dropped` and gets 409.
- `talent_pool` rows are written only while the **applicant** row is locked (`domain/pool.js → addToPool`: close the active entry, insert the new one), so the one-active-entry index is never hit by two writers (S14). The close-out (S15) locks all affected applicants before any application, in ascending id order, so two close-outs (or a close-out and an apply elsewhere) always wait in the same direction.
- `pool_invitation` rows are written only while the **applicant** row is locked (offer, accept, decline, expiry), with a compare-and-set on `status = 'pending'`, so a double click or two tabs get 409 (S17). Phase 3 exception: the job-invitation expiry when a vacancy leaves `open` holds only the vacancy lock (see the table).
- No svc call ever runs inside a transaction (CLAUDE.md rule 7).
