# Decision 59 client accounts and client approval check (Windows PowerShell 5.1 compatible, ASCII only)
# Usage, from the repo root, with `pnpm dev` running:
#   powershell -ExecutionPolicy Bypass -File scripts/check-v2-client.ps1 -HrEmail <hr email> -ClientEmail <new address>
# ClientEmail must be a NEW, never-used address: the script creates the client account with it. The client password
# is prompted ONCE (hidden) and used only for that create and the client's logins: never printed, stored or logged.
#
# Before running:
#   - v2 (Day 9): the v2 migrations 1-16 are applied, then pnpm --filter api seed:admin and pnpm --filter api seed:demo
#     (the draft vacancies take the Cashier job role and skills from the bank; the script STOPS before creating
#     anything if one is missing). EVERY step needs migrations 15 (enum value 'client') and 16 (company_user,
#     company.requires_client_approval, job_vacancy.client_approval_*, vacancy_approval_event).
#   - The script prints the two read-only verification queries of docs/DATABASE_SCHEMA.md section 7 and waits for
#     VALUES (you ran them and the results match), then for CLIENT, before it changes anything:
#       file 15 (20261206015000_v2_client_role.sql): section 7 lines 1206-1214; query lines 1210-1212,
#         expected line 1214: 1 (client_role = the enum value 'client' exists in public.user_role).
#       file 16 (20261206016000_v2_client_accounts.sql): section 7 lines 1216-1243; query lines 1220-1239,
#         expected line 1241. Its 11 columns, in order:
#          1 approval_values  labels of the enum client_approval_status, in order (not_sent,pending,approved,changes_requested)
#          2 tables           company_user and vacancy_approval_event exist (2)
#          3 rls_on           both tables have row level security on (2)
#          4 policies         RLS policies on the two tables (0: the browser never reads app tables, rule 6)
#          5 vacancy_cols     job_vacancy.client_approval_status / _requested_at / _decided_at / _decided_by (4)
#          6 company_col      company.requires_client_approval (1)
#          7 checks           the 4 check constraints (job_vacancy approval state; event action, reason, comment)
#          8 idx              the 3 indexes (company_user_company_idx, job_vacancy_client_approval_idx,
#                             vacancy_approval_event_vacancy_idx)
#          9 requiring        companies with the flag on            } data counts: 0 right after applying; an
#         10 changed          vacancies not in state not_sent       } earlier run or the Demo client setup makes
#         11 events           rows of vacancy_approval_event        } them larger (then only 1-8 must match)
#   - If the client role is missing anyway, the script stops cleanly: the account create returns 502, or the client's
#     login has no client role in /api/me.
#
# What it checks (decision 59, TC-195 to TC-214 territory): the flag off / on, the publish guard (409 before the
# client's approval, 200 after), Send (no client yet, waiting, again), the client account (strict body, duplicate),
# the role boundaries (client vs staff / applicant routes), the client's list and the applicant-data whitelist of its
# vacancy detail, the cross-company 404, request changes (too short, valid), the edited take-back (an internal field
# keeps the approval, one counted field takes it back), approve, the flag-off take-back (withdrawn 1), the client's
# "taken back" notices, and the deactivation (403, sign-in blocked).
# What it creates: company "ZZ Client Check <ts>" (deliberately NOT 'ZZ Check%': company_user.company_id is ON DELETE
# RESTRICT, migration 16 line 12, so delete-check-vacancies.sql would fail on it) with the client account and the
# vacancies "ZZ Check V2C <ts> D1" (published at the end) and "... D2" (draft); company "ZZ Check V2C <ts> Company 2"
# with the draft "... DX". No applicant takes part, and nothing records an outcome, so nothing starts the automatic
# rematch (no Assert-OpenVacancies). Publishing D1 runs pool matching; its 249 cm minimum height fails every real pool
# applicant's prescreen, so nobody is invited. No SQL is run by this script; the end prints the leftovers and the
# exact manual cleanup steps.

param(
  [Parameter(Mandatory = $true)] [string]$HrEmail,
  [Parameter(Mandatory = $true)] [string]$ClientEmail,
  [string]$Api = "http://127.0.0.1:5000",
  [string]$EnvFile = "apps/web/.env"
)

$ErrorActionPreference = "Stop"
$script:Pass = 0
$script:Fail = 0
$script:Created = New-Object System.Collections.ArrayList   # what this run created (for Show-Cleanup)
$script:ClientUserId = $null
$script:ClientDeactivated = $false
$script:CompanyName = $null
Add-Type -AssemblyName System.Net.Http

function Check([string]$Name, [bool]$Ok, [string]$Detail = "") {
  if ($Ok) { $script:Pass++; Write-Host "PASS  $Name" -ForegroundColor Green }
  else     { $script:Fail++; Write-Host "FAIL  $Name  $Detail" -ForegroundColor Red }
}

function Info([string]$Text) { Write-Host "INFO  $Text" -ForegroundColor Cyan }

