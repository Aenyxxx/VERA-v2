# VERA — Roadmap (solo 7-day sprint)

> **Sprint:** Day 1 = Wed Oct 7 → Day 7 = Tue Oct 13, 2026 · **one developer, one Claude account.**
> Goal: the full recruitment pipeline works end to end for the defense demo, and the algorithm code is ready for code review.
> Legend: `[x]` done · `[~]` partly done · `[ ]` to do · `[-]` **deferred** (do not build; see §6).
> Work is organized in **slices** (`S1`…`S18`): each slice is one feature built end to end (database → API → screen) in one Claude conversation. Old task IDs (`P4.3`, …) are listed in each slice so PRD, ALGORITHM.md, and test-cases.md references still work.

---

## 1. Sprint rules

1. **Simplest version that passes the demo script (§5).** *(simplified)* notes override the longer PRD wording. Deferred items (§6) are never built, even if they look small.
2. **One slice = one Claude conversation.** Start a new conversation for each slice so context stays small and cheap.
3. **Commit after every working slice** on `master` (`git commit -m "feat: S8 companies"`), and push at the end of each day. No PR reviews during the sprint; the commit history is your rollback point.
4. **Claude modes:** Plan → approve → **Edit automatically** → test it in the browser → review the diff in Source Control → commit. Use **Manual** mode only for `VERA-ALGO` code and SQL.
5. **Stuck more than 30 minutes?** Paste the error to Claude once. If it's still stuck, take the simpler path or move the item to §6 and continue.
6. **Daily gate:** don't start the next day's slices until today's gate works in the browser.
7. **Feature freeze: Day 6, 8 PM.** Day 7 is only testing, fixing, and defense prep.

### Making one Claude account last
- Check `/usage` at lunch and in the evening. If you're near the limit, do testing, data preparation, or doc updates by hand while it resets.
- Give Claude the slice ID and nothing else to read beyond what the slice references. Avoid "read the whole repo".
- Use `/compact` when a conversation gets long; start a new one for the next slice.
- Use the model picker: a faster model for routine screens and CRUD, the strongest model for S5, S11, S12, S14 (algorithm and pipeline logic).
- Batch small fixes into one message instead of many short ones.

---

## 2. Current state (Oct 11)

| Area | Status |
|---|---|
| Repo hygiene, pnpm scripts (`pnpm -r`; turbo blocked by Smart App Control), lint passes | `[x]` P0.2 |
| `VERA-ALGO` markers on existing svc code; `pnpm algo:check` passes | `[x]` P0.10 |
| API foundation, `@vera/shared`, `authenticate`/`requireRole`, `/api/me`, `/api/health`, `seed:admin` | `[x]` S3 |
| Web shell (tokens, Roboto, guards, navy sidebar + header, placeholder routes), Supabase login with remember me and role redirect | `[x]` S4 |
| Old applicant mock pages | moved to `apps/web/src/legacy/` (unrouted; reference until S6/S7/S10) |
| svc extraction + SBERT matching (`/extract`, `/match`; the prototype endpoints were removed in S5) | `[x]` S5 |
| New schema + seed applied, keys rotated | `[x]` S1 (verified: 24 tables, 6 competencies, 5 settings, 2 auth triggers) |
| svc in `pnpm dev`/`pnpm test`, `X-Internal-Key`, 127.0.0.1 | `[x]` S2 |
| Admin side: companies, vacancies, screening, interviews, evaluation, ranking, endorsement, outcomes, rematch + applicant pool, dashboard, applicant list | `[x]` S8–S18 (applicant detail page cut, §6) |

---

## 3. Time budget

*Rescheduled Oct 7 after the agency process change (one ongoing application, company block, rating reuse; PRD BR-17..BR-22). Day 1 finished S1–S11, about three days ahead, so the change fits without new deferrals.*

| Day | Slices | Hours (approx.) |
|---|---|---|
| 1 Wed Oct 7 | S1–S11 ✅ · **S11b** one ongoing application + company block | 8–10 |
| 2 Thu Oct 8 | S12 screening (+ reused-ratings button) · S13 interviews (simplified) | 8–10 |
| 3 Fri Oct 9 | S14 evaluation + WSM-03 rating reuse (Manual mode) · S15 ranking, notify, close-out | 9–10 |
| 4 Sat Oct 10 | S16 endorsement, outcomes (close-out hook, not_hired → rematch) · S17 automatic rematch + applicant pool (migration first, Manual mode) | 9–10 |
| 5 Sun Oct 11 | S18 dashboards · first full demo run (Juan via rematch, §5) | 8 |
| 6 Mon Oct 12 | bug fixes · second demo run · freeze 8 PM | 8 |
| 7 Tue Oct 13 | test, fix, defense prep | 8 |

---

## 4. Slices

### Day 1 (Wed Oct 7) — Foundation
*Gate: `pnpm dev` runs web + api + svc; new schema applied; HR and applicant can log in and land on role-based placeholder pages in the VERA shell.*

- [x] **S1 — Keys and database (you, by hand, ~45 min)** — applied and verified Oct 6: 24 tables, 6 competencies, 5 settings, 2 auth triggers.
  - P0.1: rotate the Supabase secret key and DB password; update `apps/api/.env`.
  - P0.5: in the Supabase SQL Editor, drop the old `applicant` and `user_account` tables, run `supabase/migrations/20261006000000_initial_schema.sql`, then `supabase/seed.sql` (DATABASE_SCHEMA §7).
- [x] **S2 — Python service in `pnpm dev`** · P0.3, P0.9
  - `scripts/run-py.mjs`, `apps/svc/package.json` (dev/test), `apps/svc/requirements.txt` (TRD §13); `X-Internal-Key` dependency; listen on 127.0.0.1.
- [x] **S3 — API foundation and auth** · P0.4, P0.6, P0.7, P1.5
  - `packages/shared` (`@vera/shared`): roles, statuses, labels, document types (plain JS).
  - API skeleton (`config/env.js`, `db/pool.js`, `db/tx.js` with `vera.actor_id`, errors, `errorHandler`, `validate`, helmet, CORS); delete mock routes/controllers/services; `node --watch --watch-path=src`.
  - `authenticate`, `requireRole`, `GET /api/me`, `GET /api/health`.
  - `pnpm --filter api seed:admin` creates the **admin and one HR account** *(simplified: replaces the User Management UI)*.
