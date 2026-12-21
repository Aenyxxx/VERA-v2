# Decision 58 Application board check (Windows PowerShell 5.1 compatible, ASCII only)
# Usage, from the repo root, with `pnpm dev` running (api + svc):
#   powershell -ExecutionPolicy Bypass -File scripts/check-v2-board.ps1 -HrEmail <hr email> `
#     -ApplicantEmail <throwaway> -ResumePath <text PDF>
# All parameters are required (no default accounts); passwords are prompted and never stored.
#
# Before running:
#   - v2 (Day 9): the v2 migrations 1-16 are applied (docs/DATABASE_SCHEMA.md section 7), then
#     pnpm --filter api seed:admin and pnpm --filter api seed:demo. The ZZ vacancies take their job role and skills
#     from the skills bank by name (decisions 50 / 51); the script STOPS before creating anything if one is missing.
#     No check script creates a skill or a job role.
#   - Create ONE fresh throwaway applicant (no profile yet): pnpm --filter api seed:applicant -- --email <email>
#   - ResumePath is a text-based English PDF whose parsed profile passes the Cashier prescreen (ages 18-35,
#     senior high) and clears a matching threshold of 40 (the demo resume does).
#
# What it checks (GET /api/admin/board is read-only; every move on the board calls an existing route, decision 58):
#   - roles (HR 200, applicant 403), the 10 columns in stage order, the 400 / 404 answers, the Client and City filters;
#   - one card through Shortlisted -> Initial interview -> Evaluated -> Endorsed / Final interview, with its badges and
#     only the board's card fields (no contact, address, reason or company field on a card);
#   - one forward move (Proceed: /endorsement-items/:id/advance to For training; item 85: the web asks HR to confirm
#     first) and the moves the server refuses, a backward one included (For training -> Endorsed / Final interview).
# What it creates (never Cashier, Store Crew, or juan@vera.test): company "ZZ Check V2B <ts> Company 1", the
# published vacancy VB and the draft VD (Cashier copies). The applicant ends at For training at VB (ongoing, BR-17).
# Nothing here starts the automatic rematch (no not-hired outcome). No SQL is run by this script.
# Clean up afterwards with supabase/scripts/delete-check-vacancies.sql (VB, VD and Company 1; the throwaway account
# and its resume stay).

