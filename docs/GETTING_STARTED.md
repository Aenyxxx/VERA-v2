# Getting Started — VS Code + Claude Code

For every teammate. Setup takes about 30 minutes. After that, follow [ROADMAP.md](./ROADMAP.md) one task at a time.

---

## Step 0 — Security first (team lead, once)

The old `apps/api/.env` was shared inside a zip, so treat those keys as exposed.

1. Supabase Dashboard → **Project Settings → API Keys**: create a new secret key and revoke the old one.
2. Supabase Dashboard → **Project Settings → Database**: reset the database password.
3. Put the new values in your local `apps/api/.env` (copy from `apps/api/.env.example`). Share them with teammates privately, never through git, chat screenshots, or zips.

---

## Step 1 — Put this project into your GitHub repo

The zip has **no `.git` folder and no `.env` files**, so it can't overwrite your git history or secrets.

1. In VS Code, commit and push anything unfinished on your current branch.
2. Switch to an up-to-date main branch and create a new branch (Terminal → New Terminal):
   ```powershell
   git checkout master        # or main
   git pull
   git checkout -b chore/docs-kit
   ```
3. Unzip `VERA.zip` somewhere temporary (e.g. `Downloads\VERA-kit`). Copy **everything inside** its `VERA` folder into your project folder and choose **Replace** when asked. In PowerShell:
   ```powershell
   Copy-Item -Path "$HOME\Downloads\VERA-kit\VERA\*" -Destination "C:\path\to\your\VERA" -Recurse -Force
   ```
   Make sure the folders `.claude`, `.github`, and `.vscode` arrived too (in File Explorer: View → Show → Hidden items).
4. Check the result:
   ```powershell
   git status          # new: CLAUDE.md, docs/, scripts/, supabase/, .claude/, ... ; modified: package.json, .gitignore, svc files (comments only)
   pnpm install
   pnpm algo:check     # should print: VERA-ALGO check passed
   ```
5. Commit, push, open a pull request, and merge it:
   ```powershell
   git add -A
   git commit -m "chore: add VERA docs kit, Claude Code setup, and algorithm markers"
   git push -u origin chore/docs-kit
   ```
6. Teammates: `git pull` on main, then copy each `.env.example` to `.env` and fill in the values.

---

## Step 2 — Install Claude Code in VS Code

**Requirements:** VS Code 1.94 or later (Help → About) and a paid Claude plan (Pro, Max, Team, or Enterprise) or a Claude Console account. No API key is needed when you sign in with a Claude plan.

1. Press `Ctrl+Shift+X`, search **Claude Code** (publisher: Anthropic), and click **Install**.
2. Open any file. Click the **Spark icon** at the top-right of the editor (or the Spark icon in the left Activity Bar).
3. Click **Sign in** and finish in the browser.
4. Drag the Claude panel to the **right sidebar** so you can see code and chat side by side.
5. Accept VS Code's prompt to install the **recommended extensions** (Todo Tree, ESLint, Tailwind, Python, Mermaid preview). If you missed it: Extensions → filter `@recommended`.

The extension includes its own copy of Claude Code. You only need the separate command-line install if you want to type `claude` in the terminal.

Official guide: https://code.claude.com/docs/en/vscode-extension

---

## Step 3 — Configure it for this project

The repo already contains:
- `CLAUDE.md` — project rules Claude reads automatically.
- `.claude/settings.json` — Claude may run `pnpm test`, `pnpm lint`, `pnpm algo:*`, and git status/diff without asking; it **cannot** read `.env` files or `git push`.
- `.claude/commands/` — `/task`, `/done`, `/algo`, `/migration`.

Recommended VS Code user setting (`Ctrl+,` → search "Claude Code"):
- **Initial Permission Mode** → `plan`, so every new conversation starts by planning instead of editing.

**Permission modes** (click the mode indicator under the prompt box):

| Mode | When to use it in VERA |
|---|---|
| **Plan** | Start of every task. Claude writes a plan; VS Code opens it as a document where you can add comments before approving. |
| **Manual** | While Claude implements. You see a side-by-side diff for each edit and accept or reject it. Recommended while learning the codebase. |
| **Auto / Edit automatically** | Only for small, low-risk tasks you've already planned (e.g. renaming, formatting). |

**Check that it works.** In a new Claude conversation, send:
> Read CLAUDE.md and tell me the 12 non-negotiable rules in one line each.

Then type `/` and confirm `task`, `done`, `algo`, and `migration` appear. If a command is missing in your version, open `.claude/commands/<name>.md` and paste its text as your prompt (replace `$ARGUMENTS` with the task ID).

---

## Step 4 — Your first sessions

Follow the **solo sprint** in [ROADMAP.md](./ROADMAP.md) §4, Day 1:

1. **S1 (by hand):** rotate keys, then apply the schema and seed in the Supabase SQL Editor.
2. New Claude conversation → Plan mode → `/task S2` (Python service in `pnpm dev`).
3. New conversation → `/task S3` (API foundation, auth, seed admin + HR).
4. New conversation → `/task S4` (web shell and login).