- [x] **S4 — Web shell and login** · P0.8, P1.1
  - `lib/supabase.js` (remember-me storage), `lib/apiClient.js`, react-query, sonner, `cn` fix, tokens + Roboto (UI_GUIDELINES §1–2), `AuthLayout` / `ApplicantLayout` / `AdminLayout` with the reconciled navigation (UI_GUIDELINES §5), guards, route map with placeholder pages (APP_FLOW §1), shared `PageHeader`, `StatusBadge`, `EmptyState`, `DataTable`, `ScoreChip`.
  - Login wired to Supabase: email/password, validation, remember me, errors, role redirect via `/api/me`.

### Day 2 (Thu Oct 8) — Algorithm and applicant onboarding
*Gate: matcher tests pass with the worked example; an applicant signs up, uploads a resume, sees the auto-filled profile, confirms, edits it, and uploads documents.*

- [x] **S5 — Extraction and matching endpoints (Manual mode)** · P2.1, P4.1a, P4.1b *(simplified)*, P4.1c
  - svc `POST /extract`: add `addressLine`, `educationLevel`, `heightCm`, `yearsExperience`; camelCase response (TRD §8).
  - Tests: `test_similarity.py`, `test_matcher_math.py` (ALGORITHM.md §6 worked example with injected similarities), `test_rules.py`.
  - Explicit `cosine_similarity_matrix` (COS-01) inside `algorithm.py`, used by `_coverage`; **no file split**.
  - svc `POST /match` from stored sections + weights; `matchedSkills` / `missingSkills` (MAT-05).
  - Update ALGORITHM.md registry statuses; `pnpm algo:check` passes.
- [x] **S6 — Sign-up and resume setup** · P1.2 *(simplified)*, P2.2, P2.3, P2.4
  - Sign-up page: email, password, confirm, privacy consent → Supabase sends its **default confirmation link** *(simplified: no 6-digit code screen)*.
  - `POST /api/applicant/resume/parse` (draft) and `POST /api/applicant/profile/confirm` (applicant + resume + extraction in one transaction).
  - Setup page: dropzone → parsing state → editable profile card → Confirm profile.
- [x] **S7 — Profile and documents** · P2.5, P2.6
  - `GET/PATCH /api/applicant/profile`; dashboard profile card (view/edit).
  - Documents upload/list/signed-URL view (API + My Documents page). Resume tab shows the current resume.

### Day 3 (Fri Oct 9) — HR setup and job list
*Gate: HR creates a company and publishes a vacancy with weights totalling 100%; the applicant sees it without the company name.*

- [x] **S8 — Companies** · P3.1
  - API: list/search/create/edit/detail with counts. UI: Company List table, add/edit dialog, detail sheet (incl. website).
- [x] **S9 — Vacancies** · P3.3, P3.4, P3.5
  - API: create/edit draft with weights (must total 100%; reworked to 3 section weights in S9b), publish/close; `GET /api/admin/competencies` (read-only seeded list).
  - UI: vacancy form (Details · Requirements · Qualifications/prescreen · Pipeline settings · Competency weights with live total), vacancy cards list, detail shell.
- [x] **S9b — Competency Profile rubric** (inserted Oct 7) — `20261007000000_competency_profile_rubric.sql` applied and verified Oct 7: 3 sections (A 3 / B 9 / C 3 items), `job_competency` gone, all section-weight totals 0 or 100, `section_scores` + `overall_rating` columns, rounding 78.41, overall rating 4, worked example 77.50 (first-time 82.50), Cashier converted to A 30 / B 30 / C 40.
  - 3 sections / 15 items rated 1–5; vacancies weight the 3 sections (total 100%, 0% allowed); two-level WSM-01 and the WSM-02 overall rating (generated column); `GET /api/admin/competencies` grouped by section; vacancy form/detail rework.
- [x] **S10 — Applicant job list** · P3.6
  - `GET /api/applicant/vacancies` and `/:id` (no company fields); Job Vacancies list + detail page.

### Days 1–2 (Wed Oct 7 – Thu Oct 8) — Apply, match, shortlist, screening *(rescheduled Oct 7)*
*Gate: applicants apply with the radio button and are prescreened and scored instantly; one ongoing application at a time; a failed company's vacancies are hidden; top 2 × slots per group appear in Resume Screening; HR verifies documents and requests a new copy.*

- [x] **S11 — Apply flow (strongest model)** · P4.2, P4.3, P4.4, P4.5, P4.6 *(simplified)* — done Oct 7: cap counts qualified applications; skills-only weights when a vacancy has no experience criterion (BR-04); `seed:demo` + demo SQL scripts.
  - `domain/prescreen.js` (`VERA-ALGO[RANK-01]`), `domain/statusMachine.js`, `domain/shortlist.js` (`VERA-ALGO[RANK-02]`, vacancy row lock, locked slots) + unit tests.
  - `POST /api/applicant/applications`: prescreen → svc `/match` → threshold → waiting pool → cap → shortlist refresh; one per job.
  - Apply dialog (radio button); dashboard **status panel** (APP_FLOW §6 labels); notifications written to the table and shown as a simple bell list.
- [x] **S11b — One ongoing application, company block** *(agency decision Oct 7)* · PRD BR-17..BR-20, FR-APP-08/09 — done Oct 7.
  - Migration `20261008000000_one_ongoing_application.sql` (applied Oct 7): `not_selected` status + pool reason, unique index `application_one_ongoing_per_applicant`.
  - `@vera/shared` `APPLICATION_OUTCOME` (ongoing / hired / failed / neutral), `BLOCKS_APPLYING_STATUSES`; "You can apply to other jobs" next action.
  - Apply: 409 while an ongoing or hired application exists (re-checked under an applicant row lock; index as last line), 404 "not available for your application" at a failed company; job list/detail leave failed-company vacancies out (`domain/eligibility.js`); state machine without "→ terminated", with close-out moves; RANK-02 counts every application of the group.
  - Web: ongoing-application notice on the job list and detail; Apply disabled with the reason.
