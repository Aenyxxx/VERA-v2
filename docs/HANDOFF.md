# VERA — Handoff (updated Dec 11, 2026; v2 build in progress; see the top section)

Short, factual status for the next session. Rules and conventions: `CLAUDE.md`. v2 scope and answers: `docs/V2_PANEL_CHANGES.md`. Decisions: `docs/FINAL_DESIGN_DECISIONS.md`. How the app works now: `docs/USER_GUIDE.md`.

## v2 session, Dec 8, 2026 (current state)

**Read this section first.** Everything below it (§1 onward) is the v1 state of Oct 25 and stays as the record.

1. **Repo state.** Repo **VERA-v2**, branch `master`. **v1** = tag **`v1-defense`** in github.com/Aenyxxx/VERA (points at `f119a32`; never changed). Working tree clean after each commit; the owner commits and pushes.
2. **Built and committed** (newest first; details: each decision's **Status** in `docs/V2_PANEL_CHANGES.md` and FINAL_DESIGN_DECISIONS rows 41–62):
   - **63, applicant job filters and counts (Dec 11, 2026; post-team-test revisions; applied, awaiting the owner's commit; no migration / status-machine / lock / algorithm change; core diff reviewed in `private-notes/63.diff`):** one `FILTER` in `public-vacancies.repository.js` for the list, its total and all five counts; each count applies every other active filter (incl. the title search) and leaves its own out (Province leaves out the cities too), so a count = the list total after that choice; province and city counts include the any-location jobs (web note "Includes N open to any location" under Province); employment type = exact match on the new `@vera/shared` `EMPLOYMENT_TYPES` (67 reuses it); the chosen job role stays listed at 0; `seed:demo` vacancies get PSGC cities (Cashier → City of Baliwag `0301403000`, Store Crew → Bocaue `0301404000`; `0301402000` is Balagtas, DATABASE_SCHEMA:1070 corrected). **Owner:** demo vacancies already seeded keep no cities (insert-only; cities locked after publishing): reset + `seed:demo` to see the Bocaue / Baliwag counts. **Known, left as is:** the API test fixture `tests/fixtures/psgc/cities.json` labels `0301402000` "City of Baliwag" (about 20 tests use it; test-only). Tests: `publicVacancies.test.js`, `seed-demo.test.js` (real PSGC data), `Jobs.test.jsx`. **Next: item 67** (then 69, 70, 68, 64, 65, 66, 71, 72; plan, then `private-notes/<item>.diff`, owner review, apply).
   - **Trust proxy, item T of the post-team-test revisions (Dec 11, 2026; committed `4ee3136`; api only, no migration / algorithm change; diff reviewed in `private-notes/trust-proxy.diff`; decisions 63–72 recorded in `private-notes/revisions-decisions.md`, discovery in `private-notes/revisions-discovery.md`):** `app.set("trust proxy", "loopback")` in `src/app.js`, so through the tunnel each tester has their own rate-limit key and `consent_record.ip_address` stores the visitor address (was loopback for everyone); a browser's own `X-Forwarded-For` cannot choose the key. Tests: new `trustProxy.test.js` (14). Next: item 63 (build order T, 63, 67, 69, 70, 68, 64, 65, 66, 71, 72; plan, then `private-notes/<item>.diff`, owner review, apply).
   - **Worker / DB-error fix (Dec 10, 2026; team-test bug, not a decision; committed `25ee6bc`; api only, no migration / algorithm change; core diff reviewed in `private-notes/worker-fix.diff` revision 2, Parts A + B both applied):** a pooler `EAUTHTIMEOUT` / `08006` had crashed the whole API. **Part A** `jobs/emailWorker.js`: `pool.connect()` inside the `try`, `tick()` catches and logs, the next run (15 s) tries again; a client `'error'` listener while checked out. **Part B** `db/tx.js` `withTransaction`: the same listener (pg-pool removes its own while a client is checked out); the request's first error still reaches the error handler, even when the ROLLBACK fails. Both close the connection **only when broken** (failed ROLLBACK or client `'error'`; `release(err)`); a business error (409 / 422) with a working ROLLBACK releases it for reuse. Logs: new `lib/dbErrorInfo.js`, `{ code, message }` only. Outbox rows stay as they are on a DB failure (no attempt counted). **Known limit (at-least-once, unchanged):** if the email went out but the mark / COMMIT then failed, the row stays `pending` and is sent again on the next run; removing it needs a "sending" state or idempotency key (a schema change, not planned). Checked: the email worker is the only `JOBS_ENABLED` job; `db/pool.js` already had the idle-client `'error'` listener. Tests: `emailWorker.test.js` +6, `tx.test.js` +4, `profilePhoto.test.js` (fake client stubs); CHANGELOG.
   - **62, built (Dec 8, 2026; owner change after 61; committed `ce1450b`; web only, no API / migration / algorithm change; shared diff reviewed in `private-notes/62-batch1.diff`): detail panels open as a large centered dialog.** New `components/shared/DetailDialog.jsx` (from `sm` centered `max-w-4xl`, `max-h-[90dvh]`; phones full screen; header fixed, body scrolls with a thin scrollbar; page scrollbar left alone, owner "dialog only"). Converted: `CompanyDetailSheet`, `ReviewSheet`, `SkillPanel`, `ReviewTermsSheet` (wrapper only). Unchanged: the phone menu drawer and 61's bottom sheets. Tests: new `DetailDialog.test.jsx` (6), `Companies.test.jsx` +1, `ScreeningVacancy.test.jsx` +1 (480px drawer test replaced); docs: V2 §62, FINAL_DESIGN_DECISIONS row 62, UI_REDESIGN §6 rules 8 / 14, USER_GUIDE, test-cases §6d TC-223 to TC-226, DESIGN.md / UI_GUIDELINES superseded notes, CHANGELOG. **Manuscript (owner): retake the screenshots of the company details, the applicant review, the skill panel and Review terms (they are no longer right drawers).**
   - `99f5b3e` **61 remainder Stage C (Dec 8, 2026; web only, no API / migration / algorithm change; `ShortlistRow.jsx` diff reviewed in `private-notes/61-stageC.diff`): decision 61 is complete.** Job Vacancies count line names only the chosen cities (`vacancyCountLine`: "5 vacancies in Baliuag, Marilao", "… and N more"; never the default province or a company); phone Resume Screening rows show **Uploaded** / **Last change** as labelled values. Tests: new `text.test.js` (16), `Jobs.test.jsx` +3, `ScreeningVacancy.test.jsx` +2; docs: USER_GUIDE §2.4, UI_REDESIGN §5 "Found in p15" + §6 rule 13, V2 §61 Built, FINAL_DESIGN_DECISIONS row 61 (final), test-cases TC-218 to TC-222, CHANGELOG.
   - `10de7c0` **61 remainder Stage B (Dec 8, 2026; web only, no API / migration / algorithm change; shared diff reviewed in `private-notes/61-stageB.diff`):** new shared `FiltersSheet.jsx` (Filters button "Filters, N active" + bottom sheet: Clear all, "Show N vacancies" closes it; filters apply at once); `JobFilters` `inSheet`; applicant **Job Vacancies** below `md`: no left card, chips row + Filters button; desktop unchanged. Tests: new `FiltersSheet.test.jsx` (7), `Jobs.test.jsx` +4; docs: V2 §47 / §61, FINAL_DESIGN_DECISIONS row 61, UI_REDESIGN §6 rule 12, test-cases TC-217, CHANGELOG.
   - `74a93d2` **61 remainder Stage A (Dec 7, 2026; web only, no API / migration / algorithm change; shared diff reviewed in `private-notes/61-stageA.diff`):** `DataTable` `mobileCard` prop (below `md`: one card per row, same states / pager / footer); `BELOW_MD_QUERY` exported from `lib/useMediaQuery.js` (Board imports it); **Applicant Management** and **Email log** cards (44 px full-width buttons with the table's aria-labels). Every other table is unchanged (sideways scroll). Tests: `DataTable.test.jsx` +7, `Applicants.test.jsx` +6, `EmailLogTab.test.jsx` +2; docs: V2 §61, FINAL_DESIGN_DECISIONS row 61, UI_REDESIGN §6 rule 11, test-cases §6c TC-215 / TC-216, CHANGELOG.
   - `018eb5a`, `d044a33` **Day 9** check scripts (written, not run; item 6).
   - `5940bbb` **59 Stage B (Dec 6, 2026; no API change, no new migration; core diff reviewed in `private-notes/59-batch4.diff` (regenerated once: one heading above the tabs, toolbar rows, every company in the select)):**
     - **Client side:** `homePathFor` client → `/client`; `RequireRole(['client'])` + `ClientLayout` (Job Vacancies only, no bottom bar, company name + "Client", bell → `/client/notifications`); **Approve job vacancies** (tabs with counts, list, detail, comment box, Request changes / Approve vacancy each asking first, read-only Approved / Sent back, notice links open the right tab, phones); the decision 59 notices open their vacancy.
     - **HR side:** Company List **Client approval** column; drawer **Requires client approval** (Turn on / off with the owner's confirm texts; the Turn off toast uses `withdrawn`); vacancy **Client approval** card (Send for approval, latest comment, history); Publish / Save and publish disabled with "Waiting for client approval."; the form warning and locked company select; draft badges.
     - **User Management** for HR and admin: one heading; the admin's tabs Staff accounts (`StaffAccountsTab.jsx`, moved unchanged except its header) / Client accounts; HR sees only client accounts; `useAllCompanies` (every company, pages of 100).
     - Tests and every doc (V2 §59 / Q36, FINAL_DESIGN_DECISIONS row 59 + "not users" superseded, PRD, TRD §6.4 / §9, APP_FLOW §1.4 / §5.2, DATABASE_SCHEMA §2–§5 / §7 / §8, USER_GUIDE §1.2 / §2.2a / §4.24 / §6.3 / §7.6, UI_REDESIGN, test-cases TC-195 to TC-214, CHANGELOG, DEFENSE_DEMO_CHECKLIST Extra H).
   - `72b7a45` **59 Stage A (Dec 6, 2026; API; core diffs `private-notes/59-batch1..3.diff`):** role `client`, client accounts API, client vacancies API, Send for approval, publish guard, take-backs, company flag, notices, seed guard; migrations **15 `20261206015000_v2_client_role.sql`** and **16 `20261206016000_v2_client_accounts.sql`** written, **NOT applied**.
   - `e91cdad` **58 (Dec 6, 2026; no migration, no status-machine change; core diffs reviewed in `private-notes/58-batch1.diff` (+ `58-batch1-fix.diff`: the test city), `58-batch2.diff`, then `58-fix.diff`: Drop refused by the endorsement-item guard, the announcements moved to their own file):**
     - **Application board** (p13 / p15): `GET /api/admin/board` (HR and admin, read-only; one vacancy, default the newest open one; client, city = the applicant's city); `@vera/shared` `BOARD_COLUMNS`; `/admin/board`, nav item **Application Board** after Resume Screening, phone tab **Board**;
     - moves = an **allowlist of 13 existing HR actions** (Q35 answered): Proceed / Training passed / For orientation after a **6 s Undo** (nothing sent before; one pending move; sent at once on another move, a filter change or leaving the page; nothing on closing the tab); pages for Schedule interview / reused ratings / Evaluate; the existing dialogs for Notify, Deployed, Not hired, Remove, Training failed, Drop, No-show; everything else refused with its reason; desktop drag (mouse + keyboard, announcements) and **Move to…**, phones chips + **Move to…**;
     - new web dependency **`@dnd-kit/core` 6.3.1** (exact; bundle JS 1,570.96 → 1,637.55 kB, gzip 450.71 → 471.60 kB; dnd-kit alone ≈ 12.8 kB gzip);
     - tests and every doc (V2 §58 / Q35, FINAL_DESIGN_DECISIONS row 58, PRD FR-ADM-06, TRD §2 / §3 / §6.3, APP_FLOW §1.3 / §4.9, USER_GUIDE §2.2 / §4.23 / §9, UI_REDESIGN §4 / §5 / §6, test-cases TC-185 to TC-194, CHANGELOG).
   - `f06ff08` **57 (Dec 6, 2026; no migration; core diffs reviewed in `private-notes/57-batch1.diff`, `57-batch2.diff`, then the owner's fixes: `c.company_name`, the average over the scored items, the Client option = `companyName`):**
     - **Recruitment Reports with real data** (p12): `GET /api/admin/reports` + `…/export.csv` (HR and admin; whitelisted SQL per type; DATABASE_SCHEMA §6.8);
     - the Report builder (filters in the URL; This week / This month / This year replace 40-4's selector), the tiles, the chart "Endorsed and prospect pool by job role", the table with a Total row, Export CSV (no applicant data); Export PDF / Excel and `sampleData.js` removed (A24: no saved reports, no PDF);
     - Q34 answered: the last application (LEFT JOIN LATERAL, an entry without one = No job role / No client), "No job role", City = the applicant's city ("No city on profile");
     - tests (api `reports.test.js`, `reports-columns.test.js` + the shared `tests/helpers/migrationColumns.js`, now also used by `email-log-columns.test.js`; web `Reports.test.jsx` rewritten, `params.test.js`, `MetricTile.test.jsx`, `DataTable.test.jsx`) and every doc (V2 §57 / Q34, FINAL_DESIGN_DECISIONS row 57, PRD FR-ADM-05, TRD §3.3 / §6.3, APP_FLOW §1.3, DATABASE_SCHEMA §6.8, USER_GUIDE §2.2 / §4.22 / §9, UI_REDESIGN §4 / §5, test-cases TC-173 to TC-184, CHANGELOG, DEFENSE_DEMO_CHECKLIST Extra F);
     - **Manuscript (owner): Recruitment Reports now shows VERA's real data. It is no longer a layout preview with placeholder data; describe it as built (decision 57), retake its screenshot, and it may be used as a results figure.** (Supersedes the §1.6 / §5 item 6 lines below.)
   - `4d4f5ee` **56 (Dec 6, 2026; no migration; core diffs reviewed in `private-notes/56-batch1.diff`, `56-batch2.diff`):**
     - the **Competency score sheet** (p11): `GET /api/admin/applications/:id/score-sheet` + `.pdf` (pdf-lib, never stored; HR and admin only);
     - the page `/admin/interviews/:vacancyId/:applicationId/score-sheet` (no admin layout; Sheet contents; Download PDF, Print); links on every Ranking row and the evaluation page header;
     - stored scores only (2 dp); work experience from the data version at the first interview (audit M8; none that old → v1 "recorded after the interview");
     - owner answers: Edit ratings only before an evaluation exists; no Interview Assessment link; section weights printed;
     - tests and every doc (V2 §56, FINAL_DESIGN_DECISIONS row 56, PRD FR-INT-06, TRD §3.3 / §6.3, APP_FLOW §1.3 / §4.3, USER_GUIDE §4.20a, UI_REDESIGN §4 / §5, test-cases TC-165 to TC-172, CHANGELOG).
   - `6aecc44` **55 remainder (Dec 6, 2026; no migration; core diff reviewed in `private-notes/55r-batch1.diff`):**
     - System Settings → **Email templates** (edit / preview / Reset to default / Turn off with the pending count; `audit_log` area `email_template`);
     - **Email log** (filters in the URL, Philippine dates, paging, Export CSV without the Email column);
     - Email log links from the review sheet and the Schedule interview page;
     - web + api tests and every doc (V2 §55, FINAL_DESIGN_DECISIONS row 55, PRD FR-NOTIF-02, TRD §6.3 / §9, APP_FLOW §1.3, USER_GUIDE §2.2 / §4.21 / §6, UI_REDESIGN §4 / §5, test-cases TC-155 to TC-164, CHANGELOG).
     - Not built (owner): HTML email, Retry, an index.
   - `98cfe6c` **54 Stage B**: the Competency profile page (`/admin/interviews/competency-profile`, the button on Interview Assessment; rename, Add item, Remove, Move up / Move down, Section weights, Edit log, a confirm listing every change, 409 Reload, phone layout), EvaluationForm (any item count, `profileVersion`, **Reload the form** on the 409), VacancyForm default weights (template / past posting first), web tests, every doc (PRD, TRD, APP_FLOW, DATABASE_SCHEMA §2 / §3 / §6.3 / §7, ALGORITHM + regenerated index / handout, UI_REDESIGN, CLAUDE.md rule 2, V2_PANEL_CHANGES, FINAL_DESIGN_DECISIONS row 54, USER_GUIDE §4.20, CHANGELOG).
   - `398f4d9` **54 Stage A** (WSM-03 reuse on the source's own items with the goldens unchanged, the competency profile API + `audit_log`, evaluate `profileVersion` 409 / 400 / 422 + the shared profile lock, `competency_label`, default section weights; migration `20261206014000` written, not applied; core diffs reviewed in `private-notes/54-batch1..3.diff`).
   - `909d06d` **53 Stage B** (Meet / own-link calendar sync, cancel cleanup after commit, interview notices + .ics, Join link, Schedule interview page).
   - `8e96ae4` **53 Stage A** (Google Calendar connection, OAuth, settings tabs, `.ics` builder; migration `20261206013000` written, not applied).
   - `1d61cd8` audit fixes: M2(a) match-input edits refused (409) while a job offer or invitation is pending; M1 `application.data_version_id` stamped at invitation accept; L1 Setup full width; L2 supporting-document upload message; a date-independent email worker test.
   - `36ba1f7` **50 Part B** (MAT-06 alias mapping, applicant skill counts, Review terms; migration `20261206012000`).
   - `67e5cef` **44** (data versions, Review extracted details, HR Resume history, recompute before the interview; migration `20261206011000`; CLAUDE.md rule 5 amended).
   - `123a0a5` **45** (employment history, EXT-07; migration `20261206010000`).
   - `7693108` **43** (PDF / DOCX / JPG / PNG resumes, OCR, Capture check; migration `20261206009500`; `apps/svc/requirements.lock.txt`).
   - `31233d3` **52** (reapply rules, RANK-06; migration `20261206009000`).
   - `0f38c47` **47** (deployment cities, RANK-01 location, job filters; migration `20261206007000`).
   - `41d3ec5` **51** (job roles, templates, past postings, System Settings shell; migration `20261206005000`).
   - `2053e62` **50 Part A** (Skills Bank; migration `20261206000000`).
   - `71ee395` **46** (PSGC address; migration `20261205006000`).
   - `0a384e2` **42 owner changes** (one form + consent pop-up; email and password only).
   - `98c9d18` **48** (profile photo; migration `20261205005000`).
   - `4c7514a` **41 + 42 + 49 Part B** (email code, consent evidence, declaration stored, RANK-05 opt-in; migration `20261205000000`).
   - `eb596f0` **55 core** (applicant email outbox over Gmail SMTP; migration `20261204010000`).
   - `0fc8e25` **61 shell part**; `f6250e7` **49 Part A**; `d378596` **60**.
   - `015323a`, `3d027b5`, `559a153` docs: the v2 plan, mockups, owner answers A5–A35.
   - **Not built yet:** nothing in V2 scope (41–62 built). Possible later, not in 61: a phone Filters sheet on the Board and the Email log; cards for other tables. 61's manual phone check (TC-215 to TC-222) is now runnable (migrations applied Dec 8, 2026). Board and Email log: **phone filters sheet possible later (not in 61)**. (HTML email and Retry for 55: not built, owner. 59's known limitations: no manual take-back button, client-account and flag changes not in `audit_log`, Reopen not guarded, no client email; USER_GUIDE §4.24.)
3. **Suites (Dec 11, after 63):** svc **245**, web **935** (77 files), api **2,213** (104 files); `pnpm lint` clean; `pnpm algo:check` passed (**37 blocks**, 27 registered steps; no algorithm change). *(After T: api 2,204 / 104, web 930 / 77. After the worker fix (Dec 10): svc 245, web 930 / 77, api 2,190 / 103.)* *(After 62: svc 245, web 930 / 77, api 2,180 / 103.)* *(After 61 Stage C: web 919 / 76. After 61 Stage B: web 898 / 75. After 61 Stage A: web 887 / 74. After 59 Stage B: svc 245, web 872 / 74, api 2,180 / 103.)* *(After 59 Stage A: api 2,180 / 103, web 793 / 69.)* *(After 58: svc 245, web 793 / 69, api 1,883 / 95.)* *(After 57: svc 245, web 708 / 66, api 1,805 / 93.)* *(After 56: svc 245, web 685 / 63, api 1,715 / 91.)* *(After the 55 remainder: svc 245, web 670 / 62, api 1,689 / 90.)* *(After 54 Stage B: web 651 / 60, api 1,581 / 86.)* *(After 54 Stage A: api 1,581 / 86, web 627 / 59. After 53 Stage B: svc 245, web 627 / 59, api 1,500 / 84, algo 36 / 27.)* *(After `1d61cd8`: svc 245, web 604 / 58, api 1,396 / 78; after Stage A: api 1,461 / 83, web 615 / 58.)*
4. **Database.** **v1 project move done (owner, Dec 8, 2026):** v1 (tag `v1-defense`) runs on its own Supabase project **"Vera-v1"** (v1 migrations #1–#16 applied fresh; rubric A 3 / B 9 / C 3 checked; `seed.sql` skipped because migration 2 inserts the rubric; `seed:admin` + `seed:demo` run). The v1 svc uses v2's Python venv through a directory junction (`apps/svc/.venv`). The former shared project now belongs to **VERA-v2 only** (v1 backup: `private-notes/backup/v1-db-2026-12-02.dump`; the fresh-start reset was run, keeping **admin@vera.test** and **hr.vera@email.test**). Applied there: v1 migrations #1–#16 (§2). **All 16 v2 migrations are applied: 1–3 (owner verified Dec 5, 2026); 4–16 applied and verified by the owner on Dec 8, 2026, in filename order, on the v2 project; every `docs/DATABASE_SCHEMA.md` §7 verification result matched its expected line (data counts 0).** The current API code needs all 16:
   1. `20261204010000_v2_foundation.sql` (#18, 55 core) — **APPLIED** (verified Dec 5, 2026)
   2. `20261205000000_v2_applicant_consent.sql` (#19a, 42 / 49 Part B) — **APPLIED** (verified Dec 5, 2026)
   3. `20261205005000_v2_applicant_photo.sql` (#19b, 48) — **APPLIED** (verified Dec 5, 2026)
   4. `20261205006000_v2_applicant_address.sql` (#19c, 46) — **APPLIED** (verified Dec 8, 2026)
   5. `20261206000000_v2_skills_bank.sql` (#20a, 50 Part A) — **APPLIED** (verified Dec 8, 2026)
   6. `20261206005000_v2_job_roles_templates.sql` (#20b, 51; needs 5) — **APPLIED** (verified Dec 8, 2026)
   7. `20261206007000_v2_vacancy_cities.sql` (#20c, 47) — **APPLIED** (verified Dec 8, 2026)
   8. `20261206009000_v2_reapply_rules.sql` (#20d, 52; needs 6) — **APPLIED** (verified Dec 8, 2026)
   9. `20261206009500_v2_resume_formats.sql` (#19d, 43) — **APPLIED** (verified Dec 8, 2026)
   10. `20261206010000_v2_employment_history.sql` (#19d, 45) — **APPLIED** (verified Dec 8, 2026)
   11. `20261206011000_v2_applicant_data_versions.sql` (#19d, 44) — **APPLIED** (verified Dec 8, 2026)
   12. `20261206012000_v2_applicant_skills.sql` (#20e, 50 Part B; needs 5 and 11) — **APPLIED** (verified Dec 8, 2026)
   13. `20261206013000_v2_interviews.sql` (#21, 53's part; owner yes Dec 5, 2026) — **APPLIED** (verified Dec 8, 2026)
   14. `20261206014000_v2_competency_profile.sql` (#20e rest, 54's part; owner yes 2026-12-05) — **APPLIED** (verified Dec 8, 2026)
   15. `20261206015000_v2_client_role.sql` (#17 renamed, 59; owner yes 2026-12-06) — **APPLIED** (verified Dec 8, 2026; alone, committed before file 16)
   16. `20261206016000_v2_client_accounts.sql` (#22 changed, 59; owner yes 2026-12-06; needs 15) — **APPLIED** (verified Dec 8, 2026)
   - Still planned (not written): ~~#20e rest (54)~~ (written as file 14 above), ~~#21 `v2_interviews`~~ (written as file 13 above) (53), ~~#17 + #22 client accounts (59)~~ (written as files 15 and 16 above; Q36 answered). Nothing else is planned.
5. **Owner items before the next test round** (Claude changes nothing in dashboards or `.env`):
   - [x] **v2 migrations 1–3 applied** (`20261204010000`, `20261205000000`, `20261205005000`; owner verified Dec 5, 2026), on the former shared project (now v2's only).
   - [x] **v1 project move** (owner, Dec 8, 2026): v1 runs on its own Supabase project "Vera-v1" (item 4).
   - [x] **v2 migrations 4–16 applied** (item 4, filename order; owner verified Dec 8, 2026, every DATABASE_SCHEMA §7 verification block matched; data counts 0); recorded here, in DATABASE_SCHEMA §7 and in the CHANGELOG.
   - [ ] **Supabase / Brevo checklist (41):** Brevo account, the agency Gmail as a verified single sender, an SMTP key; Supabase → Authentication: custom SMTP (Brevo, port 587, sender name "VERA"), Confirm email on, OTP length 6, the **Confirm signup** template with `{{ .Token }}` and the no-reply footer, rate limits raised. Status: not confirmed.
   - [ ] **Applicant emails (55):** a Gmail **App Password** in `apps/api/.env` (`SMTP_*`, `MAIL_FROM`) and `JOBS_ENABLED=true`.
   - [ ] **Tesseract 5 on every machine that runs the svc** (43; `TESSERACT_CMD` optional, forward slashes). Without it, scans and photos answer a clear 400.
   - [ ] **Erase procedure (48):** the manual erase procedure (`private-notes/`) must also delete `photos/<applicant_id>/` from Storage.
   - [ ] **Google Calendar (53):** Google Cloud project "VERA" (signed in as the agency Gmail) → enable **Google Calendar API** → OAuth consent screen **External**, **Testing**, test user = the agency Gmail, scopes `openid`, `…/auth/userinfo.email`, `…/auth/calendar.events` → OAuth client **Web application** with both redirect URIs. In `apps/api/.env` (names only): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `TOKEN_ENCRYPTION_KEY` (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`). **`WEB_ORIGIN` and `GOOGLE_REDIRECT_URI` are a pair on the machine that runs `pnpm dev`:** localhost = `http://localhost:5173` + `http://localhost:5000/api/admin/integrations/google/callback`; dev tunnel = `https://<web-tunnel-host>` + `https://<api-tunnel-host>/api/admin/integrations/google/callback` (TRD §12). Apply migration 13 first. Then System Settings → Google Calendar → **Connect** (admin) → **Send test invite**.
   - [x] **Apply 59's migrations 15 then 16** (after 14, filename order) and run their two verification blocks (DATABASE_SCHEMA §7): applied and verified by the owner on Dec 8, 2026 (with 4–14 above).
   - [ ] **Demo client setup (59; after 15–16; no client seed, no password written anywhere):** 1. HR → User Management → Client accounts → **Add client account** (the demo company); 2. Company List → the company → **Turn on** Requires client approval; 3. create a draft → **Send for approval**; 4. sign in as the client → **Approve vacancy** or **Request changes**; 5. back as HR → **Publish**. (`seed:demo` skips a company that requires client approval.) Also in DEFENSE_DEMO_CHECKLIST Extra H.
   - [ ] **Reconnect Google Calendar on Dec 10 or 11** (Testing mode ends the connection after 7 days; the defense is about Dec 12). Until connected, HR schedules with its own meeting link.
6. **Open items (code / scripts):**
   - **Day 9 check scripts (edited Dec 6, 2026; NOT run; core diffs `private-notes/day9-batch1..3.diff`):** `check-s14`, `check-s15`, `check-s16`, `check-s17` and `check-p2` send the PSGC codes (46), the declaration (49 Part B) and `profileVersion` (54). The ZZ vacancies take `jobRoleId` / `skillIds` from the bank (50 / 51) and a pinned v1 reapply rule (52). The hard-coded v1 vacancy ids are gone (s16 / s17 / p2 now stop on any open non-ZZ vacancy). s14 adds two `profileVersion` checks (400 without it, 409 when old). New: `check-v2-board.ps1` (58: roles, columns, filters, card fields, one Proceed through `/advance`, refused moves). Parse-only check (PS 5.1): 0 errors in each file.
     - **Prerequisites:** v2 migrations 1–16 applied; `pnpm --filter api seed:admin`, then `seed:demo` (the scripts look up the Cashier / Store Crew job roles and their 8 skills by name and STOP before creating anything if one is missing; no script creates a skill or a job role); Cashier and Store Crew CLOSED in Job Vacancies (s16 / s17 / p2 stop otherwise); fresh throwaway applicants (`seed:applicant`).
     - **Not covered by any check script:** 55 email outbox, 52 reapply rules (early reapply, other scopes; the scripts pin the v1 rule), 44 recompute / data versions. (59 client approval: `check-v2-client.ps1`, see below.)
     - **Left behind after `delete-check-vacancies.sql`** (it removes the ZZ vacancies, their application-level rows and the empty "ZZ Check" companies): every throwaway account stays, with its profile, resume file in Storage, extraction, data versions, employment history, applicant skills and declaration (`consent_record`). Final states: s14 P passed, R failed at Companies 2 and 3 (4 companies); s15 A–G at the close-out states (2 companies); s16 B and C deployed, A training failed (2 companies); s17 R1 endorsed through the accepted offer, R2 in the pool (2 companies); p2 P and Q deployed (2 companies); board 1 applicant at For training (1 company, 1 draft). Accounts go only with the fresh-start reset.
     - s17's "outranks Store Crew" check compares with 63.16, a v1 measurement (Oct 19): re-measure if it fails on the first v2 run.
   - The PSGC source CSV (`scripts/psgc-source/`) is git-ignored: only needed to rebuild `apps/api/data/psgc/` from a new PSA quarter (TRD §10).
   - *(Done in the Day 9 edit above.)* **Check scripts for Day 9 (decision 54; listed, not edited, not run):** the evaluate POST now needs `profileVersion` (from `GET /api/admin/applications/:id/evaluation`), else 400: `check-s14.ps1` (rubric at lines 257–267; also its "15 ratings" checks at 444 / 496 and the SQL comments at 530–570), `check-s15.ps1` (275–283), `check-s16.ps1` (282–286), `check-s17.ps1` (317–325), `check-p2.ps1` (222–230). `check-s14-score.mjs` needs no change.
   - Q36 answered in 59's plan (file names 15 / 16; a client sees only `/client`). (Q29 / Q30 answered in 53, Q31–Q33 in 54, Q34 in 57, Q35 in 58.) No open question left in V2 §C.
   - **Check scripts for Day 9 (decision 59): `scripts/check-v2-client.ps1` written Dec 7, 2026 (core diff `private-notes/day9-batch4.diff`, approved); NOT run.** Parse-only check (PS 5.1): 0 errors. `-HrEmail -ClientEmail`; the client password is asked once (hidden) and is never printed, stored or logged. It checks: flag off / on; publish 409 before the client's approval and 200 after; Send (no client yet, waiting, again); the client account (strict body, duplicate); role boundaries; the client list and the detail's field whitelist (no applicant data); the cross-company 404 (approve / request changes on another company's draft); request changes; the edited take-back (an internal field keeps the approval, one counted field takes it back); approve; the flag-off take-back (`withdrawn: 1`); the client's "taken back" notices; deactivation (403; if `signInBlocked` is false it records one FAIL and skips the login check). No applicant, no rematch, no SQL.
     - **Prerequisites:** migrations 15 → 16 applied **and** verified (DATABASE_SCHEMA §7; the script prints both queries and the expected row, then waits for `VALUES`, then `CLIENT`); `pnpm --filter api seed:admin`, then `seed:demo`; a **new, never-used** `ClientEmail`. It stops cleanly if the client role is missing (create → 502, or the login has no client role).
     - **Leftovers:** company "ZZ Client Check <ts>" (named outside 'ZZ Check%' on purpose: `company_user.company_id` is ON DELETE RESTRICT; flag off at the end); the deactivated client account; vacancies "ZZ Check V2C <ts> D1" (open, approved) and "D2" (draft); company "ZZ Check V2C <ts> Company 2" with the draft "DX"; HR's staff notices.
     - **Manual cleanup (printed at the end and on any stop after a write), in order:** (1) run `delete-check-vacancies.sql` (removes D1, D2, DX, their approval events, and Company 2); (2) Supabase Dashboard → Authentication → Users → the client → Delete user (`user_account`, `company_user` and its notifications cascade; no RESTRICT foreign key to `user_account` can be hit by a client account: the three that exist, `document_request.requested_by`, the rating's `rated_by` and `reapply_exception.granted_by`, are written by HR routes only). If the dashboard refuses, copy the error and stop; do not delete rows by hand; (3) optional: the printed `delete from public.company ...` for "ZZ Client Check <ts>" (only when no vacancy or client account points at it; expect `DELETE 1`), or keep it.
   - **Check scripts for Day 9 (decision 58):** `check-v2-board.ps1` written Dec 6, 2026 (see the Day 9 item above); not run.
7. **Next (Dec 8):** run the check scripts on the v2 project (`seed:admin` done, `seed:demo` done Dec 8; close Cashier and Store Crew first for s16 / s17 / p2), then TC-195 to TC-226 (TC-223 to TC-226: decision 62, Windows, desktop + 390 / 768 px) and the other pending TCs; 62 is committed (`ce1450b`); retake the four panels' manuscript screenshots; Dec 10–11: reconnect Google Calendar, demo client dry run; then the v2-freeze tag. *Earlier:* **Next (after 59):** commit 59 Stage B (owner); apply migrations 15 → 16 with their §7 checks (after 4–14, after the v1 project move); do the Demo client setup; run TC-195 to TC-214; then the 61 remainder (V2 §B). *Earlier list, kept:* commit 58 (owner; done as `e91cdad`; 57 is `f06ff08`; include `apps/web/package.json` and `pnpm-lock.yaml`, and run `pnpm install` on the laptop); run TC-185 to TC-194; apply migrations 4–14 in filename order after the v1 project move (item 5; the Email templates writes need file 14's `audit_log`, the score sheet reads files 11 and 14); run TC-155 to TC-172; then the rest of Day 8 (59, 61 remainder). Plan first, one decision per task (V2 §B).
8. **Laptop setup needs.** These are git-ignored, so copy them by hand:
   - `apps/api/.env`, `apps/web/.env`, `apps/svc/.env`
   - `private-notes/`. It is excluded only through the PC's `.git/info/exclude`, so add `private-notes/` to the laptop's `.git/info/exclude` as well.
   - `apps/svc/data/`
   - Rebuild the svc venv: `py -3.13 -m venv .venv` in `apps/svc`, then `.venv\Scripts\pip install -r requirements.lock.txt` (exact pins; supersedes `private-notes/svc-v1-freeze.txt`).
   - Install **Tesseract 5** (UB Mannheim installer) for OCR.

## 1. Project status

**The build is done.** Every decision in `docs/FINAL_DESIGN_DECISIONS.md` is built and committed: 5 and 11–21 (Oct 17), the Oct 19 post-testing changes 22–28, the final-test prep 29–30, and the **final-test changes 31–34 (Oct 20, see 1.2a)**, including the decision 34 owner change (no sample-data banner; exports enabled but inactive). Suites: api **760**, web **318**, svc **151** passed; `pnpm lint` clean; `pnpm algo:check` passed (29 blocks, 22 registered steps). **Verified on the laptop after `git pull`.** **Oct 23: decision 35 and its owner follow-up** (team test changes, web only, see 1.2b) are built and committed (`5728e76`, `b0dba31`). Suites: api **760**, web **325**, svc **151** (svc unchanged since Oct 19); `pnpm lint` clean; `pnpm algo:check` passed (29 blocks, 22 registered steps). **Oct 24: decision 36** (owner text changes and the new name **Virtual Employment and Recruitment Assistant**, web text only, see 1.2d) is built and committed (`67b471d`).

*Oct 24 state (superseded below):* decisions **35** (`5728e76`), **35 follow-up** (`b0dba31`) and **36** (`67b471d`) built and committed; docs wrap-up `48c87d3`.

**Current state (Oct 25, end of session, read from `git log`; `master` = `origin/master` = `bdb284e`, working tree clean before this docs update):** everything below is **built and committed**; nothing is awaiting a commit except this HANDOFF update.

| Work | Commits |
|---|---|
| **Decision 37** (1.2e): A notify-only interviews · B no endorsement confirmation · D pool search + account status · C client-outcome stages (with migrations #14–15) | A `443195e` · B `90e9ce0` · D `199f227` · C `5bba196` |
| **Decision 38**: Dashboard tile links | `108a0e1` |
| **UI redesign** (1.2f): Phase 0, every page tab, the `cn()` fix, the polish pass; **merged into `master`** (fast-forward: `ui-redesign` = `c5d9e34` is contained in `master`) | Phase 0 `dc7280a` … polish `c5d9e34` (per tab in 1.2f); progress note `4a90742` |
| **Decision 39** (1.2g): 39-1 white fields · 39-2 no manual rematch · 39-3 Notify = endorsement · 39-4 account status on Applicant Management (with migration #16) · 39-5 log out confirmation | 39-1 `cf5b9c2` · 39-2 `19a8a0c` · 39-3 `3f8298d` · 39-4 `e1b2d37` · 39-5 `0145dd9` |
| Docs wrap-up after decision 39 | `79bf98d` |
| **Decision 40** (1.2h): 40-1 screen texts + password eye buttons + 7 Dashboard tiles · 40-2 Dashboard Upcoming interviews from the start of today (Philippine time) · 40-3 archive vacancies by choice (filled too; archived hidden by default) · 40-4 Reports Week / Month / Year sample sets · 40-5 unarchive to closed / filled / draft | 40-1 `54f666e` · 40-2 `f470e5e` · 40-3 `7da2e53` · 40-4 `042cb0c` · 40-5 `bdb284e` |

**Latest suites (Oct 25, after 40-5):** api **821**, web **377**, svc **151**; `pnpm lint` clean **at `bdb284e` only**: the later owner commit `4649f12` (Remove archive description) left an unused `DialogDescription` import in `ArchiveVacanciesDialog.jsx`, so `pnpm lint` failed from `4649f12` until `5070e52` removed it (Dec 2; lint clean again, suites unchanged); `pnpm algo:check` passed (29 blocks, 22 registered steps). **No scoring or VERA-ALGO change** in decisions 37–40. Database: migrations #14–16 this session (§2), **none in decision 40**; the ERD gains one attribute (`user_account.deactivation_reason`, 39-4). Diagrams to redraw: 1.6.

*After 39-5 (superseded):* api 790, web 357, svc 151.

**Name:** VERA = **Virtual Employment and Recruitment Assistant** (decision 36; was "Verified Evaluation and Recruitment Assistant"). The owner updates the manuscript **title page, abstract and Chapter 1**; the **adviser must confirm the new name**.

### 1.1 Decisions 5, 11–21 (Oct 17)
| Phase | Decisions | Commit | Check results |
|---|---|---|---|
| 1 | 11 (no minimum years, `S_exp = R`), 12 (whole-resume fallback), 5 (1-year company block) | `43e193d` | check-p1 **22/22** |
| 2 | 14 (final interview notice), 15 (For hiring sequence), 21 (endorsement packet) | `e6b646e` | check-p2 **55/55**, check-s16 **121/121**, check-s18 **17/17** |
| 3 | 17 (screening failures → pool, pool matching on publish, job invitations), 18 (pool tabs Waiting / Returned by Client) | `438840f` | (check-p3: see 1.3) |
| 4 A+B | 19 (User Management), 20 (reschedule requests) | `1caafed` | check-p4 parts 1–2 **60/60**, check-s13 **63/63** |
| 5 | 13 (Evaluate card layout; per-choice text later replaced by decision 23) | `e097628` | web tests |
| 4 C | 16 (attach documents when applying, resume replacement during active applications) | `819e660` | check-p4 parts 1–3 **85/85** |

### 1.2 Post-testing changes 22–28 (Oct 19)
| Pass | Decisions | Commit |
|---|---|---|
| A | 22 User Management (Password + Confirm password; admin edits full name / password, never the email), 23 Evaluate column headers, 24 score breakdown without the rank line, 25 lean endorsement packet (header + 15 ratings + interview score), 28 replaced supporting documents deleted when pending and unreferenced | `76f00ee` |
| B | 26 skill evidence from the Skills section only (no duty bullets, no evidence weights) | `c92ce74` |
| C | 27 credit = raw cosine (`LOW, HIGH = 0, 1`); missing skills = best similarity ≤ 0.35, display only | `f0bedda` |
| fix | svc matching scores round half-up on the decimal value (`round2`, like the API): 71.125 → 71.13 | `f879275` |
| prep | 29 supporting document types **Certificate, Diploma, Other** only (uploads and HR requests; no migration, the older enum values stay unused), 30 upload dialog helper line removed; reschedule-request staff notice says "Interview Assessment". Suites: api **740**, web **304**, svc **151**; lint clean; algo:check passed | (owner commits) |

### 1.2a Final-test changes 31–34 (Oct 20; one commit each, order 32 → 33 → 31 → 34; no database change)
| Decision | What | Status |
|---|---|---|
| 32 | The client's final interview is in the Notify message (required) and confirmed once; Create endorsement sets it on every item and moves `endorsed` → `final_interview_scheduled` in one transaction, no second notice (different → 409 `FINAL_INTERVIEW_CHANGED`, then "time changed"; rematch → "scheduled") | `0ed094c`; check-s16 fix `0f368f3` |
| 33 | Endorsement packet downloaded from the Ranking tab (rows that passed, at passed … hired / not hired) by application id; removed from Outcomes and the old item route | `85adbc0` |
| 31 | My Profile: initials avatar (first + last name) and a disabled "Upload photo" (Coming soon); nothing uploaded | `b63a2c8` |
| 34 | Recruitment Reports (`/admin/reports`, last sidebar item for HR and admin): sample tiles, pipeline and hiring-outcome charts (HTML/CSS, no new dependency), vacancy table with "Sample …" companies; no API | `2fdf4cc` |
| 34 owner change | The "Preview: sample data" banner and "Coming soon" are removed; Export PDF / Export Excel are enabled (normal look) but inactive (no request, navigation, download, or toast); still sample data, still no API. The presenter says aloud that it is sample data (DEFENSE_DEMO_CHECKLIST Extra F) | `124020c` |

All built and committed; no migration, no ERD/DFD change. Suites after the last commit: api **760**, web **318**, svc **151**; lint clean; algo:check passed.

Check results (Oct 20, real database, live API, after the unit commits):
- **check-s15: 141/142.** The one FAIL, "Notify without the final interview -> 400", got status **0** (connection closed by the server: a Windows PowerShell 5.1 keep-alive race on the reused connection), not an API error; the next request on the same route passed. Not a code finding.
- **check-s16: 138/139.** The one FAIL, "Create endorsement again (nobody for_endorsement) -> 422", got 400 VALIDATION_ERROR: a **script bug** (that call sent no `finalInterviewAt` / `finalInterviewDetails`, required since decision 32). Fixed in the script: the call now sends the notified schedule (`$createBody`) and still expects exactly 422, now also with the message "Nobody has confirmed the endorsement yet: notify passed applicants first."; not re-run. The API path is covered by `endorsements.test.js` "nobody for_endorsement → 422, nothing written" (valid body). Not a code finding.
- check-s17 and check-p2: skipped by decision; decision 32/33 paths are covered by unit tests and check-s15/s16 on the real DB.
- **Status history confirmed** on the real DB (check-s16's printed query): each endorsed application has `for_endorsement → endorsed` ("Endorsed to the client") then `endorsed → final_interview_scheduled` ("Final interview scheduled"), with the **same `changed_at`**, ordered by **`history_id`** (endorsed first), **HR as the actor**.

### 1.2b Team test changes, decision 35 (Oct 23; web only, no API / database / ERD / DFD / scoring change)
| Item | What | Commit |
|---|---|---|
| 1–14, 16–18 | Helper texts removed or shortened (Setup, documents, Notifications, Dashboard, companies, vacancies, vacancy form, Evaluate, Notify); "(optional)" removed from labels (validation unchanged); **Selection Settings** on the vacancy form and detail panel; white profile inputs (light: no faded disabled Age / Email, no autofill tint; dark: no gray); Setup **Upload photo** = local preview only, never uploaded or saved, gone on refresh; My Profile = initials avatar only (amends 31) | `5728e76` |
| owner follow-up | No spinner arrows on any number field (one global rule in `index.css`); mouse-wheel guard (`lib/numberWheel.js`, installed in `main.jsx`: a focused number field is blurred on wheel, so its value never changes) | `b0dba31` |

Suites after both: api **760** (unchanged), web **325** (318 + 7 new), svc **151**; lint clean; algo:check passed. No check script re-run (no API change).

### 1.2c Blocked by the no-database rule (future work, not built)
- **Item 15, application cap "greater than slots needed":** needs a migration that drops (or relaxes) the table constraint `job_vacancy_cap_covers_shortlist` (`application_cap >= slots_needed * 4`, initial schema), plus the web and API validation and its tests. The rule also lets both groups' shortlists fill (2 × slots each). It stays ≥ slots × 4 (default slots × 8) everywhere.
- **DOCX / JPEG / PNG supporting documents:** needs a migration for the `documents` bucket's `allowed_mime_types` (PDF only today), a new upload check with magic bytes, real file extensions / MIME in storage, and web accept / checks. DOCX has no inline viewer (it downloads). The packet is unaffected (it merges only the PDF resume); no column change. Details: FINAL_DESIGN_DECISIONS 35.
- **Profile photo storage:** the Setup **Upload photo** is a local preview only (never uploaded, saved or sent to the API; gone on refresh; decision 35). Storing it needs a bucket, a column or table, an API route and upload checks.

### 1.2d Owner text changes, decision 36 (Oct 24; web text only, no API / database / ERD / DFD / scoring change)
| What | Commit |
|---|---|
| Page descriptions removed: Applicant Management, Resume Screening, Interview Assessment, Endorsement Management, Applicant Pool, User Management, Recruitment Reports, My Profile, My Documents; also the company drawer and Add HR account descriptions. Empty states keep only their title. Shorter lines on Candidates, the closed Ranking tab and Resume Screening. Reports chart **Applicant progress**. Name **Virtual Employment and Recruitment Assistant** on Login and in every doc / README. The API 409 text for a closed vacancy is unchanged | `67b471d` |

Suites: api **760** (unchanged), web **330** (325 + 5 new); lint clean; algo:check passed. No check script re-run (no API change). Applicant My Profile has no test file, so its removed description has no test.

**Manuscript (owner):** the **title page, abstract and Chapter 1** must use **"Virtual Employment and Recruitment Assistant"** (was "Verified Evaluation and Recruitment Assistant"); the **adviser confirms the new name**. Screenshots taken before Oct 24 show the old texts and name.

### 1.2e Workflow changes, decision 37 (Oct 24; four units, order A → B → D → C; plan approved by the owner)
| Unit | What | Status |
|---|---|---|
| A | Interviews notify only: set at once (`confirmed` / `interview_confirmed`), no confirm route / pop-up / deadline, reschedule only before the time, Approve sets the time at once, Edit time also after the time, final interview in the applicant's Upcoming interviews. No migration, no ERD change; DFD 9.2 → "Send Interview Notice" | built, **awaiting the owner's commit**; suites api **756** (760 − removed confirm tests + new ones), web **330**; lint clean; algo:check passed (29 / 22). Check scripts edited, **not run**: s13 (count unchanged **63**), p4 (count unchanged **85** with part 3), s14 (unchanged), s15 (**+1**: one "set at once" check per scheduled applicant replaces four confirm checks), s16 / s17 / p2 (unchanged: one step replaced by one) |
| A (commit) | | committed `443195e` |
| B | Endorsement without applicant confirmation: Notify → for_endorsement with "Selected for endorsement" (no deadline, no pop-up, routes removed); decision 32 comparison kept; HR Remove from endorsement (reason, neutral archived). No migration, no ERD change; DFD 11.2 → "Send Endorsement Notice", new **11.4 Remove from Endorsement** | built, **awaiting the owner's commit**; suites api **760**, web **326** (with `EndorsementConfirmDialog.test.jsx` excluded: the owner `git rm`s it with the dialog); lint clean; algo:check passed. Check scripts edited, **not run**: s15 (**+3** vs. after A: the confirm/decline checks become 404 checks plus Remove from endorsement 403 / 400 / 200 / notice / 409), s16 (**+1**: four confirm steps become four for_endorsement steps plus HR removes E; E ends archived, the fill closes out standby 1 instead of 2), s17 / p2 (unchanged: one step replaced by one) |
| B (commit) | | committed `90e9ce0` |
| D | Applicant Pool search (`?q=` name / email, both tabs) + account Active / Inactive (HR and admin; reason required in `talent_pool.remarks`; whole account like staff; pending offer expired; entry `unavailable`; skipped by pool matching and the rematch; inactive rows stay listed and searchable). No migration, no ERD change; DFD 1.3 / 3.1 flows. Also: the `InterviewEvaluation.test.jsx` timing flake fixed (see the CHANGELOG) | built, **awaiting the owner's commit**; suites api **768**, web see the stop message; lint clean; algo:check passed. check-p3 edited (**+9**: search ×2, 403, 400, deactivate, listed + reason, token refused, activate, back to available), **not run** |
| D (commit) | | committed `199f227` (without the two C migration files) |
| C | Client-outcome stages: migrations **#14–15** (`20261024000000_outcome_stage_values.sql`, `20261024010000_outcome_stages.sql`; applied and verified by the owner, DATABASE_SCHEMA §7); Final interview → Proceed → For training → Training passed → For requirements → For orientation → Mark as deployed (`hired` = **Deployed**), `/advance` one stage at a time with a notice each; Training failed only at For training (`/endorsement-items/:id/training-failed`, item outcome not_hired "Training failed"); Not hired at every stage; stage tracker + only the next buttons; not hired / training failed rows leave Outcomes; Run rematch again on the Applicant Pool row; "Hired" column → "Deployed". No ERD entity change; DFD Figure 21 (12.0) to redraw, Figure 14 label | built, **awaiting the owner's commit** (include the two migration files); suites api **778**, web **341**, svc **151**; lint clean; algo:check passed (29 / 22). Check scripts edited, **not run**: s16 (**+20** in sections 6–8: the stage steps with a notice check each, the skip / deploy-early / training-failed-elsewhere / old-route checks, A training failed at For training, the Outcomes-view check; the pre-check now expects **21** enum rows), p2 (**+13**: P and Q's VR application through every stage, the old route 404, the Deployed notice, Q not hired at For requirements, the VP Outcomes-view check; the dashboard tile check now needs all 5 with-client stages), s17 (count unchanged: the two VS Outcomes rematch checks become "batch still listed" and "R1, R2 left out"), s18 (no change; it reads the tile sets from the API) |
| C (commit) | | committed `5bba196` (with migrations #14–15) |

### 1.2f UI redesign progress (Oct 24; web look only, rules in `docs/UI_REDESIGN.md`)
| Done | Commit |
|---|---|
| Phase 0: tokens, app shell, shared components | `dc7280a` |
| Login and Sign up (01) | `fabf59a` |
| HR Dashboard (02) | `090bed6` |
| Company Management (03–05) | `a7bb7b5` |
| Job Vacancies (06–08) | `54c6320` |
| Ranking and Notify (09–11) | `6733302` |
| Resume Screening (14–18) | `e876513` |
| Interview Assessment (19–20) | `034fbaa` |
| `cn()` knows VERA's custom font sizes (tailwind-merge fix) | `0737cc6` |
| Endorsement Management (21–22; 28–29 for style only) | `f436ae1` |
| Applicant Pool (23–24) | `eb9245c` |
| Applicant Management (12) | `3b5f0a0` |
| User Management (no image) | `9fb5ea6` |
| Recruitment Reports (31) | `e766737` |
| Notifications (32) | `e97fd0b` |
| Setup and My Profile (33) | `039a0f2` |
| applicant Job Vacancies (34–36) | `2b1f8b3` |
| My Documents (37–38) | `8d5f2a7` |

**All tabs done** (branch `ui-redesign`); also Dashboard tile links, decision 38 (`108a0e1`).

**Polish after the tabs** (Oct 25, polish pass; web and docs only):
- [x] **Hired → Deployed** labels (decision 37C): Dashboard tile and the Applicant Management status filter (web-side `features/dashboard/tileLabels.js`; `@vera/shared` and the API keep "Hired"), vacancy cards, company summary, Recruitment Reports tile / pipeline / outcome ring and legend / table header. Endorsement counts already read Deployed. Status values, API fields, `?status=hired` and routes unchanged.
- [x] Faint inner frame of tables placed inside cards: `bare` prop on DataTable and EmptyState, used on the Dashboard's **Upcoming interviews**.
- [x] Dashboard tile link targets: decided and built (decision 38, Oct 24; For screening, For interview, For endorsement and Applicant pool open their own pages).
- [x] One CHANGELOG line for the redesign.
- [x] Outdated tailwind-merge workaround comments removed (ScoreChip, EvaluationForm, UI_REDESIGN §3.2); skip list for 37–38 added (UI_REDESIGN §5).
- Polish committed `c5d9e34`.

**Merged into `master`** (fast-forward; `ui-redesign` = `c5d9e34` is contained in `master`). Decision 39 was then built on `master`.

### 1.2g Owner changes, decision 39 (Oct 25; four units, order 39-1 → 39-4, plus the small change 39-5; plan approved by the owner)
| Unit | What | Status |
|---|---|---|
| 39-1 | White fields: editable = white (also OS dark mode, autofill), disabled / read-only = light gray with readable text; shared `SELECT_CLASS`; Age / Email light gray (amends 35) | committed `cf5b9c2`; web **355** (354 + 1 new test); lint clean; algo:check passed (29 / 22). No API, DB, ERD, DFD or check-script change |
| 39-2 | Applicant Pool: no Run rematch again; `POST /api/admin/applications/:id/rematch` removed (404); automatic rematch after Not hired unchanged; failed-rematch toast and "Rematch declined" staff notice reworded | committed `19a8a0c`; api **778** (unchanged: the route's roles test became the removed-route test; the scan / offer cases now call `runRematch` directly), web **354** (355 − 2 + 1); lint clean; algo:check passed (29 / 22). check-s17 edited (**−13**: the four manual-rematch calls become a 404 + 403 pair, the after-accept 409 removed, R2's Run rematch again → VOK → closed → 409 → expired block replaced by one "no pending offer after declining" check; pool row now "declined at VBEST"), **not run**. No migration, no ERD change; DFD: remove an HR → 3.0 manual rematch flow if drawn (Figures 13 / 16) |
| 39-3 | Notify = endorsement (batch + items + final interview in one HR transaction, one notice, vacancy endorsing; accepted offers selectable); Endorsement Management keeps only Outcomes; Create endorsement and the old Remove route → 404; Remove at Final interview (archived, item remarks); "Application closed" label | committed `3f8298d` (plus, before 39-4, one API test: after Notify the applicant's Upcoming interviews list the final interview, no company field: api **771**); api **770** (778 − 15 Create endorsement tests − 2 `scheduleNoticeFor` tests + 9 new), web **349** (354 − 9 Candidates / Create tests + 4 new); lint clean; algo:check passed (29 / 22). Check scripts edited, **not run**: check-s15 **+9** (one batch, final interview at once, one notice, Upcoming interviews, item Remove, old route 404, second batch), check-s16 **−5** (Create endorsement block → Notify; E removed at the final interview; D stays passed → standby at the fill: standby 2), check-s17 **+1** (Notify endorses R1, R2; VFULL reopened after X's Notify so it is still left out for the full endorsement; R1's accepted offer endorsed through Notify at VBEST), check-p2 **−4** (the FINAL_INTERVIEW_CHANGED steps → one Notify; Q's VR endorsement through Notify). No migration, no ERD change; DFD 11.1–11.4, 9.4, Figure 14 (FINAL_DESIGN_DECISIONS) |
| 39-4 | Activate / Deactivate on Applicant Management for every applicant (`PATCH /api/admin/applicants/:applicantId/account`); an ongoing application is closed neutrally (archived "Account deactivated": interviews cancelled, document requests withdrawn, shortlist refreshed, with-client item remarks; no pool entry, no company block, no notice); Deployed stays; the pool route removed (404) and the pool's Account column read-only; migration **#16** `user_account.deactivation_reason` (applied and verified by the owner) | committed `e1b2d37`; api **790** (771 → 790: new `applicantAccount.test.js` 21, the list-columns test, the archived-reach test; the four pool-account route tests became one 404 / 403 test), web **352** (349 − 2 pool dialog tests + 5 Applicant Management account tests; the pool's account test now read-only + a no-buttons test); lint clean; algo:check passed (29 / 22). Check scripts edited, **not run**: check-p3 **+7** (old pool route 404; B through Applicant Management: Active row, Inactive with the reason; A's ongoing VN application closed → archived, no pool entry, activated again), check-s18 **+2** (row carries accountStatus / deactivationReason; applicant token on the account route → 403). ERD: attribute `user_account.deactivation_reason`; DFD Figures 12 / 13 / 15 / 16 (FINAL_DESIGN_DECISIONS) |
| 39-5 | Log out confirmation: every Log out (sidebar, phone drawer, top-bar account menu; HR, admin, applicant) opens the shared `ConfirmDialog` "Log out?" (Cancel / Log out); only Log out signs out (same `signOut`, loading state); Cancel or Escape keeps the session. New `layouts/LogoutDialog.jsx` | committed `0145dd9`; web **357** (352 + 5 new in `LogoutDialog.test.jsx`); lint clean. Web only: no API, DB, ERD, DFD, Use Case or check-script change |

### 1.2h Owner changes, decision 40 (Oct 25; four units, order 40-1 → 40-4, then 40-5; plans approved by the owner; all committed)
No migration, no ERD or DFD change in decision 40; the only diagram change is the Use Case action "Unarchive vacancy" (40-5, see 1.6).
| Unit | What | Status |
|---|---|---|
| 40-1 | Texts and small UI: My Documents notes; Edit account description + password eye buttons (Edit account, Add HR account; `PasswordInput`); Dashboard 7 tiles (no Waiting pool, web only: the API keeps 8); no company Awaiting client tile; "RESUME MATCHING" without the WSM-01 caption; no review-sheet matching notes; no Evaluate formula line | committed `54f666e`; web **361** (357 + 4 new); lint clean; algo:check passed (29 / 22). No API, DB, ERD, DFD, Use Case or check-script change |
| 40-2 | Dashboard Upcoming interviews from the start of today (Philippine time) instead of from now. Root cause **most likely the `scheduled_at >= now()` filter (not confirmed with data**: the owner's read-only check found no open interviews); the statuses were ruled out in code | committed `f470e5e` (live test OK); api **792** (790 + 2 contract tests), web **362** (361 + 1); lint clean; algo:check passed (29 / 22). Check scripts edited, **not run**: check-s13 **+2** (the new interview on the Dashboard and in Interview Assessment), check-s18 (count unchanged: "none before today 00:00 Philippine time"). No DB, ERD, DFD or Use Case change |
| 40-3 | Archive vacancies by choice: dialog with filled + closed-with-nobody-with-the-client vacancies, Select all, sequential single-route archives, a result per vacancy; core `vacancyStatus.js` (approved): filled → archived (status only); the list hides archived unless filtered; `withClientCount` on list rows | committed `7da2e53`; api **800** (792 + 8), web **368** (362 + 6); lint clean; algo:check passed (29 / 22). Check scripts edited, **not run**: check-s16 **+4** (archive the filled VE → 200, closeOut 0 / 0, applications unchanged, hidden / archived filter, still in Endorsement Management, again → 409), check-s15 **+2** (archived VC hidden by default, listed with status=archived), check-p3 / check-p4 (leftover pre-check also asks for archived; count unchanged). No DB, ERD, DFD or Use Case change |
| 40-4 | Recruitment Reports Week / Month / Year selector (default Month) over three consistent sample sets (Month = the decision 34 numbers); still no API, "Sample …" companies, exports inactive | committed `042cb0c`; web **371** (368 − 1 old consistency test + 3 per-period + 1 selector test); lint clean; algo:check passed (29 / 22). No API, DB, ERD, DFD, Use Case or check-script change |
| 40-5 | Unarchive a vacancy (HR, admin; vacancy page + confirm dialog): archived → **closed**, **filled** (Deployed = slots) or **draft** (never published: `posted_at` null), never open; only the status is written (no close-out undo, no notice, no pool matching, no rematch); core `vacancyStatus.js` (diff approved): `unarchive` action + `unarchiveStatus()`; `POST /api/admin/vacancies/:id/unarchive`. No vacancy status history (owner: none, as for the other vacancy actions). List-card Unarchive skipped (the card is one link) | committed `bdb284e`; api **821** (800 + 21), web **377** (371 + 6); lint clean; algo:check passed (29 / 22). Check scripts edited, **not run** (syntax-parsed only): check-s15 **+11** (unarchive VC → closed, D–G statuses and notices unchanged ×8, unarchive again → 409, archive again closeOut 0 / 0), check-s16 **+3** (unarchive VE → filled, applications unchanged, archive again). No DB, ERD or DFD change. **Use Case:** add "Unarchive vacancy" (HR, admin) |

### 1.3 Latest check results
- **Edited but NOT run since the changes (Oct 24–25, decisions 37A–D, 39-2–39-4 and 40-2 / 40-3 / 40-5; from `git log -- scripts/`):** `check-s13.ps1`, `check-s14.ps1`, `check-s15.ps1`, `check-s16.ps1`, `check-s17.ps1`, `check-s18.ps1`, `check-p2.ps1`, `check-p3.ps1`, `check-p4.ps1`. The pass counts below for these scripts are from **before** those edits; the expected count changes are in 1.2e, 1.2g and 1.2h. They need **fresh seeded accounts** (new throwaway applicants each run) and a **reset database** (§5 step 1); run them only after the team test, or on a throwaway reset, never on the test data.
- **Decision 40 script changes (all edited, none run):**
  - `check-s13.ps1` **+2** (40-2, `f470e5e`): the newly scheduled interview is on the Dashboard and in Interview Assessment.
  - `check-s18.ps1` (40-2, `f470e5e`; count unchanged): the time check is now "none before today 00:00 Philippine time".
  - `check-s15.ps1` **+2** (40-3, `7da2e53`: archived VC hidden by default, listed with status=archived) and **+11** (40-5, `bdb284e`: unarchive VC → closed, D–G statuses and notices unchanged, unarchive again → 409, archive again closeOut 0 / 0).
  - `check-s16.ps1` **+4** (40-3, `7da2e53`: archive the filled VE, closeOut 0 / 0, applications unchanged, hidden / archived filter, still in Endorsement Management, again → 409) and **+3** (40-5, `bdb284e`: unarchive VE → filled, applications unchanged, archive again).
  - `check-p3.ps1`, `check-p4.ps1` (40-3, `7da2e53`; counts unchanged): the leftover pre-check also asks for archived vacancies.
- Not edited since their last run: `check-p1.ps1`, `check-s11.ps1`, `check-s12.ps1` (s11 / s12 not re-run since Phase 4 C, see below).
- **After Pass C and the rounding fix:** check-s17 **90/90**, check-p3 **49/49**. Live matching of the demo resume (Experienced): Cashier **78.95**, final **79.48** with the demo interview 80.00.
- **Still valid** (paths not touched by the Oct 19–20 changes): check-p1 22/22, check-p4 85/85, check-s13 63/63, check-s18 17/17. *Superseded by Oct 20:* check-p2 55/55 and check-s16 121/121 (the scripts changed for decisions 32–33; see 1.2a for the new runs).
- check-s11 / check-s12 were not re-run after Phase 4 C; their two manual paths (**HR requests a document**, **HR rejects a resume**) are in the final test.

### 1.4 Also done (Oct 19)
- `docs/USER_GUIDE.md`: plain-language guide (navigation, workflow, rules, scoring, notifications, troubleshooting, glossary) with the doc-vs-app differences in §9 (`d74ca29`).
- Label fixes: "Log out" everywhere; sidebar "Interview Assessment" like the page titles (`de0eb23`).
- Browser tab icon: the VERA logo (`5df742d`).
- One-off reset script `supabase/scripts/reset-all-for-final-test.sql` (`868869b`).

### 1.5 Decisions this session (Oct 20, not built)
- **UI redesign:** dropped for now. *(Oct 23: back as a tiered UI update after the team re-test; see §5 step 2.)*
- **Deployment:** postponed. The PC or the laptop is the server, reached through a **dev tunnel**; GitHub only holds the code (it does not host the app).
- **Brevo (email sending):** still postponed; VERA sends no email (USER_GUIDE §6, §9).

### 1.6 Diagrams and figures the owner must redraw in the manuscript (decisions 36–39, 40-5)
Details per figure: `docs/FINAL_DESIGN_DECISIONS.md` (rows 37–40 and the "Diagram status" table).
- **v2, decision 59 (Dec 6, 2026; details in FINAL_DESIGN_DECISIONS row 59):** **"Client companies are not users" is superseded.** **ERD:** entities `company_user` (user_account 1–0..1; company 1–N) and `vacancy_approval_event` (job_vacancy 1–N; user_account 0..1–N as actor); `company.requires_client_approval`; `job_vacancy.client_approval_status`, `client_approval_requested_at`, `client_approval_decided_at`, `client_approval_decided_by`; `user_role` + client; enum `client_approval_status`. **DFD (major):** Context Fig. 12: **Client** becomes a system entity (Client → "Vacancy Approval / Change Request"; VERA → Client "Vacancy for Approval", "Approval Notice"); Diagram 0, 2.0 Manage Company and Job Profiles: HR → 2.0 "Send for Approval", 2.0 → Client "Vacancy for Approval", Client → 2.0 "Approval / Changes + Comment", 2.0 ↔ D3 (approval state + history), 2.0 → HR "Client Decision Notice", publish reads D3's approval and D2's flag, HR → 2.0 "Requires Client Approval" → D2; Level 2 of 1.0: 1.2 Log In User adds Client, 1.3 Manage User Accounts: HR / Administrator → 1.3 "Client Account" → D1. **Use Case:** new actor **Client** (Log in, Review vacancy, Approve vacancy, Request changes, View notifications); HR: Send vacancy for approval, Require client approval (company); HR / Admin: Manage client accounts. **Screenshots:** the client page, the User Management tabs, the company drawer and the vacancy page's Client approval card are new.
- **Decision 40:** no migration, **no ERD or DFD change**; Use Case only: add **"Unarchive vacancy"** (HR, admin) next to "Archive vacancy" (40-5, listed under Use Case below).
- **ERD:** `user_account` gains the attribute **`deactivation_reason`** (decision 39-4, migration #16). No new entity or relationship.
- **DFD Figures 12–16 and 19–21** (proposed system):
  - **12 Context / 13–14 Diagram 0:** no Applicant → 9.0 interview confirmation or → 11.0 endorsement confirmation flows (37A/B); HR → 11.0 removal flow; the HR → 11.0 "Endorsement Request (Create)" flow merges into "Selected Candidates + Final Interview Schedule" (39-3); HR → 12.0 label "Stage Update / Client Decision" (37C); no HR → 3.0 manual rematch flow (39-2); 1.0 → D6 / D9 / D11 flows (39-4).
  - **15 (Level 2, 1.0):** HR → 1.3 "Applicant Account Status + Reason" → D1 (status **and** reason); 1.3 also writes D6, D9, D10, D11 (39-4; was 37D's D10 remarks).
  - **16 (Level 2, 3.0):** 3.1 reads D1 / D10 to skip inactive applicants (reason in D1); no manual rematch flow.
  - **19 (Level 2, 9.0):** 9.2 "Send Interview Notice" (37A); 9.4 Schedule Final Interview = the time change only (39-3).
  - **20 (Level 2, 11.0):** 11.1 Notify also writes D11 (batch + items + final interview) and D6, reads D8; 11.2 one notice with the schedule; 11.3 no longer creates the batch; 11.4 Remove from Endorsement at the final-interview step (37B, 39-3).
  - **21 (Level 2, 12.0):** redraw for the stages (37C): 12.3 training result before the hiring decision, 12.2 "Stage Update" For requirements → For orientation → Deployed.
- **Use Case:** no applicant "Confirm interview" / "Confirm endorsement" (37A/B); "Create endorsement" merges into "Notify passed applicants"; "Remove from endorsement" under Outcomes (39-3); no "Run rematch again" (39-2); "Activate / Deactivate applicant account" under Applicant Management (39-4); **"Unarchive vacancy"** (HR, admin) next to Archive vacancy (40-5).
- **Application state list:** add **`for_training`**, **`for_requirements`**, **`for_orientation`** (37C); **`hired` is shown as "Deployed"**; every ongoing status may → `archived` on account deactivation (39-4); `archived` label "Application closed".
- **Name:** "**Virtual Employment and Recruitment Assistant**" (decision 36) on the title page, abstract and Chapter 1; the adviser confirms it.
- **Screenshots:** retake every UI screenshot (the redesign changed every screen). **Recruitment Reports shows placeholder data**: describe it as a layout preview / future work, never as a results figure. *(v2, decision 57: superseded: Reports shows real data; see the top section.)*

## 2. Migrations applied on the real database (in order)

| # | File | Note |
|---|---|---|
| 1 | `20261006000000_initial_schema.sql` | + `supabase/seed.sql` |
| 2 | `20261007000000_competency_profile_rubric.sql` | 15-item Competency Profile, section weights |
| 3 | `20261008000000_one_ongoing_application.sql` | did not commit on the real DB; re-applied idempotently by #5 and #6 |
| 4 | `20261010000000_application_source_rematch.sql` | |
| 5 | `20261010010000_close_out_values.sql` | |
| 6 | `20261010020000_one_ongoing_index_repair.sql` | |
| 7 | `20261011000000_rematch_offer.sql` | |
| 8 | `20261019000000_final_interview_values.sql` | enum values alone |
| 9 | `20261019010000_final_interview.sql` | |
| 10 | `20261020000000_pool_reason_values.sql` | enum values alone |
| 11 | `20261020010000_job_invitation.sql` | |
| 12 | `20261021000000_reschedule_requests.sql` | |
| 13 | `20261021010000_application_document.sql` | the Oct 19 changes and decisions 22–36, 37A/B/D needed no migration |
| 14 | `20261024000000_outcome_stage_values.sql` | decision 37C; enum values alone (`for_training`, `for_requirements`, `for_orientation`) |
| 15 | `20261024010000_outcome_stages.sql` | decision 37C; ongoing function + both indexes rebuilt; applied and verified by the owner on Oct 24 (5 queries as expected) |
| 16 | `20261025000000_account_deactivation_reason.sql` | decision 39-4; `user_account.deactivation_reason text null` + backfill from `talent_pool.remarks`; applied and verified by the owner on Oct 25 (column text / YES / null; no inactive applicants: admin 1, hr 1, applicant 6 active, `with_reason` 0 everywhere; no reasonless inactive applicant; `remarks_left` 0) |

Verification queries for each are in `docs/DATABASE_SCHEMA.md` §7. **Applied this session (Oct 24–25), all verified by the owner:** #14 `20261024000000` and #15 `20261024010000` (outcome stages, decision 37C), #16 `20261025000000` (`user_account.deactivation_reason`, decision 39-4). No migration is pending.

## 3. Current database

- **Oct 19:** reset with `supabase/scripts/reset-all-for-final-test.sql` (only **admin@vera.test** and **hr.vera@email.test** kept, passwords unchanged; Competency Profile and `system_setting` kept; every other table emptied; `resumes` and `documents` buckets emptied).
- **Oct 20:** check-s15 and check-s16 then ran on this database, so it holds **ZZ companies / vacancies and `zz-…@vera.test` throwaway applicants** (with resumes in Storage) until the next reset.
- **TODO: confirm reset.** The owner must confirm whether the fresh-start reset was done after those runs (`reset-all-for-final-test.sql` in the SQL Editor + empty the `resumes` and `documents` buckets in the dashboard). Until confirmed, assume the ZZ data is still there.
- The old **Juan / Cashier / Store Crew** data no longer exists. (`reset-applications.sql` still refuses the old Cashier id; harmless.)
- The check scripts create ZZ data and need throwaway applicants: do not run them again before the team re-test.
- Oct 24–25: migrations #14–16 applied (schema only). The #16 verification (Oct 25) counted **admin 1, hr 1, applicant 6** accounts, all active, so applicant data exists. The fresh-start reset in §5 step 1 clears it.

## 4. Known limitations (documented, not fixed)

- **Resume-replacement race** (`docs/DATABASE_SCHEMA.md` §8, "Resume replace"): a rematch scan or pool-matching run that called svc with the old resume can still insert its offer just after a replacement commits; the stored matching is then from the previous resume. Seconds-wide; accepted for the demo.
- **Rematch offers can stay pending**: no automatic expiry (deadline shown, not enforced); a stale offer is expired only by the accept re-check (PRD BR-23 note).
- **`job_vacancy.min_years_experience`** column is still present and unused; the drop migration is **post-defense** (ROADMAP "Final cleanup").
- **The design docs mention features that are not in the app** (e.g. Forgot password, Google sign-in, Settings, scheduled expiry jobs, emails, "Find matches in talent pool"): see `docs/USER_GUIDE.md` §9.

## 5. Next steps

In this order:

1. [ ] **Fresh-start reset** (owner; Claude never writes SQL to the database): run `supabase/scripts/reset-all-for-final-test.sql` in the Supabase SQL Editor (keeps **admin@vera.test** and **hr.vera@email.test**, the Competency Profile and `system_setting`; empties every other table), then **empty the `resumes` and `documents` buckets** in the dashboard. This also settles the §3 TODO. Then `pnpm --filter api seed:demo` if the demo vacancies are wanted (CLAUDE.md).
2. [ ] **Owner and team test on the current build** (`bdb284e` or later). Collect the findings (no fixes during the run); findings go to the reviewer before any fix, and fixes follow §6. Follow `docs/DEFENSE_DEMO_CHECKLIST.md` and `docs/USER_GUIDE.md`. Earlier items: **HR requests a document** (a Diploma, with a Certificate attached when applying; run the read-only type check in `docs/DATABASE_SCHEMA.md` §7 first); **HR rejects a resume**; passing-score notes: V1 passing 75 needs an interview of about 71+, V2 passing 70 about 77+. Check:
   - [ ] **Decision 40 (TC-132–136):** 40-1 texts and the password eye buttons (Edit account, Add HR account), 7 Dashboard tiles (no Waiting pool), "RESUME MATCHING"; 40-2 a scheduled interview stays under **Upcoming interviews** for the rest of the day after it starts; 40-3 **Archive vacancies** dialog (filled + closed with nobody with the client, Select all, a result per vacancy), a filled vacancy archived from its page, archived hidden unless the **Archived** filter is chosen; 40-4 Reports **Week / Month / Year** (Month first; still sample data); 40-5 **Unarchive** on an archived vacancy's page → Closed / Filled / Draft (never open), closed-out applicants stay Not selected / Standby, no notice; Reopen works afterwards.
   - [ ] **Notify = endorsement (39-3, TC-129/130):** the Notify dialog ("Notify and endorse") requires the final interview date, time and details; one notice carries them; the applicants appear at **Final interview** on Outcomes (one batch per Notify, printable page) and in the applicant's **Upcoming interviews**; no Candidates tab or Create endorsement; **Remove** only at Final interview (reason; "Application closed").
   - [ ] **No confirmations (37A/B, TC-124/125):** interviews are set at once (no applicant confirm); no endorsement confirm pop-up.
   - [ ] **Outcomes stages (37C, TC-127):** Proceed → For training → Training passed → For requirements → For orientation → Mark as deployed (**Deployed**); Training failed only at For training; Not hired at every stage.
   - [ ] **No manual rematch (39-2, TC-128):** no Run rematch again anywhere; Not hired still triggers the automatic rematch offer.
   - [ ] **Accounts (39-4, TC-131):** Deactivate / Activate on **Applicant Management** (reason required; the warning and "Application closed" for an ongoing application; Deployed stays); the Applicant Pool shows the status read-only; pool search (37D, TC-126). Use a spare applicant for the ongoing-application case (Activate does not restore it).
   - [ ] **Log out (39-5):** every Log out asks "Log out?"; Cancel / Escape keeps the session.
   - [ ] **White fields (39-1):** editable fields white, disabled ones light gray and readable (Setup / My Profile Age and Email).
   - [ ] **UI redesign:** every screen in the new look (`docs/UI_REDESIGN.md`); Deployed labels; nothing broken on a phone width (drawer, tables).
   - [ ] **Download on Ranking, not in Outcomes:** the packet button is on the vacancy's Ranking tab for applicants who passed; the Outcomes rows have none.
   - [ ] **Profile photo (decision 35):** Setup profile: **Upload photo** shows the chosen image in the avatar, no network request, gone after a refresh; a PDF → "Choose an image file.". My Profile: initials of the first and last name only, no Upload photo in view or edit mode.
   - [ ] **Decision 35 texts:** the removed helper lines are gone; "Selection Settings" on the vacancy form and Details tab; Setup inputs white in OS light and dark mode (Age and Email included); Evaluate Save disabled until all 15 are rated; Notify still refuses a company name (422).
   - [ ] **Number fields (decision 35 follow-up):** no up/down arrows on any number field (vacancy form, reopen cap, Height); scrolling over a focused number field does not change its value.
   - [ ] **Reports page:** last sidebar item for HR and admin; sample tiles, charts (**Applicant progress**, Hiring outcomes), and table; no banner, no page description; Export PDF / Excel clickable but doing nothing.
   - [ ] **Decision 36 texts (TC-123):** Login subtitle "Virtual Employment and Recruitment Assistant"; the removed page descriptions and helper lines are gone; empty lists show their title only; nothing looks broken.
3. [ ] **New round of owner changes from the test findings, if needed:** plan first (plan mode), one commit per unit, the §6 rules (core-file diffs for approval; ask before any DB / ERD / DFD change); record them as **decision 41** in `docs/FINAL_DESIGN_DECISIONS.md`.
4. [ ] **Run the edited check scripts (1.3) on a throwaway reset** (never on the test data), with fresh seeded accounts; reset again afterwards (they leave ZZ data). Record the new pass counts in 1.3.
5. [ ] After a clean run: **`git tag defense-freeze`** and **push the tag** (`git push origin defense-freeze`).
6. [ ] **Manuscript alignment:** redraw the figures in 1.6 (ERD, DFD 12–16 / 19–21, Use Case, state list, name, screenshots), then: `docs/USER_GUIDE.md` §9 (features described in the docs but not in the app, incl. item 11, the final interview notice), the new matching numbers (decisions 26–27, half-up rounding: worked example 71.13 / final 74.32; demo resume Cashier 78.95), and **Recruitment Reports = a layout preview with placeholder data, future work**. **No Reports screenshot as a results figure.** *(v2, decision 57: superseded: Reports now shows real data; see the top section.)* Also: the Setup profile photo is a local preview only (never stored; USER_GUIDE §9 item 12), and the three blocked items in 1.2c are future work. **New name (decision 36):** title page, abstract and Chapter 1 use "Virtual Employment and Recruitment Assistant" (adviser to confirm); retake any screenshot that shows the old texts (USER_GUIDE §9 item 13).

7. [ ] **Erase procedure (owner, decision 48, Dec 2, 2026):** the manual erase procedure (`private-notes/ERASE_USER_PROCEDURE.sql` and `ERASE_RUNBOOK.md`, owner-maintained) must also delete `photos/<applicant_id>/` from Storage. Deleting the account rows does not remove the photo files.

**Machine note:** the **laptop is the current server**. Run `pnpm dev` and the dev tunnel from **one machine at a time** (both use the same Supabase project); **push before switching** machines (see §6).

**Tunnel tests:** `pnpm demo` = built web app for tunnel tests (stop `pnpm dev` first; same port 5173); `pnpm dev` for development. Remote: `pnpm demo`, then in another terminal: `cloudflared tunnel --url http://localhost:5173` (the link changes every run).

## 6. How to resume (working rules used in this build)

- **Manual approval, file by file (show the diff first)** for any change to rematch, endorsement, status machine, close-out, eligibility, or scoring code (and VERA-ALGO blocks). Plan first for each part; keep it lean.
- **Claude never writes SQL to the database.** Claude writes migration files + verification queries and stops; the owner applies them in the Supabase SQL Editor. Never read or print a `.env` file.
- **The owner commits and pushes**; Claude suggests the commit message.
- Shell commands beyond tests, lint, `algo:*`, and read-only git need approval.
- Tests: fix failures in code; changed assertions at least as strict; empty/zero checks only after a positive assertion on the same container; no `sed -i`.
- **Check scripts:** Windows PowerShell 5.1, ASCII only, API only, ZZ data only, height rule (ZZ vacancies `minHeightCm = 249`, throwaway applicants 250 cm), arrays returned with `return ,@(...)`.
- **pnpm 12.5.1**: no `-s` flag; `npx` is blocked → `pnpm --filter <app> exec vitest run <files>`. Heredocs with apostrophes break: write edit scripts to the scratchpad and run them.
- **Setup gotchas on the PC:** the svc venv is Python 3.13, built from the laptop's freeze file; pnpm comes from the standalone install; paths use `C:\Users\NYNX\...` on the PC and `C:\Users\NYXX\...` on the laptop.
- **One server at a time:** run `pnpm dev` and the dev tunnel from **one machine at a time** (both use the same Supabase project). **The laptop is the current server.** Before switching machines, push from the current one, stop `pnpm dev` and the tunnel there, then `git pull` on the other.

## 7. Where things are

- How the app works: `docs/USER_GUIDE.md`
- Defense flow: `docs/DEFENSE_DEMO_CHECKLIST.md`
- Decisions (incl. Oct 19, 22–30, Oct 20, 31–34, Oct 23, 35, Oct 24, 36–38, and Oct 25, 39-1–39-5) and the DFD / diagram status table: `docs/FINAL_DESIGN_DECISIONS.md`
- UI look (tokens, components, page → design map, skip list): `docs/UI_REDESIGN.md`
- Matching and scoring: `docs/ALGORITHM.md` (+ generated `ALGORITHM_INDEX.md`, `ALGORITHM_CODE.md`)
- Check scripts: `scripts/` (`check-p1..p4.ps1`, `check-s11..s18.ps1` and helpers)
- Cleanup scripts (not migrations): `supabase/scripts/` (`reset-all-for-final-test.sql`, `delete-check-vacancies.sql`, `reset-applications.sql`, `delete-demo-vacancies.sql`)
- Build order and status: `docs/ROADMAP.md` ("Post-sprint build"); changes: `CHANGELOG.md`