Day 1 is done when `pnpm dev` runs all three apps and HR and applicant accounts land on their own pages.

**Database setup order** (fresh Supabase project, or after a full reset):
1. Migrations: every file in `supabase/migrations/` in name order (Supabase SQL Editor). Files that only add enum values (e.g. `20261019000000_final_interview_values.sql`) must commit before the next file uses them. After Phase 2 (`20261019000000`, `20261019010000`) run the DATABASE_SCHEMA §7 verification queries **before** restarting `pnpm dev`: the new API sends the new statuses in its queries. Check scripts per phase: `scripts/check-p1.ps1`, `scripts/check-p2.ps1` (Store Crew must be closed for check-p2, check-s16 and check-s17). Phase 3 (`20261020000000`, `20261020010000`): same rule, run the §7 Phase 3 queries before restarting; run `supabase/scripts/delete-check-vacancies.sql` before `scripts/check-p3.ps1` (it stops if any 'ZZ Check' vacancy exists). Publishing any vacancy now invites matching pool applicants, so check scripts use 249 cm vacancies and 250 cm throwaways.
2. `supabase/seed.sql`: Competency Profile sections and items.
3. `pnpm --filter api seed:admin`: admin + HR accounts (`ADMIN_*` / `HR_*` in `apps/api/.env`).
4. `pnpm --filter api seed:demo`: demo companies with one open vacancy each, *Kabayan Mart* → *Cashier* and *ClayGo* → *Store Crew*, published by the HR account. Insert-only: existing rows are never changed, so it is safe to rerun.
5. *(optional)* `pnpm --filter api seed:applicant -- --email demo1@vera.test`: a confirmed demo **applicant** without the email link (password from `DEMO_APPLICANT_PASSWORD`). Consent is recorded as `privacy_consent_source: "seed:applicant (demo account)"`. No applicant row is created: sign in and complete `/applicant/setup` (upload resume → confirm profile). Run once per demo applicant; use fictional names and resumes.

**A user created in the Supabase dashboard can't get past login?** Users created there without "Auto Confirm User" (or before the schema existed) have no `user_account` row, so `/api/me` answers 401 and VERA signs them out. Run `seed:applicant -- --email <that email>`: it confirms the user, adds the missing `user_account`, records the demo consent if missing, and leaves the password unchanged. It refuses admin and HR accounts.

Phase 4 (`20261021000000`, then `20261021010000` for Part C): run the §7 Phase 4 and Part C queries before restarting; then `scripts/check-p4.ps1` (it needs the admin and an HR account, plus two fresh throwaway applicants; a third with `-ApplicantCEmail` runs part 3, attach documents and resume replacement).

**Remove test HR accounts** (left inactive by `check-p4`, which prints the email at the end, e.g. `zz-check-p4-hr-<timestamp>@example.com`):
1. In the Supabase SQL Editor, check that the account did nothing that would block a delete (read-only; expect `0 | 0` for each row):
   ```sql
   select u.email,
          (select count(*) from public.document_request d where d.requested_by = u.user_account_id) as document_requests,
          (select count(*) from public.competency_rating c where c.rated_by = u.user_account_id) as ratings
     from public.user_account u where u.email like 'zz-check-p4-hr-%@example.com';
   ```
   Those two foreign keys are `on delete restrict`; a test HR that only signed in has neither.
2. Supabase dashboard → **Authentication → Users** → search the email → **Delete user**.
3. Nothing else to do: `user_account.user_account_id → auth.users` is `on delete cascade`, its staff notifications cascade with it, and every other reference to it (`created_by`, `verified_by`, `interviewer_id`, `changed_by`, …) is `set null`. Re-run the query: no row left.

Demo-only scripts in `supabase/scripts/` (never migrations):
- `reset-applications.sql`: repeat the apply demo on one vacancy (deletes its applications, matching results, status history, and their notifications).
- `delete-demo-vacancies.sql`: delete the demo Cashier and Store Crew with everything that references them (companies kept), so `seed:demo` recreates them with the current values.
- `reset-all-for-final-test.sql`: the one-off final-test reset (below).

**Final-test reset** (`supabase/scripts/reset-all-for-final-test.sql`, one-off, Oct 19): a clean start that keeps **only** admin@vera.test, hr.vera@email.test (auth rows, identities, passwords), the Competency Profile (`competency`, `competency_section`) and `system_setting`; every other row (companies, vacancies, applicants, resumes, documents, applications and everything under them, notifications, pool, endorsements, all other accounts and their `auth.users` rows) is deleted.
1. Open the file, set `v_confirm` to `RESET EVERYTHING EXCEPT ADMIN AND HR`, and run the whole file in the Supabase SQL Editor. It refuses (and changes nothing) without the phrase, or if either kept account is missing or has the wrong role.
2. One transaction: a failed guard, a blocked delete, or a failed final check rolls everything back. The single result lists the rows deleted per table, then the remaining counts with the expected value (`user_account` 2, `auth.users` 2, 0 for every emptied table).
3. Storage is not touched by SQL: empty the buckets in the dashboard afterwards (**Storage → resumes → select all (incl. `drafts/`) → Delete**, then the same for **documents**).
4. Sign in as admin and HR to check, then create the test companies, vacancies, and applicants from scratch.