# The leftovers of this run and the manual cleanup (printed at the end and on every STOP after the first write).
function Show-Cleanup {
  if ($script:Created.Count -eq 0) { return }
  Write-Host "`nLeft behind by this run (throwaway data):" -ForegroundColor Yellow
  foreach ($line in $script:Created) { Write-Host "  - $line" -ForegroundColor Yellow }
  Write-Host "`nManual cleanup (this script runs no SQL), in this order:" -ForegroundColor Yellow
  Write-Host "  1. Run supabase/scripts/delete-check-vacancies.sql in the Supabase SQL editor: it removes every vacancy" -ForegroundColor Yellow
  Write-Host "     titled 'ZZ Check%' (D1, D2, DX; their approval events cascade) and the empty 'ZZ Check' companies" -ForegroundColor Yellow
  Write-Host "     (Company 2). The company '$($script:CompanyName)' stays: its name is outside 'ZZ Check%' on purpose." -ForegroundColor Yellow
  if ($script:ClientUserId) {
    if (-not $script:ClientDeactivated) {
      Write-Host "     The client account is still ACTIVE: deactivate it in User Management > Client accounts first." -ForegroundColor Yellow
    }
    Write-Host "  2. Supabase Dashboard > Authentication > Users > $ClientEmail > Delete user. user_account cascades from" -ForegroundColor Yellow
    Write-Host "     auth.users; company_user and the client's notifications cascade from user_account." -ForegroundColor Yellow
    Write-Host "     If the dashboard refuses to delete the user, copy the error and stop; do not delete rows by hand." -ForegroundColor Yellow
  } else {
    Write-Host "  2. No client account was created by this run (if the API log shows CLIENT_ACCOUNT_ORPHAN, delete that" -ForegroundColor Yellow
    Write-Host "     auth user in Supabase Dashboard > Authentication > Users; if it refuses, copy the error and stop)." -ForegroundColor Yellow
  }
  if ($script:CompanyName) {
    Write-Host "  3. Optional, after 1 and 2, in the SQL editor (deletes the company only when nothing points at it):" -ForegroundColor Yellow
    Write-Host "     delete from public.company c where c.company_name = '$($script:CompanyName)'" -ForegroundColor Yellow
    Write-Host "       and not exists (select 1 from public.job_vacancy v where v.company_id = c.company_id)" -ForegroundColor Yellow
    Write-Host "       and not exists (select 1 from public.company_user cu where cu.company_id = c.company_id);" -ForegroundColor Yellow
    Write-Host "     Expect DELETE 1. Or keep it: its client-approval flag is off at the end of a full run." -ForegroundColor Yellow
  }
}

function Stop-Check([string]$Text) { Write-Host "STOP  $Text" -ForegroundColor Red; Show-Cleanup; exit 1 }

# A state-changing step: on failure print the counts and STOP (nothing after it runs).
function Step([string]$Name, [bool]$Ok, [string]$Detail = "") {
  Check $Name $Ok $Detail
  if (-not $Ok) {
    Write-Host "`n== $($script:Pass) passed, $($script:Fail) failed ==" -ForegroundColor Red
    Stop-Check "A state change failed: '$Name'. Nothing after it was run. Check the API log, fix, and rerun with a new account."
  }
}

function Get-EnvValue([string[]]$Lines, [string]$Pattern) {
  $line = $Lines | Where-Object { $_ -match $Pattern } | Select-Object -First 1
  if (-not $line) { return "" }
  return ($line -replace '^[^=]+=', '' -replace '["'' ]', '')
}

function Req([string]$Method, [string]$Path, $Token, $Body = $null) {
  $headers = @{}
  if ($Token) { $headers.Authorization = "Bearer $Token" }
  $p = @{ Method = $Method; Uri = "$Api$Path"; Headers = $headers; ContentType = "application/json"; UseBasicParsing = $true }
  if ($null -ne $Body) { $p.Body = ($Body | ConvertTo-Json -Depth 8) }
  try {
    $r = Invoke-WebRequest @p
    $json = $null
    if ($r.Content) { try { $json = $r.Content | ConvertFrom-Json } catch {} }
    return [pscustomobject]@{ Status = [int]$r.StatusCode; Json = $json; Raw = $r.Content }
  } catch {
    $resp = $_.Exception.Response
    if ($null -eq $resp) { return [pscustomobject]@{ Status = 0; Json = $null; Raw = $_.Exception.Message } }
    $raw = $_.ErrorDetails.Message
    $json = $null
    if ($raw) { try { $json = $raw | ConvertFrom-Json } catch {} }
    return [pscustomobject]@{ Status = [int]$resp.StatusCode; Json = $json; Raw = $raw }
  }
}

# Collects every property name in a parsed JSON tree (for leak checks).
function Get-Keys($o) {
  if ($null -eq $o) { return }
  if ($o -is [string]) { return }
  if ($o -is [System.Collections.IEnumerable]) { foreach ($i in $o) { Get-Keys $i }; return }
  if ($o -is [pscustomobject]) {
    foreach ($prop in $o.PSObject.Properties) { $prop.Name; Get-Keys $prop.Value }
  }
}

