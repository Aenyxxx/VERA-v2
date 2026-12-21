# VERA — Technical Requirements Document (TRD)

> How VERA is built. Product rules: [PRD](./PRD.md). Data: [DATABASE_SCHEMA](./DATABASE_SCHEMA.md). Screens/flows: [APP_FLOW](./APP_FLOW.md). Plan: [ROADMAP](./ROADMAP.md).

---

## 1. Architecture

```mermaid
flowchart LR
  B[Browser\nReact + Vite] -- "Supabase Auth only\n(publishable key)" --> SA[(Supabase Auth)]
  B -- "REST /api\nBearer access token" --> API[Express API\napps/api]
  API -- "verify token\nadmin createUser\nstorage" --> SA
  API -- "SQL (pg Pool)\ntransactions" --> PG[(Supabase Postgres)]
  API -- "upload / signed URLs" --> ST[(Supabase Storage\nresumes · documents · endorsements)]
  API -- "HTTP + X-Internal-Key" --> SVC[Python svc\nFastAPI + PyMuPDF + SBERT\napps/svc]
  API -- SMTP --> MAIL[Email\nNodemailer]
  API -. "node-cron every 15 min" .-> JOBS[Scheduled jobs]
```

**Responsibilities**

| Part | Owns | Never does |
|---|---|---|
| `apps/web` | UI, routing, Supabase Auth session (sign-up/in, OTP, Google, reset), calls `/api` | Reads/writes app tables directly, holds secrets |
| `apps/api` | All business rules, authorization, SQL, storage, emails, scheduled jobs, calls svc | Parses PDFs or runs ML |
| `apps/svc` | PDF validation, text extraction, section split, profile extraction, SBERT matching | Talks to the database or is exposed publicly |
| Postgres | Data, constraints, status history trigger, generated scores | Business workflow logic beyond constraints |

---

## 2. Tech stack

| Layer | Choice (current version in repo) | Add |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo 2 | `packages/shared` |
| Frontend | React 19, Vite 7, React Router 7, Tailwind 4, shadcn/ui (base-ui, `base-vega` style), lucide-react | Roboto (`@fontsource-variable/roboto`, replaces Inter), `@supabase/supabase-js`, `@tanstack/react-query`, `react-hook-form`, `zod`, `@hookform/resolvers`, `sonner`, `date-fns`, `clsx` + `tailwind-merge` (replace the `cn` npm package). **Added (v2, decision 58): `@dnd-kit/core` 6.3.1** (exact pin; brings `@dnd-kit/accessibility` 3.1.1 and `@dnd-kit/utilities` 3.2.2) for the Application board: pointer and keyboard sensors, screen-reader announcements, no DOM reparenting (no `@dnd-kit/sortable`: cards are not reordered) |
| Backend | Node (ESM), Express 5, `pg`, `@supabase/supabase-js`, `multer`, `cors`, `dotenv` | `zod`, `helmet`, `express-rate-limit`, `pino` + `pino-http`, `node-cron`, `nodemailer`, `pdfkit`, `exceljs`, `archiver` *(v1: these five were unused / deferred: not installed in `apps/api`, no scheduled jobs, emails, PDF-kit documents, Excel exports or ZIPs in the build; v2: `nodemailer` is now installed, see the end of this cell, and the other four are still not used)*; dev: `vitest`, `supertest`. **Added (Phase 2): `pdf-lib` 1.17.1** for the per-applicant endorsement packet (draws the cover and copies the resume pages into one PDF; pdfkit cannot merge). **Added (v2, decision 55): `nodemailer` 10.6.2** (exact pin; engines node ≥ 20) for applicant emails over Gmail SMTP; the worker uses `setInterval`, not `node-cron`. *v2, decision 53: Google Calendar / OAuth through plain `fetch` (Node 24), AES-256-GCM with `node:crypto`, the .ics built by hand: **no new dependency*** |
| Microservice | Python 3.13, FastAPI, PyMuPDF (`fitz`), sentence-transformers (`all-MiniLM-L6-v2`), numpy; *v2, decision 43:* pytesseract 0.3.13 + Pillow 13.0.0 (OCR; `packaging` was already installed) and the **Tesseract 5** program; DOCX with the standard library (`zipfile` + `xml.etree`; python-docx was dropped because Windows Application Control blocked its lxml) | `requirements.txt` (floors) + `requirements.lock.txt` (exact pins, pip freeze), `uvicorn[standard]`, `python-multipart`, internal-key dependency |
| Database / Auth / Files | Supabase (Postgres 15+, Auth, Storage) | migrations in `supabase/migrations` |

---

## 3. Repository structure

### 3.1 Target layout
```
VERA/
├── CLAUDE.md                     # instructions for Claude Code (read first)
├── CHANGELOG.md
├── CONTRIBUTING.md               # team workflow
├── README.md                     # setup + run (replace the empty one)
├── .claude/                      # Claude Code settings + slash commands (/task, /done, /algo, /migration)
├── .github/pull_request_template.md
├── .vscode/                      # recommended extensions; Todo Tree highlights VERA-ALGO blocks
├── docs/                         # PRD, TRD, DATABASE_SCHEMA, APP_FLOW, ROADMAP, ALGORITHM (+ generated
│                                 # ALGORITHM_INDEX / ALGORITHM_CODE), UI_GUIDELINES, DESIGN, test-cases
├── supabase/
│   ├── migrations/               # 20261006000000_initial_schema.sql, then new files only
│   └── seed.sql
├── scripts/
│   ├── run-py.mjs                # runs the svc venv python on Windows/macOS/Linux
│   └── algo-map.mjs              # VERA-ALGO marker check + index/handout generator
├── packages/
│   └── shared/                   # @vera/shared — enums, labels, constants used by web + api
│       ├── package.json
│       └── src/{index.js,statuses.js,roles.js,documents.js,notifications.js}
├── apps/
│   ├── web/
│   │   └── src/
│   │       ├── main.jsx
│   │       ├── app/              # App.jsx, router.jsx, providers.jsx
│   │       ├── layouts/          # AuthLayout, ApplicantLayout, AdminLayout (sidebar + header + <Outlet/>)
│   │       ├── routes/           # RequireAuth, RequireRole, RequireProfile
│   │       ├── pages/
│   │       │   ├── auth/         # Login, SignUp, VerifyCode, ForgotPassword, ResetPassword, AuthCallback
│   │       │   ├── applicant/    # Setup, Dashboard, Jobs, JobDetail, Documents, Notifications
│   │       │   └── admin/        # Dashboard, Companies, Vacancies, Applicants, Screening, Interviews, Endorsements, TalentPool, Settings, Users, CompetencyProfile (v2, decision 54), Board (v2, decision 58)
│   │       ├── features/         # <feature>/{components/, api.js (react-query hooks), schemas.js}
│   │       ├── components/
│   │       │   ├── ui/           # shadcn-generated ONLY (do not hand-edit beyond theming)
│   │       │   └── shared/       # StatusBadge, PageHeader, EmptyState, ConfirmDialog, FileDropzone, DataTable, ScoreBar
│   │       ├── lib/              # supabase.js, apiClient.js, utils.js (cn), format.js, queryClient.js
│   │       ├── hooks/            # useAuth, useMe, useDebounce
│   │       ├── assets/
│   │       └── index.css         # Tailwind + shadcn tokens (merge global.css and login.css here)
│   ├── api/
│   │   ├── scripts/seed-admin.js
│   │   ├── tests/
│   │   └── src/
│   │       ├── server.js         # import 'dotenv/config'; start http + jobs
│   │       ├── app.js            # helmet, cors, json, pino-http, routes, notFound, errorHandler
│   │       ├── routes.js         # mounts every module router under /api
│   │       ├── config/env.js     # zod-validated process.env (fail fast)
│   │       ├── db/{pool.js,tx.js}
│   │       ├── lib/{supabaseAdmin.js,storage.js,svcClient.js,mailer.js,logger.js,errors.js}
│   │       ├── middleware/{authenticate.js,requireRole.js,validate.js,upload.js,notFound.js,errorHandler.js}
│   │       ├── domain/{statusMachine.js,shortlist.js,prescreen.js,scoring.js,deadlines.js,notify.js}
│   │       ├── modules/          # one folder per feature (see 3.3)
│   │       └── jobs/{index.js, expireDocumentRequests.js, expireInterviewConfirmations.js, ...}
│   └── svc/
│       ├── package.json          # pnpm wrapper: dev/test scripts call ../../scripts/run-py.mjs
│       ├── requirements.txt      # runtime deps (training/requirements.txt stays separate)
│       ├── app/
│       │   ├── main.py           # FastAPI app, lifespan preload, routers
│       │   ├── api/{deps.py,extract.py,match.py}
│       │   ├── core/config.py
│       │   ├── cleaners/ extractors/ standardizers/ validators/   # keep existing modules
│       │   └── matchers/         # chunking, embedding, similarity, coverage, experience, scoring, rules, algorithm (ALGORITHM.md §2)
│       ├── tests/
│       └── training/             # NER training pipeline (not imported by the service)
├── package.json  pnpm-workspace.yaml  turbo.json  .gitignore
```

### 3.2 Cleanup: current → target

| Current | Action |
|---|---|
| `apps/api/.env` was inside the shared zip | **Rotate the Supabase secret key and DB password now.** Keep `.env` out of git and zips; add `.env.example` files |
| `apps/api/pnpm-lock.yaml`, `apps/web/pnpm-lock.yaml` | Delete; keep only the root lockfile; run `pnpm install` at root |
| Root `package.json` has no `dev`/`test` scripts | Add `dev`, `test`, `lint`, `build` (`pnpm -r`; turbo opt-in) |
| svc not started by turbo; no runtime `requirements.txt` | Add `apps/svc/package.json` + `scripts/run-py.mjs` + `requirements.txt` |
| `routes/applicant.router.js`, `routes/user.router.js`, `controllers/test.controllers.js`, `controllers/applicant.controller.js`, `controllers/user.controller.js`, `services/test.service.js`, `services/applicant.service.js`, `services/user.service.js` | **Delete** (mock data; `user.service.js` contains plaintext sample passwords) — **done (S3)** |
| `routes/login/authRoutes.js` + `authController` + `authServices` (`POST /api/auth`) | Replace with Supabase client login in web + `GET /api/me` — API **done (S3)**, web S4 |
| `controllers/applicant/*`, `services/applicant/*`, `routes/applicant/*` | Move into `modules/applicant-profile` and `modules/resumes` — old files **deleted (S3)**; rebuilt in S6 |
| `database/connection.js` (separate `DB_*` vars, unused `Result` import, logs on import) | `db/pool.js` using `DATABASE_URL` + SSL; health check in `/api/health` — **done (S3)** |
| `dotenv.config()` in several files | Load once: `import 'dotenv/config'` in `server.js`, validate in `config/env.js` — **done (S3)** |
| `authMiddleware.js` logs the full user object | Remove PII logs; attach `req.auth = { userId, role, email }` — **done (S3)** |
| `roleMiddleware.js` single role, extra query per route | `requireRole(...roles)` using role loaded once in `authenticate` — **done (S3)** |
| `cors()` open to all | `cors({ origin: env.WEB_ORIGIN, credentials: true })` — **done (S3)** |
| No error handler / validation / rate limit | Add `errorHandler`, `validate(schema)`, `express-rate-limit` on sensitive routes — handler + validate **done (S3)**; rate limit with S6/S11 routes |
| svc URL hard-coded `http://localhost:8000` | `env.SVC_URL` + `X-Internal-Key` |
| multer with no limits | `limits: { fileSize: 10 MB }`, PDF-only `fileFilter` |
| Web: hard-coded `http://localhost:5000` in components | `lib/apiClient.js` with `VITE_API_URL` |
| Web: token in `localStorage` via custom `/api/auth` | `supabase-js` session (remember-me storage adapter, §7.2) |
| Web: each page renders Sidebar + Header itself | Layout routes with `<Outlet/>` |
| Web: mock arrays in `JobVacancies.jsx`, `MyDocuments.jsx`, `DocumentTable.jsx`, `ResumeUpload.jsx` (application) | Replace with react-query hooks to real endpoints |
| Web: two components named `ResumeUpload` | `features/profile/ResumeDropzone.jsx` (setup + replace) and remove the document-selection one (Apply only needs the radio button) |
| Web: file input accepts `.pdf,.doc,.docx` | `.pdf` only until DOCX phase |
| Web: `lib/utils.js` re-exports `cn` from the `cn` package | Standard shadcn `cn` = `twMerge(clsx(...))` |
| Web: `shadcn` in `dependencies` | Move to `devDependencies` (or use `pnpm dlx shadcn`) |
| Web: `styles/global.css`, `styles/login.css` | Merge into `index.css` with Tailwind utilities |
| Folder casing `components/Applicant` vs `components/login` | lowercase folders, PascalCase component files |
| Branches `master`, `frontend-changes`, `backend-changes` | `main` + short-lived `feat/<module>` / `fix/<topic>` branches, merged by PR |

### 3.3 API module pattern
```
modules/vacancies/
  vacancies.routes.js       # router, middleware chain, no logic
  vacancies.controller.js   # parse req → call service → send response
  vacancies.service.js      # business rules, transactions, calls domain/*
  vacancies.repository.js   # SQL only (parameterized), receives a pg client
  vacancies.schemas.js      # zod schemas for body/query/params
```
Modules: `me`, `users` (Phase 4), `applicant-profile`, `resumes`, `documents`, `public-vacancies`, `applications`, `companies`, `competencies`, `vacancies`, `screening`, `interviews`, `evaluations`, `endorsements`, `post-hiring`, `talent-pool`, `applicants`, `dashboard`, `notifications`, `settings`, `users`. *(Built folders today: `post-hiring` and `settings` were never built and the pool lives in `rematch` / `invitations`. v2 added `consents` (42), `photos` (48), `geo` (46), `skills` (50), `job-roles` and `templates` (51), `reapply-rules` and `early-reapply` (52), `extracted` and `data-versions` (44), `employment` (45), `calendar` (53: the Google Calendar connection, settings, interview defaults, test invite, `calendarSync.js`); `competencies` gained the editable profile (54: `competencies.service.js`, `competencies.schemas.js`, the edit log in `audit_log`); `score-sheet` (56: the competency score sheet, page data and PDF); `reports` (57: Recruitment Reports, the report and its CSV); `board` (58: the Application board, read-only; its moves call the existing routes).)*

---

## 4. Conventions

**General**
- JavaScript ESM everywhere (`"type": "module"`). No TypeScript for now; use JSDoc on domain functions.
- Shared enums/labels come from `@vera/shared` — never hard-code status strings in web or api.
- Files: components `PascalCase.jsx`; everything else `camelCase.js`; folders lowercase-kebab.
- Line endings LF (`.gitattributes`: `* text=auto eol=lf`).
- Matching/scoring code sits inside `VERA-ALGO[ID]` blocks (ALGORITHM.md §3); `pnpm algo:check` must pass.
- UI follows UI_GUIDELINES.md (tokens from DESIGN.md).

**API**
- REST, JSON, base path `/api`. Plural nouns, actions as sub-resources: `POST /api/admin/vacancies/:id/publish`.
- Request/response bodies use **camelCase**; DB stays snake_case; map in repositories.
- Success: `200/201` with `{ data }` (lists: `{ data, meta: { page, pageSize, total } }`).
- Errors: `{ error: { code, message, details? } }` with codes `VALIDATION_ERROR`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `BUSINESS_RULE`, `SVC_UNAVAILABLE`, `INTERNAL`.
- Every status change goes through `domain/statusMachine.transition(client, application, toStatus, reason)` which rejects illegal transitions (APP_FLOW §5.1).
- Every multi-step write runs in `withTransaction(actorId, fn)`; slow svc calls happen **before** opening the transaction.
- Pagination: `?page=1&pageSize=20`; search: `?search=`.

**Web**
- Server state with react-query (`features/<x>/api.js` exports `useVacancies`, `useCreateVacancy`, …). No `fetch` in components.
- Forms: react-hook-form + zod (mirror API schemas).
- UI from shadcn/ui; icons from lucide-react; toasts with sonner.
- Every list has loading, empty, and error states.

**Git**
- Conventional commits referencing PRD IDs: `feat(screening): FR-SCR-03 lock slot on first verification`.
- Update `CHANGELOG.md` under **Unreleased** in the same PR.

---

## 5. Domain logic (apps/api/src/domain)

| File | Function | Rule |
|---|---|---|
| `prescreen.js` | `prescreen(profile, vacancy) → { passed, failedConditions[] }` | DATABASE_SCHEMA §6.1 |
| `scoring.js` | `interviewScore(weights, ratings)`; `finalScore(matching, interview)` | Σ w·r/5 ; (m+i)/2, rounded 2 dp *(superseded by WSM-01, S14: the formulas live in `packages/shared/src/scoring.js`, section % = (mean − 1) / 4 × 100, interview = Σ wₛ · Sₛ / 100; this file builds the evaluation, ALGORITHM §4)* |
| `shortlist.js` | `storedMatchingScore`, `meetsThreshold`, `selectShortlist` (pure), `refreshShortlist(client, vacancyId, applicantType)` | DATABASE_SCHEMA §6.2, locks vacancy row `FOR UPDATE`; moves run with `vera.actor_id` cleared (system) |
| `statusMachine.js` | `transition(...)`, `ALLOWED` map, `assertInitial` | APP_FLOW §5.1; the UPDATE matches the status read (stale → 409) |
| `deadlines.js` | `dueAt(days = setting)` | `response_deadline_days` |
| `notify.js` | `notify(client, { userId, type, applicationId, vars })` | inserts `notification`; sets `email_status='pending'` when the type is emailable (emails deferred in the sprint: always `not_required`) *(v2, decision 55 core: `pending` for an applicant notice whose type has an active `email_template`; staff notices stay `not_required`)* |
| `round.js` | `roundHundredths(value)` | 2 dp half-up on the decimal value |
| `eligibility.js` | `atFailedCompany` / `notAtFailedCompany` (SQL condition), `FAILED_STATUSES`, `BLOCKS_APPLYING_STATUSES` *(v2, decision 52: replaced by `reapplyBlock` / `notReapplyBlocked` (RANK-06 SQL) and the JS mirror `blocksReapply` / `reapplyOpensOn`)* | PRD BR-17, BR-19; DATABASE_SCHEMA §6.6 |
| `dataVersions.js` *(v2, decision 44)* | `prepareVersion` / `prepareEdit` (before the transaction; svc there), `lockForVersion`, `commitVersion` (+ recompute) | CLAUDE.md rule 5; a match-input edit while an offer or invitation is pending → 409 (audit M2(a)) |
| `skillMapping.js` *(v2, decision 50 Part B)* | loads the active bank for MAT-06 (`packages/shared/src/skillMapping.js`) | ALGORITHM §4 MAT-06 |

