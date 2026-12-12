# CLAUDE.md — VERA

VERA (Virtual Employment and Recruitment Assistant) is a thesis recruitment system for **Confiable Manpower Solutions Inc.** Applicants upload one resume, apply to agency-branded vacancies, get prescreened and scored (SBERT matching), HR verifies a shortlist, interviews online, rates competencies (Weighted Sum Model), and endorses the best candidates to client companies. Roles: `admin`, `hr`, `applicant`.

## Read before coding
| Need | File |
|---|---|
| **v2 scope:** decisions 41–61, owner answers A1–A35, migrations plan, build order | `docs/V2_PANEL_CHANGES.md` |
| Current state, applied migrations, owner to-dos, next step | `docs/HANDOFF.md` (top section) |
| What to build, business rules, requirement IDs | `docs/PRD.md` |
| Architecture, folder structure, conventions, endpoints, env | `docs/TRD.md` |
| Tables, enums, key SQL patterns | `docs/DATABASE_SCHEMA.md` + `supabase/migrations/` |
| Screens, routes, flows, state machines | `docs/APP_FLOW.md` |
| v1 sprint slices S1–S18, demo script, deferred list (v1 record; v2 follows V2_PANEL_CHANGES) | `docs/ROADMAP.md` |
| SBERT + cosine matching, WSM scoring, `VERA-ALGO` markers | `docs/ALGORITHM.md` (+ generated `docs/ALGORITHM_INDEX.md`) |
| How screens look (tokens, components, page → mockup map) | `docs/UI_GUIDELINES.md` + `docs/DESIGN.md` |
| Acceptance tests per requirement | `docs/test-cases.md` |
| Team rules (branches, PRs, reviews) | `CONTRIBUTING.md` |
| Setup and daily workflow for humans | `docs/GETTING_STARTED.md` |
| What changed | `CHANGELOG.md` |

## Repo
- `apps/web` — React 19 + Vite + Tailwind 4 + shadcn/ui (base-ui) + lucide-react. Supabase Auth in the browser; all data through the API.
- `apps/api` — Express 5 (ESM JS) + `pg` + Supabase admin client. Feature modules in `src/modules/<feature>/`; business rules in `src/domain/`.
- `apps/svc` — Python FastAPI: PDF extraction + SBERT matching. Internal only (`X-Internal-Key`). Never touches the DB.
- `packages/shared` — `@vera/shared` enums/labels/constants used by web and api.
- `supabase/` — migrations + seed.

## Commands
```bash
pnpm install                 # root only (one lockfile)
pnpm dev                     # web :5173, api :5000, svc :8000 (pnpm -r --parallel)
pnpm test                    # all apps (pnpm -r)
pnpm dev:turbo | test:turbo  # same via turbo, where Windows allows turbo.exe
pnpm lint
pnpm --filter api seed:admin
pnpm --filter api seed:demo   # after seed:admin: Kabayan Mart → Cashier, ClayGo → Store Crew, both open (insert-only)
pnpm --filter svc test       # pytest through the venv
pnpm algo:check              # VERA-ALGO markers vs docs/ALGORITHM.md registry
pnpm algo:map                # regenerate docs/ALGORITHM_INDEX.md
pnpm algo:snippets           # + docs/ALGORITHM_CODE.md (defense handout)
```
Slash commands: `/task <id>` (plan first) · `/done` (finish checklist) · `/algo [id]` (algorithm review) · `/migration <change>`.
Developer machine is **Windows**: use cross-platform scripts (`scripts/run-py.mjs`), LF line endings, `path.join`.