function Login([string]$Email) {
  $sec  = Read-Host "Password for $Email" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  $pw   = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  try {
    $body = @{ email = $Email; password = $pw } | ConvertTo-Json
    return (Invoke-RestMethod -Method Post -Uri "$supabaseUrl/auth/v1/token?grant_type=password" `
      -Headers @{ apikey = $publishable } -ContentType "application/json" -Body $body).access_token
  } catch {
    Write-Host "Login failed for $($Email): $($_.ErrorDetails.Message)" -ForegroundColor Red; exit 1
  } finally { $pw = $null }
}

function Same-Keys($Object, [string[]]$Expected) {
  $got = (@($Object.PSObject.Properties | ForEach-Object { $_.Name }) | Sort-Object) -join ","
  return [pscustomobject]@{ Ok = ($got -eq (($Expected | Sort-Object) -join ",")); Got = $got }
}

# ---------------------------------------------------------------- v2 request helpers (Day 9; identical in every check script)
# Decision 46: a fixed test address (PSGC data in apps/api/data/psgc: Metro Manila > Quezon City > Alicia; 4-digit ZIP).
# The address is not a prescreen field; the ZZ vacancies are open to any location (cityCodes empty, decision 47).
$TestAddress = [ordered]@{
  addressLine = "ZZ Check Test Street"; provinceCode = "1300000000"; cityCode = "1381300000"; barangayCode = "1381300001"; zipCode = "1100"
}
# Decision 52: every ZZ vacancy carries the v1 reapply rule (1 year from the result, any failed result, no early
# reapply), so a changed default in System Settings never changes these checks.
$V1Reapply = @{ overridden = $true; waitValue = 1; waitUnit = "year"; appliesTo = "any_failed"; countsFrom = "result_date"; allowEarly = $false }
# Decisions 50 / 51: a vacancy's job role and skills come from the skills bank. pnpm --filter api seed:demo adds these;
# no check script creates a skill or a job role.
$DemoJobRoles = @("Cashier", "Store Crew")
$DemoSkills = @{
  "Cashier"    = @("Handling cash and giving correct change", "Operating a cash register or POS", "Serving and assisting customers", "Counting and balancing the cash drawer")
  "Store Crew" = @("Stocking and arranging items on shelves", "Keeping the store clean and organized", "Assisting customers in finding items", "Working under pressure during busy hours")
}

# The active job role with exactly this name (ignoring case), or $null.
function Find-JobRoleId([string]$Name) {
  $r = Req Get "/api/admin/job-roles?status=active" $hrTok
  if ($r.Status -ne 200) { Stop-Check "List job roles -> $($r.Status): $($r.Raw)" }
  $row = @($r.Json.data) | Where-Object { $_ -and "$($_.name)".ToLowerInvariant() -eq $Name.ToLowerInvariant() } | Select-Object -First 1
  if ($row) { return $row.jobRoleId }
  return $null
}

# The active skills with exactly these names (ignoring case), in the given order, and the names not found.
function Find-SkillIds([string[]]$Names) {
  $ids = @()
  $missing = @()
  foreach ($name in $Names) {
    $r = Req Get "/api/admin/skills/options?search=$([uri]::EscapeDataString($name))" $hrTok
    if ($r.Status -ne 200) { Stop-Check "Search the skills bank -> $($r.Status): $($r.Raw)" }
    $row = @($r.Json.data) | Where-Object { $_ -and "$($_.name)".ToLowerInvariant() -eq $name.ToLowerInvariant() } | Select-Object -First 1
    if ($row) { $ids += $row.skillId } else { $missing += $name }
  }
  return [pscustomobject]@{ Ids = $ids; Missing = $missing }
}

# Resolves the demo job roles and their skills before anything is created; STOPS when one is missing.
function Assert-DemoBank {
  $script:JobRoleIdOf = @{}
  $script:SkillIdsOf = @{}
  $missing = @()
  foreach ($role in $DemoJobRoles) {
    $id = Find-JobRoleId $role
    if ($id) { $script:JobRoleIdOf[$role] = $id } else { $missing += "job role $role" }
    $found = Find-SkillIds $DemoSkills[$role]
    $script:SkillIdsOf[$role] = $found.Ids
    $missing += $found.Missing
  }
  if ($missing.Count -gt 0) { Stop-Check "Run pnpm --filter api seed:demo first. Missing: $($missing -join '; ')" }
  Check "Skills bank: job roles Cashier and Store Crew and their 8 skills found (seed:demo)" $true
}

# Decision 54: the evaluate body = the ratings + the version of the profile the evaluation page was loaded with.
function Eval-Body([string]$AppId, $Ratings) {
  $page = (Req Get "/api/admin/applications/$AppId/evaluation" $hrTok).Json.data
  return @{ ratings = @($Ratings); profileVersion = "$($page.profileVersion)" }
}

# ---------------------------------------------------------------- client helpers (decision 59)
# The client password lives only in $clientSec (a SecureString, asked once). With-Plain is the ONLY place that turns
# it into text: to check the password rule, to create the account, or to log the client in; the copy is freed in
# finally. Failure details print the API / Supabase RESPONSE only, which never echoes the password.
$script:ClientLoginError = ""
function With-Plain([securestring]$Sec, [string]$Action, $Body = $null) {
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Sec)
  $plain = $null
  $payload = $null
  try {
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    if ($Action -eq "rule") {
      # PASSWORD_PATTERN (packages/shared/src/roles.js) and the create schema's 72-character limit
      return ($plain -match '^(?=.*[A-Za-z])(?=.*\d).{8,}$' -and $plain.Length -le 72)
    }
    if ($Action -eq "create") {
      $payload = @{}
      foreach ($k in $Body.Keys) { $payload[$k] = $Body[$k] }
      $payload.password = $plain
      return (Req Post "/api/admin/client-accounts" $hrTok $payload)
    }
    if ($Action -eq "login") {
      try {
        $payload = @{ email = $ClientEmailLc; password = $plain } | ConvertTo-Json
        return (Invoke-RestMethod -Method Post -Uri "$supabaseUrl/auth/v1/token?grant_type=password" `
          -Headers @{ apikey = $publishable } -ContentType "application/json" -Body $payload).access_token
      } catch {
        $script:ClientLoginError = "$($_.ErrorDetails.Message)"
        return $null
      }
    }
    throw "With-Plain: unknown action $Action"
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    $plain = $null
    $payload = $null
  }
}

function Client-Login { return (With-Plain $clientSec "login") }
function Error-Message($R) { return "$($R.Json.error.message)" }
function Hr-Vacancy([string]$Id) { return (Req Get "/api/admin/vacancies/$Id" $hrTok).Json.data }
function Send-Vacancy([string]$Id) { return (Req Post "/api/admin/vacancies/$Id/send-for-approval" $hrTok @{}) }
function Publish-Vacancy([string]$Id) { return (Req Post "/api/admin/vacancies/$Id/publish" $hrTok @{}) }
function Client-Tab([string]$Tab) { return (Req Get "/api/client/vacancies?tab=$Tab" $cTok) }
function Notices([string]$Token, [string]$Type) {
  $r = Req Get "/api/notifications?limit=50" $Token
  return @(@($r.Json.data) | Where-Object { $_ -and $_.type -eq $Type })
}

# The client's list row and vacancy detail (client-vacancies.service.js): an explicit whitelist, nothing else.
$ClientRowKeys = @("vacancyId", "jobTitle", "deploymentLocation", "slotsNeeded", "approvalStatus", "sentAt", "decidedAt")
$ClientDetailKeys = @("vacancyId", "jobTitle", "employmentType", "deploymentLocation", "slotsNeeded", "jobDescription",
  "keyResponsibilities", "requiredSkills", "experienceRequirement", "minAge", "maxAge", "genderRequirement",
  "minEducationLevel", "minHeightCm", "approvalStatus", "sentAt", "decidedAt", "latestComment")
# Never in the client's view: applicant data, scores and agency settings, contact data, the company.
$ClientBanned = '(?i)applicant|application|score|matching|threshold|passing|cap|weight|reapply|email|contact|phone|address|status_?reason|company'