Unit-test these first; they are the thesis-critical logic.

---

## 6. API endpoints

All routes require `Authorization: Bearer <supabase access token>` except `/api/health`.

### 6.1 Common
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | API + DB + svc health |
| GET | `/api/me` | `{ userId, email, role, fullName, accountStatus, hasProfile }` *(v2, decision 59: + `company: { companyId, companyName }` for a client account with its `company_user` row, else `null`)* |
| GET | `/api/notifications` | own feed, newest first, `?limit=` (1–50, default 20) → `{ data: [{ notificationId, type, title, message, linkPath, requiresAction, isRead, createdAt }], meta: { unreadCount } }`; every role (S11) |
| POST | `/api/notifications/read-all` | marks the user's unread notifications read → `{ data: { updated } }` (S11; PATCH `/:id/read` not built in the sprint) |
| GET | `/api/geo/provinces` · `/api/geo/provinces/:code/cities` · `/api/geo/cities/:code/barangays` | (v2, decision 46; every signed-in role) PSGC lists for the address dropdowns → `[{ code, name }]` sorted by name. Provinces include **Metro Manila** (`1300000000`, NCR, A10) and **Special Geographic Area (BARMM)**; independent cities are listed under their **geographic** province (VERA's mapping, `scripts/psgc-independent-cities.json`), not their PSGC parent. A code that is not 10 digits → 400; unknown → 404. `Cache-Control: private, max-age=86400`; the data sits in memory (§10) |

### 6.2 Applicant (`requireRole('applicant')`)
| Method | Path | Purpose (PRD) |
|---|---|---|
| POST | `/api/applicant/resume/parse` | multipart `resume` → svc `/extract` first, then store the draft → `{ profile, warnings, fileName, yearsExperience }` (`profile.email` = account email) *(v2: + `capture` (decision 43), `skills` (44), the address codes (46))* *(Item 83, Dec 16, 2026: `profile` also carries `barangayCode`, the svc's `barangay` matched inside the matched city by `geo.data.js` `matchBarangay` (normalized name, or "Barangay <name>"; one match only, else null), plus the svc's `barangay` and `zipCode` as read; the ZIP pre-fills the form)*. 400 not a PDF / > 10 MB / unreadable (svc message) *(v2, decision 43: PDF, DOCX, JPG or PNG by magic bytes)*, 503 svc down; 20 req/min per IP (FR-PROF-01..03). *(Phase 4, decision 16: with a confirmed profile the draft is a replacement and the response is `{ warnings, fileName, yearsExperience }` (no profile, no auto-fill); the 409 "already set up" is gone)* *(Decision 66: both answers add `jobs`, the file's jobs as the review step shows them: `[{ jobTitle, employer, startMonth, endMonth\|null, reasonForLeaving, reasonDetail, duties }]` (svc `workHistory` filtered and cut like the Setup pre-fill; a current job `still_employed`; when replacing, a previous job takes the reason of the saved job with the same title, employer and start month). When replacing, `capture.found.reasonForLeaving` follows that list.)* |
| POST | `/api/applicant/resume/replace` | (Phase 4, decision 16, FR-PROF-06/07, BR-13) no body: the parsed draft becomes the current resume → `200` the current-resume view (`verificationStatus: "pending"`). 409 no profile · 422 "Upload your new resume first." (no draft) · 409 "Answer your pending job offer or invitation first." (checked before and again under the applicant lock). File moved `drafts/…` → `<applicantId>/…` before the transaction (moved back on failure); one transaction: lock applicant → old current resume `is_current = false, archived_at = now()` (file kept) → new `resume` (pending) + `resume_extraction` → draft deleted. Profile and existing applications unchanged (they keep `application.resume_id`) *(v2, decision 44: the replace is a data version (upload); an application in `waiting_pool` / `shortlisted` is recomputed (svc before the transaction) and gets the new `resume_id`; from the interview on it keeps its resume)* *(Decision 66: optional body `{ skills?, jobs? }` (strict; `skills` as confirm, `jobs` ≤ 30 reviewed jobs: title required, employer may be empty, months as Employment history, reason optional, no ids); no body or `{}` = the new file as read. `workHistoryEdited` = the reviewed job content differs from the file's jobs (order and reasons ignored), so a review left as read keeps the file's text byte for byte. In the transaction after the extraction: the job rows locked, all deleted, the reviewed list inserted in its order (`resume` when equal to a file job, else `applicant`; a missing reason carried from the saved job with the same title, employer and start month), gap notes kept only while their gap remains. 400 for an invalid body.)* |
| POST | `/api/applicant/profile/confirm` | (v2, decision 44: optional `skills` = the chips reviewed at Setup; v1 of the data versions is written last in the transaction) profile fields → file moved `drafts/…` → `<applicantId>/…`, then applicant + resume + resume_extraction (+ v2 decision 45: `employment_history` rows from the draft's `workHistory`, `source resume`) in one transaction and the draft deleted → `201 { applicantId }`. 422 no draft, 409 already set up (FR-PROF-04; replacement FR-PROF-06 deferred) *(Decision 66: optional `jobs` = the jobs reviewed at Setup (same rules as replace); they are inserted instead of the raw `workHistory` (absent = the file's jobs, as before), and changed job content makes matching's experience the job lines.)* |
| PUT / DELETE | `/api/applicant/profile/photo` | (v2, decision 48) PUT multipart `photo`: JPG or PNG by magic bytes, ≤ 2 MB, ≥ 400 × 400 px (header) → stored in `photos`, `applicant.photo_path` / `photo_updated_at` set under a row lock, old file removed after COMMIT → `{ url, updatedAt }`. DELETE clears both columns, removes the file after COMMIT → `{ url: null }` (no photo: 200, nothing done). 400 messages from `PHOTO_ERRORS` · 404 before confirm |
| GET | `/api/applicant/profile/photo/url` | (v2, decision 48) `{ url }`: 10-minute signed URL of the applicant's own photo, or null |
| GET / PUT | `/api/applicant/extracted` | (v2, decision 44) Review extracted details.<br>**GET** → `{ skills, skillsFromResume, educationLevel, contactNumber, email, lowConfidenceWords }` (skills = the current version's; a backfilled v1 = the resume's MAT-01 phrases).<br>**PUT** `{ skills, educationLevel, contactNumber, declarationAccepted: true }`: ≤ 50 skills, each 3–100 characters without "," / ";" (400 "Add one skill at a time…"); duplicates (any case) dropped.<br>One transaction: the applicant's education and contact, the declaration, a data version (edit). Changed skills recompute an application in `waiting_pool` / `shortlisted` (svc first). *(Decision 66, Dec 12, 2026: the **PUT is removed** (route gone → 404 `NOT_FOUND`); GET stays for My Profile's read-only chips.)* |
| GET / PUT | `/api/applicant/employment` | (v2, decision 45) **GET** → `{ jobs: [{ employmentId, jobTitle, employer, startMonth, endMonth\|null, reasonForLeaving, reasonDetail, duties, source }], gapNotes: [{ gapStart, gapEnd, note }], summary: { totalMonths, jobCount, gaps: [{ start, end, months, note }] } }` (months `YYYY-MM`; 404 before confirm).<br>**PUT** `{ jobs, gapNotes, declarationAccepted: true }` saves the whole list in one transaction:<br>• kept ids updated (their `source` stays), missing ids deleted, new jobs inserted as `applicant`, order = list order;<br>• gap notes replaced;<br>• the declaration stored (`consent_record`, source `profile`).<br>**Rules:** a previous job needs one of the 7 leaving reasons (400 "Choose why you left this job"); a current job is stored as `still_employed`; no month after this month (Manila); end ≥ start; ≤ 30 jobs; detail and note ≤ 500.<br>**Errors:** a note for a gap that the jobs do not have → 422; another applicant's id → 404; a job listed twice → 400.<br>*Decision 66 (Dec 12, 2026):* the list must be the saved jobs with their saved content: a job without `employmentId` (added), a saved id missing (removed), or a job whose title, employer, months or duties differ from its saved row → **409 `{ code: "CONFLICT", message: "Upload a new resume to change your work history." }`**, checked under the job-row lock, nothing written. Otherwise only `reason_for_leaving` and `reason_detail` are updated (never the content, `sort_order` or `source`); job title and employer may be empty (an older row). The version (edit) never changes the matching input (no svc call), so it is also saved while an offer is pending. |
| GET / PATCH | `/api/applicant/profile` | view / edit profile (FR-PROF-05). PATCH takes the full card (same schema as confirm); email is never changed. 404 before confirm. *(v2, decision 46: confirm and PATCH take `addressLine` + `provinceCode`, `cityCode`, `barangayCode` (must exist and nest; 400 "Choose your …" otherwise) + `zipCode` (`^[0-9]{4}$`); the API writes `province`, `city`, `barangay` names from the codes and ignores names sent by the client. GET adds the codes, `barangay` and `zipCode`. The resume parse response's `profile` gains `provinceCode` / `cityCode` matched from the extracted names, or null.)* |
| GET | `/api/applicant/resume` · `/api/applicant/resume/url` | current resume `{ resumeId, fileName, fileSizeBytes, uploadedAt, verificationStatus, verificationRemarks }` · `{ url }` signed 10 min. Always the **current** resume (My Documents); HR reads the application's resume instead (decision 16) |
| GET / POST | `/api/applicant/documents` | list current / upload (multipart `file`, `documentType` ∈ certificate, diploma, other (decision 29; any other type → 400), `label`, `replacesDocumentId?`); one current per type except certificate/other, i.e. one Diploma (FR-DOC-01..04). *Oct 19 (decision 28):* the upload transaction takes the applicant lock (DATABASE_SCHEMA §8), retires the replaced row, inserts the new one, fulfils requests, and last deletes the replaced row when it is pending and no FK references it (`application_document`, `document_request.target_document_id` / `fulfilled_document_id`); that file is removed from the `documents` bucket after the commit (a failure is logged with ids only, the upload still succeeds) |
| GET | `/api/applicant/documents/:id/url` | signed URL |
| GET | `/api/applicant/document-requests` | (S12) pending first, then history: `{ requestId, documentType, reason, status, dueAt, requestedAt, fulfilledAt, targetDocumentId, jobTitle }`; never company. Uploading the requested type (`POST /api/applicant/documents`) fulfils it and alerts HR |
| GET | `/api/applicant/vacancies` · `/:id` | open vacancies, agency-branded: list `?search=` (title) *(v2, decision 47: `&provinceCode=&cityCodes=` (comma list of PSGC codes) `&jobRoleId=&employmentType=&sort=newest\|title`; location filters also match vacancies with no deployment cities (any location); rows add `slotsNeeded`, `anyLocation`; `meta.facets = { provinces, cities (of the chosen province), anyLocation, total, jobRoles, employmentTypes }` with counts over every open vacancy the applicant may see; *decision 63:* the list, its total and every count use one filter, each count applies every other active filter (incl. the title search) and leaves its own out (province leaves out province and cities), so a count = the list total after that choice; province and city counts include the any-location vacancies; `employmentType` is one of `EMPLOYMENT_TYPES` (exact; anything else 400), the chosen job role stays listed at 0; the detail adds `anyLocation` and `outsideYourCity` (a warning; the prescreen decides))* → `{ vacancyId, jobTitle, summary, deploymentLocation, employmentType, postedAt }`; detail adds `jobDescription, keyResponsibilities, requiredSkills, experienceRequirement, minEducationLevel, minHeightCm` (no minimum years, decision 11). Never company fields, never age range or gender (RA 10911, UI_GUIDELINES §9); not open → 404. Vacancies of a company where this applicant has a failed application from the last year (decision 5) are left out of the list, and their detail is the same 404 "This job is no longer open." (BR-19) *(v2, decision 52: "blocked by the vacancy's reapply rule", RANK-06 `reapplyBlock`; the default rule is this one)* |
| POST | `/api/applicant/applications` | `{ vacancyId, applicantType, attachDocumentIds? }` (decision 16: ≤ 20 unique uuids, default `[]`; under the applicant lock each must be a current supporting document of this applicant, else 422 "Choose from your current documents."; the links go to `application_document` for every outcome) → eligibility (BR-17 one ongoing-or-hired application, BR-19 failed company; *v2: RANK-06 reapply rule*) → prescreen (RANK-01; *v2: + location, decision 47*) → svc `/match` with the stored `resume_extraction.sections` *(v2, decision 44: the current version's `applicant_data_version.match_sections`, the same text for unedited data; the application stores `data_version_id`)* and `resolveMatchingWeights(applicantType, vacancy)` (BR-04: skills only when the vacancy has no experience criterion; the weights used are stored in `matching_result.weights`) (before the transaction) → threshold on the rounded score (RANK-02) → one transaction under the applicant and vacancy row locks (eligibility re-checked): application + `matching_result` + notification, shortlist refresh, auto-close when qualified applications reach the cap → `201 { applicationId, status, message, failedConditions? }` (no score, no company). 400 validation · 404 not open · 404 "This job is not available for your application." (failed company; no company, no reason) · 409 "You already have an ongoing application. You can apply to another job once it is finished." (also when the index `application_one_ongoing_per_applicant` catches simultaneous applies) · 409 "You are already hired through Confiable Manpower, so you cannot apply to another job." · 409 no profile / no readable resume ("…Please replace your resume in My Documents, then apply again.") / already applied / "Applications for this job just closed." (cap filled or vacancy closed while matching ran) · 503 svc down; 20 req/min per IP (FR-APP-01..09). *(v2, decision 46 / A9: right after the profile check, an address without province, city, barangay or ZIP → **400 `ADDRESS_INCOMPLETE`** "Complete your address on My Profile (province, city or municipality, barangay and ZIP code) before applying." — before matching, nothing written.)* |
| GET | `/api/applicant/applications` | status panel → `[{ applicationId, vacancyId, jobTitle, applicantType, status, appliedAt, statusChangedAt, nextDueAt }]` (`nextDueAt` = the earliest pending document request's deadline; decision 37: no interview or endorsement confirmation deadline, no `actionDueAt`, no `confirmMessage`); never company, `status_reason`, or scores |
| GET | `/api/applicant/interviews` | (S13; decision 37) own interviews sorted by time → agency rows `{ kind: "agency", interviewId, applicationId, jobTitle, status, scheduledAt, durationMinutes, interviewerName, meetingLink, requestsLeft }` (`meetingLink` for a set attempt, i.e. `confirmed`: right after scheduling) and final-interview rows `{ kind: "final", applicationId, jobTitle, scheduledAt, details }` from `endorsement_item.client_interview_at` / `final_interview_details` while the application is `final_interview_scheduled` and the outcome `pending`. Never company, scores, `status_reason`, or a confirmation deadline. *(Phase 4: also an attempt whose reschedule request waits (`reschedule_requested`); `requestsLeft` = min(`max_reschedules`, 2) − requests used)* |
| ~~POST~~ | ~~`/api/applicant/interviews/:id/confirm`~~ | **Removed (decision 37, Oct 24):** the applicant never confirms; the route answers 404. (Was: attempt `pending_confirmation` → `confirmed`, application → `interview_confirmed`, staff notified `hr_interview_confirmed`.) |
| POST | `/api/applicant/interviews/:id/reschedule-request` | (Phase 4, decision 20, FR-INT-03) `{ reason: 5–500 }` → `{ interviewId, status: "reschedule_requested", requestsLeft }`. Attempt `pending_confirmation \| confirmed → reschedule_requested` (compare-and-set) with `reschedule_reason`; `application.reschedule_requests + 1`; application status unchanged; staff notified (`hr_reschedule_requested`). 404 not their interview · 409 not open / already waiting ("Your reschedule request is waiting for the agency.") / the interview time has passed · 422 "You have used both reschedule requests. Please contact Confiable Manpower." (approved and declined requests count). Locks job_vacancy → application |
| ~~POST~~ | ~~`/api/applicant/applications/:id/endorsement/confirm` · `/decline`~~ | **Removed (decision 37B, Oct 24):** the applicant never confirms or declines the endorsement; both routes answer 404. (Was: `passed_awaiting_confirmation → for_endorsement \| archived`, staff notified `hr_endorsement_confirmed` / `_declined`.) |
| GET | `/api/applicant/offers` | (S17, BR-23) the applicant's pending rematch offers → `[{ offerId, jobTitle, deploymentLocation, employmentType, dueAt, offeredAt }]`; never company fields or scores. *(Phase 3: also pending job invitations; every row has `kind` = `rematch_offer` \| `job_invitation`)* |
| POST | `/api/applicant/offers/:id/accept` · `/decline` | (S17, BR-23) no body. Someone else's or unknown offer → 404; answered → 409. Locks job_vacancy → applicant. **Accept** re-checks (offer pending, pool entry active, vacancy open, endorsement not full, BR-17, BR-19, never applied, prescreen, threshold, final ≥ current passing) → `200 { offerId, status: "accepted", applicationId, applicationStatus: "for_endorsement" }`: application (source `rematch`, `assertInitial(for_endorsement, rematch)`, applicant = actor) + `matching_result` from the offer + `final_evaluation` (ratings source from the offer, `computed_by` null, stored vs JS FIN-01) + offer `accepted` + pool entry closed (`reapplied`) + `hr_rematch_accepted`. A failed re-check → offer `expired` + `rematch_offer_expired` **committed**, then 409 "This job is no longer available. You can apply to other jobs."; no automatic rescan. **Decline** → `200 { offerId, status: "declined" }`, pool availability `available`, `hr_rematch_declined`. 23505 → 409 only for `application_one_ongoing_per_applicant`, `application_applicant_id_job_vacancy_id_key`, `final_evaluation_application_id_key`. **Phase 3, job invitations** (same endpoints; `answerOffer` hands a `job_invitation` row to `invitations.service.answerInvitation`): **Accept** re-checks (pending, pool entry active, vacancy open, qualified applications < cap, BR-17, BR-19, never applied, prescreen, stored matching ≥ current threshold) → `200 { offerId, status: "accepted", applicationId, applicationStatus: waiting_pool \| shortlisted, message }`: application (source `talent_pool`, the invitation's applicant type, current resume) + `matching_result` from the invitation (no svc call) + shortlist refresh + cap close-out as in apply + pool entry closed (`reapplied`) + `hr_invitation_accepted`. A failed re-check → invitation `expired`, availability `available`, `job_invitation_expired` **committed**, then 409 "This job is no longer available. You can apply to other jobs." An expired invitation answered later → 409 "This job is no longer available." **Decline** → `declined`, availability `available`, `hr_invitation_declined` |

### 6.3 Admin / HR (`requireRole('admin','hr')`; **A** = admin only)
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/admin/dashboard` | (S18, FR-ADM-01) `{ tiles: [{ key, label, counts, value, statuses? \| blockingStatuses? \| vacancyStatuses? }], upcomingInterviews: [{ interviewId, applicationId, status, scheduledAt, durationMinutes, applicantName, vacancyId, jobTitle, companyName, interviewerName, meetingLink }] }` (*v2, decision 53: `meetingLink` for the Join link*). The 8 tiles come in `DASHBOARD_TILE_ORDER`, and each carries its own status set from `@vera/shared` `DASHBOARD_TILES`. All counts come from ONE statement (one snapshot; DATABASE_SCHEMA §6.5). Upcoming = open attempts (`pending_confirmation` / `confirmed`, and `reschedule_requested` since Phase 4) whose application is `interview_scheduled` / `interview_confirmed`, from the start of today in Philippine time (decision 40-2; was `scheduled_at >= now()`), ordered by time then id, limit 10. Read-only. *(Decision 40-1: the web shows 7 of the 8 tiles, no Waiting pool.)* |
| GET / POST | `/api/admin/companies` | list `?search=&page=&pageSize=` (name contains, case-insensitive; ≤ 100 per page) → `{ data: [{ companyId, companyName, industry, contactPersonName, contactEmail, vacancyCount }], meta }` / create (`website` normalized to https://) |
| PATCH | `/api/admin/companies/:id/client-approval` | (v2, decision 59) `{ requiresClientApproval: boolean }` → `{ companyId, requiresClientApproval, withdrawn }`. Off: every draft of the company in `pending` / `approved` is taken back (reason `flag_off`), in the same transaction (lock order company → job_vacancy). The list and detail carry `requiresClientApproval`; the detail also `activeClientAccounts` |
| GET / PATCH | `/api/admin/companies/:id` | detail + `counts: { vacancies, openVacancies, inAgencyInterview, awaitingClient, hired, endorsed }` (PRD FR-COMP-03) / edit. Duplicate name (case-insensitive) → `409 CONFLICT` with `details: [{ path: "companyName" }]` |
| GET | `/api/admin/companies/logos` | (item 82, Dec 16, 2026; HR and admin) `{ data: { [companyId]: signedUrl } }` for every company with a logo, one `createSignedUrls` call (10-minute links); a storage failure → `{}` (the avatars show initials), logged as a count only. Mounted before `/:id`, so "logos" is never read as an id |
| PUT / DELETE | `/api/admin/companies/:id/logo` | (item 82; HR and admin) **PUT** multipart `logo`: PNG, JPEG or WebP by its bytes only, ≤ 1 MB, ≥ 64 px a side → stored in the private `logos` bucket as `<companyId>/<uuid>.<ext>`, `company.logo_path` set under the company lock, old file removed after COMMIT → `{ data: { url } }`; 400 from `LOGO_ERRORS` (type, size, small, missing), 404 unknown company (nothing stored). **DELETE** → `{ data: { url: null } }`. Never a path in a response or a log |
| GET | `/api/admin/competencies` | the active items by section (by `sort_order`): the vacancy form and the check scripts |
| ~~POST / PATCH~~ | ~~`/api/admin/competencies[/:id]`~~ | *(never built; replaced by v2 decision 54's competency profile routes below, HR and admin, A14)* |
| GET · PUT | `/api/admin/competency-profile` | (v2, decision 54, p10; HR and admin) **GET** → `{ sections: [{ sectionCode, sectionName, defaultWeight, items: [{ competencyId, name }] }], version }` (active items in order; `version` = sha-256 of the page as shown). **PUT** `{ version, sections: [3 × { sectionCode, defaultWeight (0–100, ≤ 2 dp; total 100), items: [1–20 × { competencyId?, name (1–100, trimmed, not starting with "~") }] }] }`: an item without `competencyId` is added, an active item left out is removed (= deactivated). One transaction under **only** the exclusive profile lock (`pg_advisory_xact_lock(hashtext('vera.competency_profile'))`, no row lock; DATABASE_SCHEMA §8): stale `version` → 409 "The competency profile changed. Reload the page."; an id unknown / removed → 400 "Unknown item. Reload the page."; an item moved to another section → 400; names unique ignoring case in the page (400 "Each item needs its own name."); a removed item's name → 409 "A removed item already uses this name. Choose another name."; renames in two steps (`'~tmp:' || competency_id`, then the names; a swap never trips `competency_name_key`); one `audit_log` row per change (area `competency_profile`: `item_added`, `item_renamed`, `item_removed`, `items_reordered`, `default_weights_changed`); no change → `changes: 0`, nothing written. → `{ sections, version, changes }` |
| GET | `/api/admin/competency-profile/log?page=` | (v2, decision 54) the edit log, newest first, 20 per page → `{ data: [{ auditLogId, action, entityId, before, after, createdAt, actorName }], meta }` |
| GET | `/api/admin/vacancies/defaults` | `{ matchingThreshold, capMultiplier }` from `system_setting` (form defaults) *(v2, decision 54 (Q32): + `sectionWeights: [{ sectionCode, weight }]` = `competency_section.default_weight`; the form pre-fills them unless a template or past posting brings its own)* |
| GET / POST | `/api/admin/vacancies` | list `?search=` (title or company) `&status=&page=&pageSize=` → cards with `remainingSlots`, `counts { total, screening, interview, passed, hired }` / create draft + competency weights in one transaction (weights total 0 or 100). *(Decision 40-3: without `status` every status **except archived** is listed (`status=archived` lists those); each card adds `withClientCount` (applications in `WITH_CLIENT_STATUSES`), used by the Archive vacancies dialog.)* |
| GET / PATCH | `/api/admin/vacancies/:id` | detail (+ `competencies`, `weightTotal`, `applicationCount`, `editable`) / edit: draft = full form; open/closed/endorsing = posting text + higher cap only (other fields → 422 "Locked after publishing"); filled/archived → 409. *(v2, decision 50 Part A: create and draft edit take **`skillIds`** (1–25 unique bank skills, in order; each active or already used by this vacancy, else 422 at `skillIds`) instead of `requiredSkills` text; the API writes `required_skills` = the names joined with "\n" and replaces `job_vacancy_skill` in the same transaction, so the svc input is unchanged. GET adds `skills: [{ skillId, name, isActive }]` and `skillsLinked`.)* *(v2, decision 52: create and draft edit take **`reapply`**: `{ overridden: false }` (default; the API copies the client's current rule, or the default rule) or `{ overridden: true, …rule }` (HR's own rule for this vacancy); written in the vacancy's transaction; locked after publishing (422); GET adds `reapply: { …rule, overridden }`; `/:id/copy` adds `reapply` only when the posting overrode it. Templates take an optional `reapply` rule (null = the client's rule).)* *(v2, decision 47: create and draft edit take **`cityCodes`** (0–50 unique PSGC city / municipality codes; unknown → 400 at `cityCodes`); the API writes `job_vacancy_city` with the PSGC names in the vacancy's transaction; locked after publishing (422); GET and `/:id/copy` add `cities: [{ cityCode, cityName, provinceCode, provinceName }]`.)* *(v2, decision 51: create and draft edit take **`jobRoleId`** (required; an active role, or the draft's own if it was deactivated later, else 422 at `jobRoleId`); create also takes **`createdFromTemplateId`** (optional; the template must be active, else 422 at `createdFromTemplateId`). Creating from a template adds 1 to its `usage_count` in the same transaction, right after the vacancy insert; a draft edit never changes it. After publishing, `jobRoleId` is locked like the other requirements. GET adds `jobRoleId`, `jobRoleName`, `createdFromTemplateId`.)* *(v2, decision 67: the posting fields are `jobTitle`, `jobDescription`, `keyResponsibilities`, `employmentType` (required, one of `EMPLOYMENT_TYPES`, else 400 "Choose an employment type"; also on a published edit). `deploymentLocation` is not taken: a draft body's key is stripped, a published edit with it → 422 "Locked after publishing". Create and draft edit write `deployment_location` from `cityCodes` (`@vera/shared` `deploymentLocationLine`; null without cities); a published edit never writes it.)* |
| GET | `/api/admin/vacancies/past-postings?search=` | (v2, decision 51) up to 50 non-draft vacancies, newest first (title or company contains the search) → `[{ vacancyId, jobTitle, companyName, deploymentLocation, slotsNeeded, status, postedAt, closedAt }]`, for New vacancy's list only. Registered before `/:id` |
| GET | `/api/admin/vacancies/:id/copy` | (v2, decision 51) what a past posting fills: `{ jobRoleId (null when the role is inactive), jobTitle, jobDescription, keyResponsibilities, experienceRequirement, minEducationLevel, sectionWeights, skills (active bank skills, in order) }`. **Never** company, slots, status, cap, threshold, passing score or prescreen limits |
| GET · PUT · GET / PUT / DELETE | `/api/admin/reapply-rules` · `/default` · `/companies/:companyId` | (v2, decision 52; HR and admin) `{ default, companies: [{ companyId, companyName, rule \| null }] }` · the default rule (system_setting `default_reapply_rule`, upsert) · the effective rule `{ source: company \| default, companyName, rule }` / the client's own rule (upsert) / back to the default. A rule = `{ waitValue 1–120, waitUnit month\|year, appliesTo any_failed\|not_hired_or_training_failed\|not_hired\|all_previous, countsFrom result_date\|application_date, allowEarly }` |
| GET · POST | `/api/admin/applicants/:applicantId/reapply` · `/reapply-exceptions` | (v2, decision 52; HR and admin) the applicant's clients with a finished application: `{ companyId, companyName, allowEarly, opensOn (RANK-06 under the client's current rule), pending }` · grant one early reapply `{ companyId, reason 5–500 }` → 201; 422 when the client's rule does not allow it or there is no earlier application there; 409 when one is already waiting. The next application to that client uses it (apply, invitation accept, rematch accept) |
| GET / POST | `/api/admin/job-roles` (+ `PATCH /:id` rename, `PATCH /:id/status { isActive }`) | (v2, decision 51; HR and admin) list `?status=active\|inactive\|all` → `[{ jobRoleId, name, isActive, templateCount, vacancyCount }]` by name / create `{ name }` → 201 (trimmed, 1–100, unique ignoring case → 409 "A job role with this name already exists."). No delete |
| GET / POST | `/api/admin/vacancy-templates` (+ `GET / PATCH /:id`, `PATCH /:id/status { isActive }`) | (v2, decision 51; HR and admin) list `?search=&jobRoleId=&status=` → `[{ templateId, name, jobRoleId, jobRoleName, jobRoleActive, jobDescription, keyResponsibilities, experienceRequirement, minEducationLevel, sectionWeights, skillCount, usageCount, isActive }]` / detail adds `skills: [{ skillId, name, isActive }]` / create or edit `{ jobRoleId, name, jobDescription?, keyResponsibilities?, experienceRequirement?, minEducationLevel?, sectionWeights (total 100), skillIds (1–25) }`: role active (or the template's own), skills active (or already on it), name unique per role ignoring case (409). The schema has no company, slots or status keys, so they are dropped. Template row and skills in one transaction. No delete |
| GET / POST | `/api/admin/skills` | (v2, decision 50 Part A; HR and admin) list `?search=` (name or wording) `&categoryId=&jobRoleId=&status=active\|inactive\|all&page=&pageSize=` (≤ 50) → `{ data: [{ skillId, name, categoryId, categoryName, isActive, aliases[], vacancyCount, jobTitles[], applicantCount, talentPoolCount }], meta }` (v2, 50 Part B: the counts and `jobRoleId`; summary adds `applicantsWithSkills`, `unmappedTermsToReview`) / create `{ name, categoryId \| newCategory, aliases[] }` → 201. Names and wording unique ignoring case; wording never a skill name (400 own name, 409 others); checked under `pg_advisory_xact_lock(hashtext('vera.skills_bank'))` |
| GET | `/api/admin/skills/:id/applicants?limit=5` | (v2, decision 50 Part B) `{ total, applicants: [{ applicantId, name, inTalentPool, since }] }`: applicants whose latest skills save has the skill (`applicant_skill`), most recent first. *Decision 74: `limit` 1–200 (default 5; the panel's **Show all (N)** asks for 200); 0 or above 200 → 400* |
| GET / POST | `/api/admin/skills/terms?status=new\|ignored\|mapped&search=&page=` · `POST /terms/map { term, skillId }` · `/terms/add { term, name?, categoryId \| newCategory }` · `/terms/ignore { term }` | (v2, decision 50 Part B) Review terms (`unmapped_skill_term`, most often first).<br>**map:** the display term becomes the skill's alias under the bank lock, with the 50A rules (409: a skill name / another skill's alias / this skill's own name; 422 an inactive skill).<br>**add:** a new skill (the 50A name rules).<br>**ignore.**<br>The term travels in the body. These actions change the bank only, never a version or a score. |
| POST | `/api/applicant/skills/lookup` | (v2, decision 50 Part B; applicant) `{ skills: string[] ≤ 50 }` → `[{ text, skillName \| null, via: name \| alias \| null }]` for the chip labels (MAT-06 against the active bank); nothing stored |
| GET | `/api/admin/skills/summary` · `/api/admin/skills/options?search=` | tiles `{ activeSkills, inactiveSkills, categories, vacanciesUsing, vacanciesNotLinked }` · vacancy picker: active skills `{ skillId, name, categoryId, categoryName }` ordered by category then name: **no search = all (browse, up to 500)**, a search = name or wording contains it (up to 50); `meta.truncated` |
| GET / PATCH / DELETE | `/api/admin/skills/:id` (+ `PATCH /:id/status { isActive }`) | detail + `vacancies[]` / edit (aliases = the full new list) / delete only when no vacancy and no template (decision 51) uses it (else 409 "This skill is used by N vacancies and M templates. Deactivate it instead.", naming only the non-zero counts) |
| POST | `/api/admin/skills/import/preview` · `/api/admin/skills/import` | `{ csv }` (≤ 200 KB, ≤ 1,000 rows; header `skill,category,aliases` in any order; wordings split by `;` or `\|`) → preview `{ rows: [{ line, skill, category, aliases, action: add \| add_aliases \| unchanged \| error, message? }], summary }` (nothing written) · import: the same plan rebuilt under the lock, valid rows applied in one transaction → `{ added, aliasesAdded, unchanged, skipped, categoriesAdded }` |
| GET / POST | `/api/admin/skill-categories` | `[{ categoryId, name, skillCount }]` / create `{ name }` (409 duplicate ignoring case) |
| POST | `/api/admin/vacancies/:id/{publish,close,reopen,archive,unarchive}` | status actions under a vacancy row lock (`domain/vacancyStatus.js`); publish needs weights = 100 (422); reopen `{ applicationCap? }` needs applications < cap (422); illegal transition → 409. **Archive** (S15, BR-22): refused (409) while any application is `endorsed`; otherwise closes out the vacancy in the same transaction (`domain/closeOut.js`) and the response adds `closeOut: { notSelected, standby }` counts. Close never closes out. *(Decision 40-3: archive starts from draft, closed **or filled**; a filled vacancy's close-out finds nobody, so `closeOut` is `{ 0, 0 }` and only the status changes. The web's Archive vacancies dialog calls this route once per chosen vacancy, one after another; there is no bulk route.)* *(Decision 40-5: **Unarchive**, no body, only from `archived` (else 409 "A {status} vacancy cannot be unarchived."). Under the same lock, `vacancyStatus.unarchiveStatus` picks `draft` (`posted_at` null: never published), `filled` (`countHired` ≥ slots) or `closed`, never `open`. Only `job_vacancy.status` is written (`posted_at`, `closed_at` kept): no close-out, no invitation expiry, no notice, no pool matching; no `closeOut` in the response. There is no vacancy status history table, as for the other actions.)* *(**v2, decision 59:** publish locks the company `for share` first, then the vacancy, and returns **409 "Waiting for client approval."** when the company requires client approval and the vacancy is not `approved`; archive of a pending or approved draft takes it back (reason `archived`). Reopen is not guarded.)* |
| POST | `/api/admin/vacancies/:id/send-for-approval` | (v2, decision 59) no body → the vacancy detail. Draft only (409 "Only a draft can be sent for approval."); the company must require approval (409 "This client does not approve vacancies in VERA."); not `pending` (409 "Already waiting for the client.") or `approved` (409 "The client already approved this vacancy."); at least one active client account (409 "{company} has no active client account yet. Add one in User Management."). Writes `pending`, one `sent` event and a `client_vacancy_sent` notice to every active client of the company. The vacancy detail (`GET /api/admin/vacancies/:id`) carries `clientApproval: { required, status, requestedAt, decidedAt, publishBlockedReason, sent, history: [{ action, withdrawReason, comment, createdAt, actorName, actorRole }] }`; list rows carry `requiresClientApproval`, `clientApprovalStatus`. A draft edit that changes a client-visible field of a pending / approved draft takes it back (reason `edited`); a company change after any approval event → 422 at `companyId` |
| GET | `/api/admin/vacancies/:id/ranking` | (S15, FR-END-01, RANK-03) `{ vacancy: { vacancyId, jobTitle, companyName, status, slotsNeeded, endorsementCount, committed, notifyRemaining, canNotify }, ranking: [{ rank, applicationId, applicantName, applicantType, status, appliedAt, actionDueAt, matchingScore, interviewScore, finalScore, passingScore, passed, overallRating, reused }] }`: every evaluated application of the vacancy, any status, both groups; `notifyRemaining` = endorsement count − (passed_awaiting_confirmation + for_endorsement + endorsed); `canNotify` = open, closed, or endorsing. 404 |
| ~~GET~~ | ~~`/api/admin/vacancies/:id/talent-pool-matches`~~ | *(replaced in Phase 3 by pool matching on publish, below)* |
| GET | `/api/admin/vacancies/:id/invitations` | (Phase 3, decision 17d) `{ running, poolMatchedAt, summary: { invited, skipped, failed, finishedAt } \| null, invitations: [{ invitationId, applicantName, status, matchingScore, invitedAt, dueAt, respondedAt, applicationId }] }` (this vacancy's job invitations, newest first). 404 |
| POST | `/api/admin/vacancies/:id/pool-matching` | (Phase 3) **Run pool matching again**, no body → `202 { status: "started" }`; the run happens in the background. 404 · 409 "Pool matching runs only for an open job." · 409 "Pool matching is already running for this job." (in-memory flag per vacancy, single API process). **Publish** (`POST …/publish`) starts the same run after its commit and adds `poolMatching: "started"` to its response; it never waits for svc. Run: `listPoolCandidates` (free entries, no pending row of either kind, never invited to or applied at this vacancy, BR-19 1-year company block; *v2: RANK-06 reapply rule instead, and only applicants who opted in to the talent pool, A8*) → per entry RANK-01 prescreen (fail → skipped, no svc) → svc `/match` with the source type's weights and a **15 s** timeout (error → failed) → RANK-05 threshold (below → skipped) → one transaction per invite (locks job_vacancy, stops if no longer open → applicant; re-check; `pool_invitation` kind `job_invitation`, `due_at` = now + `response_deadline_days`, stored matching; availability `invited`; `job_invitation` notice; 23505 → skipped) → summary on the vacancy + `hr_pool_matching_finished`. Leaving `open` (close, cap close, endorsing, filled, archive) expires the vacancy's pending job invitations in the same transaction (`domain/invitationExpiry.js`; rematch offers unaffected) |
| POST | `/api/admin/vacancies/:id/notify` | (S15, FR-END-03; decision 32) `{ applicationIds: uuid[] (1–50, unique), message? (10–1000; default from @vera/shared notifyMessageDefault), finalInterviewAt (ISO with offset, required, any time: no clock check), finalInterviewDetails (1–500 after trim, required) }` → `{ notified[], status: "for_endorsement", remaining }` (decision 37B); each → **`for_endorsement`** at once (HR = actor, reason "Notified for endorsement"; no `action_due_at`); notification `endorsement_notice` (information only, nothing to answer): fixed title "Selected for endorsement: {job}", HR's body + "Final interview: {date and time} (Philippine time). {details, whitespace runs folded}" (`finalInterviewLine` in `domain/notify.js`), nothing after it. Nothing else is stored. 400 validation · 404 vacancy or an application not in it · 409 vacancy not open/closed/endorsing or an application not `passed` · 422 more than the places left, or a message or final interview details naming the company (`details[0].path` = `message` / `finalInterviewDetails`). Locks job_vacancy → applications (ascending id). ***Decision 39-3 (Oct 25): Notify = the endorsement.*** *Selectable: `passed` and `for_endorsement` (accepted rematch offers, older rows; they already hold a place, so only passed rows count against the places left, checked after the lock). One transaction: one `endorsement` (sent, by HR) + one `endorsement_item` per applicant (RANK-03 rank, stored final, `client_interview_at`, `final_interview_details`), each → `endorsed` ("Endorsed to the client") → `final_interview_scheduled` ("Final interview scheduled"), ONE `endorsement_notice` each, vacancy → `endorsing` (open → its pending job invitations expire). → `200 { endorsementId, sentAt, notified, status: "final_interview_scheduled", vacancyStatus, remaining }`. 409 also for an application that is not passed / for_endorsement* |
| GET | `/api/admin/applications/:id` | full detail: profile, resume, docs, matching details, ratings, final, history; `reusableEvaluation: { sourceApplicationId, jobTitle, companyName, ratedAt } \| null` (S12, BR-21; chain-safe WSM-03 lookup: the original interview), plus `fullyVerified`, `nextStep: schedule_interview\|reuse_ratings\|null`, documents with `newUpload` and (decision 16) `attachedWhenApplying`; `resume` = **the application's own resume** (`application.resume_id`, current or archived; decision 16); (S14) `evaluation: { interviewScore, finalScore, passed, overallRating, reused } \| null`; (v2, decision 45) `employmentHistory: { jobs, totalMonths, jobCount, gaps: [{ start, end, months, note }] }` (the applicant's current rows; HR only, never in the packet); (v2, decision 44) `application.changedAfterInterview`, `application.newResumeToVerify` (computed) |
| GET | `/api/admin/applications/:id/history` | (v2, decision 44, p6; staff) `{ application, tiles: { firstUploaded, latestVersion, changes: { fields, versions }, matching: { score, state: recomputed\|frozen\|original, label } }, flags: { changedAfterInterview, newResumeToVerify, warning }, timeline: [{ versionNumber, kind, at, fileName, changedFields }], whatChanged: [{ field, label, before, now, added?, removed? }] }` |
| GET | `/api/admin/applications/:id/history/resume-url?version=first\|latest` | (v2, decision 44) a 10-minute signed link to that version's resume file (the application's applicant only; 400 for another version name) |
| GET | `/api/admin/screening` | vacancies with shortlisted counts |
| GET | `/api/admin/screening/:vacancyId` | (S12) both groups in one response: `{ vacancy, groups: { experienced, first_time }: { quota, shortlisted[], waitingPool[] }, notShortlisted: { prescreenFailed[], belowThreshold[] } }`; rows carry `locked`, `matchingScore`, `documentsVerified/Total`, `newUploads`, `pendingRequests`, `fullyVerified`, `ratingsOnFile`; HR only (company and scores shown) |
| POST | `/api/admin/screening/:vacancyId/pull-next` | `{ group }` (open decision D1) |
| PATCH | `/api/admin/resumes/:id/verification` · `/api/admin/documents/:id/verification` | (S12) `{ status: verified\|rejected, remarks? (required to reject), applicationId }`; the application must be shortlisted (409) and the file current and the applicant's (422); the first action sets `verification_started_at`. *(Decision 16: a resume must be the application's own `resume_id` (current or archived), else 422 "This is not the resume sent with this application. Refresh the page."; documents stay current-only)* |
| GET | `/api/admin/applications/:id/resume/url` · `/documents/:documentId/url` | (S12) signed URL (10 min): the application's own resume (decision 16) · the applicant's current document |
| POST | `/api/admin/applications/:id/drop` | (S12) `{ reason: failed_verification\|no_response\|other, remarks? }` → `dropped` (HR actor), pending requests cancelled, applicant notified (no company, no reason), shortlist refreshed → `{ applicationId, status, promoted[] }`; 409 when not shortlisted |
| POST / DELETE | `/api/admin/document-requests[/:id]` | create `{ applicationId, documentType (certificate, diploma, or other only, decision 29; resume and the older types refused with 400), targetDocumentId?, reason }` → due = now + `response_deadline_days`, target copy `reupload_requested`, applicant notified (requires action) / cancel a pending request (404 otherwise) |
| GET | `/api/admin/interviewers` | (S13) active HR + admin `[{ userId, fullName, role }]` for the interviewer select |
| GET | `/api/admin/interviews?vacancyId=` | (S13) open attempts (`pending_confirmation` / `confirmed`), both groups, optional vacancy filter → `[{ interviewId, applicationId, status, attemptNumber, scheduledAt, durationMinutes, meetingLink, confirmDueAt, confirmedAt, interviewerId, interviewerName, applicationStatus, applicantType, applicantName, matchingScore, vacancyId, jobTitle, companyName }]` |
| POST | `/api/admin/interviews` | (S13) schedule `{ applicationId, scheduledAt (ISO with offset, future), durationMinutes (15–240, default 30), meetingLink (https), interviewerId (active HR/admin) }` *(v2, decision 53: + `linkMode` `manual` (default; `meetingLink` https required) | `google_meet` (VERA creates the Meet link; a typed link is ignored), `reminders` (≤ 5 unique minutes 0–10080, default []). The read-only checks (shortlisted, fully verified, no ratings on file, active interviewer) run BEFORE Google and again under the locks. Meet: Google `events.insert` with `conferenceData` before the transaction → 502 `CALENDAR_UNAVAILABLE` with nothing written; a failed transaction deletes the new event. Own link while connected: the event is created after the commit, best effort (never fails the 201). The notice carries the interviewer's name and the link)* → `201` attempt 1 set at once (decision 37: status `confirmed`, `confirmed_at` null), application `shortlisted → interview_confirmed` (HR = actor, reason "Interview scheduled"), applicant notified only (`interview_scheduled`, no link, no company, nothing to answer); `confirm_due_at` (NOT NULL) = scheduledAt, no confirmation deadline. 400 validation · 404 · 409 not shortlisted / already has an interview (index `interview_one_open_per_application`) · 422 not fully verified / ratings on file (BR-21) / interviewer not active. Locks job_vacancy → application |
| GET | `/api/admin/interviews/:id` | (v2, decision 53) one live attempt for the Schedule interview page (Edit time / Approve): the list's columns + `meetingLinkSource`, `calendarEventId`, `remindersMinutes`. 404 when not live |
| POST | `/api/admin/interviews/email-preview` | (v2, decision 53; read-only) `{ mode: schedule \| edit \| approve, applicationId, scheduledAt?, durationMinutes, interviewerId?, linkMode, meetingLink? }` → `{ emailEnabled, active, subject, text, attachInvite, notice }`: the exact email (the notice wrapped by its active template, decision 55; a Meet link not yet made shows as a placeholder). Never the company |
| PATCH | `/api/admin/interviews/:id` | (S13) edit the open attempt in place (same fields minus `applicationId`; *v2, decision 53: `linkMode`, `reminders`; `assertOpen` before Google and under the locks; Meet → the event is patched (404 → a new one); Meet ↔ own link replaces the event; a changed event id meanwhile → 409 "The calendar was just updated for this interview. Reload and try again."*; `attempt_number` unchanged; also after the interview time has passed, decision 37): the status stays; `confirm_due_at` = the new time; applicant notified (`interview_rescheduled`, nothing to answer); never counts as a reschedule request. 409 once the attempt is no longer open. Locks job_vacancy → application |
| POST | `/api/admin/interviews/:id/reschedule/approve` | (Phase 4) same body as Edit time *(v2, decision 53: the event moves to the new attempt; the rescheduled row keeps its event id as history)* → `{ interviewId (new), status: "confirmed", attemptNumber, scheduledAt, confirmDueAt, applicationId, applicationStatus: "interview_confirmed" }` (decision 37): the waiting attempt → `rescheduled`; a new attempt `attempt_number + 1`, set at once (`confirmed`, `confirm_due_at` = the new time); the application stays `interview_confirmed` (an old `interview_scheduled` row moves to `interview_confirmed` through `transition()`, reason "Reschedule approved"; answer 12 superseded); applicant notified of the new time (`interview_rescheduled`, nothing to answer). 409 no request waiting / 23505 on `interview_one_open_per_application` · 422 inactive interviewer · 400 past time. Locks job_vacancy → application |
| POST | `/api/admin/interviews/:id/reschedule/decline` | (Phase 4) no body → `{ interviewId, status, applicationStatus }`: the attempt goes back to `pending_confirmation` (application `interview_scheduled`) or `confirmed` (`interview_confirmed`); the request still counts; applicant notified (`reschedule_declined`, the original time stays, nothing to answer; decision 37). 409 no request waiting. While a request waits, Edit time and Mark no-show answer 409 "Answer the reschedule request first." Locks job_vacancy → application |
| POST | `/api/admin/interviews/:id/no-show` | (S13, FR-INT-05 simplified) through the S12 drop service (`dropApplication` with an interview check under its locks): unconfirmed after the deadline or interview time → attempt `expired`, reason `no_response`; confirmed after the interview time → attempt `no_show`, reason `other` + "No-show"; application `dropped` (HR = actor), applicant notified (neutral), shortlist refilled (system) → `{ interviewId, interviewStatus, applicationId, status, promoted[] }`. 409 too early or no longer open (a confirm that won the lock). Locks job_vacancy → applicant → application |
| POST | `/api/admin/interviews/:id/reschedule` | new attempt after an applicant's reschedule request *(deferred with FR-INT-03, ROADMAP §6)* |
| GET | `/api/admin/applications/:id/evaluation` | (S14) evaluation page → `{ application: { applicationId, status, applicantType, applicantName, matchingScore, passingScore }, vacancy: { vacancyId, jobTitle, companyName }, sections: [{ sectionCode, sectionName, weight, items: [{ competencyId, competencyName }] }], interview: { interviewId, status, scheduledAt, started } \| null, evaluation: { ratings[], sectionScores, interviewScore, overallRating, matchingScore, finalScore, passingScore, passed, computedAt, reused, source: { applicationId, jobTitle, companyName, ratedAt } \| null } \| null, canEvaluate, blockedReason }`; a reused evaluation returns the original interview's ratings (read-only). HR only; 404 |
| POST | `/api/admin/applications/:id/evaluation` | (S14, FR-INT-06) `{ ratings: [{ competencyId, rating 1–5 }] }`, exactly the 15 active items (other body fields ignored; the server recomputes) *(v2, decision 54: + `profileVersion` (sha-256 hex, from GET `…/evaluation`); the ratings = every active item of the Competency Profile (15 by default). A version that differs from the current profile → **409** "The competency profile changed. Reload the form." (before the transaction, and again after the application lock under `pg_advisory_xact_lock_shared(hashtext('vera.competency_profile'))`, where the active items are re-read); with the current version, an unrated item → **400** `VALIDATION_ERROR` "Rate every item before saving.", an item outside the profile → **422** "This item is not part of the competency profile.". Each `competency_rating` row stores `competency_label` (the item's name, read in the same insert); a short insert (an item not found) → 500, never a partial evaluation)* → `201 { applicationId, status, sectionScores, interviewScore, overallRating, matchingScore, finalScore, passingScore, passed, ratingsSourceApplicationId, reused: false, interviewId, interviewStatus: "completed" }`; stores 15 `competency_rating` rows + `final_evaluation`, attempt → `completed`, `interview_confirmed → passed / did_not_pass` (HR = actor); `did_not_pass` → applicant pool + `evaluation_did_not_pass` notice. 400 validation (missing/duplicate item, rating outside 1–5) · 404 · 409 not `interview_confirmed` / attempt not confirmed / "The interview has not started yet." (`scheduled_at <= now()` in SQL) / already evaluated (incl. 23505 on `final_evaluation_application_id_key` or `competency_rating_application_id_competency_id_key`) · 422 not the 15 active items *(v2, decision 54: see the 409 / 400 / 422 split above)*. Locks job_vacancy → applicant → application |
| POST | `/api/admin/applications/:id/evaluation/reuse` | (S14, FR-INT-08, BR-21) no body: shortlisted + fully verified → the original interview's 15 ratings × this vacancy's section weights (WSM-03) → `201` same shape with `reused: true` and `ratingsSourceApplicationId` = the original interview (chain-safe); no rating rows, no attempt; `shortlisted → passed / did_not_pass`, same pool entry and notice. 404 · 409 not shortlisted / already evaluated · 422 no earlier evaluation, not fully verified, or the source lacks a rating *(v2, decision 54 (Q31): the source interview's OWN ratings are scored, grouped by the section each item was rated in (`listSourceRatings` → `buildReusedEvaluation`, WSM-03), never the active profile; the only 422 left is "The earlier evaluation has no rating in section X.")*. Locks job_vacancy → applicant → application |
| GET | `/api/admin/endorsements` | (S16) vacancies that reached endorsement (someone for_endorsement, endorsed, or hired, or the vacancy endorsing/filled) → `[{ vacancyId, jobTitle, companyName, status, slotsNeeded, endorsementCount, forEndorsement, endorsed, hired }]`. *Decision 39-3: listed when someone is with the client or hired (or the vacancy is endorsing / filled); no `forEndorsement` field* |
| GET | `/api/admin/endorsements/:vacancyId` | (S16) `{ vacancy: { …, hiredCount, passedCount }, candidates: [for_endorsement rows in RANK-03 order with rank and scores], endorsements: [{ endorsementId, sentAt, items: [{ itemId, applicationId, applicantName, applicantType, status, rank, finalScore, outcome, clientInterviewAt, outcomeRemarks, outcomeRecordedAt, rematchStatus, rematchJobTitle, rematchCompanyName }] }] }` (S17: the latest rematch offer made from the item's pool entry, or nulls). *Decision 37C, Oct 24: items whose application is `not_hired` or `training_failed` are left out (the history stays in the database); a batch with no item left is still listed with `items: []` (Printable page). The rematch fields are therefore null on every listed item; the latest offer shows on the Applicant Pool row.* *Decision 39-3: `{ vacancy, endorsements }` only (no `candidates`); removed (archived) items are left out too.* 404 |
| GET | `/api/admin/endorsements/print/:endorsementId` | (S16) printable endorsement (HR document for the client): `{ endorsementId, sentAt, sentBy, vacancy, company: { companyName, contactPersonName, contactEmail }, candidates: [{ rank, fullName, email, contactNumber, age, gender, educationLevel, address, applicantType, matchedSkills, matchingScore, interviewScore, finalScore, overallRating, outcome }] }`. 404 |
| ~~POST~~ | ~~`/api/admin/endorsements`~~ | ***Removed by decision 39-3 (Oct 25): 404; Notify creates each batch.*** *Before:* (S16, FR-END-05/06; decision 32) `{ vacancyId, finalInterviewAt (ISO with offset, required, no clock check), finalInterviewDetails (1–500, required), acknowledgeChange? (boolean, default false) }` → `201 { endorsementId, sentAt, endorsed[], standby[], vacancyStatus: "endorsing", finalInterviewAt, timeChanged[], firstNotice[] }`: every `for_endorsement` application gets an item (RANK-03 rank, stored final, outcome pending, `client_interview_at`, `final_interview_details` as typed) → `endorsed` (HR, reason "Endorsed to the client", "Sent to the employer" notice) → `final_interview_scheduled` (HR, reason "Final interview scheduled"; same transaction, same `changed_at`, next `history_id`); schedule notice from the applicant's latest Notify message (`scheduleNoticeFor`; decision 37B: `endorsement_notice`, matched by its final line, or an old `passed_confirm_endorsement`): exactly this final interview → none; another one → `final_interview_rescheduled` (listed in `timeChanged`); none → `final_interview_scheduled` (listed in `firstNotice`, e.g. an accepted rematch). Remaining `passed` → `standby` + pool (system, reason "endorsement created: not included"); vacancy → `endorsing`; endorsement status `sent` (no email/PDF/XLSX: printable page). 400 validation · 404 · **409 `FINAL_INTERVIEW_CHANGED`** `details: [{ applicationId }]` when someone's message announced another final interview and `acknowledgeChange` is not true (nothing written) · 409 vacancy draft/filled/archived, a race, or 23505 on `endorsement_item_application_id_key` · 422 nobody for_endorsement ("Nobody to endorse yet: notify passed applicants first."), or details naming the company (checked before the transaction). Locks job_vacancy → applicants → applications (ascending) |
| POST | `/api/admin/endorsement-items/:id/remove` | (decision 39-3) `{ reason: 5–500 after trim }` → `{ itemId, applicationId, status: "archived" }`: only at the final interview, `final_interview_scheduled → archived` (HR = actor, reason in the status history only); the item keeps outcome `pending` with `outcome_remarks` "Removed from endorsement"; neutral (no pool entry, no company block, no rematch); notice `endorsement_removed` "Application closed: {job}"; the row leaves Outcomes; the place counts again for Notify. 400 validation · 403 applicants · 404 unknown item · 409 any other status or an outcome already recorded. Locks job_vacancy → applicant → application |
| ~~POST~~ | ~~`/api/admin/applications/:id/remove-from-endorsement`~~ | ***Removed by decision 39-3 (Oct 25): 404 (replaced by the item route above).*** *Before:* (decision 37Bt` | (decision 37B) `{ reason: 5–500 after trim }` → `{ applicationId, status: "archived" }`: `for_endorsement → archived` (HR = actor, status reason "Removed from endorsement: {reason}", HR only); neutral: no pool entry, no company block; applicant notified `endorsement_removed` ("Application closed: {job}", never the reason or the company); the place counts again for Notify. 400 validation · 403 applicants · 404 · 409 any other status. Locks job_vacancy → application |
| ~~POST~~ | ~~`/api/admin/endorsements/:id/send`~~ · ~~`/:id/files`~~ | *(deferred: no email, PDF, or XLSX during the sprint, ROADMAP §6; the printable page replaces them)* |
| POST | `/api/admin/endorsement-items/:id/final-interview` | (Phase 2, decision 14) `{ scheduledAt (ISO with offset, any time: no clock check), details? (≤ 500) }` → `{ itemId, applicationId, status: "final_interview_scheduled", finalInterviewAt, rescheduled }`. endorsed → `final_interview_scheduled` (HR, "Final interview scheduled") + `final_interview_scheduled` notice; already scheduled → time/details updated, no move, `final_interview_rescheduled` notice. Stores `endorsement_item.client_interview_at` and `final_interview_details`. 422 details naming the company (Notify's rule); 409 any other status or a recorded outcome; 404. Locks job_vacancy → applicant → application |
| POST | `/api/admin/endorsement-items/:id/advance` | (Decision 37C, Oct 24; replaces `/for-hiring`, removed → 404) `{ to: for_training \| for_requirements \| for_orientation }` (zod; anything else 400 "Choose the next stage.") → `{ itemId, applicationId, status }`. One stage forward only (`NEXT_CLIENT_STAGE`): `final_interview_scheduled → for_training` (HR, "Proceeds after the final interview"), `for_training → for_requirements` ("Training passed"), `for_requirements → for_orientation` ("Requirements completed"), each with its notice; a skipped or backward move, a wrong status or a recorded outcome → 409 "This applicant is not at the step before that stage. Refresh the page.". 404 unknown item; applicant 403. Locks job_vacancy → applicant → application |
| GET | `/api/admin/applications/:id/packet` | (Phase 2, decision 21; *decision 33, Oct 20: by application id from the Ranking tab, replaces `/endorsement-items/:id/packet`, which is removed*) Allowed only when the application has a `final_evaluation` with `passed = true` (final ≥ passing) and its status is in `PACKET_STATUSES` (`@vera/shared`: passed, passed_awaiting_confirmation, for_endorsement, endorsed, final_interview_scheduled, for_hiring, for_training, for_requirements, for_orientation (decision 37C), hired, not_hired); otherwise 409 ("This applicant has no evaluation for a packet." / "Only an applicant who passed the assessment can get an endorsement packet."). Same content and sources as before (own interview score, ratings source, `application.resume_id`) → `application/pdf` attachment `<LastName>_<FirstName>_<JobTitle>_Endorsement.pdf`, `Cache-Control: no-store`, `Access-Control-Expose-Headers: Content-Disposition`. One merged PDF (pdf-lib): cover (agency, name, position, agency interview date, 15 source ratings under the section headings, own interview score; *Oct 19, decision 25:* no section scores, section weights, formula, rating legend, or footer; no matching, final, rank, company) + the application's own resume. Built on request, never stored. 400 bad id; 404 unknown application; 409 no evaluation, not passed / status outside the list, no resume file, or an unreadable resume PDF; applicant 403 |
| GET | `/api/admin/applications/:id/score-sheet` | (v2, decision 56, p11; HR and admin, A16: internal, the client's name shows; applicants 403) → `{ applicationId, applicantId, vacancyId, agencyName, title, sheetNumber ("CS-" + the first 8 hex digits of the id), printedAt, applicant: { fullName, firstName, lastName, position, client, mobile, email, hasPhoto }, interview: { scheduledAt, interviewerName } \| null (the ratings source's completed attempt), version: { versionNumber, recordedAt, cutoffAt, cutoffKind: interview \| evaluation, afterCutoff, label }, workExperience: { jobs: [{ company, position, startMonth, endMonth, period, reason, reasonDetail }], totalMonths, total, asOfMonth }, matchedSkills, sections: [{ sectionCode, sectionName, weight, average (1 dp, display only), score (stored section_scores), items: [{ competencyId, label (competency_label), rating }] }], scores: { matching, interview, final, passingScore, passed } (stored), reused: { sourceApplicationId, jobTitle, companyName, note } \| null, signatures }`. **Version (owner, audit M8):** cutoff = `min(interview_schedule.created_at)` of the application, else `final_evaluation.computed_at` (reused ratings, an accepted rematch offer); the latest `applicant_data_version` at or before it; none that old → v1 with "Version 1 (recorded after the interview / evaluation)"; none at all → the live rows ("Current data (no data version on file)"). Nothing is recomputed; the photo path never leaves the server (the page uses `/applicants/:applicantId/photo/url`). Read-only; any status. 400 bad id · 404 · 409 "This application has no evaluation yet." |
| GET | `/api/admin/applications/:id/score-sheet.pdf` | (v2, decision 56) the same content as `application/pdf` (pdf-lib, A4, Helvetica; the packet's `safeText`: WinAnsi only, a character outside it prints "?"), attachment `<LastName>_<FirstName>_<JobTitle>_ScoreSheet.pdf`, `Cache-Control: no-store`, `Access-Control-Expose-Headers: Content-Disposition`; the photo top-right (a missing or failed photo never blocks); built on request, never stored. Same errors |
| PATCH | `/api/admin/endorsement-items/:id/outcome` | (S16, FR-END-07/09; *decision 37C, Oct 24: `hired` (Deployed) only from `for_orientation` or an old `for_hiring` row, else 409 "Move the applicant through training, requirements and orientation first."; `not_hired` also from for_training / for_requirements / for_orientation with reason "Client decision: not hired during training" / "… at the requirements step" / "… at orientation"*; Phase 2: `not_hired` from endorsed / final_interview_scheduled / for_hiring with reason "Client declined before the final interview" / "Did not proceed after the final interview" / "Client decision: not hired"; `clientInterviewAt` removed, ignored if sent) `{ outcome: hired \| not_hired, remarks? (≤ 500) }` → `{ itemId, applicationId, outcome, status, vacancyStatus, closeOut: { notSelected, standby } \| null }`. hired → `hired` (HR); not_hired → `not_hired` (HR) + pool `not_hired`; the hire that makes the vacancy's hired count = `slots_needed` sets the vacancy `filled` and runs `closeOutVacancy(…, "filled")` in the same transaction (endorsed still pending → standby, item remarks "vacancy filled"). 400 · 404 · 409 second decision or the application moved. Locks job_vacancy → this applicant + every close-out applicant (one statement, ascending) → the application. **S17:** after a not_hired commit the automatic rematch runs outside the transaction and the response adds `rematch: { status: "offered", offerId, jobTitle, companyName } \| { status: "no_match" } \| { status: "failed" }` (failed = any error, logged with ids only; the not_hired stays committed). The hired response has no `rematch` field |
| POST | `/api/admin/endorsement-items/:id/training-failed` | (S16, FR-END-08, TC-82; *decision 37C, Oct 24: by endorsement item and only at For training; replaces `/applications/:id/training-failed`, removed → 404*) no body → `{ itemId, applicationId, status: "training_failed" }`. `for_training → training_failed` (HR, "Training failed"), item outcome `not_hired` with remarks "Training failed" (recorded by HR), pool `training_failed`, notice `training_failed`; no rematch. 404 unknown item · 409 not at For training (hired included: Deployed is final) or outcome recorded. Locks job_vacancy → applicant → application |
| ~~PUT~~ | ~~`/api/admin/applications/:id/post-hiring`~~ · ~~`.../post-hiring/send`~~ | *(cut, decided Oct 10: ROADMAP cut #2)* |
| GET | `/api/admin/pool` | (S17, FR-POOL-01 minimal) active pool entries of applicants with no ongoing or hired application → `[{ talentPoolId, poolReason, availability, addedAt, sourceApplicationId, applicantName, sourceJobTitle, sourceCompanyName, offerStatus, offerKind, offerJobTitle, offerCompanyName, offeredAt }]` (latest offer or invitation, or nulls). *(Phase 3, decision 18: optional `?tab=waiting \| client` filters by `POOL_TABS` reasons; unknown tab → 400; no tab = all)* *(Decision 37D: optional `?q=` (trimmed, ≤ 100, blank = no filter) matches the name or email, case-insensitive, `%` `_` `\` escaped like Applicant Management; each row adds `userId`, `email`, `accountStatus`, `deactivationReason` (HR's reason, only while inactive). Inactive entries (availability `unavailable`) are listed on both tabs like any other; staff only.)* *(Decision 39-4: `deactivationReason` is read from `user_account.deactivation_reason`, no longer `talent_pool.remarks`; the pool shows it read-only.)* |
| ~~PATCH~~ | ~~`/api/admin/pool/:talentPoolId/account`~~ | ***Removed by decision 39-4 (Oct 25): 404; replaced by `PATCH /api/admin/applicants/:applicantId/account`.** Before:* (decision 37D; HR and admin) `{ accountStatus: "active" \| "inactive", reason? }` (reason 5–500 required for inactive) → deactivate `{ talentPoolId, accountStatus: "inactive", expiredOffers, signInBlocked }`: one transaction under the applicant lock: the entry still active and the applicant free (else 409), the entry's pending job offer or invitation → `expired` (no notice), availability `unavailable`, `remarks` = reason, `user_account.account_status = inactive`; then the Supabase ban (`lib/signIn.js`; a failure → `signInBlocked: false`, logged with ids). Activate `{ talentPoolId, accountStatus: "active", signInBlocked: false }`: unban first (502 "Could not unblock sign-in. Try again." changes nothing), then availability `available`, remarks null, account active. 400 validation · 403 applicants · 404 unknown or closed entry · 409 entry replaced / ongoing or hired application. Pool matching (`listPoolCandidates`, the invite re-check) and the rematch skip an inactive account |
| ~~GET~~ | ~~`/api/admin/talent-pool`~~ · ~~POST `/api/admin/talent-pool/:id/invite`~~ · ~~PATCH `/api/admin/talent-pool/:id`~~ | *(replaced by `GET /api/admin/pool` in S17; invitations and availability edits deferred, ROADMAP §6)* |
| ~~POST~~ | ~~`/api/admin/applications/:id/rematch`~~ | ***Removed by decision 39-2 (Oct 25): 404.** The same scan runs only from the not_hired hook (`runRematchAfterNotHired`). Before:* (S17, BR-23) **Run rematch again** for a not_hired application, no body (*decision 37C: started from the Applicant Pool → Returned by Client row with the entry's `sourceApplicationId`*). 404 · 409 not not_hired, its pool entry no longer active, applicant not free (BR-17), or an offer already pending (all before any svc call). Scan (prescreen, svc /match per vacancy with no transaction, RANK-02, WSM-01/03, FIN-01, RANK-04) → `200 { status: "offered", offerId, vacancyId, jobTitle, companyName, matchingScore, interviewScore, finalScore, dueAt } \| { status: "no_match" }`; the offer is one transaction under the applicant lock (`pool_invitation` pending, `invited_by` null, `due_at` = now + `response_deadline_days`; availability `invited`; `rematch_offer` + `hr_rematch_offered`). svc down → 503. 23505 → 409 only for `pool_invitation_one_pending`, `pool_invitation_talent_pool_id_job_vacancy_id_key`. Same function as the not_hired hook |
| ~~GET / POST~~ | ~~`/api/admin/rematch…`~~ (suggestions, offer/skip, rescan) | *(replaced in S17 by the automatic offer and Run rematch again, PRD BR-23 sprint note)* |
| GET | `/api/admin/applicants` | (S18, FR-ADM-02) `?search=` (trimmed, ≤ 100; name or email contains, case-insensitive; `%` `_` `\` escaped) `&status=` (a key of `APPLICANT_FILTERS`; unknown → 400) `&page=` (≥ 1) `&pageSize=` (default 20, values above 50 clamped to 50, not refused) → `{ data: [{ applicantId, applicantName, email, applicationId, status, jobTitle, companyName, lastUpdate }], meta: { page, pageSize, total } }`. Current application = the ongoing or hired one, else the latest by `updated_at` (nulls when the applicant never applied). `applicantPool` filters with the same condition as `GET /api/admin/pool`. Order: last update desc, applicant id. Staff only (company shown). *(Decision 39-4: each row adds `accountStatus` and `deactivationReason` (HR's reason; null while active).)* *(v2, decision 48: each row adds `photoUrl` (signed, or null); the same on the pool, interviews, ranking, screening, Outcomes and printable-endorsement rows.)* *(**Decision 74:** no page uses it as Applicant Management any more; the board does ("Not applied to a job", "Other jobs"), and `check-s18` / `check-p3`. `&notApplied=true` (only "true"; anything else 400) = no application on a vacancy in `BOARD_VACANCY_STATUSES` (open, closed, endorsing, filled; `$6` statuses, `$7` flag; limit / offset `$8` / `$9`). Each row adds `vacancyId` and `vacancyStatus` (the current application's vacancy, or null). The current application: ongoing or hired first, then — new — one on a listed vacancy, then the latest by `updated_at`; the tile filters, which only match ongoing / hired statuses, are unchanged.)* *(**Item 80, Dec 16, 2026:** also User Management → Applicant accounts. `&account=active\|inactive` (`$8::public.account_status`, `user_account.account_status`) and `&hasApplication=true\|false` (`$9::boolean`: true = the current application is filled, i.e. any application at all; false = never applied; not the same as `notApplied`); only those values, anything else (an empty value, another case) 400 before any read; absent = no filter. Limit / offset are now `$10` / `$11`. No new row key; order unchanged. Setup-only accounts (no `applicant` row) are not listed.)* |
| GET | `/api/admin/applicants/:applicantId/photo/url` | (v2, decision 48; HR and admin) `{ url }` or null; 404 unknown applicant. Used by the review sheet and the evaluation page header (lists carry `photoUrl` themselves) |
| PATCH | `/api/admin/applicants/:applicantId/account` | (decision 39-4, Oct 25; HR and admin; replaces `/api/admin/pool/:talentPoolId/account`) `{ accountStatus: "active" \| "inactive", reason? }` (reason trimmed, 5–500, required for inactive). **Deactivate** → `{ applicantId, accountStatus: "inactive", closedApplication: { applicationId, from } \| null, expiredOffers, signInBlocked }`: one HR transaction (`withTransaction`), the svc never called; locks job_vacancy of the ongoing application (if any) → applicant → application, re-reads the ongoing application under the lock (changed meanwhile → 409 "This applicant's application changed meanwhile. Refresh the page."). The ongoing application (any `APPLICATION_OUTCOME.ONGOING` status) → `archived` with reason "Account deactivated" (HR actor; no pool entry, no company block, no rematch, no notice); its live interviews → `cancelled`, pending document requests withdrawn; waiting_pool / shortlisted / interview_* → `refreshShortlist` (system moves); with the client → the endorsement item keeps outcome `pending` with `outcome_remarks` "Account deactivated". A `hired` (Deployed) application is not touched. The active pool entry (if any): pending job offer or invitation → `expired`, availability `unavailable`. `user_account.account_status = inactive`, `deactivation_reason = reason`; after the commit the Supabase ban (`lib/signIn.js`; a failure → `signInBlocked: false`, logged with ids). **Activate** → `{ applicantId, accountStatus: "active", signInBlocked: false }`: unban first (502 "Could not unblock sign-in. Try again." changes nothing), then active, reason null, an `unavailable` pool entry → `available`; nothing else restored. 400 validation · 403 applicants · 404 "Applicant not found." |
| ~~GET~~ | ~~`/api/admin/applicants/:id`~~ · ~~`/:id/resume/url`~~ · ~~`/:id/documents/:documentId/url`~~ · ~~`/:id/documents.zip`~~ | *(applicant detail cut, ROADMAP cut #1; ZIP deferred, ROADMAP §6)* |
| GET / PATCH | `/api/admin/settings` | deadlines and defaults *(not built; the values are seeded in `system_setting`. v2's System Settings page uses `/api/admin/job-roles`, `/api/admin/vacancy-templates`, `/api/admin/reapply-rules`, `/api/admin/integrations/google` and `/api/admin/interview-defaults`)* |
| GET | `/api/admin/integrations/google` | (v2, decision 53; HR and admin) `{ configured, missingKeys (env NAMES only), state: connected \| reconnect_needed \| not_connected, accountEmail, calendarId, connectedAt, connectedByName, expiresAround (connected_at + 7 days, Testing mode), lastOkAt, lastError (short code), settings { autoMeet, inviteWithNotice, addInterviewerGuest }, defaultDurationMinutes, defaultReminders, emailEnabled }`; never the token |
| POST · DELETE | `/api/admin/integrations/google/connect` · `/api/admin/integrations/google` | (v2, decision 53; **A**) connect → `{ url }` (Google's consent page: scopes `openid email …/auth/calendar.events`, `access_type=offline`, `prompt=consent`, a one-time `state` + PKCE S256; 409 naming the missing env keys when not set up) · disconnect: revoke at Google (best effort) and delete the row → `{ disconnected }` |
| GET | `/api/admin/integrations/google/callback` | (v2, decision 53) Google's redirect, **mounted before the admin area** (no bearer token): rate-limited 10 / min per address; the one-time state (10 min, in memory, minted for an authenticated admin) is checked first; the admin is re-read; the code is exchanged with the PKCE verifier; refused without a refresh token, the calendar permission or a verified email. Always a 302 to `{WEB_ORIGIN}/admin/settings?tab=calendar&calendar=connected` or `…&calendar=error&reason=state_expired \| access_denied \| not_admin \| exchange_failed \| no_refresh_token \| calendar_permission_missing \| email_missing \| too_many_attempts \| bad_request \| failed` |
| PUT · POST | `/api/admin/integrations/google/settings` · `/test-invite` | (v2, decision 53; HR and admin) `{ autoMeet, inviteWithNotice, addInterviewerGuest }` (booleans; merged into `calendar_settings`) · a 15-minute event tomorrow 9:00 PH, the signed-in staff member as the guest (`sendUpdates=all`), Meet when `autoMeet` → `{ eventLink, meetLink, sentTo }`; 502 `CALENDAR_UNAVAILABLE` when not connected / reconnect needed / unreachable |
| PUT | `/api/admin/interview-defaults` | (v2, decision 53; HR and admin) `{ defaultDurationMinutes 15–240, reminders ≤ 5 unique 0–10080 }` → one transaction: `calendar_settings.defaultDurationMinutes` (merged) + `interview_default_reminders` (stored largest first) |
| GET | `/api/admin/email-templates` | (v2, decision 55; HR and admin) the 27 applicant email types in `APPLICANT_EMAIL_TYPES` order → `[{ templateKey, label, subject, body, isActive, isDefault, updatedAt, updatedByName }]` |
| PUT · POST | `/api/admin/email-templates/:key` · `/:key/reset` | (v2, decision 55; HR and admin) `{ subject 1–200, body 1–5000 }`. Only `{title} {message} {first_name} {link}` plus the type's detail placeholders (decision 73: `emailPlaceholdersFor(key)` from `EMAIL_DETAIL_PLACEHOLDERS`: `{job_title}` every type, `{interview_time}`, `{meeting_link}`, `{interviewer}`, `{document_name}`, `{response_deadline}` for their types; another type's → "{x} is not available in this email."); `{message}` is optional (decision 73; the editor warns, the API does not refuse); never `{client_name}` (`emailTemplateErrors(draft, key)` in `@vera/shared`: 400 `VALIDATION_ERROR` with `details[{ path, message }]`); unknown key 404 · reset → `DEFAULT_EMAIL_TEMPLATE`. Each write is one transaction (`select … for update`) with one `audit_log` row (area `email_template`, `template_updated` / `template_reset`, before / after `{ subject, body }`). No change = nothing written |
| PATCH | `/api/admin/email-templates/:key/status` | (v2, decision 55; HR and admin) `{ isActive }` → the template + `pendingNotSent`: the emails of that type still pending, which the worker then marks `not_required` (never sent); audit `template_turned_on` / `template_turned_off` |
| POST | `/api/admin/email-templates/:key/preview` | (v2, decision 55; HR and admin) the draft `{ subject, body, footer? }` (validated like PUT; a `footer` draft like the footer PUT) → `{ subject, text }`. It is the type's real notice (`messageFor` with sample values, first name "Juan", link `{WEB_ORIGIN}` + the type's link path: `/applicant/documents` for `document_requested`, else `/applicant`; item 65; decision 73: the type's detail placeholders filled from the same sample values by `emailDetails`) through `renderEmail`, with the footer draft or else the saved footer (the default when none). Read-only |
| GET · PUT · POST | `/api/admin/email-footer` · `/api/admin/email-footer` · `/api/admin/email-footer/reset` | (v2, item 65; HR and admin; applicants and clients 403) the footer under every applicant email, `system_setting` `email_footer` (a jsonb string; none saved = `EMAIL_FOOTER` from `@vera/shared`) · GET → `{ footer, isDefault, updatedAt, updatedByName }` (nulls when none is saved) · PUT `{ footer }`: trimmed, 1–500, plain text (any `{word}` refused), never `{client_name}` (`emailFooterErrors`; 400 `VALIDATION_ERROR` with `details[{ path: "footer", message }]`); upsert · reset (Restore default): the row is deleted. Each is one transaction (the row `select … for update` when it exists) with one `audit_log` row (area `email_template`, entity `email_footer`, `footer_updated` / `footer_reset`, before / after `{ footer }`); no change = nothing written. Each answer = the GET shape + `changed` |
| GET | `/api/admin/email-log` | (v2, decision 55; HR and admin) `?status=pending\|sent\|failed\|expired&from&to` (YYYY-MM-DD, Philippine calendar days; a bad date or from > to → 400) `&vacancyId&applicationId&q` (name or email; `%` `_` `\` escaped) `&page&pageSize` (20, max 50) → `{ data: [{ notificationId, createdAt, sentAt, applicantName, email, jobTitle, title, delivery, attempts, errorCode }], meta }`. Only emailed notices (`email_status` pending / sent / failed); Expired = failed + "expired before sending"; newest first; never the message or the company |
| GET | `/api/admin/email-log/export.csv` | (v2, decision 55; HR and admin) the same filters, no paging, ≤ 5,000 rows → `text/csv` `vera-email-log-YYYY-MM-DD.csv`, `Cache-Control: no-store`. Columns: Created · Sent · Applicant · Job · Update · Delivery · Attempts · Error (PH `YYYY-MM-DD HH:MM`; **no Email column**, owner). UTF-8 BOM, every cell quoted, a leading `'` before `=` `+` `-` `@`, tab or CR (`lib/csv.js`) |
| GET | `/api/admin/reports` | (v2, decision 57; HR and admin, read-only) `?type=endorsed\|prospect_pool\|hires\|applications&from&to` (YYYY-MM-DD, Philippine calendar days, required, from ≤ to) `&companyId&jobRoleId` (uuid or `none` = No job role) `&cityCode` (10-digit PSGC or `none` = No city on profile; the applicant's city) `&groupBy=jobRole\|client\|city\|month&columns=` (comma list of jobRole, client, endorsed, prospectPool, hired, avgFinal, applications; jobRole / client split the rows) → `{ data: { tiles: { endorsed, prospectPool, hired, hiredPercent, avgFinal }, chart: [{ jobRoleId, jobRole, endorsed, prospectPool }], rows: [{ <group fields>, endorsed, prospectPool, hired, applications, avgFinal }], totals } }`. Six queries (the 4 types grouped as asked + endorsed and pool by job role for the chart), whitelisted SQL per type (DATABASE_SCHEMA §6.8), every value a parameter; anything else → 400; an unknown id → empty results. Avg final = stored final scores of the scored endorsed items, 2 dp from the sums; `hiredPercent` whole percent, may exceed 100; null when nothing is endorsed |
| GET | `/api/admin/reports/export.csv` | (v2, decision 57; HR and admin) the same query → `text/csv` `vera-report-<type>-<from>-to-<to>.csv`, `Cache-Control: no-store`: the group (+ split) columns and the shown measures, then a **Total** row; empty groups named ("No job role", "No client", "No city on profile"), Month as `YYYY-MM`, the average with 2 decimals. `lib/csv.js` (BOM, quoted cells, formula guard). No applicant name, email, contact number or address (the SQL selects none) |
| GET | `/api/admin/reports/deployed` | (v2, decision 64; HR and admin; applicants and clients 403) the same query (validated by the same zod schema; `type`, `groupBy`, `columns` ignored) → `{ data: { rows: [{ applicantName, jobTitle, client, deployedOn }], total } }`: every application the Deployed count counts (`reportBase(hires)`: the same FROM, WHERE and values; DATABASE_SCHEMA §6.8), newest deployment first, no cap; `deployedOn` = the Philippine day `YYYY-MM-DD`; `total = rows.length` = the Deployed tile for the same filters. The only report route with applicant names (full name only) |
| GET | `/api/admin/reports/deployed.csv` | (v2, decision 64; HR and admin) the same list → `text/csv` `vera-deployed-applicants-<from>-to-<to>.csv`, `Cache-Control: no-store`: Applicant · Job title · Client · Deployed on ("Dec 5, 2026"), every row, no Total row. `lib/csv.js` (UTF-8 BOM, quoted cells, formula guard) |
| GET | `/api/admin/board` | (v2, decision 58; HR and admin, read-only; applicants 403) `?vacancyId&companyId` (uuid) `&cityCode` (10-digit PSGC; the applicant's city) → `{ data: { vacancy: { vacancyId, jobTitle, companyId, companyName, status, slotsNeeded, hiredCount } \| null, vacancies: [{ vacancyId, jobTitle, companyId, companyName, status }], clients: [{ companyId, companyName }], cities: [{ code, name }], applicantCount, columns: [{ id, count, cards }] } }`. One vacancy: without `vacancyId` the newest open one (of `companyId` when given), else the newest open / closed / endorsing / filled one, else `vacancy: null`; a draft, archived or unknown `vacancyId` → 404. Columns = `@vera/shared` `BOARD_COLUMNS` (Closed last). Card: `applicationId, applicantName, photoUrl, applicantType, appliedAt, status, matchingScore, finalScore, nextStep, interview { interviewId, status, scheduledAt, confirmDueAt } \| null, itemId, badges { belowThreshold, prescreenFailed, newResumeToVerify, changedAfterInterview, docsVerified, docsRequested, inviteSent, awaitingClient }`; no email, phone, address, city, reasons, remarks or message bodies. Two parameterized queries. **Moves have no route of their own:** `apps/web/src/features/board/moves.js` maps each allowed move to an existing route (`/endorsement-items/:id/advance \| outcome \| remove \| training-failed`, `/vacancies/:id/notify`, `/applications/:id/drop`, `/interviews/:id/no-show`, and the Schedule interview / review sheet / evaluation pages); the server decides through `transition()`. *Decision 74 (staff only): each card adds `applicantId`, `email`, `lastUpdate` (the application's `updated_at`), `accountStatus`, `deactivationReason` (null while active) and `currentApplication` (`{ status, jobTitle }` of the applicant's ongoing or hired application on any vacancy, `$2` = `BLOCKS_APPLYING_STATUSES`, or null); still no phone, address, city, status reasons, remarks or message bodies. The cards' account menu uses `PATCH /api/admin/applicants/:applicantId/account` and the early-reapply routes* *Item 81 (Dec 16, 2026; no API change): the web asks only `?vacancyId=<the endorsement page's vacancy>` (the Board view of `/admin/endorsements/:vacancyId`) and shows only the endorsement columns, a Closed card only when it has an `itemId`; `companyId`, `cityCode`, the default vacancy, `vacancies`, `clients`, `cities` and `applicantCount` stay in the API but the web no longer uses them. `GET /api/admin/applicants?notApplied=true` (decision 74) is likewise no longer called by the web* |
| GET | `/api/admin/users` | **A** (Phase 4, decision 19) staff accounts only → `[{ userId, email, fullName, role, accountStatus, createdAt, lastSignInAt, isSelf }]` (last sign-in from `auth.users`) |
| POST | `/api/admin/users` | **A** `{ email, fullName (1–120), temporaryPassword (FR-AUTH-02, `PASSWORD_PATTERN`) }` → `201 { userId, email, fullName, role: "hr", accountStatus: "active" }`: Supabase `auth.admin.createUser` (confirmed, `app_metadata.vera_role = hr`), the trigger's `user_account` row gets `created_by`. 409 "An account with this email already exists." (VERA pre-check or Supabase) · 400 · 502 other Supabase errors (logged without email or password). The password is never stored, logged, or returned |
| PATCH | `/api/admin/users/:id` | **A** (Oct 19, decision 22) `{ fullName? (1–120), password? (FR-AUTH-02) }`, at least one; any other key (e.g. `email`) → 400 → `{ userId, email, fullName, role, accountStatus, createdAt, isSelf, passwordChanged }`. Any staff account, the caller's own included. Supabase `auth.admin.updateUserById` first (`password`, `user_metadata.full_name`): `weak_password` → 400, other errors → 502 with nothing changed (logged with the user id only); then `user_account.full_name`. 404 not a staff account. The email never changes; the password is never stored, logged, or returned |
| PATCH | `/api/admin/users/:id/status` | **A** `{ accountStatus: active \| inactive }` → `{ userId, accountStatus, signInBlocked }`. 404 not a staff account · 409 "You cannot deactivate your own account." · 409 "Keep at least one active admin." (checked under a lock on the active admin rows). Deactivate: status first, then the Supabase ban (`ban_duration` 876000h; a failed ban → `signInBlocked: false`, pressing again retries). Activate: Supabase unban first (failure → 502, nothing changed), then the status |
| GET | `/api/admin/client-accounts` | (v2, decision 59; **HR and admin**) `?companyId=` → `[{ userId, email, fullName, companyId, companyName, accountStatus, createdAt, lastSignInAt }]` (role client with a `company_user` row only) |
| POST | `/api/admin/client-accounts` | (HR and admin) `{ companyId, email, fullName (1–120), password (FR-AUTH-02) }`, strict → `201`. Supabase `createUser` (confirmed, `app_metadata.vera_role = client`), then one transaction (`user_account` + `company_user`). 404 company · 409 email taken · 502 Supabase. A failed transaction deletes the auth user again; if that also fails, `CLIENT_ACCOUNT_ORPHAN` (ids only) is logged and the half-made account is refused everywhere (USER_GUIDE §7). The password is never stored, logged or returned |
| PATCH | `/api/admin/client-accounts/:id` | (HR and admin) `{ fullName?, password? }` (decision 22 rules; never the email or the company) |
| PATCH | `/api/admin/client-accounts/:id/status` | (HR and admin) `{ accountStatus }` → `{ userId, accountStatus, signInBlocked }` (the staff order: deactivate = status then ban; activate = unban then status) |

### 6.4 Client (`requireRole('client')` + `requireClientCompany`; v2, decision 59)

Every query is scoped to the client's own company (`company_user`, never the request). Another company's vacancy, one never sent or taken back (`not_sent`) and an archived one → **404**. A client account without its `company_user` row → 403 "This client account is not linked to a company. Contact the agency.". Staff and applicants → 403; a client on `/api/admin/*` or `/api/applicant/*` → 403. The bell uses the common `/api/notifications`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/client/vacancies` | `?tab=pending\|approved\|changes_requested` (default pending) → `{ data: [{ vacancyId, jobTitle, deploymentLocation, slotsNeeded, approvalStatus, sentAt, decidedAt }], meta: { counts: { pending, approved, changesRequested } } }` |
| GET | `/api/client/vacancies/:id` | the client view (whitelist): `{ vacancyId, jobTitle, employmentType, deploymentLocation, slotsNeeded, jobDescription, keyResponsibilities[], requiredSkills[], experienceRequirement, minAge, maxAge, genderRequirement, minEducationLevel, minHeightCm, approvalStatus, sentAt, decidedAt, latestComment }`; no cap, threshold, passing score, weights, reapply rule, counts, applicants or pool |
| POST | `/api/client/vacancies/:id/approve` | `{ comment? }` (≤ 1000 after trimming; blank = none) → the client view. Draft + `pending` only, else 409 "This vacancy is no longer waiting for your approval."; one `approved` event; `hr_vacancy_approved` to all active HR + admin |
| POST | `/api/client/vacancies/:id/request-changes` | `{ comment }` (5–1000 after trimming, code points) → the client view; same 409; one `changes_requested` event with the comment; `hr_vacancy_changes_requested` (with the comment) |
| GET | `/api/client/company/logo` | (item 82, Dec 16, 2026) `{ data: { url \| null } }`: a 10-minute signed link to the client's own company logo (the account's `company_user` row; a query string is ignored). No applicant route returns a logo (rule 4) |

---

## 7. Authentication

### 7.1 Supabase project settings
- **Email confirmations ON**; edit the *Confirm signup* template to show the code `{{ .Token }}` (6 digits) instead of a link.
- **Custom SMTP** (Auth → SMTP) — the built-in sender is heavily rate-limited and only for testing.
- **Google provider** ON; authorized redirect: `<WEB_ORIGIN>/auth/callback` (add `http://localhost:5173/auth/callback` for dev).
- Site URL / redirect URLs include `/reset-password` and `/auth/callback`.

### 7.2 Web
```js
// lib/supabase.js — remember-me aware storage
const rememberKey = "vera.remember";
const storage = {
  getItem: (k) => (localStorage.getItem(rememberKey) === "true" ? localStorage : sessionStorage).getItem(k),
  setItem: (k, v) => (localStorage.getItem(rememberKey) === "true" ? localStorage : sessionStorage).setItem(k, v),
  removeItem: (k) => { localStorage.removeItem(k); sessionStorage.removeItem(k); },
};
export const setRememberMe = (on) => localStorage.setItem(rememberKey, String(on));
export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
```
- Sign-up: `supabase.auth.signUp({ email, password })` → `/signup/verify` → `supabase.auth.verifyOtp({ email, token, type: 'signup' })`.
  *v2 (decisions 41 / 42, Dec 2, 2026; owner change 2):* after the consent pop-up the form calls `signUp({ email, password, options: { data: { consent: { privacy_accepted, terms_accepted, privacy_version, privacy_hash, terms_version, terms_hash, talent_pool_opt_in, user_agent } } } })` (`features/auth/signUp.js`; no names or mobile, so `user_account.full_name` stays null as in v1) (**no `emailRedirectTo`**), then the code step `verifyOtp({ email, token, type: 'signup' })` and `resend({ type: 'signup', email })` (60 s cooldown); the auth trigger copies the consent into `consent_record`. The link flow below stays only for old links.
  *Sprint (S6):* `signUp({ email, password, options: { emailRedirectTo: origin + '/auth/callback', data: { privacy_consent_at } } })` → Supabase's confirmation **link** → `/auth/callback`. The callback handles `#access_token` (implicit, the supabase-js default) and `?code=` (PKCE; `…-code-verifier` keys are always kept in `localStorage` so a link opened in a new tab works). If no session results (another browser/device, expired or used link) it shows "Your email is confirmed. Please log in.". Supabase Auth → URL configuration must allow `<WEB_ORIGIN>/auth/callback`.
- Login: `setRememberMe(checked)` then `signInWithPassword`; Google: `signInWithOAuth({ provider: 'google', options: { redirectTo: origin + '/auth/callback' } })`.
- `apiClient` reads `(await supabase.auth.getSession()).data.session?.access_token` for every request; on `401`, sign out → `/login`.
- *v2, item 72 (Dec 12, 2026):* form drafts live in **sessionStorage** only (`lib/formDrafts.js`): key `vera:draft:<userId>:<form>:<recordId>`, value `{ v: 1, data }` (another version or bad JSON is deleted). Only field values, never passwords, files or tokens; the browser still reads no app table (rule 6). `clearAllDrafts()` runs on every sign-out path: `AuthProvider.signOut` (Log out, refused account), the `401` above (before `signOut`), and `onAuthStateChange` event `SIGNED_OUT` only (a reload's `INITIAL_SESSION` or a `TOKEN_REFRESHED` keeps them). `hooks/useFormDraft.js` writes 500 ms after the last change and offers a stored draft with **Restore draft?**.

### 7.3 API
- `authenticate`: `supabaseAdmin.auth.getUser(token)` → load `user_account` (role, status) → reject if missing/inactive → `req.auth = { userId, email, role }`.
- `requireRole(...roles)`.
- `user_account` is created by the DB trigger after email confirmation (role from `app_metadata.vera_role`, default `applicant`).
- HR creation (admin): `supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { vera_role: 'hr' }, user_metadata: { full_name } })`.
- Seed accounts: `pnpm --filter api seed:admin` runs `scripts/seed-admin.js` and creates or updates the admin (`ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_FULL_NAME`, `vera_role: 'admin'`) and one HR account (`HR_EMAIL` / `HR_PASSWORD` / `HR_FULL_NAME`, `vera_role: 'hr'`). Idempotent: an existing auth user gets its role and name fixed (password unchanged) and its `user_account` row upserted. Sprint replacement for the User Management UI.
- `authenticate` responses: no/invalid token or no `user_account` → `401 UNAUTHENTICATED`; `account_status = inactive` → `403 FORBIDDEN`.
- Rate limit: 20 req/min per IP on `/api/applicant/resume/parse` and `/api/applicant/applications` (and 10/min on the Google callback, §6.3). *(Dec 11, 2026, item T: `app.set("trust proxy", "loopback")` in `src/app.js`. Through the tunnel (Cloudflare → cloudflared → vite's `/api` proxy → the API) the "IP" is the visitor address Cloudflare appends to `X-Forwarded-For`, so each tester has their own limit; only loopback hops are trusted, so a browser's own header cannot choose the key. Without a tunnel (no header) the key is the loopback address, as before.)*

---

## 8. Microservice contract (`apps/svc`)

All endpoints except `/health` require header `X-Internal-Key: <SVC_INTERNAL_KEY>`. Bind to `127.0.0.1` in production.

### `POST /extract` (multipart `file`)
**Validation** (v2, decision 43):
- A **PDF, Word (DOCX), JPG or PNG**, ≤ 10 MB.
- The type comes from the file's signature and must agree with the extension (EXT-01); a renamed file → 400.
- A `.doc` → 400 "Save it as .docx or PDF".

**Reading:**
- A text PDF is read as before. A PDF page without text but with an image, and any JPG / PNG, is read by OCR (EXT-05).
- A DOCX is read by EXT-06 (≤ 500 entries, ≤ 20 MB per XML part, no DTD / entities).
- Tesseract missing → 400 "Images and scanned PDFs cannot be read right now…". Nothing readable → 400.
- *(Item 83 Part B, Dec 16, 2026:)* an OCR'd image is cleaned first (shadow, contrast, enlarged when small, straightened) and a page read with mean confidence < 70 is read a second way (upright / one block; the surer reading wins), on the first 2 OCR'd pages of a file only (ALGORITHM §4 EXT-05, §5). Each reader also gives **layout hints** for the personal fields of `profile` only (the largest-font name, label | value pairs in the applicant's own details, icons removed): never in the response, never stored, never logged; an error while building them → no hints and one log line with the error class name. Worst measured time: 10 photographed pages, 25.1 s (the API waits 60 s).

**Response:**
```json
{
  "pageCount": 2,
  "source": "pdf_text | docx | ocr",
  "ocr": null,
  "rawText": "...",
  "standardizedText": "...",
  "sections": { "header": "...", "experience": "...", "skills": "...", "education": "..." },
  "skillsText": "...",
  "experienceText": "...",
  "yearsExperience": 2.5,
  "profile": {
    "firstName": "", "middleName": "", "lastName": "", "suffix": "",
    "email": "", "contactNumber": "", "birthdate": "YYYY-MM-DD", "gender": "male|female|",
    "heightCm": null, "addressLine": "", "barangay": "", "city": "", "province": "", "zipCode": "",
    "educationLevel": "senior_high|college_graduate|..."
  },
  "workHistory": [{ "title": "Cashier", "employer": "Kabayan Mart", "start": "2022-03", "end": null, "duties": "..." }],
  "warnings": ["no dates found in experience (years counted as 0)"],
  "extractorVersion": "1.5.0"
}
```
*(Item 83, Dec 16, 2026: `profile` gains `barangay` and `zipCode` (`""` when not found); `extractorVersion` 1.2.0 → 1.3.0. Nothing else in the response changed shape.)* *(Item 83 Part B: `extractorVersion` 1.3.0 → **1.4.0**; same response shape and keys. The API adds `barangayCode` to the parse `profile` (§6.2). Text PDFs and DOCX files give byte-identical text, sections, work history and warnings; scans and photos may read differently, see `/extract` Reading.)* *(Item 83 Part C, Phase 1, Dec 21, 2026: `extractorVersion` 1.4.0 → **1.5.0**; same response shape and keys. Only the personal fields of `profile` may read better (NORMALIZE, the canonical text, never returned or stored); every other key, and `rawText`, is byte-identical, pinned by SHA-256 in `apps/svc/tests/test_part_c_matching_unchanged.py`.)*
`workHistory` (v2, decision 45; EXT-07): the jobs of the experience section, in the order written.
- `end` null = "Present".
- At most 20 jobs; `[]` without an experience section.
- Informational: it pre-fills the applicant's Employment history at Setup and is never scored.
`ocr` (OCR reads only) = `{ "meanConfidence": 78.4, "lowConfidenceWords": [{ "text", "confidence", "page", "line" }] }` (low = conf < 60, at most 200). A PDF with any OCR'd page has `source: "ocr"`; the summary covers the OCR'd pages only. `pageCount` is null for a DOCX without a saved page count.
`profile` is built by `app/extractors/profile.py` (EXT-04): `addressLine` = house no./street/barangay before the city; `educationLevel` = highest level found (abbreviations and strands only inside the education section; see ALGORITHM.md §4 EXT-04); `heightCm` converted from cm or feet/inches; `birthdate` as `YYYY-MM-DD` (numeric dates read as MM/DD/YYYY); missing values are `""` (`heightCm`: `null`). Unreadable/scanned PDFs return **400** with a readable `detail`. *(Item 83: `addressLine` is now the house no. / street / purok / lot only; the barangay goes to `barangay` ("Brgy. San Jose" → "San Jose") and a 4-digit ZIP to `zipCode`. Numeric dates stay MM/DD/YYYY, read day-first only when the first number is over 12. A labelled "M" / "F" gives male / female. Titles and post-nominals are dropped from the name, ALL-CAPS names come back in Title Case, and a government ID number is never the contact number. A DOCX text box is read on its own lines, once (EXT-06). See ALGORITHM.md §4 EXT-04 / EXT-06.)* *(Item 83 Part B: `build_profile` also reads the layout hints (name by font size, label pairs only before the first section heading or under a Personal Information heading, never under References), icons and bullets removed, a contact line read one item per line, letter-spaced names joined; "(+63) 917 …" is a mobile; a label alone is never the name. The keys are the same.)*

### `POST /match` (JSON)
```json
{
  "resume": { "sections": { "skills": "...", "experience": "..." } },
  "job": { "skills": "line\nline", "experience": "Title\nduty\nduty" },
  "weights": { "skills": 1, "experience": 0 }
}
```
No `minYears` (decision 11; a stale caller's `minYears` is ignored like any unknown key). Experience score = relevance. A skills or experience section missing from `sections` is replaced by the whole resume text (all sections joined, decision 12) and reported in `warnings` ("no skills section found: the whole resume was used for skills", same for experience).
Response: `{ matchScore, scores: { skills, experience }, yearsWorked, matchedSkills[], missingSkills[], skillMatches[], experienceMatches[], warnings[], modelName }` (scores 0–100; `yearsWorked` is shown, never scored).
`missingSkills` = required lines whose best similarity is ≤ 0.35; `matchedSkills` = the rest (decision 27, Oct 19: display only, never in a score; the credit is the raw cosine, `LOW, HIGH = 0, 1`). Skill evidence = the Skills section only (decision 26).

### `POST /match/batch` (JSON) — *deferred (P8.4, ROADMAP §6)*
`{ "items": [{ "id": "<applicantId>", "sections": {...} }], "job": {...}, "weights": {...} }` → `[{ "id", "matchScore", ... }]` — used by *Find matches in talent pool*. *(Phase 3: pool matching on publish calls the single `POST /match` per pool entry instead, with `matchResume(input, { timeoutMs: 15000 })`; apply and rematch keep the default timeout.)*

Implemented in S5 as `app/api/extract.py` and `app/api/match.py`; the prototype `/process-resume` and `/match-resume` were removed. `/match` applies the same spelling standardization (EXT-02) to the job text that `/extract` applied to the resume, scores are rounded to 2 decimals, and `modelName` comes from `SBERT_MODEL` (default `all-MiniLM-L6-v2`). Validation errors in the JSON body return **422**.

---

## 9. Notifications and email

Emails are queued (`notification.email_status = 'pending'`) inside the business transaction and sent by the `send-pending-emails` job, so a mail outage never rolls back a status change. Templates live in `apps/api/src/lib/emailTemplates/`.

**Built in v2 (decision 55 core, Dec 2, 2026; supersedes the paragraph above and the "Email" column below):**
- **Queueing:** `notify()` queues an email (`email_status = 'pending'`, same insert) for an **applicant** notice whose type has an active row in `email_template` (migration #18). The 27 types are `APPLICANT_EMAIL_TYPES` in `domain/notify.js`, i.e. every applicant row of this table that is still sent. Staff notices (`notifyStaff`) are never emailed.
- **Sending:** `src/jobs/emailWorker.js` runs every 15 s when `JOBS_ENABLED=true` and `SMTP_*` / `MAIL_FROM` are set.
  - Each email is its own short transaction: lock one pending row `for update of n skip locked`, send, mark, commit. Up to 20 per run.
  - A send error retries; the third failure becomes `failed`. Rows pending for more than 24 h become `failed` ("expired before sending").
  - `email_error` holds a short code only.
  - *Decision 73:* a template that uses a detail placeholder (`{job_title}` …) gets its values from `EMAIL_DETAILS_SQL` (one row per notification, in a savepoint, before the `.ics` lookup; job title only, never a company column; the endorsement item picked like the board's); `notify.js` `emailDetails` keeps the type's own names and formats times in Philippine time; a missing value renders "". A lookup **error** counts as a failed attempt (not sent, `email_attempts` + 1, `email_error` `DETAILS_LOOKUP_FAILED`, `failed` after the third); the log holds `{ notificationId, code }` only. Templates without a detail placeholder run no extra query.
- **Content (`src/lib/mailer.js`, nodemailer over Gmail SMTP, answer A7):** plain text.
  - Subject = the notice title. Body = "Hello {first name}," + the notice message + "See it in VERA: {WEB_ORIGIN}{link_path}". *(The default template; since decision 73 HR and the admin may write the whole email, `renderEmail` filling `{title} {message} {first_name} {link}` and the detail placeholders in one pass.)*
  - The footer is always appended after a `--` line: the saved one (*item 65:* `system_setting` `email_footer`, read by the worker with every email in that email's transaction, no cache) or, when none is saved or it is blank, the default "This is an automated message. Please do not reply to this email." / "Confiable Manpower Solutions Inc." (`EMAIL_FOOTER`).
  - Never the company: `{client_name}` is refused by the DB check and by the renderer. For the footer (item 65) by the shared rule `emailFooterErrors` (API and editor) and by the renderer; `system_setting` has no DB check (it would need a migration).
- **Settings (v2, decision 55 remainder):**
  - **Email templates** (`modules/email-templates`): the subject and body wrap the notice; every change is audited in `audit_log`. *Item 65:* the footer is edited there too (`/api/admin/email-footer`); the editor's preview is the server's `renderEmail`, the same function the worker sends with.
  - **Email log** (`modules/email-log`): Export CSV through `lib/csv.js`.
  - Routes in §6.3. Plain text only: HTML email and a Retry button are not built (owner, Dec 6, 2026).
- **Calendar invite (v2, decision 53; Q30):** the worker looks the interview up at send time by `application_id` + type (`INVITE_SQL`, job title only) inside a **savepoint**: a failed lookup is rolled back to the savepoint, the email goes without the invite and only `{ notificationId, code }` is logged. **REQUEST** (`lib/ics.js`, nodemailer `icalEvent`, `interview.ics`) only on the application's newest `interview_scheduled` / `interview_rescheduled` notice of a live attempt; none when a newer notice exists, the attempt ended, `inviteWithNotice` is off or `MAIL_FROM` is unset; **CANCEL** on `not_selected` only when the attempt was cancelled and an earlier interview email was sent. UID `interview-{applicationId}@vera`, SEQUENCE = interview notices before it, UTC times, VALARMs from `reminders_minutes`, ORGANIZER = the `MAIL_FROM` address; never the company.

| Type | Recipient | Email | Action |
|---|---|---|---|
| `application_submitted` | applicant | — | — |
| `prescreen_failed` *(Phase 3, decision 17a: "Not shortlisted for {job}" — the unmet conditions, then "We keep your profile in our applicant pool and will invite you when a job fits. You can apply to other jobs.")* | applicant | — | — |
| `below_threshold` *(Phase 3: same title and pool sentence)* | applicant | — | — |
| `shortlisted` | applicant | — | — |
| `shortlist_displaced` | applicant (moved back to the waiting pool by a higher score) | — | — |
| `document_requested` | applicant | ✓ | ✓ |
| `document_verified` | applicant | — | — |
| `application_dropped` | applicant | ✓ | — |
| `interview_scheduled` / `interview_rescheduled` *(decision 37: notify only — the time, the length; never a confirm line or deadline; `requires_action` false. **v2, decision 53 (owner-approved):** "… (30 minutes) with {interviewer}. Join here: {link} You can also find the link on your dashboard." (+ the contact line when rescheduled); a missing name reads "your interviewer"; the interviewer's email is never in it)* | applicant | ✓ | ✓ |
| `interview_reminder` | applicant | ✓ | — |
| ~~`applications_terminated`~~ *(removed in S13: confirming an interview does not touch any other application, because an applicant has at most one ongoing application, BR-17)* | — | — | — |
| `not_selected` *(S15, BR-22: "Job closed: {job}" — the job is no longer open, kept in the applicant pool, "You can apply to other jobs."; never "selected")* | applicant | — | — |
| `rematch_offer` *(S17, BR-23: "Another job for you: {job}" — answer on the dashboard by {due} (Philippine time), the employer decides; no company, no score; application_id null)* | applicant | — | ✓ |
| `rematch_offer_expired` *(S17: "Job no longer available: {job}", neutral, ends "You can apply to other jobs."; after a failed accept re-check)* | applicant | — | — |
| `hr_rematch_offered` / `hr_rematch_accepted` / `hr_rematch_declined` *(S17: name the applicant, job, and company)* | all active HR + admin | — | — |
| `evaluation_did_not_pass` *(S14: "Application update: {job}" — not successful this time, kept in the applicant pool, "You can apply to other jobs."; no score, company, or reason; same text after reused ratings)* | applicant | ✓ | — |
| `passed_confirm_endorsement` *(S15: "Please confirm: {job}"; HR's body + (decision 32) the line "Final interview: {date and time} (Philippine time). {details}" + fixed deadline line; may say "passed", names the employer's final decision, never the company. **Decision 37B: no longer sent; old rows only**)* | applicant | ✓ | ✓ |
| `endorsement_notice` *(decision 37B: "Selected for endorsement: {job}"; HR's body + the final interview line, no deadline, nothing to answer; never the company)* · `endorsement_removed` *(decision 37B: "Application closed: {job}" — "Your application for {job} will not go forward to the employer. You can apply to other jobs."; never HR's reason or the company)* | applicant | — | — |
| `endorsed` *(S16: "Sent to the employer: {job}" — the employer makes the final hiring decision; no company)* | applicant | ✓ | — |
| `moved_to_standby` *(S15/S16: "Kept in our applicant pool: {job}" — will not go forward to the employer, passed the agency assessment, "You can apply to other jobs."; fits archive, fill, and others endorsed)* | applicant | ✓ | — |
| `hired` / `not_hired` *(S16: "Hired: {job}" may sound positive — **decision 37C: "Deployed: {job}" / "You are deployed for {job}. The agency will contact you about the next steps."**; "Employer decision: {job}" is neutral and ends "You can apply to other jobs."; never the company)* | applicant | ✓ | — |
| `training_failed` *(S16: "Training update: {job}", neutral, ends "You can apply to other jobs.")* | applicant | — | — |
| `final_interview_scheduled` / `final_interview_rescheduled` *(Phase 2, decision 14: "Final interview scheduled: {job}" / "Final interview time changed: {job}" — the date in Philippine time, HR's instructions, "If you can't attend, please contact Confiable Manpower."; never the company or a score. Decision 32: at Create endorsement "scheduled" goes only to an applicant without a final interview in their Notify message (accepted rematch), "time changed" only when HR acknowledged a different one; none when it matches)* | applicant | — | — |
| `for_hiring` *(Phase 2, decision 15: "For hiring: {job}" — passed the employer's final interview, the employer makes the final hiring decision. **Decision 37C: no longer sent; old rows only**)* | applicant | — | — |
| `for_training` / `for_requirements` / `for_orientation` *(decision 37C: "For training: {job}" — passed the employer's final interview, moves on to training; "For requirements: {job}" — training complete, prepare the pre-employment requirements; "For orientation: {job}" — requirements complete, next is the orientation; each "the agency will contact you about the details"; never the company, a score, or "hired")* | applicant | — | — |
| ~~`post_hiring_details`~~ *(cut with the post-hiring form, Oct 10)* | applicant | — | — |
| `pool_invitation` | applicant | ✓ | ✓ |
| `job_invitation` *(Phase 3: "Job invitation: {job}" — the agency found a job that fits your profile, do you want to apply, answer on the dashboard by {due} (Philippine time); no company, no score)* | applicant | — | — |
| `job_invitation_expired` *(Phase 3: "Job no longer available: {job}" — kept in the applicant pool, "You can apply to other jobs."; on a vacancy leaving open or a failed accept re-check)* | applicant | — | — |
| `hr_invitation_accepted` / `hr_invitation_declined` *(Phase 3: "Invitation accepted: {name}" / "Invitation declined: {name}", naming the job and company)* · `hr_pool_matching_finished` *("Pool matching finished: {job}" — "{n} invited, {n} skipped, {n} failed.")* | all active HR + admin | — | — |
| `hr_interview_confirmed` *(decision 37: never sent any more; type kept)* / `hr_reschedule_requested` *(Phase 4: "Reschedule requested: {name}" — job, company, the current time, the applicant's reason, "Approve with a new time or decline in Interview Assessment." (singular like the menu, fixed for the final test))* | all active HR + admin | — | ✓ (reschedule) |
| `reschedule_declined` *(Phase 4: "Reschedule request declined: {job}" — the interview stays on {date} (Philippine time), "If you can't attend, please contact Confiable Manpower."; no company; decision 37: no confirm line)* · an approved request reuses `interview_rescheduled` (the new time, no confirm line) | applicant | — | — |
| `hr_document_uploaded` | all active HR + admin | — | — |
| `hr_endorsement_confirmed` / `hr_endorsement_declined` *(decision 37B: never sent any more; types kept)* | all active HR + admin | — | — |
| `client_vacancy_sent` *(v2, decision 59: "Vacancy to approve: {job}" — "The agency prepared {job} for you. Check it, then approve it or ask for changes."; link `/client?vacancyId=…`)* | every active client account of the vacancy's company | — | — |
| `client_vacancy_withdrawn` *(decision 59: "Vacancy taken back: {job}" — "The agency took back {job}. It is no longer waiting for you."; edit, archive or flag off)* | every active client account of the company | — | — |
| `hr_vacancy_approved` *(decision 59: "Client approved: {job}" — "{company} approved {job}. You can publish it now." + the comment if any; link `/admin/vacancies/:id`)* | all active HR + admin | — | — |
| `hr_vacancy_changes_requested` *(decision 59: "Changes requested: {job}" — "{company} asked for changes to {job}: {comment}"; link `/admin/vacancies/:id`)* | all active HR + admin | — | — |

Auth emails (sign-up code, password reset) are sent by Supabase Auth, not by this table.

---

## 10. Files and storage

| Bucket | Path | Written by |
|---|---|---|
| `resumes` | `drafts/<userId>/<uuid>.pdf` → moved to `<applicantId>/<uuid>.pdf` on confirm *(v2, decision 43: the real extension, `.pdf` / `.docx` / `.jpg` / `.png`, and its content type)* | parse / confirm |
| `documents` | `<applicantId>/<uuid>.pdf` | document upload |
| `photos` (v2, decision 48; 2 MB, JPEG / PNG) | `<applicantId>/<uuid>.jpg` (or `.png`) | profile photo upload (`PUT /api/applicant/profile/photo`); the old file is removed after COMMIT |
| `endorsements` | `<endorsementId>/form.pdf`, `<endorsementId>/summary.xlsx` | endorsement generation |

- Buckets are private; the API returns signed URLs valid for 10 minutes after checking ownership/role.
- **Profile photos (v2, decision 48):** HR lists get `photoUrl` per row, all signed in one `createSignedUrls` call (`photos.service.withPhotoUrls`; a storage failure gives `photoUrl: null`, never a failed list). The packet cover embeds the photo (pdf-lib) after downloading it with `storage.downloadFile`; a failed download or unreadable image only leaves it out.
- **Endorsement packet (Phase 2, decision 21):** the API itself downloads the application's own resume (`resumes` bucket, `storage.downloadFile`), merges it behind the cover in memory, and streams the PDF to HR. Nothing is written to the `endorsements` bucket; the packet is never stored or cached. The cover reads only the rubric, the ratings source's 15 ratings, and the application's own interview score (no section weights, Oct 19).
- **Replaced supporting documents (Oct 19, decision 28):** the `documents` bucket file of a replaced row is removed only after the database delete commits; a failed removal leaves an orphan file (logged with document ids), never a row without a file.
- **PSGC reference data (v2, decision 46):** read-only JSON committed in **`apps/api/data/psgc/`** (never in the database), loaded once into memory by `modules/geo/geo.data.js` and served by `/api/geo/*`:
  - `provinces.json` (`[{ code, name }]`, 84: the 82 PSGC provinces + **Metro Manila** `1300000000` + **Special Geographic Area (BARMM)** `1999900000`; ~4 KB), `cities.json` (`[{ code, name, provinceCode }]`, 1,642; ~113 KB), `barangays.json` (`{ cityCode: [[code, name], …] }`, 42,010; ~1.2 MB), `meta.json` (source, build date, rules, counts).
  - **Source:** PSA **PSGC 3Q 2026** (published 30 Sep 2026; psa.gov.ph/classification/psgc), sheet "PSGC" saved by the owner as CSV UTF-8 into `scripts/psgc-source/` (git-ignored). **Build:** `node scripts/build-psgc.mjs` (no dependency): skips rows whose code is not 10 digits (footnotes), trims names, removes the one PSA footnote marker ("City of Lucenaa/" → "City of Lucena"; fails if that rule changes any other name), puts every NCR city and Pateros under Metro Manila, Manila's 14 sub-municipality barangays under the City of Manila with the district in the name, and stops on any city it cannot place.
  - **`province_code` placement:** for highly urbanized and other independent cities (18; PSGC places them outside any province) the stored province is their **geographic** province from **`scripts/psgc-independent-cities.json`** (VERA's mapping, owner-approved), not a PSGC parent; NCR uses the synthetic `1300000000` "Metro Manila". City and barangay codes are always real PSGC codes.
  - **Update** (new PSA quarter): replace the CSV, rerun the script (fix the map if it lists a new city), check `apps/api/tests/psgc-data.test.js`, commit the JSON. ZIP codes are typed (4 digits); there is no ZIP data (PHLPost has no reliable list).
- Uploads: multer memory storage, 10 MB, `application/pdf` + `%PDF` magic-byte check (`uploadPdf`: supporting documents). *v2: `uploadResume` (decision 43: PDF, DOCX, JPG, PNG by magic bytes, ≤ 10 MB) and `uploadImage` (decision 48: JPG / PNG, ≤ 2 MB, ≥ 400 × 400 px).*
- Never trust client file names for paths; always generate UUID names.

---

## 11. Testing

| Level | Tool | Scope |
|---|---|---|
| Unit | `vitest` (api) | `domain/*`: prescreen, scoring, statusMachine, shortlist ordering |
| Unit | `pytest` (svc) | existing tests + `/extract` profile fields + `/match` weights |
| Integration | `supertest` + test Supabase project (or local `supabase start`) | each module's happy path + permission checks |
| Component | `vitest` + Testing Library (web) | forms (sign-up, vacancy form, evaluation form) |
| System (black-box) | manual test cases table `docs/test-cases.md` (TC-xx ↔ FR-xx) | thesis Table 2 |
| Algorithm evaluation | svc `training/` scripts | extraction P/R/F1; Spearman ρ vs HR ranking |

| Algorithm traceability | `pnpm algo:check` | every implemented step has a `VERA-ALGO` block; registry and code agree |

Run all: `pnpm test` (`pnpm -r` runs `test` in each app) and `pnpm algo:check`.

---

## 12. Environment variables

`apps/api/.env.example`
```
NODE_ENV=development
PORT=5000
WEB_ORIGIN=http://localhost:5173
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres
DATABASE_SSL=true
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SECRET_KEY=<secret / service_role key — server only>
SVC_URL=http://127.0.0.1:8000
SVC_INTERNAL_KEY=<random 32+ chars, same as svc>
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=
SMTP_PASS=<gmail app password>
MAIL_FROM="Confiable Manpower (VERA) <your-address@gmail.com>"
JOBS_ENABLED=true
ADMIN_EMAIL=
ADMIN_PASSWORD=
ADMIN_FULL_NAME=VERA Admin
HR_EMAIL=
HR_PASSWORD=
HR_FULL_NAME=VERA HR
```
*Google Calendar keys (v2, decision 53; names only, values only in `apps/api/.env`):* `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `TOKEN_ENCRYPTION_KEY` (32 random bytes in base64, 44 characters: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`; changing it means connecting again). All optional: a blank `KEY=` counts as not set; without them the API runs and the Google Calendar tab names the missing keys.

**Google Cloud setup (owner, once):**
1. console.cloud.google.com, signed in as the agency Gmail → new project "VERA".
2. APIs & Services → Library → **Google Calendar API** → Enable.
3. OAuth consent screen (Google Auth Platform): user type **External**; app name "VERA"; support and developer email = the agency Gmail; publishing status **Testing**; **Test users → the agency Gmail**; Data access → scopes `openid`, `…/auth/userinfo.email`, `…/auth/calendar.events`.
4. Clients → Create client → **Web application** → **Authorized redirect URIs** (exact, both may be listed).
5. In `apps/api/.env`, `GOOGLE_REDIRECT_URI` and `WEB_ORIGIN` are a **pair on the same machine** (the one that runs `pnpm dev`): Google sends the browser to `GOOGLE_REDIRECT_URI` (this API), and the API then sends it on to `WEB_ORIGIN`/admin/settings. Use one of these pairs:

   | Where | `WEB_ORIGIN` (the web app) | `GOOGLE_REDIRECT_URI` (this API, also listed in the Google client) |
   |---|---|---|
   | localhost | `http://localhost:5173` | `http://localhost:5000/api/admin/integrations/google/callback` |
   | dev tunnel | `https://<web-tunnel-host>` (the address that serves port 5173) | `https://<api-tunnel-host>/api/admin/integrations/google/callback` (the address that serves port 5000) |

   Restart `pnpm dev` after changing them. Connecting from a browser on another address than `WEB_ORIGIN` still works, but the final redirect lands on `WEB_ORIGIN`.
6. As the admin: System Settings → Google Calendar → **Connect Google Calendar** → choose the agency Gmail → "Google hasn't verified this app" → Continue → keep the calendar box ticked → **Send test invite**. Testing mode ends the connection after 7 days: **reconnect on Dec 10 or 11** for the defense (about Dec 12).

*Email keys (v2, decision 55):*
- `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` (a Gmail **App Password**, 2-step verification on) / `MAIL_FROM` (the agency Gmail with the display name) are optional. Without them the API runs and the email worker stays off; the warning names the missing keys.
- `SMTP_PORT` defaults to 465 (implicit TLS); 587 uses STARTTLS.
- `JOBS_ENABLED` must be exactly `true` or `false` (default `false`); `true` starts the email worker.
- `src/config/env.js` validates them; values are never logged.

`apps/web/.env.example`
```
VITE_API_URL=http://localhost:5000/api
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable / anon key — safe in the browser>
```

`apps/svc/.env.example`
```
SVC_INTERNAL_KEY=<same as api>
SBERT_MODEL=all-MiniLM-L6-v2
TESSERACT_CMD=C:/Program Files/Tesseract-OCR/tesseract.exe
```
`TESSERACT_CMD` (v2, decision 43) is optional. Without it the svc tries `tesseract` on PATH, then `C:/Program Files/Tesseract-OCR/tesseract.exe`. **Write it with forward slashes**: backslashes inside quotes break the path (`\t` becomes a tab).

---

## 13. Local development

```bash
# once
pnpm install                                   # root
cd apps/svc && python -m venv .venv
.venv\Scripts\pip install -r requirements.lock.txt  # exact pins (Windows; macOS/Linux: .venv/bin/pip ...)
cd ../..
# OCR (v2, decision 43): install Tesseract 5 once per machine that runs the svc.
#   Windows: the UB Mannheim installer (github.com/UB-Mannheim/tesseract/wiki), English data included,
#   default folder C:/Program Files/Tesseract-OCR. macOS: brew install tesseract. Linux: apt install tesseract-ocr.
#   Check: "C:/Program Files/Tesseract-OCR/tesseract.exe" --version   (5.x; --list-langs shows eng)
#   Without it, PDF text and DOCX still work; images and scans answer a clear 400.
# every day
pnpm dev                                       # pnpm -r --parallel runs web (5173), api (5000), svc (8000)
```

`scripts/run-py.mjs`
```js
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const venv = path.resolve(process.cwd(), ".venv");
const python = process.platform === "win32"
  ? path.join(venv, "Scripts", "python.exe")
  : path.join(venv, "bin", "python");

if (!existsSync(python)) {
  console.error(`[svc] venv not found at ${python}. Create it and install requirements.txt first.`);
  process.exit(1);
}
const child = spawn(python, process.argv.slice(2), { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
```

`apps/svc/package.json`
```json
{
  "name": "svc",
  "private": true,
  "scripts": {
    "dev": "node ../../scripts/run-py.mjs -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000",
    "test": "node ../../scripts/run-py.mjs -m pytest"
  }
}
```

Root `package.json` scripts
```json
{
  "dev": "pnpm -r --parallel --if-present run dev",
  "dev:turbo": "turbo run dev",
  "build": "pnpm -r --if-present run build",
  "lint": "pnpm -r --if-present run lint",
  "test": "pnpm -r --if-present run test",
  "test:turbo": "turbo run test",
  "algo:check": "node scripts/algo-map.mjs --check",
  "algo:map": "node scripts/algo-map.mjs",
  "algo:snippets": "node scripts/algo-map.mjs --snippets"
}
```

`turbo.json` tasks: `dev` (`cache: false`, `persistent: true`), `build` (`dependsOn: ["^build"]`, `outputs: ["dist/**"]`), `lint`, `test` (`dependsOn: ["^build"]`).

Root scripts use `pnpm -r` because Windows Smart App Control blocks the unsigned `turbo.exe`; `dev:turbo` / `test:turbo` remain for machines where turbo is allowed.

---

## 14. Security checklist

- [ ] Secrets rotated after the zip was shared; `.env` never committed or zipped.
- [ ] Browser only has the publishable key; RLS enabled on all tables with no public policies.
- [ ] Every admin route has `requireRole('admin','hr')`; user management `requireRole('admin')` *(v2, decision 54: the competency profile is HR and admin, A14)*.
- [ ] Applicants can only access their own rows (service layer always filters by `req.auth.userId`).
- [ ] Applicant vacancy endpoints never return company fields.
- [ ] Parameterized SQL only (no string concatenation).
- [ ] File type + size validated in api **and** svc; private buckets; short signed URLs.
- [x] svc requires `X-Internal-Key` and listens on 127.0.0.1.
- [ ] No PII (names, emails, resume text) in logs.
- [ ] Rate limits on parse/apply; helmet headers; CORS restricted.
- [x] *v2, decision 53:* Google OAuth: admin only; minimal scopes (`calendar.events`, `openid email`); one-time `state` (10 min) + PKCE; the callback rate-limited and refusing an unknown state before any work; the refresh token AES-256-GCM encrypted (`TOKEN_ENCRYPTION_KEY`), access tokens in memory only, neither ever returned, logged or put in a redirect; the browser never calls Google APIs; no client company in any event, invite or preview.
- [x] Data Privacy Act consent stored at sign-up (`user_metadata.privacy_consent_at`). *v2, decision 42: consent evidence in `consent_record` (privacy notice, terms, talent pool, with version and text hash); declarations on profile saves and apply (49).*