## Non-negotiable rules
1. **Statuses** change only through `apps/api/src/domain/statusMachine.js` (`transition()`); allowed moves are in `docs/APP_FLOW.md` §5. Status strings come from `@vera/shared`, never literals.
2. **Scores:** matching 0–100 from svc; interview = two-level Weighted Sum Model (WSM-01) over the Competency Profile (3 sections A/B/C, the active items, 15 by default, each rated 1–5; section weights per vacancy): Sₛ = (mean rating of section s − 1) / 4 × 100;  I = Σ wₛ · Sₛ / 100, Σ wₛ = 100; final = (matching + interview) ÷ 2; passed = final ≥ passing score. First-time = skills only; experienced = 50/50 skills/experience.
3. **Shortlist** = 2 × slots per applicant type, refreshed by `domain/shortlist.js` under a vacancy row lock. Locked slots (`verification_started_at`) are never displaced.
4. **Applicants never see the client company.** Applicant vacancy endpoints must not return company fields.
5. **One current resume** per applicant; replacement allowed (not while a job offer or invitation is pending); the new resume starts unverified. **Every confirmed save is a data version** (Setup confirm, resume replace, profile edit, employment history save; decision 44, `domain/dataVersions.js`). **Skills and job content (title, employer, months, duties; adding or removing a job) change only in the review step right after an upload** (Setup step 3, the Replace resume review; decision 66): My Profile shows the skills read-only and saves only the profile, reasons for leaving and gap notes; `PUT /api/applicant/employment` refuses a job-content change with 409 ("Upload a new resume to change your work history."). While an application is `waiting_pool` / `shortlisted`, a version whose skills or work history changed **recomputes its matching** (svc before the transaction; locked slots keep their place), and a new file becomes `application.resume_id`; **from the interview on**, the application keeps its resume and score (screening, interviews and evaluations read `application.resume_id`). Matching runs from the stored `applicant_data_version.match_sections` (skills and jobs left as read at the review = the `resume_extraction` text, byte for byte), never by re-sending the file. **While a job offer or invitation is pending**, the resume replace (the only save after Setup that can change the matching input) is refused with 409 (decision 16; audit M2(a), Dec 5, 2026); profile edits, reasons for leaving and gap notes stay allowed.
6. **Browser never reads app tables.** RLS is on with no policies; only the API (server connection) touches data. Only the publishable key goes to the web app.
7. **Every multi-step write** uses `withTransaction(actorId, fn)` (sets `vera.actor_id` for the status-history trigger). Call the svc **before** opening the transaction.
8. **Schema changes** = new file in `supabase/migrations/` + update `docs/DATABASE_SCHEMA.md`. Never edit an applied migration.
9. **Security:** parameterized SQL only; validate input with zod; role check on every route; no secrets or PII (names, emails, resume text) in logs or commits; files live in private buckets with short signed URLs and are checked by magic bytes: resumes PDF / DOCX / JPG / PNG ≤ 10 MB (decision 43), supporting documents PDF ≤ 10 MB, profile photos JPG / PNG ≤ 2 MB (decision 48).
10. **Deadlines** come from `system_setting` (`response_deadline_days`, default 3), not hard-coded.
11. **Algorithm code is highlighted for the thesis defense.** Every matching/scoring step lives inside a `VERA-ALGO[ID] BEGIN … END` block whose ID is in the `docs/ALGORITHM.md` registry; the line after BEGIN states the formula. Keep markers when moving code, never put unrelated code inside a block, run `pnpm algo:check` after any change, and update ALGORITHM.md §4–§6 + tests whenever a formula or parameter changes. Keep this code simple, readable, and commented — the panel will read it.
12. **UI** follows `docs/UI_GUIDELINES.md` (tokens from `docs/DESIGN.md`). Where the mockups and the PRD disagree, the PRD wins (UI_GUIDELINES §9).

## Conventions (details in TRD §4)
- API: `<feature>.routes|controller|service|repository|schemas.js`; JSON camelCase; errors `{ error: { code, message, details? } }`.
- Web: pages in `pages/`, feature code in `features/<feature>/` (react-query hooks in `api.js`), shadcn components in `components/ui/` only, shared UI in `components/shared/`; forms with react-hook-form + zod; loading/empty/error states on every list.
- Files: components `PascalCase.jsx`, others `camelCase.js`, folders lowercase-kebab.
- Commits: conventional + IDs, e.g. `feat(screening): P5.2 lock slot on first verification (FR-SCR-03)`.

## v2 build mode (post-defense, from Dec 2, 2026)
- One developer, one Claude account. v1 = tag `v1-defense` (github.com/Aenyxxx/VERA, never changed). v2 work is organized by **decision** (41–61) in `docs/V2_PANEL_CHANGES.md` (§2 decisions, §0 owner answers, §A migrations, §B build order); one decision (or part) per task, plan first.
- **Scope = V2_PANEL_CHANGES.** Where it decides something, it supersedes ROADMAP §6 (deferred): e.g. the 6-digit code (41), emails (55), the Settings page (51), the competency profile UI (54) and Reports (57) are in v2 scope. Anything neither in V2_PANEL_CHANGES nor already built stays out; mention it in your summary instead.
- Build the **simplest version** that satisfies the decision, its owner answers and the cut line (A24). Every DB change needs the owner's yes on its exact list before a migration is written (V2 header rule).
- Keep context small: read only the docs sections the decision references; don't scan the whole repo.
- Prefer plain, readable code over abstractions. The algorithm rules (rule 11) still apply in full.
- *v1 sprint mode (Oct 7–13, 2026; slices S1–S18 in ROADMAP §4, ROADMAP §6 deferred list) is the record of the defense build.*

## Workflow for every task
1. Read the decision in `docs/V2_PANEL_CHANGES.md` (v1 tasks: `docs/ROADMAP.md`) and the referenced PRD/TRD sections.
2. **Propose a plan** (files to add/change, tests) and wait for approval.
3. Implement in small steps; keep unrelated files untouched.
4. Add/update tests; run `pnpm test` and `pnpm lint`.
5. Add lines under **v2 (post-defense)** in `CHANGELOG.md`; set the decision's **Status** in V2_PANEL_CHANGES and add its FINAL_DESIGN_DECISIONS row (A35); update HANDOFF's top section.
6. If the docs conflict or a rule is missing, **stop and ask**. Do not invent business rules; write the answer into the PRD afterwards.

## Known gotchas
- svc downloads the SBERT model on first start if `app/matchers/model/` is empty; preload happens in the FastAPI lifespan.
- Resumes are English **PDF, DOCX, JPG or PNG** (decision 43). Text PDFs are read as before; images and scanned PDF pages go through OCR (Tesseract 5, `TESSERACT_CMD`, must be installed on every machine that runs the svc). Unreadable files, `.doc`, non-English text or a missing Tesseract → svc 400 with a readable message; surface it in the UI.
- Supabase email sign-up creates `user_account` only after the OTP is verified (DB trigger). Google and admin-created users are confirmed immediately.
- Open decisions D1–D4 in `docs/PRD.md` §9 have defaults; do not change them without the team's confirmation.