$WaitingForClient = "Waiting for client approval."   # WAITING_FOR_CLIENT_APPROVAL, packages/shared/src/clientApproval.js
$NotApproving = "This client does not approve vacancies in VERA."
$NotWaiting = "This vacancy is no longer waiting for your approval."

# ---------------------------------------------------------------- setup
Write-Host "`n== Decision 59 client accounts and client approval check ==`n"

$hrEmailLc = $HrEmail.Trim().ToLowerInvariant()
$ClientEmailLc = $ClientEmail.Trim().ToLowerInvariant()
if (@($hrEmailLc, $ClientEmailLc) -contains "juan@vera.test") { Stop-Check "juan@vera.test is never used by this check." }
if ($hrEmailLc -eq $ClientEmailLc) { Stop-Check "HR and the client must be two different accounts." }

if (-not (Test-Path $EnvFile)) { Stop-Check "Run this from the repo root ($EnvFile not found)." }
$envLines    = Get-Content $EnvFile
$supabaseUrl = Get-EnvValue $envLines '^VITE_SUPABASE_URL='
$publishable = Get-EnvValue $envLines '^VITE_SUPABASE_(PUBLISHABLE|ANON)_KEY='
if (-not $supabaseUrl -or $publishable.Length -lt 30) { Stop-Check "Could not read VITE_SUPABASE_URL / publishable key from $EnvFile." }

$r = Req Get "/api/health" $null
$healthy = $r.Status -eq 200 -and $r.Json.data.db -eq "up"
Check "API health (db up)" $healthy "status $($r.Status): $($r.Raw)"
if (-not $healthy) { Stop-Check "Start pnpm dev first." }

$hrTok = Login $HrEmail
Check "Supabase login (HR)" ([bool]$hrTok)
$me = (Req Get "/api/me" $hrTok).Json.data
if ($me.role -ne "hr" -and $me.role -ne "admin") { Stop-Check "$HrEmail is not an HR/admin account." }

# ---------------------------------------------------------------- 0. read-only guards (nothing changes yet)
$r = Req Get "/api/admin/client-accounts" $hrTok
if ($r.Status -ne 200) {
  Stop-Check "GET /api/admin/client-accounts -> $($r.Status): $($r.Raw). Apply migrations 15 then 16 (docs/DATABASE_SCHEMA.md section 7) and restart the API. Nothing was changed."
}
Check "Client accounts list readable (migration 16: company_user)" $true
if (@($r.Json.data | Where-Object { $_ -and "$($_.email)".ToLowerInvariant() -eq $ClientEmailLc }).Count -gt 0) {
  Stop-Check "$ClientEmail is already a client account. Pass a new, never-used address. Nothing was changed."
}

Assert-DemoBank

$clientSec = Read-Host "Password for the NEW client account $ClientEmail (asked once; 8+ characters with a letter and a digit)" -AsSecureString
if (-not (With-Plain $clientSec "rule")) {
  Stop-Check "The client password needs 8 to 72 characters with at least one letter and one digit. Nothing was changed."
}

# ---------------------------------------------------------------- 1. migration pre-check (typed VALUES), then CLIENT
Write-Host "`nRead-only pre-check: run these two queries in the Supabase SQL editor (docs/DATABASE_SCHEMA.md section 7)." -ForegroundColor Yellow
Write-Host "-- File 15 (20261206015000_v2_client_role.sql), section 7 lines 1210-1212. Expected (line 1214): 1" -ForegroundColor Yellow
Write-Host @'
select count(*) as client_role
  from pg_enum e join pg_type t on t.oid = e.enumtypid
 where t.typname = 'user_role' and t.typnamespace = 'public'::regnamespace and e.enumlabel = 'client';
'@
Write-Host "`n-- File 16 (20261206016000_v2_client_accounts.sql), section 7 lines 1220-1239. Expected (line 1241) below." -ForegroundColor Yellow
Write-Host @'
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
'@
# Line 1241 separates the values with a middle dot (U+00B7); it is built here so this file stays ASCII only.
$Dot = [string][char]0x00B7
$Expected16 = 'not_sent,pending,approved,changes_requested ~ 2 ~ 2 ~ 0 ~ 4 ~ 1 ~ 4 ~ 3 ~ 0 ~ 0 ~ 0' -replace '~', $Dot
Write-Host "Expected (line 1241): $Expected16" -ForegroundColor Yellow
Write-Host "  Columns: 1 approval_values (the enum labels in order), 2 tables, 3 rls_on, 4 policies, 5 vacancy_cols," -ForegroundColor Yellow
Write-Host "  6 company_col, 7 checks, 8 idx; 9 requiring, 10 changed, 11 events are data counts: 0 right after applying," -ForegroundColor Yellow
Write-Host "  larger after an earlier run or the Demo client setup (then only columns 1-8 must match)." -ForegroundColor Yellow
$answer = Read-Host "Type VALUES if both results match"
if ($answer -ne "VALUES") { Write-Host "Stopped before changing anything. Apply migrations 15 then 16 (section 7) first." -ForegroundColor Yellow; exit 1 }

$ts = (Get-Date).ToString("yyyyMMdd-HHmmss")
$c1Name = "ZZ Client Check $ts"
Write-Host "`nNext steps create, permanently:" -ForegroundColor Yellow
Write-Host "  - company '$c1Name' with the client account $ClientEmail (deactivated at the end) and the vacancies" -ForegroundColor Yellow
Write-Host "    'ZZ Check V2C $ts D1' (published at the end) and 'ZZ Check V2C $ts D2' (draft);" -ForegroundColor Yellow
Write-Host "  - company 'ZZ Check V2C $ts Company 2' with the draft 'ZZ Check V2C $ts DX'." -ForegroundColor Yellow
Write-Host "  delete-check-vacancies.sql removes the vacancies and Company 2, NOT the client account or '$c1Name'" -ForegroundColor Yellow
Write-Host "  (the manual steps are printed at the end)." -ForegroundColor Yellow
$answer = Read-Host "Type CLIENT to continue"
if ($answer -ne "CLIENT") { Write-Host "Stopped before changing anything." -ForegroundColor Yellow; exit 1 }