param(
  [Parameter(Mandatory = $true)] [string]$HrEmail,
  [Parameter(Mandatory = $true)] [string]$ApplicantEmail,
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

# Multipart upload through the normal applicant endpoint (PS 5.1 has no Invoke-RestMethod -Form).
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

# Collects every property name in a parsed JSON tree (for leak checks).
function Get-Keys($o) {
  if ($null -eq $o) { return }
  if ($o -is [string]) { return }
  if ($o -is [System.Collections.IEnumerable]) { foreach ($i in $o) { Get-Keys $i }; return }
  if ($o -is [pscustomobject]) {
    foreach ($prop in $o.PSObject.Properties) { $prop.Name; Get-Keys $prop.Value }
  }
}

# Applicant responses must never carry company fields, scores, or the internal status reason (rule 4).
$LeakPattern = '(?i)score|similarity|weights|rating|company|status_?reason|^age$|gender|birth'

function Check-NoLeaks([string]$Name, $Json) {
  $bad = @(Get-Keys $Json | Where-Object { $_ -match $LeakPattern } | Sort-Object -Unique)
  Check "No company/score/status_reason keys: $Name" ($bad.Count -eq 0) "keys: $($bad -join ', ')"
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

# The applicant's own application for one vacancy (from their status panel API).
function My-Application([string]$Token, [string]$VacancyId) {
  $r = Req Get "/api/applicant/applications" $Token
  return [pscustomobject]@{ Response = $r; Row = (@($r.Json.data) | Where-Object { $_.vacancyId -eq $VacancyId } | Select-Object -First 1) }
}

function My-Notifications([string]$Token, [string]$Type) {
  $r = Req Get "/api/notifications?limit=50" $Token
  return [pscustomobject]@{ Response = $r; Rows = @(@($r.Json.data) | Where-Object { $_.type -eq $Type }) }
}

# An ISO time with an explicit Philippine offset (+08:00), like the web app sends; whole seconds.
function Manila-Iso([datetime]$Utc) {
  return $Utc.AddHours(8).ToString("yyyy-MM-ddTHH:mm:ss", [Globalization.CultureInfo]::InvariantCulture) + "+08:00"
}

function Whole-Seconds([datetime]$Utc) {
  return [datetime]::new($Utc.Ticks - ($Utc.Ticks % [TimeSpan]::TicksPerSecond), [DateTimeKind]::Utc)
}

function Same($a, $b) { return ($null -ne $a -and $null -ne $b -and [math]::Abs([double]$a - [double]$b) -lt 0.001) }

$EducationLevels = @("elementary", "junior_high", "senior_high", "vocational", "college_undergraduate", "college_graduate", "postgraduate")

# Names the first PRESCREEN field that is missing or fails the vacancy's prescreen (never filled in).
function Profile-Problem($p, $v) {
  foreach ($field in @("birthdate", "gender", "educationLevel")) {
    if (-not "$($p.$field)".Trim()) { return "$field is missing in the parsed profile" }
  }
  $bd = [datetime]::ParseExact("$($p.birthdate)", "yyyy-MM-dd", [Globalization.CultureInfo]::InvariantCulture)
  $today = [datetime]::UtcNow.AddHours(8).Date
  $age = $today.Year - $bd.Year
  if ($today -lt $bd.AddYears($age)) { $age-- }
  if ($null -ne $v.minAge -and $age -lt [int]$v.minAge) { return "birthdate: age $age is below $($v.minAge)" }
  if ($null -ne $v.maxAge -and $age -gt [int]$v.maxAge) { return "birthdate: age $age is above $($v.maxAge)" }
  if ($v.genderRequirement -and $v.genderRequirement -ne "any" -and $p.gender -ne $v.genderRequirement) {
    return "gender: $($p.gender) but the job needs $($v.genderRequirement)"
  }
  if ($v.minEducationLevel -and ($EducationLevels.IndexOf("$($p.educationLevel)") -lt $EducationLevels.IndexOf("$($v.minEducationLevel)"))) {
    return "educationLevel: $($p.educationLevel) is below $($v.minEducationLevel)"
  }
  if ($null -ne $v.minHeightCm) {
    if ($null -eq $p.heightCm) { return "heightCm is missing in the parsed profile (job needs $($v.minHeightCm) cm)" }
    if ([double]$p.heightCm -lt [double]$v.minHeightCm) { return "heightCm: $($p.heightCm) is below $($v.minHeightCm)" }
  }
  return $null
}

# Non-prescreen fields: the parsed value if present, else a visible test value.
# Decision 46: the address is always $TestAddress (below); only the contact number may come from the resume.
$TestValues = [ordered]@{ contactNumber = "09170000000" }
function Fill-Profile($p) {
  $values = @{}
  $filled = @()
  foreach ($field in $TestValues.Keys) {
    if ("$($p.$field)".Trim()) { $values[$field] = $p.$field }
    else { $values[$field] = $TestValues[$field]; $filled += $field }
  }
  return [pscustomobject]@{ Values = $values; Filled = $filled }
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

# ---------------------------------------------------------------- board helpers (decision 58)
# BOARD_COLUMNS in packages/shared/src/board.js, in stage order (Closed last).
$ColumnIds = "applied,shortlisted,interview,evaluated,endorsed,training,requirements,orientation,deployed,closed"
# The card fields (board.service.js toCard, photoPath -> photoUrl) and its badges; nothing else may be on a card.
# Decision 74 (Applicant Management moved onto the board; staff only): applicantId, email, lastUpdate, accountStatus,
# deactivationReason (HR's, null while active) and currentApplication ({ status, jobTitle } or null).
$CardKeys  = @("applicationId", "applicantId", "applicantName", "email", "photoUrl", "applicantType", "appliedAt", "lastUpdate", "accountStatus", "deactivationReason", "currentApplication", "status", "matchingScore", "finalScore", "nextStep", "interview", "itemId", "badges")
$BadgeKeys = @("belowThreshold", "prescreenFailed", "newResumeToVerify", "changedAfterInterview", "docsVerified", "docsRequested", "inviteSent", "awaitingClient")
# Never on a card (decision 58): phone or contact number, the address or city, status reasons, remarks. The client is in
# the board's vacancy header (HR may see it), never on a card. Decision 74: the email and HR's deactivationReason are
# allowed (checked by exact key list above), so the ban is on statusReason, not on every "reason".
$CardBanned = '(?i)contact|phone|address|city|barangay|zip|statusreason|remark|company'
# A city / municipality that is not the test applicant's (PSGC: Bulacan, Bulacan).
$OtherCityCode = "0301405000"

function Board([string]$Query) { return (Req Get "/api/admin/board$Query" $hrTok) }

# The column id and the card of one application on a board response (both $null when the card is not shown).
function Find-Card($Json, [string]$AppId) {
  foreach ($col in @($Json.data.columns)) {
    foreach ($card in @($col.cards)) {
      if ($card -and $card.applicationId -eq $AppId) { return [pscustomobject]@{ Column = $col.id; Card = $card } }
    }
  }
  return [pscustomobject]@{ Column = $null; Card = $null }
}

function Card-Now([string]$AppId) { return (Find-Card (Board "?vacancyId=$($vb.vacancyId)").Json $AppId) }

function Same-Keys($Object, [string[]]$Expected) {
  $got = (@($Object.PSObject.Properties | ForEach-Object { $_.Name }) | Sort-Object) -join ","
  return [pscustomobject]@{ Ok = ($got -eq (($Expected | Sort-Object) -join ",")); Got = $got }
}

function Check-CardFields([string]$Label, $Card) {
  $k = Same-Keys $Card $CardKeys
  Check "$Label card: exactly the board's card fields" $k.Ok "keys: $($k.Got)"
  $k = Same-Keys $Card.badges $BadgeKeys
  Check "$Label card: the 8 board badges" $k.Ok "badges: $($k.Got)"
  $bad = @(Get-Keys $Card | Where-Object { $_ -match $CardBanned } | Sort-Object -Unique)
  Check "$Label card: no contact, address, city, status reason, remark or company field" ($bad.Count -eq 0) "keys: $($bad -join ', ')"
}

function Sheet([string]$AppId) { return (Req Get "/api/admin/applications/$AppId" $hrTok).Json.data }

# ---------------------------------------------------------------- setup
Write-Host "`n== Decision 58 Application board check ==`n"

$emails = @($HrEmail, $ApplicantEmail) | ForEach-Object { $_.Trim().ToLowerInvariant() }
if ($emails -contains "juan@vera.test") { Stop-Check "juan@vera.test is never used by this check. Pass a throwaway applicant." }
if (@($emails | Sort-Object -Unique).Count -ne 2) { Stop-Check "HR and the applicant must be two different accounts." }

if (-not (Test-Path $EnvFile)) { Stop-Check "Run this from the repo root ($EnvFile not found)." }
if (-not (Test-Path $ResumePath)) { Stop-Check "ResumePath not found: $ResumePath" }
$resumeFile = (Resolve-Path $ResumePath).Path
$envLines    = Get-Content $EnvFile
$supabaseUrl = Get-EnvValue $envLines '^VITE_SUPABASE_URL='
$publishable = Get-EnvValue $envLines '^VITE_SUPABASE_(PUBLISHABLE|ANON)_KEY='
if (-not $supabaseUrl -or $publishable.Length -lt 30) { Stop-Check "Could not read VITE_SUPABASE_URL / publishable key from $EnvFile." }

$r = Req Get "/api/health" $null
$healthy = $r.Status -eq 200 -and $r.Json.data.db -eq "up"
Check "API health (db up)" $healthy "status $($r.Status): $($r.Raw)"
if (-not $healthy) { Stop-Check "Start pnpm dev first." }

$hrTok = Login $HrEmail
$aTok  = Login $ApplicantEmail
Check "Supabase logins (HR, applicant)" ([bool]$hrTok -and [bool]$aTok)

$me = (Req Get "/api/me" $hrTok).Json.data
if ($me.role -ne "hr" -and $me.role -ne "admin") { Stop-Check "$HrEmail is not an HR/admin account." }
$hrUserId = $me.userId

# ---------------------------------------------------------------- 1. pre-checks (nothing changes yet)
$m = (Req Get "/api/me" $aTok).Json.data
if ($m.role -ne "applicant") { Stop-Check "$ApplicantEmail is not an applicant account." }
if ($m.hasProfile) { Stop-Check "$ApplicantEmail already has a profile. Use a fresh throwaway (seed:applicant)." }
if (@((Req Get "/api/applicant/applications" $aTok).Json.data | Where-Object { $_ }).Count -ne 0) { Stop-Check "$ApplicantEmail already has applications." }

Assert-DemoBank

# Decision 54: rate every active item of the Competency Profile (any number of items) with 4.
$rubric = @((Req Get "/api/admin/competencies" $hrTok).Json.data | Where-Object { $_ })
$ratings = @()
foreach ($section in $rubric) { foreach ($item in @($section.items)) { $ratings += @{ competencyId = $item.competencyId; rating = 4 } } }
if ($ratings.Count -eq 0) { Stop-Check "The Competency Profile has no active item." }

$ts = (Get-Date).ToString("yyyyMMdd-HHmmss")
Write-Host "`nNext steps create 1 company, 1 published and 1 draft vacancy named 'ZZ Check V2B $ts ...' and change the applicant permanently:" -ForegroundColor Yellow
Write-Host "  the applicant applies, is verified, interviewed, evaluated, notified and moved to For training (ongoing)." -ForegroundColor Yellow
$answer = Read-Host "Type BOARD to continue"
if ($answer -ne "BOARD") { Write-Host "Stopped before changing anything." -ForegroundColor Yellow; exit 1 }

# ---------------------------------------------------------------- 2. company and vacancies (admin API)
$CashierText = @{
  jobDescription = "CHECK ONLY. Handles payments at the counter and serves customers in a busy supermarket."
  keyResponsibilities = "Process cash and cashless payments`nIssue receipts and give correct change`nCount and balance the cash drawer at the end of each shift`nAssist customers at the counter"
  jobRole = "Cashier"   # decisions 50 / 51: job role and skills from the bank ($DemoSkills)
  experienceRequirement = "Experience as a cashier or sales staff in a retail store, grocery or supermarket, handling payments and serving customers"
}

$r = Req Post "/api/admin/companies" $hrTok @{
  companyName = "ZZ Check V2B $ts Company 1"; industry = "Check script (delete me)"; description = $null; website = $null
  contactPersonName = "ZZ Check"; contactPersonPosition = $null; contactEmail = "zz-check-v2b@example.com"; contactNumber = $null
}
if ($r.Status -ne 201) { Stop-Check "Create company -> $($r.Status): $($r.Raw)" }
$c1 = $r.Json.data

function New-Vacancy([string]$Name, [bool]$Publish) {
  $Text = $CashierText
  $body = @{
    companyId = $c1.companyId; jobTitle = "ZZ Check V2B $ts $Name"
    jobDescription = $Text.jobDescription; keyResponsibilities = $Text.keyResponsibilities
    jobRoleId = $script:JobRoleIdOf[$Text.jobRole]; skillIds = $script:SkillIdsOf[$Text.jobRole]
    experienceRequirement = $Text.experienceRequirement; cityCodes = @(); reapply = $V1Reapply
    minAge = 18; maxAge = 35; genderRequirement = "any"
    minEducationLevel = "senior_high"; minHeightCm = 249; employmentType = "Full-time"  # check-only height: publishing starts pool matching; no real applicant is 249 cm or taller
    slotsNeeded = 1; applicationCap = 8; endorsementCount = 1; matchingThreshold = 40; passingScore = 50
    sectionWeights = @(@{ sectionCode = "A"; weight = 30 }, @{ sectionCode = "B"; weight = 30 }, @{ sectionCode = "C"; weight = 40 })
  }
  $r = Req Post "/api/admin/vacancies" $hrTok $body
  if ($r.Status -ne 201) { Stop-Check "Create vacancy $Name -> $($r.Status): $($r.Raw)" }
  $v = $r.Json.data
  if ($Publish) {
    $r = Req Post "/api/admin/vacancies/$($v.vacancyId)/publish" $hrTok @{}
    if ($r.Status -ne 200) { Stop-Check "Publish vacancy $Name -> $($r.Status): $($r.Raw)" }
  }
  $v = (Req Get "/api/admin/vacancies/$($v.vacancyId)" $hrTok).Json.data
  $expect = "draft"; if ($Publish) { $expect = "open" }
  Check "Vacancy $Name created ($expect)" ($v.status -eq $expect) "got $($v.status)"
  return $v
}

$vb = New-Vacancy "VB" $true
$vd = New-Vacancy "VD" $false
Info "Company 1 $($c1.companyId) | VB $($vb.vacancyId) | VD (draft) $($vd.vacancyId)"

# ---------------------------------------------------------------- 3. board reads: roles, columns, 400 / 404, Client filter
$r = Req Get "/api/admin/board?vacancyId=$($vb.vacancyId)" $aTok
Check "Applicant token on the board -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Board "?vacancyId=$($vb.vacancyId)"
Step "HR board for VB -> 200 with VB selected" ($r.Status -eq 200 -and $r.Json.data.vacancy.vacancyId -eq $vb.vacancyId) "got $($r.Status): $($r.Raw)"
$cols = (@($r.Json.data.columns) | ForEach-Object { $_.id }) -join ","
Check "10 columns in stage order (A18)" ($cols -eq $ColumnIds) "got $cols"
Check "VB has no applicant yet (applicantCount 0)" ($r.Json.data.applicantCount -eq 0) "got $($r.Json.data.applicantCount)"
$hv = $r.Json.data.vacancy
Check "Board header: VB's client, 1 slot, 0 deployed, open" ($hv.companyId -eq $c1.companyId -and $hv.slotsNeeded -eq 1 -and $hv.hiredCount -eq 0 -and $hv.status -eq "open") ($hv | ConvertTo-Json -Compress)
$r = Board "?vacancyId=$($vd.vacancyId)"
Check "A draft vacancy is not on the board -> 404" ($r.Status -eq 404) "got $($r.Status)"
$r = Board "?vacancyId=not-a-uuid"
Check "A malformed vacancyId -> 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Board "?cityCode=123"
Check "A malformed cityCode -> 400" ($r.Status -eq 400) "got $($r.Status)"
$r = Board "?companyId=$($c1.companyId)"
$choices = @($r.Json.data.vacancies | Where-Object { $_ })
Check "Client filter (Company 1): the vacancy choices are VB only (the draft VD is left out)" ($r.Status -eq 200 -and $choices.Count -eq 1 -and $choices[0].vacancyId -eq $vb.vacancyId) "got $($r.Status), $($choices.Count) choices"
Check "Client filter: Company 1 is in the client list" (@($r.Json.data.clients | Where-Object { $_.companyId -eq $c1.companyId }).Count -eq 1) ""
$r = Req Post "/api/admin/board" $hrTok @{}
Check "The board has no write route: POST /api/admin/board -> 404 (moves use the existing routes)" ($r.Status -eq 404) "got $($r.Status)"

# ---------------------------------------------------------------- 4. the applicant applies: Shortlisted card, City filter
$r = Upload-Resume $aTok $resumeFile
if ($r.Status -ne 200) { Stop-Check "Resume upload -> $($r.Status): $($r.Raw)" }
$p = $r.Json.data.profile
$p | Add-Member -NotePropertyName heightCm -NotePropertyValue 250 -Force   # throwaway is 250 cm: passes the ZZ 249 cm minimum
$problem = Profile-Problem $p $vb
if ($problem) { Stop-Check "Parsed profile: $problem. Use a resume that passes the Cashier prescreen." }
$fill = Fill-Profile $p
$body = @{
  firstName = "V2B Test"; middleName = $null; lastName = "Applicant"; suffix = $null
  contactNumber = $fill.Values.contactNumber; birthdate = $p.birthdate; gender = $p.gender; heightCm = $p.heightCm
  addressLine = $TestAddress.addressLine; provinceCode = $TestAddress.provinceCode; cityCode = $TestAddress.cityCode
  barangayCode = $TestAddress.barangayCode; zipCode = $TestAddress.zipCode
  educationLevel = $p.educationLevel; declarationAccepted = $true
}
$r = Req Post "/api/applicant/profile/confirm" $aTok $body
Step "Profile confirmed (PSGC address + declaration) -> 201" ($r.Status -eq 201) "got $($r.Status): $($r.Json.error.message)"

$r = Req Post "/api/applicant/applications" $aTok @{ vacancyId = $vb.vacancyId; applicantType = "experienced"; declarationAccepted = $true }
Step "Apply to VB -> 201" ($r.Status -eq 201) "got $($r.Status): $($r.Raw)"
Check-NoLeaks "apply response" $r.Json
$appId = $r.Json.data.applicationId
$status = (My-Application $aTok $vb.vacancyId).Row.status
Step "Shortlisted at VB" ($status -eq "shortlisted") "got $status"

$b = Board "?vacancyId=$($vb.vacancyId)"
$f = Find-Card $b.Json $appId
Step "Card in Shortlisted" ($f.Column -eq "shortlisted") "column $($f.Column)"
Check "Card: not verified yet (no next step, Docs verified off)" ($null -eq $f.Card.nextStep -and $f.Card.badges.docsVerified -eq $false) ($f.Card | ConvertTo-Json -Compress -Depth 4)
Check "Card: matching score = the review sheet's" (Same $f.Card.matchingScore (Sheet $appId).matching.matchingScore) "got $($f.Card.matchingScore)"
Check-CardFields "Shortlisted" $f.Card
$cities = @($b.Json.data.cities | Where-Object { $_ })
Check "City choices = the applicant's city (Quezon City, PSGC name)" ($cities.Count -eq 1 -and $cities[0].code -eq $TestAddress.cityCode -and $cities[0].name -eq "Quezon City") ($cities | ConvertTo-Json -Compress)
$r = Board "?vacancyId=$($vb.vacancyId)&cityCode=$($TestAddress.cityCode)"
Check "City filter Quezon City -> the card is shown (applicantCount 1)" ($r.Status -eq 200 -and $r.Json.data.applicantCount -eq 1) "got $($r.Status), $($r.Json.data.applicantCount)"
$r = Board "?vacancyId=$($vb.vacancyId)&cityCode=$OtherCityCode"
Check "City filter another city -> no card, the city choices unchanged" ($r.Status -eq 200 -and $r.Json.data.applicantCount -eq 0 -and @($r.Json.data.cities | Where-Object { $_ }).Count -eq 1) "got $($r.Status), $($r.Json.data.applicantCount)"

# ---------------------------------------------------------------- 5. verify, schedule (now + 90 s), evaluate
$s = Sheet $appId
$r = Req Patch "/api/admin/resumes/$($s.resume.resumeId)/verification" $hrTok @{ status = "verified"; applicationId = $appId }
Step "Verify the resume -> 200" ($r.Status -eq 200) "got $($r.Status): $($r.Raw)"
$f = Card-Now $appId
Check "Card after verification: next step Schedule interview, Docs verified" ($f.Column -eq "shortlisted" -and $f.Card.nextStep -eq "schedule_interview" -and $f.Card.badges.docsVerified -eq $true) ($f.Card | ConvertTo-Json -Compress -Depth 4)

$scheduledUtc = Whole-Seconds ([datetime]::UtcNow.AddSeconds(90))
$r = Req Post "/api/admin/interviews" $hrTok @{ applicationId = $appId; scheduledAt = (Manila-Iso $scheduledUtc); durationMinutes = 30; meetingLink = "https://meet.google.com/v2b-check-link"; interviewerId = $hrUserId }
Step "Schedule the interview at now + 90 s -> 201, set at once (interview_confirmed)" ($r.Status -eq 201 -and $r.Json.data.applicationStatus -eq "interview_confirmed") "got $($r.Status): $($r.Raw)"
$interviewId = $r.Json.data.interviewId
$f = Card-Now $appId
Check "Card in Initial interview, Invite sent, with the interview attempt" ($f.Column -eq "interview" -and $f.Card.badges.inviteSent -eq $true -and $f.Card.interview.interviewId -eq $interviewId) ($f.Card | ConvertTo-Json -Compress -Depth 4)

$target = $scheduledUtc.AddSeconds(5)
while ([datetime]::UtcNow -lt $target) {
  $left = [int][Math]::Ceiling(($target - [datetime]::UtcNow).TotalSeconds)
  Write-Host -NoNewline ("`rWaiting for the interview time to pass: {0,4} s " -f $left)
  Start-Sleep -Seconds 1
}
Write-Host ""

$r = Req Post "/api/admin/applications/$appId/evaluation" $hrTok (Eval-Body $appId $ratings)
Step "Evaluate -> 201, passed (passing 50)" ($r.Status -eq 201 -and $r.Json.data.status -eq "passed") "got $($r.Status): $($r.Raw)"
$final = $r.Json.data.finalScore
$f = Card-Now $appId
Check "Card in Evaluated with the stored final score ($final)" ($f.Column -eq "evaluated" -and (Same $f.Card.finalScore $final)) "column $($f.Column), final $($f.Card.finalScore)"

# ---------------------------------------------------------------- 6. Notify = the endorsement (decision 39-3)
$finalAt = Manila-Iso (Whole-Seconds ([datetime]::UtcNow.AddDays(2)))
$r = Req Post "/api/admin/vacancies/$($vb.vacancyId)/notify" $hrTok @{ applicationIds = @($appId); finalInterviewAt = $finalAt; finalInterviewDetails = "Bring two valid IDs." }
Step "Notify with the final interview -> 200, final_interview_scheduled" ($r.Status -eq 200 -and $r.Json.data.status -eq "final_interview_scheduled") "got $($r.Status): $($r.Raw)"
$b = Board "?vacancyId=$($vb.vacancyId)"
$f = Find-Card $b.Json $appId
Step "Card in Endorsed / Final interview with its endorsement item" ($f.Column -eq "endorsed" -and $f.Card.itemId) "column $($f.Column), item $($f.Card.itemId)"
Check "Card: Awaiting client (pending outcome)" ($f.Card.badges.awaitingClient -eq $true) ""
Check "Board header: VB is endorsing" ($b.Json.data.vacancy.status -eq "endorsing") "got $($b.Json.data.vacancy.status)"
Check-CardFields "Endorsed" $f.Card
$itemId = $f.Card.itemId
$items = @((Req Get "/api/admin/endorsements/$($vb.vacancyId)" $hrTok).Json.data.endorsements[0].items)
Check "The card's item = the Outcomes item of this application" (@($items | Where-Object { $_.itemId -eq $itemId -and $_.applicationId -eq $appId }).Count -eq 1) ""

# ---------------------------------------------------------------- 7. one forward move (Proceed) and the refused moves
$r = Req Post "/api/admin/endorsement-items/$itemId/advance" $aTok @{ to = "for_training" }
Check "Applicant token on advance -> 403" ($r.Status -eq 403) "got $($r.Status)"
$r = Req Post "/api/admin/endorsement-items/$itemId/advance" $hrTok @{ to = "for_training" }
Step "Proceed (the board's forward move): advance to For training -> 200" ($r.Status -eq 200 -and $r.Json.data.status -eq "for_training") "got $($r.Status): $($r.Raw)"
$f = Card-Now $appId
Step "Card in For training" ($f.Column -eq "training") "column $($f.Column)"
Check "Card: still Awaiting client (the outcome stays pending)" ($f.Card.badges.awaitingClient -eq $true) ""
$d = My-Application $aTok $vb.vacancyId
Check "Applicant's status panel: for_training" ($d.Row.status -eq "for_training") "got $($d.Row.status)"
Check-NoLeaks "GET /api/applicant/applications at For training" $d.Response.Json
$n = My-Notifications $aTok "for_training"
Check "Applicant got 'For training: <job>' without the company" ($n.Rows.Count -ge 1 -and "$($n.Rows[0].title)" -eq "For training: $($vb.jobTitle)" -and "$($n.Rows[0].title) $($n.Rows[0].message)" -notmatch [regex]::Escape($c1.companyName)) ""

$r = Req Post "/api/admin/endorsement-items/$itemId/advance" $hrTok @{ to = "for_orientation" }
Check "Skip a stage (For training -> For orientation) -> 409" ($r.Status -eq 409) "got $($r.Status): $($r.Raw)"
$r = Req Patch "/api/admin/endorsement-items/$itemId/outcome" $hrTok @{ outcome = "hired" }
Check "Deployed at For training -> 409 (stages first)" ($r.Status -eq 409) "got $($r.Status): $($r.Raw)"
$r = Req Post "/api/admin/endorsement-items/$itemId/advance" $hrTok @{ to = "for_training" }
Check "Advance to For training again -> 409 (not at the step before)" ($r.Status -eq 409) "got $($r.Status): $($r.Raw)"
$r = Req Post "/api/admin/endorsement-items/$itemId/final-interview" $hrTok @{ scheduledAt = $finalAt }
Check "Backward drop (For training -> Endorsed / Final interview: final-interview) -> 409 (item 85)" ($r.Status -eq 409) "got $($r.Status): $($r.Raw)"
$f = Card-Now $appId
Check "After the refused moves the card is still in For training" ($f.Column -eq "training" -and $f.Card.status -eq "for_training") "column $($f.Column), status $($f.Card.status)"

# ---------------------------------------------------------------- summary
$color = "Green"; if ($script:Fail -gt 0) { $color = "Red" }
Write-Host "`n== $($script:Pass) passed, $($script:Fail) failed ==" -ForegroundColor $color
Write-Host @"

Left behind (throwaway data):
  - company 'ZZ Check V2B $ts Company 1', vacancy VB (endorsing) $($vb.vacancyId), draft VD $($vd.vacancyId);
  - the applicant's profile, resume (Storage), data version and declaration, and the application $appId at For training.
Clean up afterwards (deletes only vacancies titled 'ZZ Check%' and their rows, then the empty 'ZZ Check' companies):
  run supabase/scripts/delete-check-vacancies.sql in the Supabase SQL editor.
"@

if ($script:Fail -gt 0) { exit 1 }