- [x] **S12 — Resume Screening** · P5.1, P5.2, P5.3, P5.5 — done Oct 7
  - API: shortlist per group, application detail with matching details, verify resume/documents (sets `verification_started_at`), document requests (reason + due date shown), **HR "Drop" action** *(simplified: replaces automatic expiry; refills the slot)*.
  - UI: vacancy list → tabs *Work Experience* / *First-Time* → review sheet (PDF viewer, Mark as verified, Request new copy, Drop) → Schedule interview enabled when all verified.
  - **Rating reuse (BR-21):** detail returns `reusableEvaluation`; "Ratings on file" chip; when all verified, **Compute final score (reused ratings)** replaces Schedule interview (disabled until S14).
  - **Decided Oct 7:** fully verified = FR-SCR-06 (per applicant, no required-type list); lock on HR's first verify/reject/request; Reject never drops by itself; "Upload requested documents" only while a request is pending; "New upload to verify" marker; one global lock order job_vacancy → applicant → application (DATABASE_SCHEMA §8, S11b apply fixed); Schedule interview is a disabled placeholder until S13; resume not requestable.
  - [x] Step 0: `seed:applicant` (confirmed demo applicants, dashboard-user repair). [x] Backend + tests (`scripts/check-s12.ps1` 51/51). [x] Web.
  - Applicant side: Requests list in My Documents; uploading the requested type fulfils it.

### Days 2–3 (Thu Oct 8 – Fri Oct 9) — Interviews, scoring, ranking
*Gate: interview scheduled and confirmed; ratings produce correct interview/final scores (worked example: 77.50 / 78.41); a returning applicant's reused ratings give 76.67 on Store Crew with no interview; ranking shows them; HR notifies; applicant confirms endorsement.*

- [x] **S13 — Interview scheduling** · P6.1, P6.2 *(simplified)* — done Oct 8
  - HR schedules (date/time, duration, meeting link) and can edit the time; applicant **confirms** in a dashboard pop-up; HR can mark no-show (→ dropped). *(No applicant reschedule requests. Confirming an interview does not touch any other application, because an applicant has at most one ongoing application (BR-17). Applicants with reused ratings are never scheduled.)*
  - **Decided Oct 8:** confirm deadline = min(now + `response_deadline_days`, interview time), shown but not enforced; Edit time in place (confirmed stays confirmed, applicant told to contact the agency); Mark no-show through the S12 drop service (unconfirmed after the deadline → `expired` / `no_response`; confirmed after the interview time → `no_show` / other "No-show"; earlier → 409); link only after confirming; no migration.
  - [x] Backend + tests (`scripts/check-s13.ps1` 63/63 on the real DB). [x] Web (schedule dialog with +08:00, Interviews Assessment list, dashboard card + pop-up).
- [x] **S14 — Evaluation and scores (strongest model, Manual mode)** · P6.4, P6.5, P7.7 — done Oct 10
  - **Decided Oct 10:** evaluate only `interview_confirmed` with a confirmed attempt once the start time has passed (SQL clock, under the locks; earlier → 409); all 15 items required, the server recomputes; an evaluation is final; the attempt becomes `completed`; `did_not_pass` → pool (earlier active entry closed, under the applicant lock) + neutral notice "Application update: {job}"; WSM-01 / FIN-01 live in `packages/shared/src/scoring.js` (shared with the evaluation page), WSM-02 bands in `competencies.js`, `domain/scoring.js` validates and recomputes; no migration.
  - [x] Backend + tests (`scripts/check-s14.ps1` 106/106 on the real DB; api 429 tests). [x] Web (evaluation page `/admin/interviews/:vacancyId/:applicationId`, Evaluate action on `/admin/interviews`, Compute final score button; web 200 tests).
  - `domain/scoring.js` (`VERA-ALGO[WSM-01]` two-level: section % → weighted sum, exact hundredths half-up; `[WSM-02]` band via `@vera/shared`; `[FIN-01]`) + `scoring.test.js` with the S9b worked example (83.33 / 75 / 75 → 77.50, rating 4, 78.41 / 82.50).
  - `POST /api/admin/applications/:id/evaluation` (all 15 item ratings required) → `competency_rating` + `final_evaluation` (with `section_scores`); `did_not_pass` → talent pool.
  - Interview Assessment page: combined list, evaluation form = the 15 items grouped by section A/B/C (section weight shown, rating interpretations on each 1–5 choice), live section %, interview score, and overall rating of probability of success.
  - **WSM-03 rating reuse (BR-21):** `POST /api/admin/applications/:id/evaluation/reuse`; source = most recent completed `final_evaluation` → its `ratings_source_application_id` → that application's 15 ratings × the new section weights; tests: Store Crew 76.67 / 78.34 and a 3-application chain resolving to the original interview (TC-78, TC-84). Reused evaluations show the ratings read-only.
- [x] **S15 — Ranking and notify** · P7.1, P7.2 — done Oct 10
  - **Decided Oct 10:** combined ranking of every evaluated application (RANK-03, id as the last tie-break); Notify any passed applicant up to endorsement count − (notified + confirmed + endorsed), fixed title, editable body without the company, fixed deadline line from `response_deadline_days`; confirm → for_endorsement, decline → archived (no pool, no block); deadline shown, not enforced; close-out only on archive (S15) and fill (S16), as the system, passed / notified / confirmed → standby, endorsed stays and blocks archiving; RANK-02 leaves rematch applications out of the occupied count (migration `20261010000000`).
  - **Fix found by check-s15:** the S11b migration had never committed on the real database; repaired by `20261010010000` (values) and `20261010020000` (index + comment), applied Oct 10.
  - [x] Backend + tests (`scripts/check-s15.ps1` 137/137 on the real DB; api 473 tests). [x] Web (ranking tab with Notify and the score breakdown, applicant confirm/decline pop-up, archive dialog with the close-out counts; web 215 tests; browser check passed).
  - Final ranking API (`VERA-ALGO[RANK-03]`) + vacancy ranking tab with ScoreChips and `ScoreBreakdownDialog` (matched/missing skills, section scores × section weights, overall rating of probability of success, final formula).
  - Notify (editable message) → `passed_awaiting_confirmation`; applicant confirm/decline pop-up (decline → archived).
  - `domain/closeOut.js` (BR-22): vacancy filled/archived → `waiting_pool` / `shortlisted` / `interview_*` → `not_selected` (pool, notified), `passed` → `standby`; failure notifications say "You can apply to other jobs" (BR-18).
  - **Note from S14:** `supabase/scripts/reset-applications.sql` must also delete the vacancy's `competency_rating`, `final_evaluation` and `talent_pool` rows (explicitly, with counts; `final_evaluation` before the applications, because `ratings_source_application_id` has no ON DELETE). Pool entries go through `domain/pool.js → addToPool` under the applicant lock.