# ---------------------------------------------------------------- 2. companies and drafts (admin API)
$CashierText = @{
  jobDescription = "CHECK ONLY. Handles payments at the counter and serves customers in a busy supermarket."
  keyResponsibilities = "Process cash and cashless payments`nIssue receipts and give correct change`nCount and balance the cash drawer at the end of each shift`nAssist customers at the counter"
  jobRole = "Cashier"   # decisions 50 / 51: job role and skills from the bank ($DemoSkills)
  experienceRequirement = "Experience as a cashier or sales staff in a retail store, grocery or supermarket, handling payments and serving customers"
}

function New-Company([string]$Name, [string]$Note) {
  $r = Req Post "/api/admin/companies" $hrTok @{
    companyName = $Name; industry = "Check script (delete me)"; description = $null; website = $null
    contactPersonName = "ZZ Check"; contactPersonPosition = $null; contactEmail = "zz-check-v2c@example.com"; contactNumber = $null
  }
  if ($r.Status -ne 201) { Stop-Check "Create company '$Name' -> $($r.Status): $($r.Raw)" }
  [void]$script:Created.Add("company '$Name' ($($r.Json.data.companyId)), $Note")
  return $r.Json.data
}

# The full draft body (a draft edit resends every field); $Overrides replaces single fields.
function Vacancy-Body([string]$CompanyId, [string]$Name, [hashtable]$Overrides = @{}) {
  $Text = $CashierText
  $body = @{
    companyId = $CompanyId; jobTitle = "ZZ Check V2C $ts $Name"
    jobDescription = $Text.jobDescription; keyResponsibilities = $Text.keyResponsibilities
    jobRoleId = $script:JobRoleIdOf[$Text.jobRole]; skillIds = $script:SkillIdsOf[$Text.jobRole]
    experienceRequirement = $Text.experienceRequirement; cityCodes = @(); reapply = $V1Reapply
    minAge = 18; maxAge = 35; genderRequirement = "any"
    minEducationLevel = "senior_high"; minHeightCm = 249; deploymentLocation = "Check only"; employmentType = "Full-time"  # check-only height: publishing starts pool matching; no real applicant is 249 cm or taller
    slotsNeeded = 1; applicationCap = 8; endorsementCount = 1; matchingThreshold = 40; passingScore = 50
    sectionWeights = @(@{ sectionCode = "A"; weight = 30 }, @{ sectionCode = "B"; weight = 30 }, @{ sectionCode = "C"; weight = 40 })
  }
  foreach ($k in $Overrides.Keys) { $body[$k] = $Overrides[$k] }
  return $body
}

function New-Draft([string]$CompanyId, [string]$Name, [string]$Owner) {
  $r = Req Post "/api/admin/vacancies" $hrTok (Vacancy-Body $CompanyId $Name)
  if ($r.Status -ne 201) { Stop-Check "Create vacancy $Name -> $($r.Status): $($r.Raw)" }
  [void]$script:Created.Add("vacancy 'ZZ Check V2C $ts $Name' ($($r.Json.data.vacancyId)) of $Owner, removed by delete-check-vacancies.sql")
  $v = Hr-Vacancy $r.Json.data.vacancyId
  Check "Vacancy $Name created (draft, approval not_sent)" ($v.status -eq "draft" -and $v.clientApproval.status -eq "not_sent") "got $($v.status) / $($v.clientApproval.status)"
  return $v
}

$c1 = New-Company $c1Name "NOT removed by delete-check-vacancies.sql (cleanup step 3)"
$script:CompanyName = $c1Name
$c2 = New-Company "ZZ Check V2C $ts Company 2" "removed by delete-check-vacancies.sql"
Check "New company: Requires client approval is off (default)" ((Req Get "/api/admin/companies/$($c1.companyId)" $hrTok).Json.data.requiresClientApproval -eq $false) ""
$d1 = New-Draft $c1.companyId "D1" "'$c1Name'"
$dx = New-Draft $c2.companyId "DX" "Company 2"
Info "Company $($c1.companyId) | D1 $($d1.vacancyId) | Company 2 $($c2.companyId) | DX $($dx.vacancyId)"

# ---------------------------------------------------------------- 3. flag off -> on, the publish guard, no client yet
$r = Send-Vacancy $d1.vacancyId
Check "Flag off: Send D1 -> 409 '$NotApproving'" ($r.Status -eq 409 -and (Error-Message $r) -eq $NotApproving) "got $($r.Status): $($r.Raw)"
$r = Req Patch "/api/admin/companies/$($c1.companyId)/client-approval" $hrTok @{ requiresClientApproval = $true }
Step "Flag on (Requires client approval) -> 200, withdrawn 0" ($r.Status -eq 200 -and $r.Json.data.requiresClientApproval -eq $true -and $r.Json.data.withdrawn -eq 0) "got $($r.Status): $($r.Raw)"
$v = Hr-Vacancy $d1.vacancyId
Check "HR view of D1: required, not_sent, Publish blocked '$WaitingForClient'" ($v.clientApproval.required -eq $true -and $v.clientApproval.status -eq "not_sent" -and $v.clientApproval.publishBlockedReason -eq $WaitingForClient) ($v.clientApproval | ConvertTo-Json -Compress -Depth 4)
$r = Publish-Vacancy $d1.vacancyId
Check "Publish D1 before the client's approval -> 409 '$WaitingForClient'" ($r.Status -eq 409 -and (Error-Message $r) -eq $WaitingForClient) "got $($r.Status): $($r.Raw)"
$r = Send-Vacancy $d1.vacancyId
Check "Send D1 with no client account -> 409 'no active client account yet'" ($r.Status -eq 409 -and (Error-Message $r) -like "*has no active client account yet*") "got $($r.Status): $($r.Raw)"

