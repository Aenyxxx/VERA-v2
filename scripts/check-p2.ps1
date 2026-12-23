# Phase 2 check: decisions 14 (final interview + notice), 37C (the fixed client stages For training -> For
# requirements -> For orientation -> Deployed, replacing decision 15's For hiring) and 21 (one endorsement packet PDF
# per applicant), with decision 32 / 39-3 (the final interview is in the Notify notice; Notify is the endorsement).
# Juan's defense path is rehearsed on throwaways at ZZ vacancies.
# Windows PowerShell 5.1 compatible, ASCII only.
# Usage, from the repo root, with `pnpm dev` running (api + svc) and the Phase 2 and 37C migrations applied:
#   powershell -ExecutionPolicy Bypass -File scripts/check-p2.ps1 -HrEmail <hr email> `
#     -ApplicantPEmail <p> -ApplicantQEmail <q> -ResumePath <Juan's demo resume PDF>
# All parameters are required (no default accounts); passwords are prompted and never stored.
#
# Before running:
#   - Apply 20261019000000_final_interview_values.sql and 20261019010000_final_interview.sql, then
#     20261024000000_outcome_stage_values.sql and 20261024010000_outcome_stages.sql (decision 37C), and run their
#     verification queries (docs/DATABASE_SCHEMA.md section 7).
#   - v2 (Day 9): the v2 migrations 1-16 are applied (docs/DATABASE_SCHEMA.md section 7), then
#     pnpm --filter api seed:admin and pnpm --filter api seed:demo. The ZZ vacancies take their job role and skills
#     from the skills bank by name (decisions 50 / 51); the script STOPS before creating anything if one is missing.
#     No check script creates a skill or a job role.
#     seed:demo opens Cashier and Store Crew: close both in Job Vacancies before running (see SAFETY).
#   - Create TWO fresh throwaway applicants (no profile yet): pnpm --filter api seed:applicant -- --email <email>
#   - ResumePath = Juan's demo resume (text PDF; passes the Cashier prescreen).
#
# SAFETY: Store Crew and Cashier (seed:demo opens both) must stay CLOSED while this check runs: Q's not-hired starts the
# automatic rematch, which scans every open vacancy. The script STOPS before changing anything, and before the rematch,
# if any vacancy other than this run's ZZ ones is open; it STOPS without answering if the offer is not this run's
# VR. Never touches Cashier, Store Crew, or juan@vera.test. No SQL is run by this script.
#
# What it creates (clean up with supabase/scripts/delete-check-vacancies.sql):
#   Companies "ZZ Check P2 <ts> Company 1 / 2" and published vacancies (Cashier text):
#     VP @1  slots 2, endorsement 2, passing 50, weights 30/30/40 -> P and Q interviewed, endorsed
#     VR @2  slots 1, endorsement 1, passing 50, weights 20/80/0  -> Q's automatic rematch target
#   Decision 39-3: Notify P, Q with the final interview (now) = the endorsement: both final_interview_scheduled at once,
#     ONE notice each (no 'endorsed' or 'scheduled' notice); Create endorsement is gone (404).
#   P: every stage (one notice each) -> Deployed (VP 1 of 2).
#   Q (Juan's path): For training -> For requirements -> not hired -> rematch offers VR -> accept -> for_endorsement
#     -> Notify Q at VR (an accepted offer, outside the place limit) = the endorsement, one notice -> every stage
#     -> Deployed -> VR filled. Packet of Q's VR item downloaded.
#   Item 92 (Dec 24, 2026): the endorsement packet is removed; section 5 downloads the score sheet PDF (the sheet,
#     then the application's own resume) instead, and checks that the packet route answers 404.

param(
  [Parameter(Mandatory = $true)] [string]$HrEmail,
  [Parameter(Mandatory = $true)] [string]$ApplicantPEmail,
  [Parameter(Mandatory = $true)] [string]$ApplicantQEmail,
  [Parameter(Mandatory = $true)] [string]$ResumePath,
  [string]$Api = "http://127.0.0.1:5000",
  [string]$EnvFile = "apps/web/.env"
)

$ErrorActionPreference = "Stop"
$script:Pass = 0
$script:Fail = 0
Add-Type -AssemblyName System.Net.Http

function Check([string]$Name, [bool]$Ok, [string]$Detail = "") {
  if ($Ok) { $script:Pass++; Write-Host "PASS  $Name" -ForegroundColor Green }
  else     { $script:Fail++; Write-Host "FAIL  $Name  $Detail" -ForegroundColor Red }
}

function Info([string]$Text) { Write-Host "INFO  $Text" -ForegroundColor Cyan }
function Stop-Check([string]$Text) { Write-Host "STOP  $Text" -ForegroundColor Red; exit 1 }