---

## Step 5 — Daily workflow

```
git checkout master && git pull
git checkout -b feat/p4-3-apply-endpoint
```
1. New Claude conversation (Plan mode) → `/task P4.3`.
2. Read the plan. Comment on anything that conflicts with the PRD. Approve.
3. Switch to **Manual** mode and review each diff as Claude edits.
4. Run the app yourself (`pnpm dev`) and try the feature.
5. `/done` → Claude runs tests, lint, `algo:check`, updates CHANGELOG and ROADMAP, and proposes a commit message.
6. Commit from the Source Control panel, push, open a PR (template auto-fills), get a teammate's review, merge.

**Tips**
- Select code and press `Alt+K` to reference exact lines (e.g. `@algorithm.py#120-140`) in your prompt.
- Made a mess? Hover a message → **Rewind code to here**.
- Long conversation getting slow? Start a new one, or type `/compact`.
- `/usage` shows how much of your plan's limit you've used.
- If Claude asks a business-rule question, decide as a team and write the answer into `docs/PRD.md`.
- Read and understand every line before committing. The panel will ask you about this code.
- **Sharing the running app with teammates:** in the **Ports** panel, forward **5173 only**. The Vite dev server proxies `/api` to the API on :5000 (`apps/web/.env`: `VITE_API_URL=/api`) and accepts `*.devtunnels.ms` hosts. Teammates on other accounts need **Public** visibility, which means anyone with the link can open the app, so stop forwarding after the session. Teammates log in with the seeded accounts and a password. Nobody signs up through the tunnel, because Supabase's confirmation link would point back to localhost.

---

## Step 6 — See the highlighted algorithm code

- **In the editor:** with Todo Tree installed, every `VERA-ALGO[...] BEGIN/END` line is highlighted yellow on navy. Open the Todo Tree panel (left Activity Bar) → **VERA-ALGO** to jump to each step.
- **Index:** `pnpm algo:map` → `docs/ALGORITHM_INDEX.md` (file + line links for every step).
- **Handout:** `pnpm algo:snippets` → `docs/ALGORITHM_CODE.md` (all algorithm code in pipeline order; print it for the defense).
- **Review with Claude:** `/algo` or `/algo COS-01`.
- **Explanation:** `docs/ALGORITHM.md` (formulas, worked example, walkthrough, panel Q&A).

---

## Troubleshooting

| Problem | Fix |
|---|---|
| No Spark icon | Open a file (a folder alone isn't enough), or Command Palette → **Developer: Reload Window**. |
| "Not logged in" | Type `/login`, or reload the window. |
| Claude edits without asking | Change the mode indicator to **Plan** or **Manual**. |
| `[svc] venv not found` | Create the venv and install deps: `cd apps/svc` → `py -3.13 -m venv .venv` → `.venv\Scripts\pip install -r requirements.lock.txt` (exact pins). |
| A photo or scanned resume answers "Images and scanned PDFs cannot be read right now (OCR is not set up…)" | Install **Tesseract 5** (Windows: the UB Mannheim installer, English data) and restart `pnpm dev`. If it is not in `C:/Program Files/Tesseract-OCR`, set `TESSERACT_CMD` in `apps/svc/.env` with **forward slashes**, e.g. `TESSERACT_CMD=C:/Program Files/Tesseract-OCR/tesseract.exe` (backslashes inside quotes break the path). Text PDFs and Word files work without it. |
| Web shows a blank page; console says `Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY` | Copy `apps/web/.env.example` to `apps/web/.env`, fill in the Supabase URL and publishable key, restart `pnpm dev`. |
| API exits with `Invalid environment in apps/api/.env` | Fill in the listed keys (copy names from `apps/api/.env.example`). `SVC_INTERNAL_KEY` must be 32+ characters. |
| `seed:admin` says `Fill these in apps/api/.env first` | Set `ADMIN_EMAIL`/`ADMIN_PASSWORD` and `HR_EMAIL`/`HR_PASSWORD` (8+ chars, 1 letter, 1 number), then rerun. |
| svc returns 401 / 503 | `SVC_INTERNAL_KEY` is missing (503) or differs (401) between `apps/svc/.env` and `apps/api/.env`. Set the same value in both and restart `pnpm dev`. |
| `pnpm dev:turbo` / `test:turbo` fails with `spawn UNKNOWN` | Windows Smart App Control blocks the unsigned `turbo.exe`. Use `pnpm dev` / `pnpm test` (they use `pnpm -r`, no turbo). |
| `pnpm algo:check` fails | It lists the file and line; usually a moved function lost its BEGIN/END marker. |