# ---------------------------------------------------------------- 4. the client account
$accountBody = @{ companyId = $c1.companyId; email = $ClientEmailLc; fullName = "ZZ Client Check" }
$r = Req Post "/api/admin/client-accounts" $hrTok @{ companyId = $c1.companyId; email = $ClientEmailLc; fullName = "ZZ Client Check"; password = "Check1234x"; role = "admin" }
if ($r.Status -eq 201) {
  $script:ClientUserId = $r.Json.data.userId
  [void]$script:Created.Add("client account $ClientEmail ($($script:ClientUserId)), made by the strict-body test with a dummy password")
  Stop-Check "Create with an extra 'role' key -> 201: the strict body check is broken."
}
Check "Create with an extra 'role' key -> 400 (strict body; dummy password, nothing created)" ($r.Status -eq 400) "got $($r.Status): $($r.Raw)"

$r = With-Plain $clientSec "create" $accountBody
if ($r.Status -eq 502) {
  Stop-Check "Create the client account -> 502 ($(Error-Message $r)). The client role is missing or the auth trigger refused it: apply migration 15 (enum value 'client'), then 16, run their section 7 checks, restart the API, rerun with a new ClientEmail."
}
Step "Create the client account -> 201" ($r.Status -eq 201 -and $r.Json.data.userId) "got $($r.Status): $($r.Raw)"
$script:ClientUserId = $r.Json.data.userId
[void]$script:Created.Add("client account $ClientEmail ($($script:ClientUserId)) of '$c1Name', NOT removed by delete-check-vacancies.sql (cleanup step 2)")
Check "Created account: the company, active, no password field in the response" ($r.Json.data.companyId -eq $c1.companyId -and $r.Json.data.accountStatus -eq "active" -and @(Get-Keys $r.Json | Where-Object { $_ -match '(?i)password' }).Count -eq 0) ($r.Json.data | ConvertTo-Json -Compress)
$r = Req Get "/api/admin/client-accounts?companyId=$($c1.companyId)" $hrTok
$rows = @($r.Json.data | Where-Object { $_ })
Check "Client accounts of the company: exactly this one (active, the company's name)" ($r.Status -eq 200 -and $rows.Count -eq 1 -and $rows[0].userId -eq $script:ClientUserId -and $rows[0].accountStatus -eq "active" -and $rows[0].companyName -eq $c1Name) "got $($r.Status), $($rows.Count) rows"
$r = Req Post "/api/admin/client-accounts" $hrTok @{ companyId = $c1.companyId; email = $ClientEmailLc; fullName = "ZZ Client Check"; password = "Check1234x" }
Check "Create the same email again -> 409 (dummy password, refused before Supabase)" ($r.Status -eq 409) "got $($r.Status): $($r.Raw)"

# ---------------------------------------------------------------- 5. the client logs in; Send
$cTok = Client-Login
if (-not $cTok) { Stop-Check "The new client account could not log in: $($script:ClientLoginError)" }
$r = Req Get "/api/me" $cTok
if ($r.Status -ne 200 -or $r.Json.data.role -ne "client") {
  Stop-Check "The client's login has no client role in /api/me (got $($r.Status), role '$($r.Json.data.role)'): migration 15 or the auth trigger. Run the section 7 checks."
}
Check "/api/me: role client with its company" ($r.Json.data.company.companyId -eq $c1.companyId -and $r.Json.data.company.companyName -eq $c1Name) ($r.Json.data.company | ConvertTo-Json -Compress)

$r = Send-Vacancy $d1.vacancyId
Step "Send D1 -> 200, pending" ($r.Status -eq 200 -and $r.Json.data.clientApproval.status -eq "pending") "got $($r.Status): $($r.Raw)"
$r = Send-Vacancy $d1.vacancyId
Check "Send D1 again -> 409 'Already waiting for the client.'" ($r.Status -eq 409 -and (Error-Message $r) -eq "Already waiting for the client.") "got $($r.Status): $($r.Raw)"
$r = Publish-Vacancy $d1.vacancyId
Check "Publish D1 while pending -> 409 '$WaitingForClient'" ($r.Status -eq 409 -and (Error-Message $r) -eq $WaitingForClient) "got $($r.Status): $($r.Raw)"

# ---------------------------------------------------------------- 6. role boundaries and the client's view
foreach ($path in @("/api/admin/board", "/api/applicant/vacancies", "/api/admin/client-accounts")) {
  $r = Req Get $path $cTok
  Check "Client token on $path -> 403" ($r.Status -eq 403) "got $($r.Status)"
}
$r = Req Get "/api/client/vacancies" $hrTok
Check "HR token on /api/client/vacancies -> 403" ($r.Status -eq 403) "got $($r.Status)"

$r = Client-Tab "pending"
$rows = @($r.Json.data | Where-Object { $_ })
Step "Client 'Needs approval' tab -> 200 with D1 only (count 1)" ($r.Status -eq 200 -and $rows.Count -eq 1 -and $rows[0].vacancyId -eq $d1.vacancyId -and $r.Json.meta.counts.pending -eq 1) "got $($r.Status), $($rows.Count) rows"
$k = Same-Keys $rows[0] $ClientRowKeys
Check "Client list row: exactly the 7 whitelisted fields" $k.Ok "keys: $($k.Got)"

$r = Req Get "/api/client/vacancies/$($d1.vacancyId)" $cTok
Step "Client detail of D1 -> 200" ($r.Status -eq 200) "got $($r.Status): $($r.Raw)"
$k = Same-Keys $r.Json.data $ClientDetailKeys
Check "Client detail: exactly the 18 whitelisted fields" $k.Ok "keys: $($k.Got)"
$bad = @(Get-Keys $r.Json | Where-Object { $_ -match $ClientBanned } | Sort-Object -Unique)
Check "Client detail: no applicant, score, agency-setting, contact or company field" ($bad.Count -eq 0) "keys: $($bad -join ', ')"
Check "Client detail: D1 pending, its 4 skills from the bank as lines" ($r.Json.data.approvalStatus -eq "pending" -and @($r.Json.data.requiredSkills).Count -eq 4) ($r.Json.data | ConvertTo-Json -Compress -Depth 4)

$n = Notices $cTok "client_vacancy_sent"
Check "Client notice 'Vacancy to approve: <D1>'" ($n.Count -eq 1 -and "$($n[0].title)" -eq "Vacancy to approve: $($d1.jobTitle)") "got $($n.Count)"