# A state-changing step: on failure print the counts and STOP (nothing after it runs).
function Step([string]$Name, [bool]$Ok, [string]$Detail = "") {
  Check $Name $Ok $Detail
  if (-not $Ok) {
    Write-Host "`n== $($script:Pass) passed, $($script:Fail) failed ==" -ForegroundColor Red
    Stop-Check "A state change failed: '$Name'. Nothing after it was run. Check the API log, fix, and rerun with new accounts."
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
  $p = @{ Method = $Method; Uri = "$Api$Path"; Headers = $headers; ContentType = "application/json"; UseBasicParsing = $true; TimeoutSec = 300 }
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

# GET a file: status, bytes, Content-Type, Content-Disposition and X-Resume (item 92: the score sheet PDF).
function Get-File([string]$Path, [string]$Token) {
  $client = New-Object System.Net.Http.HttpClient
  $client.Timeout = [TimeSpan]::FromMinutes(3)
  try {
    $client.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $Token)
    $resp = $client.GetAsync("$Api$Path").GetAwaiter().GetResult()
    $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $type = if ($resp.Content.Headers.ContentType) { $resp.Content.Headers.ContentType.MediaType } else { "" }
    $disposition = if ($resp.Content.Headers.ContentDisposition) { $resp.Content.Headers.ContentDisposition.ToString() } else { "" }
    $xResume = if ($resp.Headers.Contains("X-Resume")) { ($resp.Headers.GetValues("X-Resume") -join ",") } else { "" }
    return [pscustomobject]@{ Status = [int]$resp.StatusCode; Bytes = $bytes; Type = $type; Disposition = $disposition; XResume = $xResume }
  } finally { $client.Dispose() }
}

function Upload-Resume([string]$Token, [string]$Path) {
  $client = New-Object System.Net.Http.HttpClient
  $client.Timeout = [TimeSpan]::FromMinutes(3)
  try {
    $client.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", $Token)
    $content = New-Object System.Net.Http.MultipartFormDataContent
    $file = [System.Net.Http.ByteArrayContent]::new([System.IO.File]::ReadAllBytes($Path))
    $file.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse("application/pdf")
    $content.Add($file, "resume", [System.IO.Path]::GetFileName($Path))
    $resp = $client.PostAsync("$Api/api/applicant/resume/parse", $content).GetAwaiter().GetResult()
    $raw = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $json = $null
    if ($raw) { try { $json = $raw | ConvertFrom-Json } catch {} }
    return [pscustomobject]@{ Status = [int]$resp.StatusCode; Json = $json; Raw = $raw }
  } finally { $client.Dispose() }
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

function My-Application([string]$Token, [string]$VacancyId) {
  $r = Req Get "/api/applicant/applications" $Token
  return (@($r.Json.data) | Where-Object { $_.vacancyId -eq $VacancyId } | Select-Object -First 1)
}

function My-Notifications([string]$Token, [string]$Type) {
  $r = Req Get "/api/notifications?limit=50" $Token
  # The leading comma keeps the array: PowerShell 5.1 unrolls a returned one-element array into a bare object, which
  # has no .Count, so "$n.Count -ge 1" would be false even when the notice is there.
  return ,@(@($r.Json.data) | Where-Object { $_.type -eq $Type })
}

function Manila-Iso([datetime]$Utc) {
  return $Utc.AddHours(8).ToString("yyyy-MM-ddTHH:mm:ss", [Globalization.CultureInfo]::InvariantCulture) + "+08:00"
}

function Whole-Seconds([datetime]$Utc) {
  return [datetime]::new($Utc.Ticks - ($Utc.Ticks % [TimeSpan]::TicksPerSecond), [DateTimeKind]::Utc)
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

# Only this run's ZZ vacancies may be open (see SAFETY).
function Assert-OpenVacancies([string[]]$AllowedIds, [string]$When) {
  $r = Req Get "/api/admin/vacancies?status=open&pageSize=100" $hrTok
  if ($r.Status -ne 200) { Stop-Check "List open vacancies -> $($r.Status): $($r.Raw)" }
  $open = @($r.Json.data | Where-Object { $_ })
  $others = @($open | Where-Object { $AllowedIds -notcontains $_.vacancyId })
  if ($others.Count -gt 0) {
    $list = ($others | ForEach-Object { "'$($_.jobTitle)' ($($_.vacancyId), $($_.companyName))" }) -join "; "
    Stop-Check "$($When): other open vacancies could be offered to a throwaway: $list. Close them (or run delete-check-vacancies.sql for leftover ZZ Check ones) and rerun with new accounts."
  }
  Check "$($When): open vacancies are only this run's ZZ vacancies ($($open.Count) open)" $true
}

# ---------------------------------------------------------------- setup
Write-Host "`n== Phase 2 check (final interview, For hiring, endorsement packet) ==`n"

$keys = @("P", "Q")
$emailOf = @{ P = $ApplicantPEmail; Q = $ApplicantQEmail }
$emails = @($HrEmail, $ApplicantPEmail, $ApplicantQEmail) | ForEach-Object { $_.Trim().ToLowerInvariant() }
if ($emails -contains "juan@vera.test") { Stop-Check "juan@vera.test is never used by this check. Pass two throwaway applicants." }
if (@($emails | Sort-Object -Unique).Count -ne 3) { Stop-Check "HR and the two applicants must be three different accounts." }

if (-not (Test-Path $EnvFile)) { Stop-Check "Run this from the repo root ($EnvFile not found)." }
if (-not (Test-Path $ResumePath)) { Stop-Check "ResumePath not found: $ResumePath" }
$resumeFile = (Resolve-Path $ResumePath).Path
$envLines    = Get-Content $EnvFile
$supabaseUrl = Get-EnvValue $envLines '^VITE_SUPABASE_URL='
$publishable = Get-EnvValue $envLines '^VITE_SUPABASE_(PUBLISHABLE|ANON)_KEY='
if (-not $supabaseUrl -or $publishable.Length -lt 30) { Stop-Check "Could not read VITE_SUPABASE_URL / publishable key from $EnvFile." }

Write-Host @"

Pre-check: run the Phase 2 and decision 37C migration verification queries (docs/DATABASE_SCHEMA.md section 7) in
the Supabase SQL Editor (read-only). Expect: the enum has final_interview_scheduled, for_hiring, then for_training,
for_requirements, for_orientation last; is_active_application_status() gives t for final_interview_scheduled,
for_hiring and the three stages and f for hired; both index definitions list them; endorsement_item has
client_interview_at and final_interview_details.
Cashier and Store Crew (opened by seed:demo) must be CLOSED (Job Vacancies) before you continue.
"@ -ForegroundColor Yellow
$answer = Read-Host "Type MIGRATED if every verification query matches"
if ($answer -ne "MIGRATED") { Write-Host "Stopped: apply and verify the Phase 2 migrations first." -ForegroundColor Yellow; exit 1 }

$r = Req Get "/api/health" $null
$healthy = $r.Status -eq 200 -and $r.Json.data.db -eq "up"
Check "API health (db up)" $healthy "status $($r.Status): $($r.Raw)"
if (-not $healthy) { Stop-Check "Start pnpm dev first." }

$hrTok = Login $HrEmail
$tok = @{}
foreach ($k in $keys) { $tok[$k] = Login $emailOf[$k] }
$me = (Req Get "/api/me" $hrTok).Json.data
if ($me.role -ne "hr" -and $me.role -ne "admin") { Stop-Check "$HrEmail is not an HR/admin account." }
$hrUserId = $me.userId
foreach ($k in $keys) {
  $m = (Req Get "/api/me" $tok[$k]).Json.data
  if ($m.role -ne "applicant") { Stop-Check "$($emailOf[$k]) is not an applicant account." }
  if ($m.hasProfile) { Stop-Check "$($emailOf[$k]) already has a profile. Use a fresh throwaway (seed:applicant)." }
}

Assert-OpenVacancies @() "Before the check"

$rubric = @((Req Get "/api/admin/competencies" $hrTok).Json.data)
$counts = ($rubric | ForEach-Object { "$($_.sectionCode) $(@($_.items).Count)" }) -join " / "
if ($counts -ne "A 3 / B 9 / C 3") { Stop-Check "Unexpected Competency Profile rubric: $counts" }
Assert-DemoBank
# Juan's demo ratings (ALGORITHM.md section 6): 80.00 with 30/30/40, 83.33 with 20/80/0.
$pattern = @{ A = @(5, 4, 4); B = @(5, 5, 5, 4, 4, 4, 4, 4, 4); C = @(4, 4, 4) }
$ratings = @()
foreach ($section in $rubric) {
  $i = 0
  foreach ($item in @($section.items)) { $ratings += @{ competencyId = $item.competencyId; rating = $pattern[$section.sectionCode][$i] }; $i++ }
}

$ts = (Get-Date).ToString("yyyyMMdd-HHmmss")
Write-Host "`nNext steps create 2 companies and 2 published vacancies named 'ZZ Check P2 $ts ...' and change P and Q permanently:" -ForegroundColor Yellow
Write-Host "  P deployed at VP after every stage; Q not hired at VP (For requirements), rematched to VR, endorsed and deployed there (VR filled)." -ForegroundColor Yellow
$answer = Read-Host "Type P2 to continue"
if ($answer -ne "P2") { Write-Host "Stopped before changing anything." -ForegroundColor Yellow; exit 1 }

# ---------------------------------------------------------------- 1. companies, vacancies, profiles
$Text = @{
  jobDescription = "CHECK ONLY. Handles payments at the counter and serves customers in a busy supermarket."
  keyResponsibilities = "Process cash and cashless payments`nIssue receipts and give correct change`nCount and balance the cash drawer at the end of each shift"
  jobRole = "Cashier"   # decisions 50 / 51: job role and skills from the bank ($DemoSkills)
  experienceRequirement = "Experience as a cashier or sales staff in a retail store, grocery or supermarket, handling payments and serving customers"
}

function New-Company([int]$No) {
  $body = @{
    companyName = "ZZ Check P2 $ts Company $No"; industry = "Check script (delete me)"; description = $null; website = $null
    contactPersonName = "ZZ Check"; contactPersonPosition = $null; contactEmail = "zz-check-p2@example.com"; contactNumber = $null
  }
  $r = Req Post "/api/admin/companies" $hrTok $body
  if ($r.Status -ne 201) { Stop-Check "Create company $No -> $($r.Status): $($r.Raw)" }
  return $r.Json.data
}

function New-Vacancy([string]$Name, $Company, [int]$Slots, [int]$Endorsement, [int[]]$Weights) {
  $body = @{
    companyId = $Company.companyId; jobTitle = "ZZ Check P2 $ts $Name"
    jobDescription = $Text.jobDescription; keyResponsibilities = $Text.keyResponsibilities
    jobRoleId = $script:JobRoleIdOf[$Text.jobRole]; skillIds = $script:SkillIdsOf[$Text.jobRole]
    experienceRequirement = $Text.experienceRequirement; cityCodes = @(); reapply = $V1Reapply
    minAge = 18; maxAge = 35; genderRequirement = "any"
    minEducationLevel = "senior_high"; minHeightCm = 249; employmentType = "Full-time"  # check-only height: publishing starts pool matching; no real applicant is 249 cm or taller
    slotsNeeded = $Slots; applicationCap = 16; endorsementCount = $Endorsement; matchingThreshold = 40; passingScore = 50
    sectionWeights = @(@{ sectionCode = "A"; weight = $Weights[0] }, @{ sectionCode = "B"; weight = $Weights[1] }, @{ sectionCode = "C"; weight = $Weights[2] })
  }
  $r = Req Post "/api/admin/vacancies" $hrTok $body
  if ($r.Status -ne 201) { Stop-Check "Create vacancy $Name -> $($r.Status): $($r.Raw)" }
  $v = $r.Json.data
  $r = Req Post "/api/admin/vacancies/$($v.vacancyId)/publish" $hrTok @{}
  if ($r.Status -ne 200) { Stop-Check "Publish vacancy $Name -> $($r.Status): $($r.Raw)" }
  Check "Vacancy $Name created and open" $true
  return (Req Get "/api/admin/vacancies/$($v.vacancyId)" $hrTok).Json.data
}

$c1 = New-Company 1; $c2 = New-Company 2
$vp = New-Vacancy "VP" $c1 2 2 @(30, 30, 40)
$vr = New-Vacancy "VR" $c2 1 1 @(20, 80, 0)
Info "VP $($vp.vacancyId) | VR $($vr.vacancyId)"
$zzIds = @($vp.vacancyId, $vr.vacancyId)

foreach ($k in $keys) {
  $r = Upload-Resume $tok[$k] $resumeFile
  if ($r.Status -ne 200) { Stop-Check "Resume upload for $k -> $($r.Status): $($r.Raw)" }
  $p = $r.Json.data.profile
  $p | Add-Member -NotePropertyName heightCm -NotePropertyValue 250 -Force   # throwaway is 250 cm: passes the ZZ 249 cm minimum
  foreach ($field in @("birthdate", "gender", "educationLevel", "heightCm")) {
    if (-not "$($p.$field)".Trim()) { Stop-Check "$field is missing in $k's parsed profile. Use Juan's demo resume." }
  }
  $body = @{
    firstName = "P2 Test"; middleName = $null; lastName = "Applicant $k"; suffix = $null
    contactNumber = "09170000000"; birthdate = $p.birthdate; gender = $p.gender; heightCm = $p.heightCm
    addressLine = $TestAddress.addressLine; provinceCode = $TestAddress.provinceCode; cityCode = $TestAddress.cityCode
    barangayCode = $TestAddress.barangayCode; zipCode = $TestAddress.zipCode
    educationLevel = $p.educationLevel; declarationAccepted = $true
  }
  $r = Req Post "/api/applicant/profile/confirm" $tok[$k] $body
  Step "Profile confirmed for $k -> 201" ($r.Status -eq 201) "got $($r.Status): $($r.Raw)"
}

# ---------------------------------------------------------------- 2. P and Q: apply, verify, interview, evaluate, endorse
$app = @{}
foreach ($k in $keys) {
  $r = Req Post "/api/applicant/applications" $tok[$k] @{ vacancyId = $vp.vacancyId; applicantType = "experienced"; declarationAccepted = $true }
  Step "$k applies to VP -> 201" ($r.Status -eq 201) "got $($r.Status): $($r.Raw)"
  $app[$k] = $r.Json.data.applicationId
  Step "$k is shortlisted at VP" ((My-Application $tok[$k] $vp.vacancyId).status -eq "shortlisted")
  $s = (Req Get "/api/admin/applications/$($app[$k])" $hrTok).Json.data
  $r = Req Patch "/api/admin/resumes/$($s.resume.resumeId)/verification" $hrTok @{ status = "verified"; applicationId = $app[$k] }
  Step "Verify $k's resume -> 200" ($r.Status -eq 200) "got $($r.Status): $($r.Raw)"
  Start-Sleep -Milliseconds 1100
}
$scheduledUtc = Whole-Seconds ([datetime]::UtcNow.AddSeconds(90))
foreach ($k in $keys) {
  $r = Req Post "/api/admin/interviews" $hrTok @{ applicationId = $app[$k]; scheduledAt = (Manila-Iso $scheduledUtc); durationMinutes = 30; meetingLink = "https://meet.google.com/p2-check-link"; interviewerId = $hrUserId }
  Step "Schedule $k's agency interview at now + 90 s -> 201" ($r.Status -eq 201) "got $($r.Status): $($r.Raw)"
  Step "$k's interview is set at once (decision 37: interview_confirmed, nobody confirms)" ($r.Json.data.applicationStatus -eq "interview_confirmed") $r.Raw
}
# The S14 rule (evaluate only after the agency interview started) applies to these throwaways only; Juan is past it.
$target = $scheduledUtc.AddSeconds(5)
while ([datetime]::UtcNow -lt $target) {
  $left = [int][Math]::Ceiling(($target - [datetime]::UtcNow).TotalSeconds)
  Write-Host -NoNewline ("`rWaiting for the agency interview time to pass: {0,4} s " -f $left)
  Start-Sleep -Seconds 1
}
Write-Host ""
foreach ($k in $keys) {
  $r = Req Post "/api/admin/applications/$($app[$k])/evaluation" $hrTok (Eval-Body $($app[$k]) $ratings)
  Step "Evaluate $k -> passed (interview 80.00 with 30/30/40)" ($r.Status -eq 201 -and $r.Json.data.status -eq "passed" -and [double]$r.Json.data.interviewScore -eq 80) "got $($r.Status): $($r.Raw)"
}
# Decision 39-3: Notify = the endorsement, with the client's final interview (now: no clock check anywhere).
$now = Manila-Iso (Whole-Seconds ([datetime]::UtcNow))
$finalDetails = "Bring two valid IDs."
$r = Req Post "/api/admin/vacancies/$($vp.vacancyId)/notify" $hrTok @{ applicationIds = @($app.P, $app.Q); finalInterviewAt = $now; finalInterviewDetails = $finalDetails }
Step "Notify P, Q at VP with the final interview -> 200, endorsed at once (decision 39-3)" ($r.Status -eq 200 -and $r.Json.data.status -eq "final_interview_scheduled" -and $r.Json.data.vacancyStatus -eq "endorsing") "got $($r.Status): $($r.Raw)"
foreach ($k in $keys) {
  Step "$k is final_interview_scheduled right after Notify" ((My-Application $tok[$k] $vp.vacancyId).status -eq "final_interview_scheduled") ""
}
$r = Req Post "/api/admin/endorsements" $hrTok @{ vacancyId = $vp.vacancyId; finalInterviewAt = $now; finalInterviewDetails = $finalDetails }
Check "Create endorsement is gone -> 404 (decision 39-3)" ($r.Status -eq 404) "got $($r.Status): $($r.Raw)"
foreach ($k in $keys) {
  # one list per applicant: the positive check (one endorsement_notice with the final interview) and the zero check
  # (no 'endorsed', no 'scheduled' / 'time changed') read the same rows
  $all = @(@((Req Get "/api/notifications?limit=50" $tok[$k]).Json.data) | Where-Object { $_ })
  $n = @($all | Where-Object { $_.type -eq "endorsement_notice" })
  Check "$k got ONE 'Selected for endorsement: $($vp.jobTitle)' with the final interview (Philippine time, details, no company, no score)" `
    ($n.Count -eq 1 -and "$($n[0].title)" -eq "Selected for endorsement: $($vp.jobTitle)" -and "$($n[0].message)" -match "Philippine time" -and "$($n[0].message)" -match "Bring two valid IDs" -and "$($n[0].title) $($n[0].message)" -notmatch "(?i)ZZ Check P2 $ts Company|score") ($n | ConvertTo-Json -Compress)
  Check "$k got no 'endorsed' or final-interview notice at VP (one notice only)" ($n.Count -eq 1 -and @($all | Where-Object { $_.type -eq "endorsed" -or $_.type -like "final_interview_*" }).Count -eq 0) (@($all | ForEach-Object { $_.type }) -join ",")
}

function Item-Of($Vacancy, [string]$ApplicationId) {
  $items = @((Req Get "/api/admin/endorsements/$($Vacancy.vacancyId)" $hrTok).Json.data.endorsements | ForEach-Object { $_.items })
  return ($items | Where-Object { $_.applicationId -eq $ApplicationId } | Select-Object -First 1)
}
$itemP = (Item-Of $vp $app.P).itemId
$itemQ = (Item-Of $vp $app.Q).itemId
Step "VP endorsement items found for P and Q" ($itemP -and $itemQ)

# Decision 39-3: an accepted rematch offer is endorsed through Notify too, with the same ONE notice.
function Assert-OneNotice([string]$Key, $Vacancy) {
  $all = @(@((Req Get "/api/notifications?limit=50" $tok[$Key]).Json.data) | Where-Object { $_ })
  $n = @($all | Where-Object { $_.type -eq "endorsement_notice" -and "$($_.title)" -eq "Selected for endorsement: $($Vacancy.jobTitle)" })
  Check "$Key got ONE 'Selected for endorsement: $($Vacancy.jobTitle)' with the final interview, and never a 'Final interview scheduled' notice" `
    ($n.Count -eq 1 -and "$($n[0].message)" -match "Philippine time" -and "$($n[0].message)" -match "Bring two valid IDs" -and "$($n[0].title) $($n[0].message)" -notmatch "(?i)ZZ Check P2 $ts Company|score" -and @($all | Where-Object { $_.type -eq "final_interview_scheduled" }).Count -eq 0) ($n | ConvertTo-Json -Compress)
  Check "$Key's status panel: final_interview_scheduled" ((My-Application $tok[$Key] $Vacancy.vacancyId).status -eq "final_interview_scheduled") ""
}
# Decision 37C: one stage forward (no clock wait), each with its notice (job title only, never the company).
$StageTitle = @{ for_training = "For training"; for_requirements = "For requirements"; for_orientation = "For orientation" }
function Advance([string]$Key, [string]$ItemId, $Vacancy, [string]$To) {
  $r = Req Post "/api/admin/endorsement-items/$ItemId/advance" $hrTok @{ to = $To }
  Step "$Key -> $To at $($Vacancy.jobTitle)" ($r.Status -eq 200 -and $r.Json.data.status -eq $To) "got $($r.Status): $($r.Raw)"
  $n = @((My-Notifications $tok[$Key] $To) | Where-Object { "$($_.title)" -eq "$($StageTitle[$To]): $($Vacancy.jobTitle)" })
  Check "$Key got '$($StageTitle[$To]): $($Vacancy.jobTitle)' without the company" ($n.Count -ge 1 -and "$($n[0].title) $($n[0].message)" -notmatch "(?i)ZZ Check P2 $ts Company|score") ""
}
function Through-Stages([string]$Key, [string]$ItemId, $Vacancy) {
  foreach ($to in @("for_training", "for_requirements", "for_orientation")) { Advance $Key $ItemId $Vacancy $to }
}

# ---------------------------------------------------------------- 3. P: final interview (set at Notify) -> stages -> Deployed
$r = Req Patch "/api/admin/endorsement-items/$itemP/outcome" $hrTok @{ outcome = "hired" }
Check "P deployed straight from the final interview -> 409 (stages first)" ($r.Status -eq 409 -and "$($r.Json.error.message)" -match "training, requirements and orientation first") "got $($r.Status): $($r.Raw)"
Check "P's item carries the notified time" ([math]::Abs((([datetime](Item-Of $vp $app.P).clientInterviewAt) - ([datetime]$now)).TotalSeconds) -lt 1) ""
$r = Req Post "/api/admin/endorsement-items/$itemP/for-hiring" $hrTok @{}
Check "The old For hiring route is gone -> 404" ($r.Status -eq 404) "got $($r.Status)"
Through-Stages "P" $itemP $vp
$r = Req Patch "/api/admin/endorsement-items/$itemP/outcome" $hrTok @{ outcome = "hired" }
Step "P deployed -> hired, VP not filled (1 of 2)" ($r.Status -eq 200 -and $r.Json.data.status -eq "hired" -and $r.Json.data.vacancyStatus -ne "filled") "got $($r.Status): $($r.Raw)"
$n = @(My-Notifications $tok.P "hired")
Check "P got 'Deployed: $($vp.jobTitle)' without the company" ($n.Count -ge 1 -and "$($n[0].title)" -eq "Deployed: $($vp.jobTitle)" -and "$($n[0].message)" -notmatch "ZZ Check P2 $ts Company") ""

# ---------------------------------------------------------------- 4. Q: Juan's path
Advance "Q" $itemQ $vp "for_training"
Advance "Q" $itemQ $vp "for_requirements"
$r = Req Post "/api/admin/vacancies/$($vp.vacancyId)/archive" $hrTok @{}
Check "Archive VP while Q is For requirements -> 409" ($r.Status -eq 409) "got $($r.Status): $($r.Raw)"

Assert-OpenVacancies $zzIds "Before Q's not hired (automatic rematch)"
$r = Req Patch "/api/admin/endorsement-items/$itemQ/outcome" $hrTok @{ outcome = "not_hired"; remarks = "P2 check" }
Step "Q not hired (at For requirements) -> not_hired" ($r.Status -eq 200 -and $r.Json.data.status -eq "not_hired") "got $($r.Status): $($r.Raw)"
$rematch = $r.Json.data.rematch
if ($null -eq $rematch -or $rematch.status -ne "offered") { Step "Q's rematch offered" $false "got $($rematch | ConvertTo-Json -Compress)" }
if ("$($rematch.jobTitle)" -ne $vr.jobTitle) {
  Stop-Check "Q's rematch offered '$($rematch.jobTitle)' at '$($rematch.companyName)' (offer $($rematch.offerId)), which is NOT this run's VR. Nothing was answered. Report this before doing anything else."
}
Check "Q's rematch offers VR (HR sees the company)" ($rematch.companyName -eq $c2.companyName) ($rematch | ConvertTo-Json -Compress)

$offers = @((Req Get "/api/applicant/offers" $tok.Q).Json.data | Where-Object { $_ })
if ($offers.Count -ne 1 -or $offers[0].jobTitle -ne $vr.jobTitle) {
  Stop-Check "Q should have exactly one pending offer for VR before answering; got $($offers | ConvertTo-Json -Compress). Nothing was answered."
}
$r = Req Post "/api/applicant/offers/$($offers[0].offerId)/accept" $tok.Q @{}
Step "Q accepts VR -> for_endorsement" ($r.Status -eq 200 -and $r.Json.data.applicationStatus -eq "for_endorsement") "got $($r.Status): $($r.Raw)"
$app.QR = $r.Json.data.applicationId
$r = Req Post "/api/admin/vacancies/$($vr.vacancyId)/notify" $hrTok @{ applicationIds = @($app.QR); finalInterviewAt = $now; finalInterviewDetails = $finalDetails }
Step "Notify Q (accepted rematch, for_endorsement) at VR -> endorsed at once (decision 39-3)" ($r.Status -eq 200 -and @($r.Json.data.notified) -contains $app.QR -and $r.Json.data.status -eq "final_interview_scheduled") "got $($r.Status): $($r.Raw)"
$itemQR = (Item-Of $vr $app.QR).itemId
Step "VR endorsement item found for Q" ([bool]$itemQR)
Assert-OneNotice "Q" $vr
Through-Stages "Q" $itemQR $vr
$r = Req Patch "/api/admin/endorsement-items/$itemQR/outcome" $hrTok @{ outcome = "hired" }
Step "Q deployed at VR -> VR filled (1 of 1)" ($r.Status -eq 200 -and $r.Json.data.status -eq "hired" -and $r.Json.data.vacancyStatus -eq "filled") "got $($r.Status): $($r.Raw)"
# Decision 37C: Q's not-hired VP item leaves the VP Outcomes view (history kept); P's Deployed item stays.
$vpItems = @((Req Get "/api/admin/endorsements/$($vp.vacancyId)" $hrTok).Json.data.endorsements | ForEach-Object { $_.items } | Where-Object { $_ })
Check "VP Outcomes view lists P only (Q not hired is left out)" ($vpItems.Count -eq 1 -and $vpItems[0].applicationId -eq $app.P) ($vpItems | ConvertTo-Json -Compress)

# ---------------------------------------------------------------- 5. score sheet PDFs (item 92: replace the packet)
$f = Get-File "/api/admin/applications/$($app.QR)/score-sheet.pdf" $hrTok
$head = if ($f.Bytes.Length -ge 5) { [Text.Encoding]::ASCII.GetString($f.Bytes, 0, 5) } else { "" }
$pdfText = [Text.Encoding]::ASCII.GetString($f.Bytes)
$pages = ([regex]::Matches($pdfText, "/Type\s*/Page[^s]")).Count
Check "HR downloads Q's VR score sheet PDF: 200, application/pdf, starts with %PDF-" ($f.Status -eq 200 -and $f.Type -eq "application/pdf" -and $head -eq "%PDF-") "got $($f.Status) $($f.Type) '$head'"
Check "Score sheet file name: <LastName>_<FirstName>_<JobTitle>_ScoreSheet.pdf" ($f.Disposition -match 'filename="?Applicant-Q_P2-Test_ZZ-Check-P2-[0-9-]+-VR_ScoreSheet\.pdf') "got '$($f.Disposition)'"
Check "Score sheet PDF = sheet + the PDF resume's pages (at least 2 pages), X-Resume: added" ($pages -ge 2 -and $f.XResume -eq "added") "got $pages page objects, X-Resume '$($f.XResume)'"
$f = Get-File "/api/admin/applications/$($app.P)/score-sheet.pdf" $hrTok
Check "HR downloads P's VP score sheet PDF (hired, Deployed) -> 200 PDF" ($f.Status -eq 200 -and $f.Type -eq "application/pdf") "got $($f.Status)"
$f = Get-File "/api/admin/applications/$($app.Q)/score-sheet.pdf" $hrTok
Check "HR downloads Q's VP score sheet PDF (not_hired) -> 200 PDF" ($f.Status -eq 200 -and $f.Type -eq "application/pdf") "got $($f.Status)"
$f = Get-File "/api/admin/applications/$($app.QR)/score-sheet.pdf" $tok.Q
Check "An applicant token on the score sheet PDF -> 403" ($f.Status -eq 403) "got $($f.Status)"
$f = Get-File "/api/admin/applications/$([guid]::NewGuid())/score-sheet.pdf" $hrTok
Check "An unknown application -> 404" ($f.Status -eq 404) "got $($f.Status)"
$f = Get-File "/api/admin/applications/$($app.QR)/packet" $hrTok
Check "Item 92: the endorsement packet route is gone -> 404" ($f.Status -eq 404) "got $($f.Status)"

# ---------------------------------------------------------------- 6. dashboard tile
$d = (Req Get "/api/admin/dashboard" $hrTok).Json.data
$tile = @($d.tiles) | Where-Object { $_.key -eq "forEndorsement" } | Select-Object -First 1
$stagesIn = @("final_interview_scheduled", "for_hiring", "for_training", "for_requirements", "for_orientation" | Where-Object { @($tile.statuses) -contains $_ }).Count
Check "Dashboard 'For endorsement' counts final_interview_scheduled, for_hiring and the three 37C stages" ($stagesIn -eq 5) ($tile | ConvertTo-Json -Compress)

Assert-OpenVacancies @($vp.vacancyId) "After the check"

# ---------------------------------------------------------------- summary
$color = "Green"; if ($script:Fail -gt 0) { $color = "Red" }
Write-Host "`n== $($script:Pass) passed, $($script:Fail) failed ==" -ForegroundColor $color

Write-Host @"

Optional read-only queries for the Supabase SQL Editor:
  select h.application_id, h.from_status, h.to_status, h.reason, u.role as changed_by_role
    from application_status_history h left join user_account u on u.user_account_id = h.changed_by
   where h.application_id in ('$($app.P)', '$($app.Q)', '$($app.QR)')
     and h.to_status in ('endorsed', 'final_interview_scheduled', 'for_hiring', 'for_training', 'for_requirements',
                         'for_orientation', 'hired', 'not_hired', 'for_endorsement')
   order by h.changed_at, h.history_id;
Expect: P and Q passed -> endorsed -> final_interview_scheduled ('Final interview scheduled'; both rows written by
Notify with the same changed_at, endorsed first by history_id; decision 39-3: NO for_endorsement row) -> for_training ('Proceeds after the final
interview') -> for_requirements ('Training passed'); P -> for_orientation ('Requirements completed') -> hired
('Client decision: hired'); Q -> not_hired ('Client decision: not hired at the requirements step'); Q's VR
application for_endorsement -> endorsed -> final_interview_scheduled -> for_training -> for_requirements ->
for_orientation -> hired; every move by HR; NO for_hiring row (decision 37C).

Clean up afterwards: run supabase/scripts/delete-check-vacancies.sql in the Supabase SQL editor.
Juan (juan@vera.test), Cashier, and Store Crew were not touched.
"@ -ForegroundColor Yellow

if ($script:Fail -gt 0) { exit 1 }