### Days 4–5 (Sat Oct 10 – Sun Oct 11) — Endorsement, outcomes, pool, dashboards (freeze Mon Oct 12, 8 PM)
*Gate: the full demo script (§5) runs once end to end, including Juan's story.*

- [x] **S16 — Endorsement and outcomes** · P7.3, P7.4, P7.5, P7.6 *(simplified)* — done Oct 10
  - **Decided Oct 10:** Create endorsement takes every for_endorsement application; remaining passed → standby as the system ("endorsement created: not included"); unanswered notified stay (standby at fill); not_hired writes the pool entry now (S17's accept closes it); no notification names the company; fill from open, closed, or endorsing; at fill, endorsed still waiting → standby (item pending, remarks "vacancy filled"); archive still refused while anyone is endorsed; post-hiring form cut, training failed kept; print endpoint `GET /api/admin/endorsements/print/:endorsementId`.
  - [x] Backend + tests (`scripts/check-s16.ps1` 109/109 on the real DB; api 509 tests; cleanup scripts fixed for endorsements). [x] Web (Endorsement Management: candidates + Create endorsement, outcomes with consequences, training failed, printable page; web 230 tests; browser check passed).
  - Endorsement Management: per vacancy, confirmed candidates → **Create endorsement** (applications → `endorsed`, vacancy → `endorsing`, remaining passed → `standby` + pool) → **printable endorsement page** (vacancy, company, candidate table with scores, one profile section per candidate) saved with the browser's **Print → Save as PDF** *(simplified: no pdfkit, no storage, no email)*.
  - Outcomes: Mark as hired / not hired; **not hired → automatic rematch** after the commit (S17, BR-23; the pool entry comes only if no suggestion is accepted); vacancy → `filled` when hired = slots, then `closeOutVacancy` (BR-22) inside the transaction, which also cancels live rematch candidates for the vacancy and returns the affected applicants for rescans after the commit; archiving a vacancy also closes it out. *(S17 lean version: the close-out does not touch offers; a pending offer at a filled or archived vacancy fails the accept re-check and expires.)*
  - **Create endorsement** includes accepted rematch applicants (`for_endorsement`, source `rematch`).
  - ~~Post-hiring details: one form (training, requirements, orientation, deployment) shown on the hired applicant's dashboard.~~ **Cut (cut order #2, decided Oct 10):** no post-hiring endpoints, notice, or dashboard card; the hired applicant's next action is "Wait for the agency to contact you about the next steps". **Kept:** `POST /api/admin/applications/:id/training-failed` (TC-82).
- [x] **S17 — Automatic rematch + Applicant Pool (strongest model)** · P8.1, P8.3, PRD BR-23, FR-END-10 — done Oct 11
  - **Decided Oct 10 (lean version, PRD BR-23 sprint note):** rank 1 is **offered automatically** (no HR suggest/skip); order matching DESC, final DESC, vacancy id ASC; decline ends the rematch and HR may **Run rematch again** (declined/expired vacancies skipped); a pending offer is left as it is when the applicant applies elsewhere (the accept re-check fails → offer expired, committed, 409, no automatic rescan); `pool_invitation` is the offer table (no `rematch_run` / `rematch_candidate`); minimal pool view, no invitations UI.
  - [x] Backend + tests — done Oct 10: migration `20261011000000_rematch_offer.sql` (applied and verified); `domain/rematch.js` (`VERA-ALGO[RANK-04]`); `modules/rematch/` (scan + offer, accept / decline, Run rematch again, applicant offers, pool view); the not_hired hook in `recordOutcome` (response `rematch`); `assertInitial(status, source)`; endorsement items' latest offer. `scripts/check-s17.ps1` 84/84 on the real DB (audit SQL matched; no offer or rematch application on Cashier or Store Crew); api 562 tests.
  - [x] Web — done Oct 11: applicant dashboard **Job offer** pop-up + status-panel row (job title, location, type, deadline; Accept / Decline; "The employer makes the final hiring decision."); HR **Applicant Pool** page `/admin/talent-pool` (minimal list); Outcomes tab: latest offer per not_hired item or "No offer yet" + **Run rematch again**; the not-hired toast shows the `rematch` result. Web 242 tests; browser check passed (pool page; the offer pop-up is seen live in the demo run).
  - *Original plan (superseded by the decision above):* ~~migration with `rematch_run` / `rematch_candidate`; `startRematch` with superseded / failed runs; HR suggestions / offer / skip / rescan; a failed accept re-check rescans; apply cancels a pending offer (`applied_elsewhere`).~~ Kept: svc outside transactions, RANK-04 reusing RANK-01/02, MAT-04, WSM-01/03, FIN-01; RANK-02 skips `rematch` applications in `occupied`; statusMachine allows `for_endorsement` as the start for source `rematch` only.
  - **Note from S14:** the rematch (rescan, suggestion, offer, and accept) must skip pool applicants who have an ongoing application (BR-17): a pooled applicant may have self-applied elsewhere since (S14 closes the old pool entry only when a new one is added). Reused ratings come from `reusedRatingsSource` + `packages/shared/src/scoring.js` (WSM-01, FIN-01), the same code as S14's reuse endpoint.
  - **Note from S15:** the applicant pool keeps an applicant's active entry when they later become ongoing elsewhere. check-s15 showed it: D (standby) and E (not_selected) kept their active pool entries after applying to and being shortlisted at another vacancy. The rematch (and the pool list) must therefore filter out pooled applicants with an ongoing or hired application (BR-17: `BLOCKS_APPLYING_STATUSES`) instead of trusting `removed_at is null`. Close-out pool entries come from `domain/pool.js → addToPool`.
  - **Note from S16:** the rematch plugs in at `apps/api/src/modules/endorsements/endorsements.service.js → recordOutcome`, **after** `withTransaction` returns, only for `not_hired` (the call site is marked with a comment; `startRematch(hrId, { applicantId, notHiredApplicationId })` runs outside any transaction). For the fill close-out's live candidates and rescans, use `domain/closeOut.js → closeOutCandidates(client, vacancyId, "filled")` (applicant ids of everyone the close-out moves) inside the transaction, and rescan after the commit. The `not_hired` pool entry already exists when the rematch starts; an accepted offer must close it.
  - ~~Web: Applicant Pool page with **Suggestions** (Offer / Skip / Rescan)~~ (replaced by the web item above).
  - Tests: TC-81, TC-85..98 where they still apply to the lean version (concurrent offers → 409 by the one-pending index; svc down → `rematch: failed` + Run rematch again; no superseded runs).
  - **Demo prerequisites (Juan's rematch, §5 step 8):**
    - **Reset Store Crew first** with `supabase/scripts/reset-applications.sql` (removes the check/rehearsal applications). Store Crew must then be **open**, endorsement count 1 with nobody notified / for_endorsement / endorsed, Juan never applied there, and no failed ClayGo application for Juan.
    - No other open vacancy may outrank Store Crew for Juan: run `supabase/scripts/delete-check-vacancies.sql` so no `ZZ Check` vacancy is left open.
    - Juan's Cashier interview uses the Juan demo ratings (Store Crew interview 83.33 → final 77.24 with matching 71.15). *(Pre-decision-27 numbers, before Oct 19; not current. Since decision 27 the demo resume matches Store Crew at 63.16 → final 73.25, below passing 75: see `docs/FINAL_DESIGN_DECISIONS.md` row 27.)*
    - Mark Juan **not hired only in the demo run** (each not_hired starts a real rematch and offer); record it **before** the hire that fills Cashier, otherwise the fill close-out moves Juan (still endorsed) to standby.
- [x] **S18 — Dashboards and applicant management** · P9.1, P9.2 *(simplified)* — done Oct 11
  - **Decided Oct 11:** 8 tiles with one definition each in `@vera/shared` `DASHBOARD_TILES`: Total applicants (every profile), Waiting pool, For screening, For interview, For endorsement (= for_endorsement + endorsed), Hired, **Applicant pool** (the S17 pool view, shared SQL fragment `domain/pool.js → freePoolEntry`), Active vacancies (open + closed + endorsing). passed / passed_awaiting_confirmation are in no tile. Real counts, no test-data filter. PRD FR-ADM-01/02 notes, DATABASE_SCHEMA §6.5.
  - [x] Backend + tests: `GET /api/admin/dashboard` (all counts in one statement + the next 10 upcoming interviews) and `GET /api/admin/applicants` (search with LIKE escaping, tile filters, server paging capped at 50, current application = ongoing/hired first, else latest). Cleanup fixes: `reset-applications.sql` refuses Cashier (first statement), deletes rematch offers, and ends with one SELECT of the counts + pool entries left closed; `delete-check-vacancies.sql` guards against leftover offers and ends with a verify SELECT. `scripts/check-s18.ps1` 17/17 on the real DB (GET-only VERA calls; list totals = tiles); api 575 tests.
  - [x] Web: `/admin` dashboard (`MetricTile`, tiles link to the filtered list, upcoming interviews in Philippine time; *Oct 24, decision 38: For screening, For interview, For endorsement and Applicant pool now open Resume Screening, Interview Assessment, Endorsement Management and Applicant Pool, see APP_FLOW §4.7*) and `/admin/applicants` (search + status filter + page in the URL, server pager). C3: the profile's Gender and Highest education level selects look locked in view mode. Web 257 tests; browser check passed.
  - ~~Applicant Management detail (profile, documents with single-file download, status history list).~~ **Cut (cut order #1, Oct 11):** `/admin/applicants/:id` stays a placeholder (§6).
- [ ] **Evening:** run the demo script once; write down every bug.

### Day 7 (Tue Oct 13) — Test, fix, defend
- [ ] Morning: fix the bugs from last night's run (one Claude conversation per bug batch).
- [ ] Run the demo script twice on fresh data.
- [ ] Record the critical test cases (§5) in `docs/test-cases.md`.
- [ ] `pnpm lint`, `pnpm test`, `pnpm algo:check`, `pnpm algo:snippets` → print `docs/ALGORITHM_CODE.md`.
- [ ] Rehearse: demo script + ALGORITHM.md §7 walkthrough + §8 questions; run the worked-example tests live.
- [ ] CHANGELOG release `[0.9.0] — 2026-10-13`; push.

> If your deadline is earlier, fold Day 7 into Day 6 evening. *(Oct 11: S17 is done; S18's applicant detail is already cut, so nothing else from S17/S18 needs cutting.)*

**If you fall behind, cut in this order:** (1) S18 Applicant Management detail page *(cut Oct 11)*, (2) post-hiring details form *(cut Oct 10)*, (3) the HR **Rescan** button: *limbo fallback* — a failed rescan then creates the `not_hired` pool entry itself so the applicant is never stranded (the applicant can still self-apply with rating reuse), (4) document requests (HR only verifies or drops), (5) notifications bell (status panel and pop-ups remain). Rating reuse (BR-21) and the automatic rematch (BR-23) are part of the core flow, not cut items.

### Post-sprint build — final design decisions (docs/FINAL_DESIGN_DECISIONS.md, decisions 5, 11–21; planned Oct 17)
Order and gates. Every phase: SQL / VERA-ALGO / status machine / rematch / endorsement / scoring changes in Manual mode, file by file; `pnpm test`, `pnpm lint`, `pnpm algo:check`. A phase that breaks an existing check script (check-s11..s18) updates it in the same phase, or retires it here with the check-pN that replaces it; no phase ends with a check script that cannot pass.
- [x] **Phase 1 — decisions 11 + 12 + 5 (matching and block rules)** — done Oct 17 (`43e193d`): no minimum years (MAT-03 `S_exp = R`, MAT-04 criterion = experience text), whole-resume fallback per missing section (MAT-01), company block 1 year from the failed outcome (one `atFailedCompany` rule). **No migration**: `job_vacancy.min_years_experience` stays unused for rollback. check-s14..s17 lose their `minYearsExperience` field. New `scripts/check-p1.ps1` (22/22).
- [x] **Phase 2 — decisions 14 + 15 + 21** (final interview, For hiring, per-applicant endorsement packet) — done Oct 17 (`e6b646e`): statuses `final_interview_scheduled`, `for_hiring` (ongoing; `WITH_CLIENT_STATUSES`); endorsed → final interview → For hiring → hired, not hired at every step; `POST /endorsement-items/:id/final-interview`, `/for-hiring`, `GET /packet` (pdf-lib, one merged PDF, never stored); Outcomes tab buttons + Download packet. Migrations `20261019000000`, `20261019010000` applied. check-s16 updated, check-s17 requires Store Crew CLOSED, new `scripts/check-p2.ps1`; check-p2 55/55, s16 121/121, s17 84/84, s18 17/17.
- [ ] **Final test: the team runs the full flow end to end once on the final code** (reset database, `docs/DEFENSE_DEMO_CHECKLIST.md` + `docs/USER_GUIDE.md`; findings go to the reviewer before any fix). *(Replaces the clone-applicant rehearsal gate, Oct 18: the defense demo uses new vacancies and new resumes; the old Juan / Cashier / Store Crew data was deleted by the Oct 19 reset.)* Include the two screening paths no check script re-ran after Phase 4 C (check-s11/s12 not re-run): **HR requests a document** (applicant uploads it, the request is fulfilled) and **HR rejects a resume** (remarks required, nothing dropped automatically).
- [x] **Phase 3 — decisions 17 + 18** (pool on prescreen / threshold failure and drops, pool matching on publish in the background, job invitations, pool tabs "Waiting" / "Returned by Client", decision-12 warnings in the screening sheet). Migrations `20261020000000`, `20261020010000`. Height rule (ZZ `minHeightCm = 249`, throwaways 250 cm) in check-p1, p2, s14..s17; check-s17 asserts the pool tabs. New check-p3. *Done: api 652, web 274, svc 141 tests; migrations applied; check-p3 49/49 (incl. close expires pending job invitations, approval change 1); check-s17 offer keys include `kind` (= rematch_offer).*
- [x] **Phase 4 A + B — decisions 19 + 20** (admin user management, reschedule request / approval) — done Oct 17 (`1caafed`): User Management (`/admin/users`), reschedule request / approve / decline. Migration `20261021000000` applied (DATABASE_SCHEMA §7 Phase 4 queries matched). check-p4 parts 1–2 **60/60**; check-s13 updated and re-run **63/63** (Store Crew reopened, reset with `reset-applications.sql`, closed again).
- [x] **Phase 4 C — decision 16** (attach documents when applying, resume re-upload) — done Oct 17. Plan: `docs/PHASE4_PLAN.md` Part C. **check-p4 85/85 (parts 1–3), check-p3 49/49.** check-s11 and check-s12 were **not re-run**: their paths are covered by check-p3, check-p4 part 3, check-s13 and check-s16, except **document request** and **resume rejection**, which move to the team run-through checklist. *Built Oct 17: migration `20261021010000` (`application_document`) applied, DATABASE_SCHEMA §7 Part C queries matched; apply takes `attachDocumentIds` (current documents only, 422 otherwise) and HR sees "Attached when applying"; `POST /api/applicant/resume/replace` (allowed during active applications, 409 while a job offer or invitation is pending, profile unchanged); screening / interview scheduling / reused ratings read the application's own resume (`findApplicationResume`, approved file by file); Replace resume dialog in My Documents; cleanup scripts delete `application_document`; check-p4 part 3 (`-ApplicantCEmail`). Tests: api 719, web 296, svc 141.*
- [x] **Phase 5 — decision 13** (Evaluate card layout, UI only) — done Oct 17: interpretation on top of each 1–5 choice, rubric left / applicant card right (`EvaluationForm.jsx`); `InterviewEvaluation.test.jsx` asserts the order.
- [ ] **Freeze after a clean final test** (`git tag defense-freeze`; the Oct 18 date moved), then prepare demo accounts A–D (checklist §2). ZZ check data and test HR accounts are already gone: the database was reset on Oct 19 with `supabase/scripts/reset-all-for-final-test.sql` (only admin@vera.test and hr.vera@email.test remain; Storage buckets emptied). Status for the next session: `docs/HANDOFF.md`.
- [x] **Post-testing changes (Oct 19; FINAL_DESIGN_DECISIONS decisions 22–28)** — all built. Each pass ends with a review stop; scoring/matching and endorsement diffs are approved file by file.
  - [x] **Pass A** (`76f00ee`) — decisions 22 (User Management: confirm password, edit name/password), 23 (Evaluate column headers), 24 (no rank line on the score breakdown), 25 (packet cover: header + 15 ratings + interview score), 28 (replaced supporting documents deleted when pending and unreferenced). api 735, web 302, svc 141; lint and algo:check clean.
  - [x] **Pass B** (`c92ce74`) — decision 26 (MAT-01: skill evidence only from the Skills section; `BULLET_DISCOUNT`, `EXTRA_SKILL_SECTIONS` and the evidence weights removed), then the decision-27 measurement (current / 5 only / 6 only / 5 + 6 on the worked example and the demo resume vs Cashier / Store Crew, threshold 40). Done: svc 142; demo resume unchanged by 26 (99.38 / 71.15); decision 27 results in FINAL_DESIGN_DECISIONS row 27.
  - [x] **Pass C** (`f0bedda`; team approved decision 27, Oct 19) — `LOW, HIGH = 0.00, 1.00`, MAT-05 display-only missing rule (similarity ≤ 0.35), svc tests (144), every documented number, check-s17 (`$StoreCrewMatching = 63.16`) / check-p1 comment, DEFENSE_DEMO_CHECKLIST passing notes.
  - [x] **Rounding fix** (`f879275`) — svc matching scores round half-up on the decimal value (`round2`, like the API): 71.125 → 71.13, worked-example final 74.32; svc 151. **check-s17 90/90 and check-p3 49/49 after Pass C and this fix** (live: Cashier 78.95 / final 79.48).
  - [x] **Wrap-up** — final-test reset script (`868869b`, run by the owner), browser tab icon (`5df742d`), `docs/USER_GUIDE.md` (`d74ca29`), label fixes "Log out" / "Interview Assessment" (`de0eb23`). Suites: api 735, web 302, svc 151.
  - [x] **Final-test prep** — decision 29 (supporting document types Certificate, Diploma, Other for uploads and HR requests; no migration, old enum values unused), decision 30 (upload dialog helper line removed), reschedule-request staff notice says "Interview Assessment". check-p4 / check-s12 updated (not re-run), DEFENSE_DEMO_CHECKLIST uses a Certificate and a Diploma. Suites: api 740, web 304, svc 151; lint and algo:check clean.
- [x] **Final-test changes (Oct 20; FINAL_DESIGN_DECISIONS decisions 31–34)** — built in the order 32, 33, 31, 34, one commit each; no database change. Core diffs approved file by file.
  - [x] **Decision 32** — the final interview in the Notify message (required), confirmed once; Create endorsement sets it on every item and moves `endorsed` → `final_interview_scheduled` in one transaction without a second notice (409 `FINAL_INTERVIEW_CHANGED` → acknowledged → "time changed"; rematch → "scheduled"). check-p2 / s15 / s16 / s17 updated (not run: the database is reset for the final test).
  - [x] **Decision 33** — packet download on the Ranking tab (`GET /api/admin/applications/:id/packet`, `PACKET_STATUSES`, gate = passed + status); removed from Outcomes and the old item route. check-p2 / s16 updated (not run).
  - [x] **Decision 31** — My Profile initials avatar (first + last name) and a disabled "Upload photo" (Coming soon). Web only.
  - [x] **Decision 34** — Recruitment Reports preview (`/admin/reports`, last sidebar item for HR and admin): sample tiles, pipeline and hiring-outcome charts (HTML/CSS, no new dependency), vacancy performance table, "Preview: sample data" banner, disabled exports. Web only, no API.
- [x] **Team test changes (Oct 23; FINAL_DESIGN_DECISIONS decision 35)** — web only, no database change: helper texts removed (Setup, Documents, Notifications, Dashboard, Companies, Job Vacancies, vacancy form, Evaluate, Notify), "Selection Settings" on the form and the detail panel, Setup photo preview (local only; amends decision 31: My Profile shows the initials avatar only), white profile inputs. Item 15 (cap > slots) not built: it needs a migration (`job_vacancy_cap_covers_shortlist`).
- [x] **Owner text changes (Oct 24; FINAL_DESIGN_DECISIONS decision 36)** — web text only, no API / database / scoring change: page descriptions and workflow helper lines removed (HR, admin and applicant pages, company drawer, Add HR account), empty states keep only their title, shorter Candidates / Ranking-closed / Resume Screening lines, Reports chart "Applicant progress", and the new name **Virtual Employment and Recruitment Assistant** (Login, docs, README).
- [ ] **Workflow changes (Oct 24; FINAL_DESIGN_DECISIONS decision 37)** — four units, one commit each, order A → B → D → C:
  - [x] **A. Interviews: notify only** — no applicant confirmation (set at once: attempt `confirmed`, application `interview_confirmed`; confirm route, pop-up and confirmation deadline removed), Request reschedule only before the interview time, Approve sets the new time at once, HR Edit time also after the time passed, final interview listed in the applicant's Upcoming interviews. No migration; DFD 9.2 renamed "Send Interview Notice".
  - [x] **B. Endorsement without applicant confirmation** — Notify → for_endorsement with "Selected for endorsement: {job}" (no deadline, no pop-up, confirm/decline routes removed); decision 32's comparison kept; HR **Remove from endorsement** (reason, neutral → archived). No migration; DFD 11.2 renamed "Send Endorsement Notice", new 11.4 Remove from Endorsement.
  - [x] **D. Applicant Pool search + account Active / Inactive** — `?q=` name / email on both tabs; Deactivate (reason required, HR + admin) = the whole applicant account like staff (status + Supabase ban), pending offer / invitation expired, entry `unavailable` with the reason in `talent_pool.remarks`, skipped by pool matching and the rematch; inactive entries stay listed; Activate reverses it. No migration; DFD 1.3 / 3.1 flows.
  - [x] **C. Client-outcome stages** — migrations `20261024000000` / `20261024010000` (`for_training`, `for_requirements`, `for_orientation`, ongoing); Final interview → Proceed → For training → Training passed → For requirements → For orientation → Mark as deployed (`hired` = Deployed), one stage at a time (`/advance`), a notice each; Training failed only at For training (by item); Not hired at every stage; stage tracker and only the next buttons on Outcomes; not hired / training failed rows leave Outcomes; Run rematch again on the Applicant Pool row *(removed by decision 39-2)*. No ERD entity change; DFD Figure 21 (12.0) to redraw.
- [x] **Owner changes (Oct 25; FINAL_DESIGN_DECISIONS decision 39)** — four units, one commit each, order 39-1 → 39-4:
  - [x] **39-1 White fields** — editable fields white (also OS dark mode, autofill), disabled / read-only light gray with readable text; shared `SELECT_CLASS`. Web only.
  - [x] **39-2 No manual rematch** — Run rematch again removed from the Applicant Pool; `POST /api/admin/applications/:id/rematch` → 404; the automatic rematch after Not hired unchanged. No migration.
  - [x] **39-3 Notify = endorsement** — Notify creates the endorsement batch with the final interview (`passed` / accepted offers → endorsed → final_interview_scheduled, one notice, vacancy endorsing); Endorsement Management keeps only Outcomes; Create endorsement and the old Remove route → 404; Remove at Final interview (neutral, "Application closed"); passed applicants not notified stay passed until the close-out. No migration; DFD 11.1–11.4, 9.4, Figure 14 to redraw.
  - [x] **39-4 Account status on Applicant Management** — every applicant (`PATCH /api/admin/applicants/:applicantId/account`); an ongoing application closed neutrally (archived "Account deactivated"), Deployed stays; the pool route removed (404) and the pool's Account column read-only; migration #16 `user_account.deactivation_reason` (backfilled from `talent_pool.remarks`).
- [x] **Owner changes (Oct 25; FINAL_DESIGN_DECISIONS decision 40)** — four units, one commit each, order 40-1 → 40-4:
  - [x] **40-1 Text and small UI changes** — My Documents notes, User Management description + password eye buttons, no Dashboard Waiting pool tile, no company Awaiting client tile, "RESUME MATCHING" without the WSM-01 caption, no review-sheet matching notes, no Evaluate formula line. Web only.
  - [x] **40-2 Dashboard Upcoming interviews** — from the start of today (Philippine time); root cause most likely the `scheduled_at >= now()` filter (not confirmed with data: no open interviews to check).
  - [x] **40-3 Archive vacancies by choice** — bulk dialog (closed with nobody with the client, filled); filled → archived; archived hidden by default.
  - [x] **40-4 Reports period** — Week / Month / Year sample sets (Month by default; still sample data, no API).
- [ ] **Final cleanup (post-defense; skipped before Oct 19, no visible effect):** migration `drop_min_years_experience` (`alter table public.job_vacancy drop column if exists min_years_experience`), DATABASE_SCHEMA §3.3 updated. Not before: the column keeps a rollback to the pre-team-test tag runnable.

---

## 5. Definition of done — the demo script

**Superseded.** The Oct 11 demo script that stood here no longer matches the app: it described applicant confirmation steps (removed by decision 37A/B), *Create endorsement* (replaced by Notify = endorsement, decision 39-3), *For hiring* (replaced by the client-outcome stages, decision 37C), and Juan's automatic **Store Crew rematch** with matching 71.15 / final 77.24, which are **pre-decision-27 numbers (before Oct 19), not current** (since decision 27 the demo resume scores Store Crew 63.16 → final 73.25, below passing 75). The old text is in git history.

Build and test against these instead:
- **`docs/FINAL_DESIGN_DECISIONS.md`**: every confirmed rule change (decisions 5, 11–40), which override this roadmap and the older PRD wording.
- **`docs/HANDOFF.md`**: current status, the latest suites, and §5 *Next steps* (the owner and team test, which follows `docs/DEFENSE_DEMO_CHECKLIST.md` and `docs/USER_GUIDE.md`).

---

## 6. Deferred until after the defense

| Item (IDs) | During the sprint instead |
|---|---|
| 6-digit sign-up code screen (P1.2 part, TC-02) | Supabase default confirmation link |
| Forgot / reset password (P1.3, TC-06) | **Day 7 stretch** if all else is green |
| Google sign-in (P1.4, TC-07) | — |
| ~~Admin User Management UI (P1.6, TC-08/09)~~ *(Phase 4, decision 19: built, `/admin/users`)* | `seed:admin` creates admin + HR |
| Competency management UI (P3.2) | Seeded fixed list |
| ~~Resume replacement (P2.7, TC-16/17)~~ *(Phase 4, decision 16: built; allowed during active applications, each application keeps its resume)* | Applicant keeps the first resume |
| Matcher split into modules (P4.1b full) | Explicit cosine function in `algorithm.py` |
| Automatic deadline expiry and reminders (P5.4, P6.3, TC-41/46/47/53) | Deadlines shown; HR uses Drop / No-show |
| ~~Applicant reschedule requests (FR-INT-03, TC-45)~~ *(Phase 4, decision 20: built)* | HR edits the interview time |
| Pull next applicant (P5.6) | Automatic refill on drop |
| Release a hired applicant so they can apply again (BR-17; decided Oct 7) | Hired blocks applying until `training_failed` |
| Endorsement PDF file, XLSX, email to company (P7.3/P7.4 part) | Printable endorsement page → Save as PDF. *Back in scope in part (Phase 2, decision 21):* one **endorsement packet PDF per applicant** (competency cover + resume), downloaded by HR; the batch PDF/XLSX and the email stay deferred |
| ~~Invitation deadlines, find matches in pool (P8.2, P8.4, TC-59)~~ *(Phase 3: replaced by automatic pool matching on publish; the invitation deadline is shown, still not enforced)* | Automatic rematch suggestions after a client rejection (BR-23); HR browses the pool |
| Manual HR invitations to pooled applicants (`pool_invitation`, FR-POOL-02 part; decided Oct 7) *(Phase 3: invitations are automatic on publish, decision 17; manual invitations stay deferred)* | Pooled applicants self-apply with rating reuse; rematch covers client rejections |
| svc `/match/batch` for the rematch rescan | One `/match` call per eligible vacancy, sequential |
| All emails except Supabase auth emails (P9.3, TC-67) | In-app status panel, pop-ups, bell |
| Settings page, ZIP downloads, Reports, company stats polish (P9.4–P9.6) | Seeded settings; single downloads; *Reports: a sample-data preview page only (decision 34, team decision Oct 20), no real figures or exports* |
| **CUT (Oct 11, cut order #1):** Applicant Management detail page `/admin/applicants/:id` (profile, documents with signed downloads, status timeline; P9.2 part, FR-ADM-02 part, TC-64) | The Applicant Management list (search, tile filters, current application); profile and documents in the Resume Screening review sheet. The route stays a placeholder |
| Integration test suite, deployment, ISO survey (P10.2, P10.5) | Unit tests (svc + domain), manual system tests, local demo |

---

## 7. Prompt template

```
/task S11
Sprint mode, solo: build the simplest version that passes docs/ROADMAP.md §5. Do not build anything in §6.
Build the API, the screen, and the tests for this slice in this conversation.
```