# Cross-company: DX belongs to Company 2. The GET 404 could also come from DX not being sent; approve and request
# changes lock the vacancy by id AND the client's company only (lockClientVacancy), so their 404 is the company proof.
# (A pending vacancy of another company would need a second client account, which this script does not create.)
$r = Req Get "/api/client/vacancies/$($dx.vacancyId)" $cTok
Check "Cross-company: client GET of Company 2's DX -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Req Post "/api/client/vacancies/$($dx.vacancyId)/approve" $cTok @{}
Check "Cross-company: client approve of DX -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Req Post "/api/client/vacancies/$($dx.vacancyId)/request-changes" $cTok @{ comment = "ZZ check: cross-company request." }
Check "Cross-company: client request changes of DX -> 404" ($r.Status -eq 404) "got $($r.Status)"
Check "DX unchanged (draft, not_sent, no history)" ((Hr-Vacancy $dx.vacancyId).clientApproval.status -eq "not_sent" -and @((Hr-Vacancy $dx.vacancyId).clientApproval.history | Where-Object { $_ }).Count -eq 0) ""

# ---------------------------------------------------------------- 7. request changes, send again
$r = Req Post "/api/client/vacancies/$($d1.vacancyId)/request-changes" $cTok @{ comment = "abc" }
Check "Request changes with 'abc' -> 400 (5 characters minimum)" ($r.Status -eq 400) "got $($r.Status): $($r.Raw)"
$comment = "ZZ check: please change the deployment location."
$r = Req Post "/api/client/vacancies/$($d1.vacancyId)/request-changes" $cTok @{ comment = $comment }
Step "Request changes -> 200, changes_requested" ($r.Status -eq 200 -and $r.Json.data.approvalStatus -eq "changes_requested") "got $($r.Status): $($r.Raw)"
$v = Hr-Vacancy $d1.vacancyId
$h = @($v.clientApproval.history | Where-Object { $_ })
Check "HR view: changes_requested, newest event = the client's comment" ($v.clientApproval.status -eq "changes_requested" -and $h[0].action -eq "changes_requested" -and $h[0].comment -eq $comment -and $h[0].actorRole -eq "client") ($h[0] | ConvertTo-Json -Compress)
$n = @(Notices $hrTok "hr_vacancy_changes_requested" | Where-Object { "$($_.title)" -eq "Changes requested: $($d1.jobTitle)" })
Check "HR notice 'Changes requested: <D1>' with the comment" ($n.Count -ge 1 -and "$($n[0].message)".Contains($comment)) "got $($n.Count)"
$r = Publish-Vacancy $d1.vacancyId
Check "Publish D1 with changes requested -> 409 '$WaitingForClient'" ($r.Status -eq 409 -and (Error-Message $r) -eq $WaitingForClient) "got $($r.Status): $($r.Raw)"
$r = Req Post "/api/client/vacancies/$($d1.vacancyId)/approve" $cTok @{}
Check "Client approve after requesting changes -> 409 '$NotWaiting'" ($r.Status -eq 409 -and (Error-Message $r) -eq $NotWaiting) "got $($r.Status): $($r.Raw)"
$r = Send-Vacancy $d1.vacancyId
Step "HR sends D1 again -> 200, pending" ($r.Status -eq 200 -and $r.Json.data.clientApproval.status -eq "pending") "got $($r.Status): $($r.Raw)"

# ---------------------------------------------------------------- 8. the edited take-back
$d1Overrides = @{ passingScore = 55 }   # internal: an agency setting the client does not approve
$events = @((Hr-Vacancy $d1.vacancyId).clientApproval.history | Where-Object { $_ }).Count
$r = Req Patch "/api/admin/vacancies/$($d1.vacancyId)" $hrTok (Vacancy-Body $c1.companyId "D1" $d1Overrides)
Step "Edit D1's passing score only (internal) -> 200" ($r.Status -eq 200) "got $($r.Status): $($r.Raw)"
$v = Hr-Vacancy $d1.vacancyId
Check "Internal edit keeps the approval: still pending, no new event" ($v.clientApproval.status -eq "pending" -and @($v.clientApproval.history | Where-Object { $_ }).Count -eq $events) "got $($v.clientApproval.status), $(@($v.clientApproval.history).Count) events"

$d1Overrides.deploymentLocation = "Check only (edited)"   # counted: on the client's page
$r = Req Patch "/api/admin/vacancies/$($d1.vacancyId)" $hrTok (Vacancy-Body $c1.companyId "D1" $d1Overrides)
Step "Edit D1's deployment location only (one counted field) -> 200" ($r.Status -eq 200) "got $($r.Status): $($r.Raw)"
$v = Hr-Vacancy $d1.vacancyId
$h = @($v.clientApproval.history | Where-Object { $_ })
Check "Counted edit takes the approval back: not_sent, one new event 'withdrawn / edited' by HR" ($v.clientApproval.status -eq "not_sent" -and $h.Count -eq ($events + 1) -and $h[0].action -eq "withdrawn" -and $h[0].withdrawReason -eq "edited" -and $h[0].actorRole -eq $me.role) ($h[0] | ConvertTo-Json -Compress)
$r = Client-Tab "pending"
Check "Client 'Needs approval' tab: D1 gone (count 0)" ($r.Status -eq 200 -and @($r.Json.data | Where-Object { $_ }).Count -eq 0 -and $r.Json.meta.counts.pending -eq 0) "got $($r.Status)"
$r = Req Get "/api/client/vacancies/$($d1.vacancyId)" $cTok
Check "Client detail of the taken-back D1 -> 404" ($r.Status -eq 404) "got $($r.Status)"
$n = @(Notices $cTok "client_vacancy_withdrawn")
Check "Client's taken-back notice 'Vacancy taken back: <D1>' (1)" ($n.Count -eq 1 -and "$($n[0].title)" -eq "Vacancy taken back: $($d1.jobTitle)") "got $($n.Count)"
$r = Send-Vacancy $d1.vacancyId
Step "HR sends the edited D1 -> 200, pending" ($r.Status -eq 200 -and $r.Json.data.clientApproval.status -eq "pending") "got $($r.Status): $($r.Raw)"

# ---------------------------------------------------------------- 9. approve, then publish
$r = Req Post "/api/client/vacancies/$($d1.vacancyId)/approve" $cTok @{}
Step "Client approves D1 -> 200, approved" ($r.Status -eq 200 -and $r.Json.data.approvalStatus -eq "approved") "got $($r.Status): $($r.Raw)"
$r = Req Post "/api/client/vacancies/$($d1.vacancyId)/approve" $cTok @{}
Check "Approve again -> 409 '$NotWaiting'" ($r.Status -eq 409 -and (Error-Message $r) -eq $NotWaiting) "got $($r.Status): $($r.Raw)"
$n = @(Notices $hrTok "hr_vacancy_approved" | Where-Object { "$($_.title)" -eq "Client approved: $($d1.jobTitle)" })
Check "HR notice 'Client approved: <D1>'" ($n.Count -ge 1) "got $($n.Count)"
$v = Hr-Vacancy $d1.vacancyId
Check "HR view: approved, Publish no longer blocked" ($v.clientApproval.status -eq "approved" -and $null -eq $v.clientApproval.publishBlockedReason) ($v.clientApproval | ConvertTo-Json -Compress -Depth 4)
$r = Publish-Vacancy $d1.vacancyId
Step "Publish the approved D1 -> 200" ($r.Status -eq 200) "got $($r.Status): $($r.Raw)"
Check "D1 is open" ((Hr-Vacancy $d1.vacancyId).status -eq "open") ""
$r = Client-Tab "approved"
$rows = @($r.Json.data | Where-Object { $_ })
Check "Client 'Approved' tab lists D1 (published stays visible)" ($r.Status -eq 200 -and $rows.Count -eq 1 -and $rows[0].vacancyId -eq $d1.vacancyId -and $rows[0].approvalStatus -eq "approved") "got $($r.Status), $($rows.Count) rows"

# ---------------------------------------------------------------- 10. the flag-off take-back
$d2 = New-Draft $c1.companyId "D2" "'$c1Name'"
$r = Send-Vacancy $d2.vacancyId
Step "Send D2 -> 200, pending" ($r.Status -eq 200 -and $r.Json.data.clientApproval.status -eq "pending") "got $($r.Status): $($r.Raw)"
$r = Req Patch "/api/admin/companies/$($c1.companyId)/client-approval" $hrTok @{ requiresClientApproval = $false }
Step "Flag off -> 200" ($r.Status -eq 200 -and $r.Json.data.requiresClientApproval -eq $false) "got $($r.Status): $($r.Raw)"
Check "Flag off took back exactly one draft (withdrawn 1: D2; the open D1 is not a draft)" ($r.Json.data.withdrawn -eq 1) "got withdrawn $($r.Json.data.withdrawn)"
$v = Hr-Vacancy $d2.vacancyId
$h = @($v.clientApproval.history | Where-Object { $_ })
Check "D2: not_sent, newest event 'withdrawn / flag_off'" ($v.status -eq "draft" -and $v.clientApproval.status -eq "not_sent" -and $h[0].action -eq "withdrawn" -and $h[0].withdrawReason -eq "flag_off") ($h[0] | ConvertTo-Json -Compress)
$v = Hr-Vacancy $d1.vacancyId
Check "D1 untouched: open, approved" ($v.status -eq "open" -and $v.clientApproval.status -eq "approved") "got $($v.status) / $($v.clientApproval.status)"
$r = Req Get "/api/client/vacancies/$($d2.vacancyId)" $cTok
Check "Client detail of the taken-back D2 -> 404" ($r.Status -eq 404) "got $($r.Status)"
$n = @(Notices $cTok "client_vacancy_withdrawn")
Check "Client's taken-back notices: 2, the newest for D2" ($n.Count -eq 2 -and "$($n[0].title)" -eq "Vacancy taken back: $($d2.jobTitle)") "got $($n.Count)"
$r = Send-Vacancy $d2.vacancyId
Check "Flag off: Send D2 -> 409 '$NotApproving'" ($r.Status -eq 409 -and (Error-Message $r) -eq $NotApproving) "got $($r.Status): $($r.Raw)"

# ---------------------------------------------------------------- 11. deactivate the client account
$r = Req Patch "/api/admin/client-accounts/$($script:ClientUserId)/status" $hrTok @{ accountStatus = "inactive" }
Step "Deactivate the client account -> 200, inactive" ($r.Status -eq 200 -and $r.Json.data.accountStatus -eq "inactive") "got $($r.Status): $($r.Raw)"
$script:ClientDeactivated = $true
$blocked = $r.Json.data.signInBlocked -eq $true
if ($blocked) { Check "Sign-in blocked at Supabase (signInBlocked true)" $true }
else { Check "sign-in block failed" $false "signInBlocked false: press Deactivate again in User Management > Client accounts to retry the ban" }
$r = Req Get "/api/client/vacancies" $cTok
Check "The client's old token -> 403 (account deactivated)" ($r.Status -eq 403) "got $($r.Status): $($r.Raw)"
if ($blocked) {
  $t = Client-Login
  Check "The client can no longer log in" (-not $t) "the login still returned a token"
  $t = $null
} else {
  Info "Skipped the 'login fails' check: the sign-in block failed (see the FAIL above)."
}
$rows = @((Req Get "/api/admin/client-accounts?companyId=$($c1.companyId)" $hrTok).Json.data | Where-Object { $_ })
Check "Client accounts list: the account is inactive" ($rows.Count -eq 1 -and $rows[0].accountStatus -eq "inactive") "got $($rows.Count) rows"

# ---------------------------------------------------------------- summary
$clientSec.Dispose()
$color = "Green"; if ($script:Fail -gt 0) { $color = "Red" }
Write-Host "`n== $($script:Pass) passed, $($script:Fail) failed ==" -ForegroundColor $color
Info "Final states: '$c1Name' flag off; D1 open (approved); D2 draft (not sent); DX draft; the client account deactivated."
Show-Cleanup

if ($script:Fail -gt 0) { exit 1 }
