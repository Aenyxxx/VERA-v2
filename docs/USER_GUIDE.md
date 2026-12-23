# VERA — User Guide

> **VERA (Virtual Employment and Recruitment Assistant)** is the recruitment system of **Confiable Manpower Solutions Inc.**
> This guide explains how VERA works **today** (v2 build, updated Dec 5, 2026; v2 changes are marked *v2, decision N*), in plain language, for HR staff,
> administrators, and the thesis panel. Menu, page, button, and status names are written exactly as they appear on screen.
> Differences between this guide and the older design documents are listed in [§9](#9-where-the-older-documents-differ-from-the-app).

---

## Contents
1. [Overview](#1-overview)
2. [Navigation map per role](#2-navigation-map-per-role)
3. [The end-to-end workflow](#3-the-end-to-end-workflow)
4. [Rules of each feature](#4-rules-of-each-feature)
5. [Scoring in plain words](#5-scoring-in-plain-words)
6. [Notifications](#6-notifications)
7. [Troubleshooting](#7-troubleshooting)
8. [Glossary](#8-glossary)
9. [Where the older documents differ from the app](#9-where-the-older-documents-differ-from-the-app)

---

## 1. Overview

### 1.1 What VERA does
Client companies ask the agency for workers. HR records each request as a **job vacancy**. Applicants upload **one resume**, apply to vacancies, and VERA:
1. checks the basic conditions of the job (**prescreen**: age, gender, education, height, and *(v2, decision 47)* location: the applicant's city or municipality among the job's deployment cities);
2. compares the resume with the job's required skills and experience (**matching**, Sentence-BERT) and gives a **matching score** (0–100);
3. keeps everyone who reaches the job's **matching threshold** (default 40) in line, and **automatically shortlists** the best ones;
4. lets HR **verify** the resume and documents, **interview** the applicant online, and **rate** 15 competencies;
5. computes the **interview score** and the **final score**, **ranks** the applicants, and lets HR **endorse** the best ones to the client;
6. records the client's **final interview** and **hiring decision**, and automatically offers another job to an applicant the client did not hire (**rematch**).

Applicants who do not get through are kept in the **Applicant Pool** and are invited again when a new job fits them.

### 1.2 The four roles (v2, decision 59 adds Client)
| Role | Who | Signs in to | Main job |
|---|---|---|---|
| **Admin** | System administrator | the staff area (`/admin`) | Everything HR can do, plus **User Management** (create, edit, activate, deactivate staff accounts) |
| **HR** | Agency recruitment staff | the staff area (`/admin`) | Companies, vacancies, screening, interviews, evaluation, ranking, endorsement, outcomes |
| **Applicant** | Job seekers | the applicant area (`/applicant`) | Profile, resume and documents, applying, answering requests, offers, and invitations |
| **Client** (v2, decision 59) | A client company's contact, one company per account | the client page (`/client`) | **Approve job vacancies**: approve a vacancy the agency prepared, or ask for changes with a comment |

~~Client companies are **not** users.~~ *(Superseded by decision 59.)* A client company can have **client accounts**, made by HR or the Admin in **User Management → Client accounts**. A client signs in only to approve its company's job vacancies before they are published (§4.24). Everything else the client says (final interview time, hired / not hired) is still recorded by HR.

### 1.3 Signing in
- **Log in** page: **Email address**, **Password**, **Remember me**, then **Log in**.
  - With **Remember me** ticked, the browser keeps you signed in after it is closed; otherwise you are signed out when the browser closes.
  - Wrong details show "Incorrect email or password."
- **Forgot password?** (v2, items 93 + 94, Dec 24, 2026) under the Log in form, for **admin and applicant accounts**:
  1. Type your **Email address** → **Send code**. VERA says "We sent a code to {your email}." and emails a 6-digit code.
     - HR and client accounts see "Your password is managed by the admin. Please contact the admin." (the admin gives you your password).
     - "No account uses this email." means no VERA account uses that address. "Please contact the admin." means the account is deactivated, or the sign-up was never finished (its email code was never entered); no code is sent.
  2. Enter the code → **Verify**. **The code expires in 5 minutes.** A wrong or expired code shows "The code is wrong or has expired. Check it, or send a new code."; **Resend code** works 60 s after each send; **Wrong email? Start over** goes back.
  3. Type a **New password** and **Confirm password** (at least 8 characters with a letter and a number, as at sign-up) → **Save password**. There is no extra "Save password?" question: the two fields are the check.
  4. VERA signs the account out on every device and opens the Log in page: "Password changed. Please sign in with your new password." Sign in with the new password. Stopping before Save changes nothing and signs nobody in.
  - Finish within 10 minutes of the code, or VERA says "This reset has expired. Please start again." (**Start again**). Too many tries in a minute: "Too many tries. Wait a few minutes and try again." A lost connection shows the connection message; nobody is signed out.
  - *The 5-minute limit holds once the owner has set Supabase's Email OTP Expiration to 300 s (HANDOFF entry 94); it applies to the sign-up code too.*
- **Applicants** create their own account with **one form, a consent pop-up and an email code** (v2, decisions 41 / 42; owner change Dec 2, 2026):
  1. **The form:** Email address, Password, Confirm password → **Create account** (as in v1; the names and the contact number are entered later in Setup). Missing or wrong fields show their message and nothing opens.
  2. **The "Data Privacy Notice and Consent" pop-up** (a bottom sheet on phones):
     - Read the **Data Privacy Notice** and the **Terms and Conditions** (tabs, version 1.0).
     - Tick both required boxes; tick **Keep my profile in the talent pool for future job openings** if you want job invitations (optional).
     - **Agree and continue** (it works only once both required boxes are ticked) creates the account and sends the code. **Cancel** closes the pop-up without sending anything; the form keeps what you typed.
  3. **Verify your email:**
     - Enter the **6-digit code** from the email, then **Verify**. If it is not in the inbox, check the spam folder.
     - **Resend code** works 60 s after each send. **Wrong email? Start over** goes back to the form, still filled in.
     - *(Item 94, Dec 24, 2026:)* the step says **"The code expires in 5 minutes."** (true once the owner sets Email OTP Expiration to 300 s).

  After verifying, the applicant is signed in and goes to Setup, where VERA fills the profile from the resume (names, contact number and the rest) for the applicant to check; the contact number is required. Old confirmation links (accounts created before v2) still work.
- **Profile photo (v2, decision 48):** a clear, front-facing photo with a plain background; it appears on the endorsement packet and the printable endorsement the client receives, and HR sees it next to your name *(item 92, Dec 24, 2026: the packet is removed; the photo is on the score sheet PDF HR sends the client)*. VERA turns the photo upright and removes the camera and location data before uploading it (it is saved as a JPG). Wrong type, over 2 MB or under 400 × 400 px: the message says which, and nothing is sent. *(Item 75, Dec 15, 2026: the round picture at the top right of every page shows your photo too, and changes as soon as you upload or remove it; no reload needed.)* *(Item 78, Dec 16, 2026: before you choose or drop a photo, VERA shows **Photo requirements** every time: a formal, ID-style photo taken within the last 6 months; plain white background; formal attire (collared shirt, blouse or blazer); facing the camera, head and shoulders visible and centered; neutral expression, eyes open; no hats, sunglasses or filters (religious head coverings are fine); clear and well lit, not blurry, not edited; only you in the photo; JPG or PNG · up to 2 MB · at least 400 × 400 px. VERA does not check the picture itself, only the type, size and pixels. **Choose photo** opens your files; for a dropped photo the button is **Use this photo**; **Cancel** (or Escape) changes nothing.)*
- **Talent pool choice (A8):** My Profile → **Talent pool** shows the choice; changing it asks first. Only applicants who keep it on get job invitations from the applicant pool when a new job is published; applying to jobs yourself is not affected.
- **Contact number:** required when the profile is confirmed or saved (v2). An older profile without one still opens; the next save asks for it.
- **Address (v2, decision 46):** **House number / street** (typed), then **Province → City / municipality → Barangay** (dropdowns for the whole Philippines; Metro Manila is one choice; a highly urbanized city such as Angeles or Cebu City is listed under its province) and the **ZIP code** (4 digits, typed). Changing the province clears the city and barangay; changing the city clears the barangay. In Setup, the province and city read from the resume are already chosen when VERA recognizes them; check them, then pick the barangay and type the ZIP.
  - **Older profiles** (made before v2) show **"Complete your address"** on My Profile. Apply is refused with "Complete your address on My Profile (province, city or municipality, barangay and ZIP code) before applying." until the address is saved.
- **HR accounts** are created only by the Admin (**User Management → Add HR account**); HR cannot sign up. VERA sends no email: the admin gives the password to the HR staff member.
- An account that the admin deactivated cannot sign in. An **applicant** account that HR or the admin deactivated from **Applicant Management** cannot sign in either (decision 39-4; before Oct 25 this was on the Applicant Pool, decision 37D). *(Applicant Management was removed by decision 74 (the control moved to the board's cards); since item 80, Dec 16, 2026, applicant accounts are deactivated from **User Management → Applicant accounts** (§4.19), or still from a board card's menu.)*
- **Client accounts** (v2, decision 59) are created only by HR or the Admin (**User Management → Client accounts → Add client account**); clients cannot sign up. VERA sends no email: HR gives the password to the client. A client lands on **Approve job vacancies**; any other page sends them back there, and a client link opened by staff or an applicant sends them to their own home page.
- **Log out**: the account menu in the header or the bottom of the sidebar (both **Log out**; on a phone, in the menu drawer). VERA asks first (decision 39-5): **Log out?** "You will need to sign in again to use VERA." Press **Log out** to sign out, or **Cancel** (or Escape) to stay signed in. *(Item 75, Dec 15, 2026: for HR and Admin a **gear** button beside **Log out** opens **System Settings**; it shows "System settings" when you point at it and is highlighted while you are on that page.)*
- **Every form that sends something asks first** (decision 49, v2): a short "…?" dialog names what happens.
  - **Cancel** (or Escape) sends nothing and keeps what you typed.
  - Saving a draft, **Mark all read**, filters and search do not ask.
  - Applicants also confirm a **declaration** when they confirm or save their profile and when they apply. The confirm button stays grey until **I have read the declaration and I agree.** is ticked; **Go back** sends nothing.

### 1.4 What each role can and cannot see

*v2, decision 48:* HR and Admin see the applicant's **profile photo** in the round disc next to the name (Applicant Management, Applicant Pool, Interview Assessment, Ranking, the shortlist, Outcomes, the review sheet and the evaluation page); without a photo the disc shows the initials. The client sees the photo only on the documents HR sends (packet, printable endorsement).
| | Applicant | HR | Admin |
|---|---|---|---|
| Client company name | **Never** (jobs are shown under the agency's name) | Yes | Yes |
| Their own matching, interview, or final score | **Never** | Yes (everyone's) | Yes |
| Why an application ended (drop reason, client's reason) | **Never** (neutral messages only) | Yes | Yes |
| Which prescreen condition they failed | **Yes** (the notice names it, e.g. "Height must be at least 150 cm.") | Yes | Yes |
| Age and gender requirements of a job | Not on the job page (RA 10911); only if they fail them | Yes | Yes |
| Other applicants | Never | Yes | Yes |
| User Management | No | *(v2, decision 59)* **Client accounts** only (never the staff accounts) | Yes (Staff accounts and Client accounts) |

*v2, decision 59 — the **Client** role sees only its own company's job vacancies that the agency sent for approval, and only what it approves: title, employment type, location, slots, description, key responsibilities, required skills, experience, age, gender, education and height. Never applicants, scores, interviews, the applicant pool, the agency's settings (cap, threshold, passing score, weights, reapply rule) or other companies.*

---

## 2. Navigation map per role

### 2.1 Applicant
The sidebar is locked until the profile is set up.

| Menu / page | What it shows | Actions |
|---|---|---|
| **Set up your profile** (first sign-in only) | Steps **Upload resume** → **Check your file** (v2, decision 43) → **Review your profile** | Upload your resume in English as a **PDF, Word (DOCX), JPG or PNG** (a scan or a phone photo works: VERA reads it with OCR); VERA reads it ("Reading your resume…"). **Check your file** shows the file, **What we read** (words VERA was unsure of are highlighted), a checklist (personal information, education, work experience, skills; for scans, low-confidence words; v2 decision 45: **Reason for leaving** when your resume lists jobs, added on My Profile → Employment history) with **Completeness %**, tips for a cleaner scan, **Replace file**, and **Review extracted details**; then it fills in the profile, with your **Skills** as chips above it (remove ×, **Add a skill**; v2, decision 44; each chip says **Skills bank**, **→ the bank's name** or **Not in the bank**, decision 50 Part B *(item 88, Dec 22, 2026: no longer; a chip shows only the skill name; a skill VERA could not read well is amber, with the line "Skills in amber were hard to read. Please check them." above the chips)*; item 77: the chips are shown in columns, 1 on a phone, 2 on a tablet, 3 on a wide screen); check every field *(item 88, Dec 22, 2026: a required field shows **(Required)** beside its name; if anything is wrong, **Confirm profile** sends nothing and the message at the bottom names every field to fix, e.g. "Some fields are invalid: Work history 2: Start month, ZIP code"; click a name to go to that field)*; **Confirm profile** → **Declaration** (tick the box → **Confirm and save**). **Upload a different resume** starts again. **Upload photo** (above the profile): choose a JPG or PNG (up to 2 MB, at least 400 × 400 px); it is shown in the avatar and **saved right after Confirm profile** (v2, decision 48). **Remove** drops the choice before that. *(Item 78, Dec 16, 2026: **Upload photo** first opens **Photo requirements** (the list under **Profile photo** in §1.3); **Choose photo** opens your files, **Cancel** changes nothing.)* If the photo cannot be saved, the profile still is, and a message says to add the photo on My Profile. *(Decision 66, Dec 12, 2026:)* the review also shows **Work history**: the jobs read from your resume (**Current job** / **Previous job** *(item 88: no longer shown; a current job reads "Present"; a job without a name is "Work history N")*, the period, the reason for leaving or "Not given yet"); **Edit** opens the job (job title, employer (optional), start / end month, **I still work here**, **Reason for leaving (optional)** — or "Add it later" — **Tell us more**, duties) → **Save job**; **Add a job**; **Remove** (asks first). They are saved with **Confirm profile**. Check them here: after Setup your skills and jobs change only when you upload a new resume. *(Item 83, Dec 16, 2026:)* VERA now fills in more of your details from the resume: your name (also when it is in capital letters, written surname first, or with a title such as Engr. or letters such as RN, which are left out), your mobile or landline number (never an SSS, TIN, PhilHealth or Pag-IBIG number), your birthday (a date written with numbers is read month first: 05/01/1998 is **May 1, 1998**), gender, height, and your address with the **barangay** and the **ZIP code**. Check each field and correct anything VERA read wrong before **Confirm profile**. *(Item 83 Part B, Dec 16, 2026: resumes made from online or Word templates (a big name beside a sidebar, icons before the phone and email, a name with spaced-out letters, labels and values in two columns) are read better, and a phone photo that is a little tilted or shadowed is cleaned before it is read. The contacts of your character references are never used as yours. Addresses and birthdays may still be read wrong on some resumes: always check them.)* |
| **My Profile** (home page) | **Profile photo** card (v2, decision 48) above the Profile card (its avatar shows the photo, else the initials); **Skills** (decision 66, Dec 12, 2026; replaces **Edit extracted data** / Review extracted details): your skills as read-only chips with their **Skills bank** labels *(item 88, Dec 22, 2026: the skill names only)* (item 77: in columns, 1 on a phone, 2 from a tablet), and **Upload a new resume to change your skills or jobs** (opens My Documents). Education and contact are changed in **Edit profile**. **Employment history** under the Profile card (v2, decision 45): one card per job (**Current job** / **Previous job** *(item 88: no longer shown)*, **From your resume** for jobs read from your resume), **Total experience**, **Jobs listed**, a **Gap in your history** card for 2+ months between jobs, and **Why we ask** (only HR sees your reasons); **My applications** (one row per application with its status and **Next:** action); **Job offers** (rematch offers and job invitations); **Upcoming interviews** (the agency's online interview and the client's **final interview**, decision 37); **Recent notifications** | **Profile photo:** drop a photo or **browse** (JPG or PNG · up to 2 MB · at least 400 × 400 px), check the preview, **Upload photo** (asks first; replaces the current photo) or **Remove** (asks first; the initials come back) *(item 78, Dec 16, 2026: **browse** first opens **Photo requirements**, whose **Choose photo** opens your files; a dropped photo waits on the same card for **Use this photo**; **Cancel** changes nothing)*; **Edit profile** → **Save changes** → **Declaration** (email cannot change); Employment history (decision 66: the jobs themselves are read-only; the note says to **upload a new resume** to change, add or remove a job): **Edit** a previous job (**Reason for leaving** — required for a previous job (item 88: marked **(Required)**) — and **Tell us more**), an optional note for each gap, then **Save employment history** → **Declaration** (**Cancel** undoes the changes); **Browse job vacancies**; **View job offer** / **View invitation**; **Request reschedule** (only before the interview time); **Join the online interview** (shown as soon as HR schedules it; nothing to confirm); **View all** notifications. Pop-ups ask for answers when needed (endorsement, job offer). |
| **Job Vacancies** | Open jobs under the agency's name (never the company); **Search job title**. *(v2, decision 47)* **Filters**: **Province** (starts on your own province; counts in brackets), **City / Municipality** (search + tick boxes with counts). *(Decision 63)* Each count is the number of jobs you get when you choose it, with your other filters and search applied; place counts include the jobs open to any location ("Includes N open to any location" under Province). Also **Job role** and **Employment type** (Full-time, Part-time, Contractual, Project-based or Seasonal); the chosen filters show as chips (× removes one) with **Clear all**; **Sort by** Newest first / Job title (A–Z). Jobs open to any location show under every location filter. When your province has no open jobs: "No open vacancies in {province} right now." with how many are in other provinces and **Show all provinces**. Cards show location, employment type, slots and the posted date. *(v2, item 79)* Jobs that need at least one of your skills come first under **Recommended for you** (most of your skills first), each saying "Matches N of M required skills" *(item 88, Dec 22, 2026: the cards no longer say this; the groups and the order are the same)*; the rest follow under **Other jobs**. No job is hidden, and the counts are the same. Without any skill on your resume: "Upload a resume with your skills to see jobs recommended for you." | Open a job → **Job description**, **Qualifications** (education, height, "No work experience required" when relevant), **Key responsibilities** → **Apply**. Shows **Applied** if already applied, or why applying is not possible (ongoing or hired application). *(v2, decision 47)* A job for other cities shows **This job is outside your city**; you can still apply, and the prescreen decides. *(v2, item 79)* Each required skill you have shows a check. |
| **Apply** dialog | **Which describes you?** **First-time job seeker** / **Experienced**; **Attach documents to this application?** (optional, **Select all**) | **Submit application** → **Submit your application?** (what is sent: saved profile, current resume and its upload date, applicant type, attached documents; the declaration box) → **Yes, submit application** → the result is shown at once ("Here is the result of your application."); **Go to My Profile** / **Done** |
| **My Documents** | Tabs **Resume** and **Supporting documents**; a list of **Requests** (reason, deadline, status) | **Upload document** (type **Certificate**, **Diploma**, or **Other**; PDF ≤ 10 MB; a name for **Other**, optional name for **Certificate**); **View**; **Re-upload** (replace a document; for the resume this opens **Replace resume**: PDF, DOCX, JPG or PNG; the same **Check your file** with **Replace file**; then **Use this resume**) |
| **Notifications** (bell in the header) | All notices, unread first marked "(unread)" | **Mark all as read**; open a notice's link |

Pop-ups on **My Profile**:
- *(No interview pop-up since decision 37: the applicant is only notified; the interview is on the **Upcoming interviews** card with its link.)*
- **Request a new interview time** (from **Request reschedule** on the card): **Why can't you attend?** (5–500 characters) → **Send request**.
- *(No endorsement pop-up since decision 37B: the applicant gets the notice "Selected for endorsement: {job}" with the final interview and answers nothing.)*
- **Another job for you** (rematch offer) → **Accept job offer** / **Decline job offer**; **Job invitation** → **Apply** / **Decline invitation**. Both show job, location, employment type, and **Please answer by**, never the company or a score.

### 2.2 HR (and Admin)
| Menu / page | What it shows | Actions |
|---|---|---|
| **Dashboard** | 7 tiles: **Total applicants**, **For screening**, **For interview**, **For endorsement**, **Deployed**, **Applicant pool**, **Active vacancies** (no Waiting pool tile since decision 40-1; use the Applicant Management filter); **Upcoming interviews** (next 10, Philippine time, from the start of today: an interview that already started today stays listed, decision 40-2) | Click a tile (*item 80, Dec 16, 2026: **Total applicants** → User Management → **Applicant accounts**; decision 74 before it: **Total applicants** → the board; **Deployed** → Recruitment Reports, the **Deployed** report over **All time** with the names; the two Applicant Management links below are the older record*): **Total applicants** → Applicant Management (all); **Deployed** → Applicant Management filtered to that tile; **For screening** → Resume Screening; **For interview** → Interview Assessment; **For endorsement** → Endorsement Management (its **Outcomes** tab, decision 71); **Applicant pool** → Applicant Pool; **Active vacancies** → Job Vacancies. **All interviews** |
| **Company List** (page title **Company Management**) | Companies with contact person, email, vacancy count; **Search company name** | **Add company**, **View** (opens a large window in the middle of the screen, full screen on a phone; v2, decision 62: no longer a panel on the right; company details and recruitment summary: Vacancies, In agency interview, Deployed, Total endorsed; no Awaiting client since decision 40-1), **Edit** / **Edit company** → **Save company**. After a new company is saved (v2, decision 70; not after an edit), VERA asks "Create a client account for {company}?": **Yes** opens User Management → **Add client account** with that company chosen; **Not now** stays here. *v2, item 82:* the window's **Company logo** card: **Upload logo** / **Replace logo** (PNG, JPG or WebP, up to 1 MB, at least 64 × 64 px; "Save this logo for {company}?" asks first) and **Remove logo** (asks first); the logo replaces the initials on the company tiles staff see and in the client's own header, never for applicants |
| **Job Vacancies** | Vacancy cards (status, counts: Applicants, Screening, Interview, Deployed); search title or company; status filter (**All statuses** hides archived vacancies; choose **Archived** to see them, decision 40-3) | **Create job vacancy**; **Archive vacancies** (several at once, §3 / decision 40-3); open a vacancy |
| New vacancy (v2, decision 51; step 1 of **Create job vacancy**) | **Templates** card with tabs **Job role** (active templates: name, job role, number of skills, **Used N times**) and **Past postings** (earlier vacancies: title · company, month; location · slots; status such as **Closed Oct 30**); search; **Vacancy preview** of the chosen one ("From template: …" / "From past posting: …", **N fields filled**, each filled field tagged **Autofilled · editable**; Company: "Not in the template. Choose a company."; Slots needed: "Enter for this vacancy.") | **Start blank** (empty form), **Use this template** / **Use this posting** or **Continue to vacancy form** (the form, filled; the company and slots are never filled), **Manage templates** (→ System Settings) |
| Vacancy form | Sections **Company & position** (with the required **Job role**, v2 decision 51), **Job description**, **Requirements** (used for matching), **Qualifications (prescreen)**, **Selection Settings**, **Competency weights** | **Save draft**, **Save and publish**; on a published vacancy **Save changes** (only the posting text and a higher application cap) |
| Vacancy detail | Tabs **Details**, **Ranking**, **Pool invitations** | **Edit**; status actions **Publish**, **Close**, **Reopen** (or **Raise cap and reopen**), **Archive**, **Unarchive** (archived vacancies only, decision 40-5); on **Ranking**: select passed applicants → **Notify**, **Breakdown** (score breakdown), **Download** (endorsement packet, on applicants who passed), **Score sheet** (every ranked applicant, §4.20a); on **Pool invitations**: **Run pool matching again** |
| **Applicant Management** | Every applicant with a confirmed profile: current application (job + company), HR status, last update, **Account** (**Active** / **Inactive**, with the reason while inactive); 20 per page | **Search name or email**; status filter (the dashboard tiles); **Previous** / **Next**; **Deactivate** (reason required) / **Activate** any applicant's account (decision 39-4, §4.19); a **Skill: …** chip when opened from the Skills Bank (×  removes it; v2, decision 50 Part B). (Rows do not open a detail page; use Resume Screening.) *Decision 74 (Dec 12, 2026): **this page is removed** — use **Endorsement Management → Board**: each card's **⋯ Account actions** (Deactivate / Activate, Early reapply), **Search name or email** with **Other jobs**, and **Vacancy → Not applied to a job** for applicants without an application (§4.19, §4.23). Old links open the board.* *Item 80 (Dec 16, 2026): the applicant accounts are listed again under **User Management → Applicant accounts** (§4.19); old links open that tab.* |
| **Resume Screening** | Vacancies with applicants. Per vacancy: tabs **Applicants with Work Experience** / **First-Time Job Seekers**, each with **Shortlist · n of quota**, **Waiting pool**, and **Not shortlisted** (Prescreen failed / Below threshold) | Each row also shows **Resume uploaded** and **Last changed** ("· edited" / "· new file" / "No changes") and, when it applies, **Changed after interview scheduled** or **New resume, needs verification** (v2, decision 44). **Review** an applicant → review sheet (a large window in the middle of the screen, full screen on a phone; the header with the name and × stays in place while the rest scrolls; v2, decision 62): Applicant, **Matching details** (scores, Matched / Missing; the matching notes are no longer listed, decision 40-1), **Resume** (with **Resume history**: the versions, What changed v1 → now, **Download v1**, **Download latest**, **Open latest resume**; v2, decision 44), **Supporting documents**, **Requests** → **View**, **Mark as verified**, **Reject** (remarks), **Request new copy** / **Request a document**, **Withdraw request**, **Drop application**; **Next step**: **Schedule interview** or **Compute final score (reused ratings)**; **View evaluation** |
| **Endorsement Management** → **Board** tab (the Application Board, v2 decision 58; HR and Admin; since decision 71 no menu item of its own: it is the first tab of Endorsement Management and opens by default; phones: the **Endorsements** tab; the old address `/admin/board` opens it too) | One vacancy at a time (the newest open one unless you pick another): **Vacancy**, **Client**, **City / Municipality** (the applicant's city), "N applicants · M slots", **Search applicant**; columns **Applied**, **Shortlisted**, **Initial interview**, **Evaluated**, **Endorsed / Final interview**, **For training**, **For requirements**, **For orientation**, **Deployed**, **Closed** (collapsed: **Show**); cards with the photo or initials, name, job, date, score and badges | Drag a card (mouse or keyboard) or use **Move to…** on it; phones: tap a stage, then tap a card. See §4.23 for what each move does *(Item 81, Dec 16, 2026: there is **no Board tab** any more. The board is the **Board** view of each vacancy's endorsement page (the next row): only that vacancy's endorsed applicants, in **Endorsed / Final interview**, **For training**, **For requirements**, **For orientation**, **Deployed** and **Closed**; no **Vacancy**, **Client** or **City / Municipality**, no "N applicants · M slots", no **Other jobs** or **Not applied to a job** (User Management → **Applicant accounts**); **Search name or email** stays. Old board addresses open the vacancy's Board view, or the list.)* |
| **Interview Assessment** | Open interviews of all vacancies (vacancy filter): applicant, vacancy, matching, time (Philippine time), interviewer, meeting link, status | **Evaluate**, **Edit time**, **Mark no-show**; for a reschedule request: **Approve** (set the new time → **Approve with this time**) or **Decline** (keep the current time) |
| Evaluation page (title **Interview Assessment**) | The 15 Competency Profile items by section A/B/C with each section's weight; live section scores, interview score, overall rating, final score (no formula line under the scores since decision 40-1); applicant card with **View resume** | Rate every item 1–5 → **Save evaluation** (final, cannot be changed); **Score sheet** once saved (v2, decision 56, §4.20a) |
| **Endorsement Management** (v2, decision 71: tabs **Board**, the default, see the Board row above, and **Outcomes**) | **Outcomes** tab: vacancies with **Endorsed** and **Deployed** counts. Per vacancy: **Outcomes** only (decision 39-3: each Notify batch, a **stage tracker** per applicant, decision 37C) | **View on the board** (the vacancy on the Board tab; not for an archived vacancy; decision 71); per batch **Printable page**; per applicant only the next valid buttons: **Schedule final interview** (older records), **Change time**, **Proceed**, **Training passed**, **Training failed**, **For orientation**, **Mark as deployed**, **Not hired**, and **Remove** at the Final interview (reason required, neutral; decision 39-3) (§3 Steps 9–10). The endorsement itself is made by **Notify** on the vacancy's Ranking tab *(Item 81, Dec 16, 2026: Endorsement Management has no tabs: it is the list of vacancies. On a vacancy's page, **List \| Board** under the header: **List** is the page described here (batches, stage trackers, buttons, Printable page); **Board** shows the same applicants as cards by stage and moves them with the same rules (§4.23). **View on the board** became that switch; an archived vacancy has no switch.)* |
| **Applicant Pool** | Tabs **Waiting** and **Returned by Client**: applicant (name and email), reason, added date, from (job + company), latest offer or invitation, **Account** (**Active** / **Inactive**, with the reason while inactive; read only) | **Search name or email** (both tabs). No account buttons here: Deactivate / Activate is on Applicant Management (decision 39-4). No rematch button: the rematch after Not hired is automatic only (decision 39-2) |
| **Skills Bank** (v2, decision 50 Part A; HR and Admin) | Tiles **Skills in the bank**, **Categories**, **Vacancies using them**, **Vacancies not linked to the bank**, and (Part B) **Applicants with skills** and **Unmapped resume terms · Need review**; the list: skill (with its **Other names on resumes**; v2, decision 69, was "Also read as"), category, vacancies using it (count and job titles), **Applicants**, **Talent pool**, status; 20 per page; the skill panel shows **Applicants with this skill** (top 5, **View all**) | **Search skill or wording**; **Category**, **Job role** and **Status** filters; **Review terms** (resume wording the bank does not know: **Map to a skill** — it becomes another name for that skill — **Add as new skill**, or **Ignore**; each asks first; it changes the bank, not any saved applicant data); **Add skill** / **Edit** → skill window (v2, decision 62: a large window in the middle of the screen, full screen on a phone; **Review terms** opens the same way): skill name, category (or **New category…**), **Other names on resumes** (words applicants write on resumes that mean this skill, e.g. "MS Excel" for Excel; VERA matches them as the skill on resumes saved from now on; type → **Add** or Enter; × removes), the vacancies using it → **Save** (asks first). A skill no vacancy uses can be **Deleted**; a used one can only be **Deactivated** (it stays on those vacancies but is not offered for new ones) or **Activated** again. **Import list**: choose or paste a CSV with the columns `skill,category,aliases` (several wordings separated by `;`) → **Preview** shows every line (New skill / New wording / Already in the bank / Skipped with the reason) → **Import** (asks first; skipped lines are not saved). Names and wording are unique ignoring case, and wording can never be a skill name. |
| **Recruitment Reports** (HR and Admin; just before System Settings; v2, decision 57) | **Real data** (§4.22): tiles **Endorsed applicants** (the date range), **Prospect pool** (Active in talent pool), **Deployed** (N% of endorsed), **Avg final score** (Endorsed only); the chart **Endorsed and prospect pool by job role**; the report table with a **Total** row | **Report builder**: Report type, **From** / **To** (or **This week** / **This month** / **This year**), Client, Job role, Province → City / Municipality, Group by, Columns → **Run report**; **Export CSV** |
| **System Settings** (v2, decision 51; HR and Admin; the last menu item) *(item 75, Dec 15, 2026: not a menu item any more; the gear button beside **Log out** at the bottom of the sidebar or the phone menu drawer)* | Tabs **Job roles and skills** and *(v2, decision 52)* **Reapply rules** (the default rule, then each client: Reapply after, Applies to, Early reapply; **Edit rule**, see §4.5). **Job roles and skills**: the **Job roles** card (job role, templates and vacancies using it, status), the **Vacancy templates** card (template, job role, skills, **Used**, status; search) and **Manage skills in the Skills Bank**. *(v2, decision 53)* **Google Calendar** (the agency account, options, **Send test invite**, the invite preview) and **Interview defaults** (default duration and reminders), see §4.9a. *(v2, decision 55)* **Email templates** and **Email log**, see §4.21 | **Job roles:** type a name → **Add job role** (asks first; names are unique ignoring case); **Rename**; **Deactivate** / **Activate** (a deactivated role is not offered for new vacancies or templates; the ones that use it keep it; there is no delete). **Templates:** **Add template** / **Edit** → job role, template name, description, key responsibilities, experience requirement, minimum education, competency weights A / B / C (must total 100%), skills from the bank → **Add template** / **Save template** (asks first); **Deactivate** / **Activate**. A template never holds a company, slots or a status |
| **Notifications** (bell) | Staff notices (see §6) | **Mark all as read** |
| **User Management** (v2, decision 59: HR too) | HR sees only **Client accounts**: name and email, company, **Active** / **Inactive**, last sign-in | **Add client account** (Company, Full name, Email, **Password**, **Confirm password**; asks first; v2, decision 70: when opened from the Company List (**Yes** after Add company, or **Manage client accounts**) the company is already chosen and can still be changed), **Edit** (full name, new password), **Deactivate** / **Activate** *(Item 80, Dec 16, 2026: HR and the admin also have the tab **Applicant accounts**: every applicant account with email, current application and account status; **Search**, **Account** and **Application** filters; **⋯** Deactivate / Activate account, Early reapply; §4.19)* |
| Company details window (**View**) → **Client approval** (v2, decision 59) | **Requires client approval: On / Off**, the number of active client accounts, **Manage client accounts** (v2, decision 70: opens **Add client account** with this company chosen; Cancel shows the list) | **Turn on** / **Turn off** (each asks first; §4.24) |
| Vacancy detail → **Client approval** card (v2, decision 59) | Not sent to the client / Waiting for the client / Approved by the client / Changes requested; the latest client comment; the history | **Send for approval** (asks first) |

### 2.2a Client (v2, decision 59)
| Menu / page | What it shows | Actions |
|---|---|---|
| **Job Vacancies** → **Approve job vacancies** (the only menu item; no bottom bar on phones) | Tabs **Needs approval · n**, **Approved · n**, **Sent back · n**; the list (title, "location · N slots", "Sent {date}"); the chosen vacancy: job description, key responsibilities, required skills, experience, qualifications (age, gender, education, height) | On Needs approval: **Request changes**, **Approve vacancy** (each asks first). On phones: the list first, then the vacancy with **Back to list** |
| **Notifications** (bell; header shows the company name and "Client"; v2, item 82: the avatar shows the company's logo when the agency has added one, otherwise its initials) | "Vacancy to approve: {job}", "Vacancy taken back: {job}" | the title opens the vacancy; **Mark all as read** |

### 2.3 Admin only
| Menu / page | What it shows | Actions |
|---|---|---|
| **User Management** → **Staff accounts** tab (v2, decision 59: the admin also has the **Client accounts** tab, as HR) | Staff accounts: name and email (your row says "(you)"), role, **Active** / **Inactive**, last sign-in | **Add HR account** (Email, Full name, **Password**, **Confirm password** → **Create HR account**); **Edit** on every row (Full name, **New password**, **Confirm new password**; blank keeps the password; the email is shown, never editable → **Save changes**); **Deactivate** / **Activate** (not on your own row) |


### 2.4 On a phone (v2, decision 61)
Below 768 px wide (a phone; from 768 px, e.g. a tablet held upright, the desktop layout shows):
- A **bottom tab bar**: applicant **Profile · Jobs · Applications · Documents**; HR and Admin **Home · Screening · Endorsements · Reports** (decision 71: **Endorsements** opens Endorsement Management on its Board tab; it replaced the Board tab; item 81: it opens the list of vacancies, and each vacancy's page has the **Board** view). The menu (☰) still lists every page. *(Item 76, Dec 15, 2026: the applicant bar is **Profile · Jobs · Documents**; there is no **Applications** tab or **My Applications** menu item. Your applications are on **My Profile** → **My applications**.)*
- Confirmations, including the declaration, open from the bottom of the screen (**Confirm and save** / **Go back**).
- **Job Vacancies** (applicant): your active filters are chips (× removes one). **Filters** (with the number of active filters) opens Province, City / Municipality, Job role and Employment type from the bottom (the counts as on a computer, decision 63); each choice applies at once; **Show N vacancies** closes it; **Clear all** shows every province. The count names the cities you chose, e.g. "5 vacancies in Baliuag, Marilao" (more than two: "… and 2 more"); never a province or a company.
- **Applicant Management** and **System Settings → Email log**: one card per applicant or email, with the same information and buttons (**Deactivate** / **Activate**, **Early reapply**). *Decision 74: Applicant Management is removed; on the board each card has its **⋯** button beside it (tap it for Deactivate / Activate and Early reapply; tapping the card itself still opens **Move to…**).* *Item 80: **User Management → Applicant accounts** shows one card per applicant (name, email, current application, account) with the same **⋯** button.*
- **Resume Screening** (a vacancy): each applicant shows **Uploaded** and **Last change** as two labelled values (a change in amber).
- **Endorsement Management → Board** (the Application Board; since decision 71 the **Endorsements** tab): stage chips and **Move to…** (§4.23). *(Item 81: **Endorsements** opens the list of vacancies; open a vacancy, then **Board**. The chips are that vacancy's endorsement stages and start on **Endorsed / Final interview**.)*
- Other tables keep their columns and scroll sideways inside their card; the page itself never scrolls sideways.

---

## 3. The end-to-end workflow

The status after each step is shown as **HR label** / *applicant label*.

### Step 1 — Company and vacancy (HR)
1. **Company List → Add company** (name, industry, contact person, email…). Applicants never see these details. *(v2, item 82: to add the company's logo, save the company first, then **View** → **Company logo** → **Upload logo**; applicants never see the logo either.)*
2. **Job Vacancies → Create job vacancy**. *(v2, decision 51)* First **New vacancy** asks where to start:
   - a **job role template** (made in **System Settings → Job roles and skills**);
   - a **past posting** (copies its job role, title, posting text, experience, minimum education, weights and active skills);
   - or **Start blank**.

   The preview shows what will be filled. The form opens with those values, all editable. **The company and slots are never filled**: choose them for each vacancy. **Back to templates** returns to the choice. *(v2, item 91: a long list of templates or past postings scrolls inside its own card, under the tabs and the search; on a computer screen the preview scrolls inside its card too, with **Continue to vacancy form** below it, so the page itself stays still. On a phone the preview sits under the list and the page scrolls to it.)*
   - **Company & position**: **Company**, **Job role** (required; every vacancy has one; older vacancies show "—"), job title (a template fills the role name), **Employment type** (required: Full-time, Part-time, Contractual, Project-based, Seasonal). *(Decision 67: the Job role hint says what it is for: templates, the applicants' Job role filter and reports; applicants see the job title. A vacancy saved earlier with another employment type, or none, shows "Saved as …" and must pick one on its next save. There is no Deployment location field: it comes from the deployment cities.)*
   - **Save as a new template** (new and draft vacancies): name it, and the job role, description, responsibilities, experience, minimum education, weights and skills are saved as a template; the company and slots are not. The vacancy itself is not saved by this button.
   - Creating a vacancy from a template adds 1 to the template's **Used** count.
   - **Requirements**: **Required skills** (v2, decision 50: click skills from the **Skills Bank**; with an empty search every active skill shows grouped by category, typing searches the skill or its other wording, click again to remove; **+ Add a skill to the bank** adds a missing one; the chosen order is the order matching reads. A vacancy made before the bank shows **Not linked to the bank** with its typed skills until a draft is saved with bank skills. *Item 77, Dec 16, 2026:* "click again to remove" no longer applies: a chosen skill stays shown as selected and **cannot be clicked again** (click, Enter or Space adds nothing); remove it with its **×** in the chosen list, and then it can be picked again. Pressing **Enter in the search box does nothing** (it no longer saves the form). The chosen skills and each category's skills are shown **in columns** (1 on a phone, 2 on a tablet, 3 on a wide screen); the same picker is in the vacancy template window under System Settings) and **Experience requirement** (job title on the first line, then one duty per line; leave it blank if no experience is needed). These are what the resume is matched against.
   - **Qualifications (prescreen)**: minimum/maximum age, gender, minimum education, minimum height and, *(v2, decision 47)*, **Deployment cities (optional)**:
     - choose a province, then tick its cities / municipalities (search narrows the list); chips show the chosen ones, × removes one;
     - none = any location;
     - *(decision 67)* the location line applicants see is written from the cities ("Applicants see the location as: …" under the chips; no cities = no line, and the job shows "Any location"); it cannot be typed;
     - applicants from other cities are not shortlisted (**Prescreen failed**, "Your city or municipality is outside this job's area."), and pool invitations and rematch offers skip them;
     - locked after publishing; a past posting copies them.

     Never used in a score.
   - **Selection Settings** (shown under the same name on the vacancy's Details tab): **Slots needed**, **Application cap** (at least slots × 4; default slots × 8; the form no longer shows this as a hint, but the rule still applies), **Endorsement count** (at least the slots), **Matching threshold (%)** (default 40), **Passing score (%)**.
   - **Competency weights**: the weight of sections A, B, C (total 100%; a section may be 0%).
3. **Save draft** (saves at once) or **Save and publish** (asks **Publish {job}?** first; decision 49). Publishing needs weights totalling 100%. *(v2, decision 68:)* for a company that **requires client approval**, the last button is **Save and send for approval** instead (until the client approved this draft): it asks "Send {job} to {company} for approval?", saves the draft, then sends it to the client (§4.24). **Save as a new template** works only when the form has a job role that is still active, at least one skill and weights totalling 100%; until then it is disabled with "A template needs an active job role, at least one skill and weights that total 100%." under it. After publishing, requirements, prescreen, pipeline numbers, and weights are **locked**; only the posting text can change and the cap can only be raised.
4. **On publish, VERA runs pool matching in the background** (see Step 2b). The toast says "Vacancy published. Pool matching is running: see Pool invitations."

Vacancy status: **Draft** → **Active** (open).

### Step 2 — Applying (Applicant)
1. The applicant opens a job and clicks **Apply**, chooses **First-time job seeker** or **Experienced**, optionally ticks documents to attach, and clicks **Submit application**, then ticks the declaration and clicks **Yes, submit application** (decision 49).
2. VERA checks, in order:
   - the applicant has **no ongoing or hired application** (else Apply is not possible);
   - the job's **reapply rule** does not block them at that client (v2, decision 52, §4.5; by default: no failed result there **within the last year**). Else "This job is not available for your application." — such jobs are also hidden from their list;
   - *(v2, decision 46)* the address is complete (province, city or municipality, barangay, ZIP); else Apply is refused with a message;
   - **prescreen** (age, gender, education, height, and *(v2, decision 47)* location): fail → **Prescreen failed** / *Not shortlisted*; the notice names the unmet condition; the applicant enters the **Applicant Pool** (Waiting);
   - **matching** against the job: score below the threshold → **Below threshold** / *Not shortlisted*; Applicant Pool (Waiting);
   - otherwise → **Waiting pool** / *Application received*, and the shortlist is refreshed at once (Step 3).
3. When the number of qualified applications reaches the **application cap**, the vacancy closes automatically.

### Step 2b — Pool matching and job invitations (automatic)
When HR publishes a vacancy (or clicks **Run pool matching again** while it is open), VERA checks every free Applicant Pool entry whose applicant **opted in to the talent pool** (v2, A8: at sign-up or on My Profile): prescreen, then matching (with the applicant type of their earlier application), then the threshold. Everyone who passes gets a **Job invitation** (job title and deadline only). The **Pool invitations** tab shows the run (invited / skipped / failed) and each invitation.
- Applicant **Apply** → a normal application at **Waiting pool** (no new matching; the stored score is re-checked), then the shortlist.
- Applicant **Decline invitation** → stays in the pool.
- If the vacancy stops being open (closed, cap reached, endorsing, filled, archived), pending invitations **expire** at once and the applicant is told "Job no longer available".

### Step 3 — Waiting pool and automatic shortlisting (automatic)
- Per applicant group (Experienced / First-time), the **top 2 × slots** by matching score are **Screening** / *Under review* (shortlisted); the rest stay in the **Waiting pool**.
- Ties: earlier application first.
- When someone with a higher score arrives, the lowest **unlocked** shortlisted applicant goes back to the waiting pool (*"Back in line for {job}"*). A slot is **Locked** once HR starts verifying it; locked applicants are never pushed out.
- When a shortlisted applicant leaves (dropped, etc.), the next in line moves up automatically.

### Step 4 — Resume and document verification (HR, Resume Screening)
1. **Review** the shortlisted applicant. HR's first verify, reject, or request **locks** the slot.
2. For the **resume** (the one sent with this application) and every current **supporting document**: **View** → **Mark as verified** or **Reject** (remarks required).
   - Verification belongs to the **document**, not the application: a verified document stays verified for later applications until the applicant re-uploads it.
   - A re-uploaded document returns to *For verification* and is marked **New upload to verify**.
   - Documents the applicant chose when applying show **Attached when applying** (information only).
3. Missing or rejected? **Request a document** / **Request new copy** with a reason. The applicant is notified with a deadline (now + 3 days by default). The request is fulfilled when the applicant uploads that type. (The resume itself cannot be requested: reject it and drop the application instead.)
4. **Rejecting never drops the application by itself.** HR either requests a new copy or clicks **Drop application** (reason: failed verification, no response by the deadline, other). Drop → **Dropped** / *Closed (no response)*; the next applicant moves up; the company is blocked for this applicant under the client's **reapply rule** (§4.5; by default 1 year); Applicant Pool (Waiting).
5. **Next step** opens when the resume and every document are verified and no request is pending:
   - **Schedule interview** (normal case), or
   - **Compute final score (reused ratings)** when the applicant already has an evaluation from an earlier application (they are **not** interviewed again; see §4.13). Result: **Passed** or **Did not pass** directly.

### Step 5 — Interview (HR and Applicant)
1. **Schedule interview** *(v2, decision 53: a page, no longer a dialog; the review sheet's **Schedule interview** opens it)*: **Date**, **Time (Philippine time)** (must be in the future), **Duration**, **Interviewer** (an active staff account), **Reminders**, and the **Meeting link**: with Google Calendar connected VERA **creates a Google Meet link automatically** (or tick **Use my own meeting link instead**); without it, type your own link (§4.9a). The right side shows the **email to the applicant** exactly as it will be sent (read-only) and what one click sends → **For interview** / *Interview scheduled*. **The interview is set at once** (decision 37, Oct 24): the applicant is **notified only** ("Interview scheduled: {job}") and sees the meeting link on the dashboard right away. Nothing to confirm, no deadline.
2. **Edit time** (HR; v2: opens the same page): changes the time, **also after the interview time has passed** (HR reschedules on its own); the applicant is notified of the new time. It never counts as a request.
3. **Reschedule request** (Applicant, **Request reschedule** on the card): allowed only **before the original interview time** (after it, the button disappears), with a reason; **at most 2 requests per application** (approved or declined both count).
   - While a request waits, HR cannot edit the time, mark a no-show, or evaluate ("Answer the reschedule request first").
   - **Approve**: HR sets the new time in the same step ("Set the new interview time" → **Approve with this time**); it is set at once and the applicant is notified.
   - **Decline**: the original date and time stay ("Keep the current time"); the applicant is notified.
4. **Mark no-show** (HR): allowed once the interview time has passed. → **Dropped** / *Closed (no response)*; next in line moves up; company blocked under the client's **reapply rule** (§4.5; by default 1 year); Applicant Pool (Waiting). (Old interviews from before decision 37 that were never confirmed can also be marked after their old confirmation deadline.)

### Step 6 — Evaluation (HR)
1. **Evaluate** opens once the interview's **start time has passed** (every interview is set when scheduled, decision 37).
2. Rate all **15 items** from 1 to 5 (**Save evaluation** stays disabled until all 15 are rated; there is no count line). *(v2, decision 54: all the items the Competency profile has at that moment, 15 by default. If someone changed the profile after you opened the page, saving says "The competency profile changed. Reload the form.": click **Reload the form**, the page shows the current items and you rate them again.)* The five rating labels are shown once per section as column headers; each row shows only 1–5. The page shows the section scores, the interview score, the overall rating, and the final score live.
3. **Save evaluation** (final; cannot be edited):
   - final ≥ passing score → **Passed** / *Under final review* (no notice yet);
   - final < passing score → **Did not pass** / *Not selected (kept in applicant pool)*; Applicant Pool (Waiting); company blocked under the client's **reapply rule** (§4.5; by default 1 year).

### Step 7 — Ranking (HR, vacancy → Ranking tab)
- Every evaluated application of the vacancy, both groups together, ordered by **final score**, then matching score, then application time.
- **Breakdown** shows the matching details (skills, experience, weights, matched/missing skills), the section scores × weights, the overall rating, and the final-score formula with the stored numbers.

### Step 8 — Notify = the endorsement (decision 39-3; no applicant confirmation, decision 37B)
1. HR ticks **passed** applicants (the top ones are preselected) up to the **places left** = endorsement count − (endorsed / with the client + accepted job offers), and clicks **Notify** → the **Notify and endorse** dialog. The message body is editable (it may not name the company); the title "Selected for endorsement: {job}" is fixed.
   - HR must also fill in the client's **final interview**: **Date**, **Time** (Philippine time), and **Location and details** (do not name the company; VERA refuses it). It is the same for everyone notified in that click. VERA adds it to the message: "Final interview: Oct 25, 2026, 2:00 PM (Philippine time). {details}". Any date is accepted.
   - **Notify** → in one step VERA creates the **endorsement** (one batch, shown in Endorsement Management with its printable page): every selected applicant becomes **Endorsed** and at once **Final interview** / *Final interview scheduled*, with the time stored. Each applicant gets **one** notice ("Selected for endorsement: {job}" with the final interview), nothing to answer, and the final interview appears at once in their **Upcoming interviews** (My Profile). The vacancy becomes **Endorsing** (closed to new applicants; HR may Reopen). Toast: "Notified and endorsed N applicants."
   - An applicant who **accepted a job offer** (rematch) waits at **For endorsement** on the new vacancy's Ranking tab; HR ticks them in the same way (they already hold a place, so they do not use one of the places left).
   - **Passed** applicants who are not ticked stay **Passed**: HR may notify them in a later batch. When the vacancy fills or is archived they become **Standby** (Applicant Pool, Waiting).
2. Notify works only while the vacancy is open, closed, or endorsing. Several batches per vacancy are allowed.

### Step 9 — Endorsement Management and packet (HR)
1. Endorsement Management shows **only Outcomes** (no Candidates tab and no Create endorsement, decision 39-3): each Notify batch with its **Printable page** (the batch summary; print → Save as PDF). The per-applicant **endorsement packet** (one PDF to send to the client, see §4.16) is downloaded from the vacancy's **Ranking** tab → **Download**. VERA does not email the client; HR sends the packets. *(Item 92, Dec 24, 2026: the packet and the Ranking tab's Download are removed. HR sends each applicant's **score sheet PDF with the resume** instead: the score sheet's **Download PDF** (Ranking → **Score sheet**), or Endorsement Management → **Printable pages** → **Score sheet PDF: {name}**; §4.20a.)*
2. If an applicant tells the agency they will not continue, HR clicks **Remove** on their row **at the Final interview** step, types a **Reason** (5–500 characters; HR only) → **Remove from endorsement**. → **Archived** / *Application closed*. No Applicant Pool entry, no company block (neutral); the applicant gets "Application closed: {job}" ("Your application for {job} is closed. You can apply to other jobs.") without the reason; the row leaves Outcomes and the place can be given to another passed applicant.

### Step 10 — Final interview and the client stages (HR records the client's steps)
1. The final interview is already set by **Notify** (Step 8). **Change time** sets a new time and instructions (no company name) and notifies the applicant ("Final interview time changed"). **Schedule final interview** appears only for an applicant still at **Endorsed** (older records).
2. The **Outcomes** tab shows a **stage tracker** for each applicant: **Final interview → For training → For requirements → For orientation → Deployed**, with the current stage highlighted. Only the next valid buttons are shown:
   - **Final interview:** **Change time** · **Proceed** (→ **For training**) · **Not hired** · **Remove** (decision 39-3, Step 9)
   - **For training:** **Training passed** (→ **For requirements**) · **Training failed** · **Not hired**
   - **For requirements:** **For orientation** (requirements completed) · **Not hired**
   - **For orientation:** **Mark as deployed** · **Not hired**
   - **Deployed:** none
3. Each move asks for a confirmation and notifies the applicant ("For training: {job}", "For requirements: {job}", "For orientation: {job}"); there is no date or remark per stage. Stages cannot be skipped or undone ("This applicant is not at the step before that stage. Refresh the page.").
4. There is no clock check: HR can record these right after scheduling.

### Step 11 — Deployed / Not hired / Training failed
- **Mark as deployed** (only from **For orientation**) → **Deployed** / *Deployed* (the `hired` status). The applicant cannot apply elsewhere; Deployed is final. When the deployed count reaches the slots, the vacancy fills (Step 13).
- **Not hired** (allowed at **Endorsed**, **Final interview**, **For training**, **For requirements**, or **For orientation**; at Endorsed it means the client declined before the final interview) → **Not hired** / *Kept in applicant pool*; Applicant Pool (Returned by Client); company blocked under the client's **reapply rule** (§4.5; by default 1 year); **automatic rematch** starts.
- **Training failed** (only at **For training**) → **Training failed** / *Kept in applicant pool*; Applicant Pool (Returned by Client); company blocked under the client's **reapply rule** (§4.5; by default 1 year); no automatic rematch.
- Not hired and Training failed applicants leave the **Outcomes** list (their history is kept); a batch with nobody left keeps its **Printable page**.

### Step 12 — Automatic rematch (after Not hired)
1. Right after **Mark as not hired**, VERA rescans every **open** vacancy for the applicant, leaving out: clients whose reapply rule blocks them (v2, decision 52; by default a failed result there within 1 year), vacancies whose endorsement is full, vacancies they already applied to or were already offered, and vacancies whose prescreen they fail.
2. For each remaining vacancy it computes the matching score (same applicant type), reuses the original interview ratings with that vacancy's weights, and keeps it only if matching ≥ threshold **and** final ≥ passing score.
3. The best one (highest matching, then highest final) is **offered automatically** ("Another job for you"). HR sees the result in a toast ("VERA offered them … at …", "No matching open job right now; they stay in the applicant pool.", or "The rematch did not run; they stay in the applicant pool and are matched when a new job is published.") and on the applicant's **Applicant Pool → Returned by Client** row (latest offer).
4. Applicant **Accept job offer** → a new application that starts directly at **For endorsement** (no screening or interview). **Decline job offer** → stays in the pool (**Returned by Client**); there is no second rematch (decision 39-2: no Run rematch again), but pool matching invites them when HR publishes a new job that fits (§4.7).

### Step 13 — Close-out when a vacancy fills or is archived (automatic)
- **Fill**: when the deployed count reaches the slots, the vacancy becomes **Filled** in the same step, and everyone still in its pipeline is closed out:
  - **Waiting pool**, **Screening**, **For interview** → **Not selected** / *Not selected (kept in applicant pool)*;
  - **Passed**, **Awaiting confirmation**, **For endorsement**, **Endorsed**, **Final interview**, **For training**, **For requirements**, **For orientation**, **For hiring** → **Standby** / *Kept in applicant pool*.
- **Archive** (from Draft or Closed): the same close-out, but archiving is **refused** while anyone is still with the client ("Record the client's decision for every endorsed applicant before archiving this vacancy.").
- **Archive a filled vacancy** (decision 40-3): allowed; only its status changes (the fill already moved everyone), Deployed applicants stay Deployed.
- **Archive vacancies** (decision 40-3, Job Vacancies list): the dialog lists only **filled** vacancies and **closed** ones with nobody still with the client (a line says how many closed ones are left out). Tick the ones to archive (or **Select all**) → **Archive N vacancies**. Each one is archived on its own with the rules above, and the dialog shows each result: **Archived** (with the close-out counts for a closed vacancy) or **Not archived** with the reason. Archived vacancies disappear from the list; choose **Archived** in the status filter to see them.
- **Unarchive** (decision 40-5, on an archived vacancy's page): after the confirmation the vacancy goes back to **Closed**, or **Filled** when its Deployed applicants already fill the slots, or **Draft** if it was never published. It is never opened directly: use **Reopen** afterwards if you need applicants. Nothing the archive changed comes back: closed-out applicants stay **Not selected** / **Standby**, expired invitations stay expired, and no one is notified (no pool matching, no rematch).
- **Close** only pauses the vacancy (hidden from applicants, waiting pool kept); **Reopen** brings it back while applications are below the cap (else **Raise cap and reopen**).

---

## 4. Rules of each feature

### 4.1 Application statuses
| Status | HR label | Applicant label | Applicant's next step |
|---|---|---|---|
| prescreen_failed | Prescreen failed | Not shortlisted | You can apply to other jobs |
| below_threshold | Below threshold | Not shortlisted | You can apply to other jobs |
| waiting_pool | Waiting pool | Application received | — |
| shortlisted | Screening | Under review | Upload requested documents (only while a request is pending), else "Wait for the agency to review your application" |
| interview_confirmed | For interview | Interview scheduled | Attend online interview (decision 37: every new interview; nothing to confirm) |
| interview_scheduled | For interview | Interview scheduled | Attend online interview (old records only) |
| did_not_pass | Did not pass | Not selected (kept in applicant pool) | You can apply to other jobs |
| passed | Passed | Under final review | — |
| passed_awaiting_confirmation | Awaiting confirmation | Passed — for endorsement | Wait for agency update (old records only, decision 37B) |
| for_endorsement | For endorsement | For client interview | Wait for agency update |
| endorsed | Endorsed | For client interview | Wait for agency update |
| final_interview_scheduled | Final interview | Final interview scheduled | Attend the final interview (see your notifications for the date) |
| for_hiring | For hiring | For hiring | Wait for agency update (old records only, decision 37C) |
| for_training | For training | For training | Wait for agency update |
| for_requirements | For requirements | For requirements | Wait for agency update |
| for_orientation | For orientation | For orientation | Wait for agency update |
| hired | Deployed | Deployed | Wait for the agency to contact you about the next steps |
| not_hired | Not hired | Kept in applicant pool | You can apply to other jobs |
| training_failed | Training failed | Kept in applicant pool | You can apply to other jobs |
| standby | Standby | Kept in applicant pool | You can apply to other jobs |
| not_selected | Not selected | Not selected (kept in applicant pool) | You can apply to other jobs |
| dropped | Dropped | Closed (no response) | You can apply to other jobs |
| archived | Archived | Application closed | You can apply to other jobs (HR removed them at the final interview, decision 39-3; older rows: decision 37B) |
| terminated | Terminated | Closed (you continued with another job) | old records only |

Vacancy statuses: **Draft**, **Active** (open), **Closed**, **Endorsing**, **Filled**, **Archived**.

### 4.2 One ongoing application
1. An applicant may have **one ongoing application** at a time: Waiting pool, Screening, For interview, Passed, Awaiting confirmation, For endorsement, Endorsed, Final interview, For training, For requirements, For orientation, For hiring.
2. A **Deployed** (hired) applicant cannot apply anywhere; Deployed is final (training failed is recorded before it, at For training).
3. Every other ending frees the applicant to apply again ("You can apply to other jobs").
4. One application per vacancy, ever; there is no withdrawal.
5. *(v2, decision 46 / A9)* The address must be complete (province, city or municipality, barangay and ZIP) before applying; an older profile completes it on My Profile first.

### 4.3 Application cap and shortlist size
1. **Shortlist per group** = 2 × slots (Experienced and First-time are shortlisted separately; the final ranking combines them).
2. **Application cap** ≥ 4 × slots (default 8 × slots). Only qualified applications count (Prescreen failed and Below threshold never use it up). At the cap the vacancy closes automatically.
3. **Endorsement count** ≥ slots. It limits how many can be notified/endorsed at a time.

### 4.4 Deadlines (shown, not enforced)
1. Document requests, rematch offers, and job invitations show a deadline: **3 days** (`response_deadline_days`), shown in Philippine time. Interviews and the endorsement have **no** deadline: they are not confirmed (decision 37).
2. **VERA does not act automatically when a deadline passes.** HR decides: **Drop application** for an unanswered request, **Mark no-show** after the interview time.
3. Exceptions that do happen automatically: job invitations **expire** when their vacancy stops being open; a rematch offer **expires** if its re-check fails when the applicant accepts.

### 4.5 Reapply rules (was: company block, 1 year)
*v2, decision 52 (supersedes the fixed 1 year):*
- **Where the rule is set:** **System Settings → Reapply rules** holds a **default rule** and, per client, its **own rule**.
- **What a rule says:**
  - how long to wait (months or years);
  - which earlier results count (any failed result, not hired or training failed, not hired only, or any finished application);
  - whether the wait counts from the result date or the application date;
  - whether HR may allow **one early reapply**.
- **On a vacancy:** each new vacancy copies its client's rule ("Using the {client} rule"). HR may tick **Override for this vacancy**; the rule is locked after publishing.
- **The default rule** is the old one (1 year from the result, any failed result), so nothing changes until HR changes a rule.
- **Early reapply:** on **Applicant Management** or the **Applicant Pool**, use the row's **Early reapply**. *(Decision 74: Applicant Management is removed; use a board card's **⋯ Account actions → Early reapply**, the **Not applied to a job** list, or the Applicant Pool.)* *(Item 80, Dec 16, 2026: also **User Management → Applicant accounts**, the row's **⋯ → Early reapply**, for any applicant.)*
  - The dialog lists the clients the applicant applied to, with "Can apply again on {date}".
  - Choose a client whose rule allows it, write the reason (5–500 characters) and confirm.
  - The applicant's next application to that client uses it.

The applicant never sees the rule, the date or the reason: the jobs simply reappear.

**v1 rule (the default):**
1. **Failed** outcomes block every vacancy of that company for **1 year** from the day of the outcome: Did not pass, Not hired, Training failed, Dropped.
2. Blocked vacancies are hidden from the applicant's job list; opening one says "This job is not available for your application." The applicant is never told why.
3. **Neutral** outcomes never block: Prescreen failed, Below threshold, Not selected, Standby, Archived (removed from the endorsement by HR, decision 37B).
4. Pool matching and the rematch apply the same rule.

### 4.6 Applicant Pool
1. An applicant enters (or re-enters) the pool when an application ends as: Prescreen failed, Below threshold, Dropped, Did not pass, Not selected, Standby, Not hired, Training failed. **Archived** (removed from the endorsement) never enters.
2. One active entry per applicant; a new ending replaces the old entry.
3. **Waiting** tab = everyone who did not reach the client (Prescreen failed, Below threshold, Not selected, Dropped, Did not pass, Standby).
4. **Returned by Client** tab = the client side (Not hired, Training failed).
5. The page lists only applicants who are free (no ongoing or hired application). The entry closes when they are back in a process (e.g. accepted an invitation or offer).
6. **Search** (decision 37D): **Search name or email** works on both tabs and stays when you switch tabs.
7. **Active / Inactive** (decision 37D; HR and Admin): **Deactivate** asks for a **Reason** (at least 5 characters; staff only, the applicant never sees it) and deactivates the applicant's **whole account**, like a staff account: they cannot sign in, a pending job offer or invitation ends (no notice), and pool matching and the rematch skip them. It is refused while they have an ongoing or hired application. They stay on their tab with **Inactive**, the reason, and **Activate**, and the search still finds them. **Activate** lets them sign in again and puts them back in pool matching; offers or invitations that ended stay ended. *Decision 39-4 (Oct 25):* the buttons moved to **Applicant Management** (§4.19); the pool shows **Active** / **Inactive** and the reason only.

### 4.7 Pool matching on publish and job invitations
1. Runs automatically right after a vacancy is published, and again only with **Run pool matching again** (open vacancy only; never on reopen).
2. Checks every **free** pool entry: no pending offer or invitation, not invited to or applied for this vacancy, no ongoing or hired application, no company block.
3. Invite = prescreen passed **and** matching ≥ the vacancy's threshold. No ranking and no limit.
4. Each matching call waits at most 15 seconds; a timeout counts as **failed** and the run continues.
5. At most **one pending offer or invitation** per applicant.
6. Accepting creates a normal application (Waiting pool, then screening and interview or rating reuse).

### 4.8 Rematch offers
1. Only after **Not hired**. Rank 1 is offered automatically; HR does not choose.
2. The offer stores every number, so accepting needs no new matching. Before creating the application, VERA re-checks everything (vacancy open, endorsement not full, applicant free, no company block, prescreen, matching ≥ threshold, final ≥ passing). A failed re-check expires the offer ("This job is no longer available.").
3. Accepted → **For endorsement** at the new vacancy, with the original interview ratings re-weighted.
4. There is no manual rematch (decision 39-2, Oct 25): after a decline, an expired offer or a failed rematch, the applicant stays on **Applicant Pool → Returned by Client**, and pool matching invites them when a new job that fits is published (§4.7).

### 4.9 Interviews and reschedule requests
1. Online only; **notify only** (decision 37): the interview is set when HR schedules it and the meeting link is shown to the applicant right away. There is no Confirm step.
2. **At most 2 reschedule requests per application** (approved or declined), and only before the interview time; then "You have used both reschedule requests. Please contact Confiable Manpower."
3. At most 3 interview attempts (the first + 2 reschedules).
4. HR's own **Edit time** never counts as a request.

### 4.9a Google Calendar and Meet (v2, decision 53)
1. **One agency Google account** (the agency Gmail, A5). **Only the Admin** connects, changes or disconnects it (System Settings → **Google Calendar** → **Connect Google Calendar**, then Google's consent page; keep the calendar box ticked). HR and the Admin edit the options and the interview defaults.
2. **Testing mode (A6): Google ends the connection 7 days after connecting.** The tab shows "about {date}"; afterwards it shows **Reconnect needed** and the Admin clicks **Reconnect**. **Before the defense, reconnect on Dec 10 or 11.** Until then HR schedules with their own meeting link (nothing else stops).
3. **Options:** *Create a Google Meet link automatically*; *Send the calendar invite together with the interview notification* (the .ics file in the applicant's email); *Add the interviewer as a guest* (Google emails the interviewer). **Interview defaults:** the default duration and up to 5 default reminders.
4. **With the Meet link:** VERA creates the event (title "Interview: {applicant} · {job}", never the company) in the agency calendar with the Meet link, before saving. If Google answers with an error, **nothing is saved** and the page says "Google Calendar is not reachable. Use your own meeting link or try again.".
5. **With your own link while connected:** the interview is saved first; VERA then adds the event to the agency calendar if Google answers (if not, the interview stays as saved).
6. **Edit time / Approve a reschedule** move the event; **Mark no-show**, a vacancy that is archived or filled (close-out) and an account deactivation **delete** it after saving (if Google is down, the event stays in the agency calendar; delete it by hand). Declining a reschedule changes nothing (the time stays). The client's **final interview** is face to face: no event, no link.
7. **The applicant's email** names the time, the interviewer and the meeting link, and carries the calendar invite (.ics; the same entry is updated when the time changes). A **Job closed** email after a close-out carries the cancellation when an interview email had been sent.
8. **Send test invite** creates a 15-minute test event tomorrow at 9:00 with you as the guest (Google emails you); delete it afterwards.
9. **Dashboard → Upcoming interviews** has a **Join** link (the Meet or own link, new tab).

### 4.10 Resume replacement
1. One **current** resume per applicant. **My Documents → Resume → Re-upload → Replace resume → Use this resume → Replace your resume? → Replace resume**.
2. Allowed even during an application. *(v2, decision 44:)* an application still **waiting or shortlisted** switches to the new file: its matching is recomputed and HR verifies the new resume again ("New resume, needs verification"). **From the interview on**, the application keeps its own resume and score. New applications, pool matching, and rematch use the new resume.
3. The new resume starts *For verification*. The profile is not changed (edit it in **My Profile**).
4. Blocked while a job offer or job invitation is pending: "Answer your pending job offer or invitation first."
   - *(Audit M2(a), Dec 5, 2026)* The same applies to edits that would change the matching: saving different **skills** (Review extracted details) or different **job content** in Employment history is refused with "You have a pending job offer or invitation. Answer it first, then update your skills or work history." Profile edits, reasons for leaving and gap notes are still saved.
5. *(v2, decision 43)* English **PDF, Word (DOCX), JPG or PNG**, up to 10 MB; scans and photos are read by OCR and shown in **Check your file** before **Use this resume**.
6. *(Decision 66, Dec 12, 2026)* After **Check your file**, **Check skills and jobs** opens the review: the new file's **Skills** (chips: remove ×, **Add a skill**; item 77: in columns, 1 on a phone, 2 from a tablet) and **Work history** (Edit / Add a job / Remove, as at Setup; a reason for leaving you saved before is kept for the same job: same title, employer and start month). "This list replaces your Employment history." If the list has fewer jobs than your saved history, a warning says "Your new resume shows N jobs; your Employment history has M. Jobs not in this list will be removed." and names those jobs. **Back to the check** returns to the check; **Use this resume** → **Replace your resume?** → **Replace resume** saves the file, the skills and the jobs together. This is the only way to change your skills or jobs after Setup (My Profile shows them read-only; reasons for leaving and gap notes stay editable there).

### 4.11 Supporting documents and re-upload
1. Types: **Certificate**, **Diploma**, **Other** (needs a name). Anything else (a clearance, an ID, a transcript) goes under **Other** with its name. PDF only, up to 10 MB; HR verifies each document. HR's document requests use the same three types.
2. **One Diploma**: uploading a Diploma again replaces it. **Certificate** and **Other** may have several; each is replaced only through its own **Re-upload**.
3. On replacement, the old copy is **deleted** (with its file) only if HR never verified or rejected it, it was not attached to an application, and no document request points to it. Otherwise it is kept for HR's records (hidden from the applicant).
4. The new copy is *For verification* and HR sees **New upload to verify**.
5. Uploading the requested type fulfils a pending request and tells HR it is ready to verify.
6. Applicants cannot delete documents.

### 4.12 Verification
1. HR verifies the resume sent with the application and every **current** supporting document. **Reject** needs remarks.
2. **Schedule interview** / **Compute final score (reused ratings)** open only when everything is verified and no request is pending.

### 4.13 Rating reuse
*(v2, decision 54: the original interview's own ratings are used, item by item as they were given; an item added to or removed from the Competency profile later never changes or blocks a reuse.)*
1. An applicant who already has an evaluation from an earlier application is **not interviewed again**.
2. After verification, HR clicks **Compute final score (reused ratings)**: the original 15 ratings × this vacancy's section weights → interview score; the matching score is always new.
3. The evaluation page opens read-only: "Ratings from {job} ({company}), {date}".

### 4.14 Notify and endorsement
1. Only **Passed** applicants (and accepted job offers waiting at **For endorsement**) can be notified; passed applicants up to the places left (§3 Step 8).
2. The message may not name the client company.
3. *(Decision 39-3)* **Notify is the endorsement**: one batch, the selected applicants **Endorsed** → **Final interview** at once, one notice each. There is no Create endorsement.
4. *(Decision 37B / 39-3)* Nobody confirms or declines. **Remove** (Outcomes, at the Final interview, reason required) is HR's way to take out someone who will not continue; it is neutral.
5. Notify needs the final interview date, time, and details; the details may not name the company. The applicant is told the schedule in the Notify notice (nothing to confirm); a later notice is sent only when HR uses **Change time**.

### 4.15 Final interview and hiring decisions
1. Final interview details may not name the company.
2. *(Decision 37C)* The stages go in a fixed order, one at a time: Final interview → For training → For requirements → For orientation → Deployed. **Mark as deployed** only from **For orientation** ("Move the applicant through training, requirements and orientation first."). **Training failed** only at **For training**. **Not hired** at every stage before Deployed.
3. Each applicant's client decision is recorded once; Deployed is final.

### 4.16 Endorsement packet
*Removed by item 92 (Dec 24, 2026): there is no endorsement packet and no **Download** on the Ranking tab any more. The file for the client is the **score sheet PDF with the resume** (§4.20a, step 6), also listed in the board's **Printable pages**. The text below is kept as the record.*

1. One PDF per applicant, file name `<LastName>_<FirstName>_<JobTitle>_Endorsement.pdf`, built when downloaded and never stored. **Where:** Job Vacancies → the vacancy → **Ranking** → **Download** (HR and Admin only).
   - **Who has one:** an applicant who **passed** (final ≥ passing score) and is now **Passed**, **Awaiting confirmation**, **For endorsement**, **Endorsed**, **Final interview**, **For training**, **For requirements**, **For orientation**, **For hiring**, **Deployed**, or **Not hired**. Others (Did not pass, Standby, Archived, Training failed, …) have no Download button; asking anyway is refused.
2. **Cover page — only:** the agency line, "ENDORSEMENT PACKET — Competency Evaluation", **Applicant**, **Position**, **Agency interview date**, the **15 ratings** (item names under the section headings A/B/C), and the **Interview score** (0–100). For a rematch application the interview score is re-weighted for the new vacancy. **v2, decision 48 (A16):** the applicant's **profile photo** top right when there is one (none or unreadable: no photo, the packet is still built). The **printable endorsement** also shows each candidate's photo.
3. **Then:** the applicant's resume (the one matched and verified for this application).
4. **Never on the cover:** section scores, section weights, the formula, the rating legend, matching score, final score, rank, status, notes, other applicants, or the client company. The client does not see how scores are computed.

### 4.17 User Management (Admin; v2, decision 59: HR sees the Client accounts)
1. Only the Admin sees the **Staff accounts** (the tab under the **User Management** heading). *(v2, decision 59: HR now opens User Management too, but sees only the client accounts, never the staff list; client accounts are in §4.24.)* *(Item 80, Dec 16, 2026: HR and the admin also have the **Applicant accounts** tab, §4.19; HR still never sees the staff list.)*
2. **Add HR account**: Email, Full name, **Password** + **Confirm password** (must match; at least 8 characters with a letter and a number). The account can sign in immediately; VERA sends no email. Admin accounts are not created here.
3. **Edit** (every staff row, including your own): full name and/or a new password (+ confirm). The **email never changes** (it is not a field of the dialog). A blank password keeps the current one. VERA never stores passwords; the **eye** button next to each password field (decision 40-1, also in **Add HR account**) shows what you typed, and **Hide password** hides it again.
4. **Deactivate** / **Activate**: deactivation also blocks sign-in at the login service. **Nobody can deactivate their own account**, and the **last active admin** cannot be deactivated ("Keep at least one active admin.").

### 4.18 Settings (fixed values)
Response deadline 3 days · max 2 reschedule requests · default matching threshold 40 · default cap multiplier 8. These values have no settings screen; they are stored in the database. *(v2, decision 51:)* the **System Settings** page holds job roles, templates and reapply rules (§2.2).

### 4.19 Applicant accounts (HR and Admin, Applicant Management; decision 39-4; since item 80: User Management → Applicant accounts)
*Where now (decision 74, Dec 12, 2026; Applicant Management is removed):* on **Endorsement Management → Board**, open a card's **⋯ Account actions** (every card has it, also Deployed and Closed ones): an inactive applicant's card shows **Inactive**, and the menu shows the reason at the top. Choose **Deactivate account** or **Activate account**; the dialog and steps 2–6 below are unchanged. The warning in step 3 is about the applicant's **current** application, which may be on another vacancy than the card. For an applicant with no application, choose **Vacancy → Not applied to a job**: each row has **Deactivate** / **Activate**. To find someone quickly, type their name or email in **Search name or email** (from 2 letters, **Other jobs** shows them on other vacancies).

*Where now (item 80, Dec 16, 2026; adviser revision):* **User Management → Applicant accounts** lists every applicant account (see **Applicant accounts tab** below); each row's **⋯** menu has **Deactivate account** / **Activate account** and **Early reapply**. The dialog and steps 2–6 below are unchanged. The board's card menu still works the same way.

**Applicant accounts tab (User Management; HR and Admin; item 80):**
- Open **User Management** and choose the tab **Applicant accounts** (the Dashboard's **Total applicants** opens it too, and so does an old Applicant Management link). The admin's tabs are **Staff accounts · Client accounts · Applicant accounts**; HR's are **Client accounts · Applicant accounts**.
- Every applicant who finished their profile setup is listed, **20 per page, most recently updated first** (the latest change to their current application, else to their profile). Someone who signed up but has not finished the setup is not listed yet.
- Each row shows the applicant's photo and name, **Email**, **Current application** (the job title, which opens that job vacancy's page, with its status; or **Not applied to a job**), **Account** (**Active**, or **Inactive** with the reason) and the **⋯** menu.
- **Search** by name or email. **Account**: All / Active / Inactive. **Application**: All / **With an application** (has applied to any job, including closed or archived ones) / **Not applied to a job** (has never applied). The search, the filters and the page stay in the address, so a refresh or a shared link shows the same list; a new search or filter starts again at page 1.
- **⋯ → Deactivate account** / **Activate account** (steps 2–6 below) and **⋯ → Early reapply** (§4.5). After you confirm, the row shows the new state.
- On a phone each applicant is a card with the same details and a large **⋯** button.
- The client's company is not shown here.
1. Every row of **Applicant Management** has an **Account** column: **Active**, or **Inactive** with HR's reason. *(Before decision 74.)*
2. **Deactivate** asks for a **Reason** (at least 5 characters; staff only, the applicant never sees it) and deactivates the applicant's **whole account**: they cannot sign in, a pending job offer or invitation ends, and pool matching skips them.
3. If the applicant has an **ongoing application**, the dialog warns you: the application is **closed** (status **Application closed**; no applicant pool entry, no company block, no rematch). Its interviews are cancelled and its document requests withdrawn; a waiting or shortlisted place goes to the next applicant; if they were with the client, the row leaves **Outcomes** and the place frees. The applicant gets no notice.
4. A **Deployed** applicant can be deactivated too; the Deployed application stays as it is.
5. **Activate** needs no reason: they can sign in again and are back in pool matching. A closed application and offers or invitations that ended are **not** restored; they apply again by themselves.
6. If the message says sign-in could not be blocked yet, press **Deactivate** again.

---

### 4.20 Competency profile (HR and Admin; v2, decision 54)
1. **Interview Assessment → Competency profile** opens the page. Note at the top: "Changes apply to new evaluations; saved ratings keep their wording."
2. The three sections **A**, **B** and **C** stay. In each one you can:
   - **rename** an item (type in its box);
   - **Add item** (a new empty row at the end of the section);
   - **Move up / Move down** to change the order;
   - **Remove** an item (saved ratings keep it; the last item of a section cannot be removed: each section keeps at least one, at most 20).
3. **Section weights:** the default weights of A, B and C (A 30 / B 30 / C 40 at first; they must total 100%). A **new vacancy** starts with them, unless you start it from a template or a past posting that has its own weights. Each vacancy keeps its own weights: changing the defaults changes no vacancy.
4. **Save competency profile** asks first and lists every change (renamed, added, removed, reordered, weights). **Discard changes** puts back what is saved.
5. Messages: "Each item needs its own name."; "A removed item already uses this name. Choose another name." (pick another name); "The competency profile changed. Reload the page." (someone saved meanwhile: click **Reload** and make your change again).
6. **Edit log:** who changed what and when (newest first; **Show more** for older entries).
7. Scores: evaluations already saved keep their items and wording; reused ratings use the original interview's items; only new interviews use the new list.

### 4.20a Competency score sheet (HR and Admin; v2, decision 56)
1. Open it from the vacancy's **Ranking** tab (**Score sheet** on every row) or the evaluation page (**Score sheet** at the top). It is internal: it shows the client's name, and applicants never see it.
2. The sheet: the agency and "Competency Score Sheet", **Sheet no. CS-…**, the printed date; the applicant (photo, name, position, client, initial interview date and time, interviewer, mobile / email, the data version); **Work experience** (company, position, period, reason for leaving), total experience and matched skills; the rated items by section with the 1–5 boxes, the section weight and "Avg 4.3 · 83.33%"; Matching, Interview (WSM) and Final; the signature lines.
3. Every score is the **saved** one with 2 decimals; the section % is the WSM-01 section score ((average rating − 1) ÷ 4 × 100). "Avg" is only the average of the ratings shown.
4. Work experience comes from the applicant's **data version at the first interview** (for reused ratings: at the evaluation), so later edits do not change the sheet; the sheet says which version. If the applicant has no version from before then (older accounts), it shows version 1 with "(recorded after the interview)".
5. Reused ratings: the items and ratings of the original interview, with "Ratings reused from the … interview …".
6. **Print** prints only the sheet (no menu or buttons); **Download PDF** gets the same sheet as a PDF (a letter the PDF font cannot print shows as "?"). **Open evaluation** opens the read-only evaluation.
   - *v2, item 92 (Dec 24, 2026; replaces the endorsement packet, §4.16):* **Download PDF** gives **one file: the sheet, then the applicant's resume** (the one this application was scored with, even if a newer resume was uploaded later). A PDF resume adds its pages as they are; a JPG or PNG adds one page with the picture (placed as stored: a photo taken sideways may print sideways). A **Word** resume is not put inside the PDF: VERA downloads it as a second file and says so (the browser may ask once to allow several downloads); send both files. If the resume cannot be added (missing, password-protected or unreadable), the sheet alone downloads with a warning; check the resume in Resume Screening. **Print** stays the sheet only. **This is the file HR sends to the client** (outside VERA; the client has no download in VERA). It shows everything on the sheet, including the interviewer, the data version line, section weights and scores, matching and final scores, any reused-ratings note (which can name another client company) and reasons for leaving: **check it before sending it**.
7. Not evaluated yet: "No evaluation yet"; **Edit ratings** opens the evaluation page when the interview can be rated now. A saved evaluation cannot be changed.

### 4.21 Email templates and email log (HR and Admin; v2, decision 55)
**Email templates** (System Settings → **Email templates**)
1. The table has one row for each applicant notice that is emailed: **Notice**, **Subject**, **Status** (**Active** / **Off**) and **Last edited** ("Default text" until someone edits it).
2. **Edit** opens the email. You write the whole email (subject and body); keep {message} if it should include the notice VERA shows the applicant in the app *(decision 73, Dec 12, 2026)*:
   - **Subject** and **Body** may use the placeholders listed in the editor for that email. Every email has {title} (the notice title), {message} (the notice: job, time, link), {first_name} (the applicant's first name), {link} (the link to VERA) and {job_title} (the job title). Some emails have more:
     - **Interview scheduled**, **Interview time changed**, **Reschedule request declined:** {interview_time} (the interview date and time, Philippine time), {meeting_link} (the meeting link), {interviewer} (the interviewer's name).
     - **Selected for endorsement**, **Final interview scheduled**, **Final interview time changed:** {interview_time} (the client's final interview, Philippine time).
     - **Document requested:** {document_name} (the requested document) and {response_deadline} (the deadline to respond, Philippine time).
     - **Job invitation**, **Another job for you (rematch offer):** {response_deadline}.
   - Click a placeholder button to insert it at the cursor. VERA fills the values when it sends the email; a value that does not exist yet (for example no deadline) is left empty.
   - {message} is optional. Without it, the editor shows "This email will not include the notice details (job, time, link). Applicants still see them in VERA." and **Save** repeats it; you can still save. {message} is the system notice (job, schedule, link): VERA writes it, and the in-app notice shows the same text, so it cannot be edited here.
   - {client_name} is never allowed, because applicants never see the client company. A placeholder of another email ("{document_name} is not available in this email.") and any other {word} are refused too.
   - **Preview (as sent, with sample values)** updates by itself a moment after you stop typing (first name "Juan"). It is exactly the email VERA sends: subject, text, link and footer. While the text has an error, no preview is shown.
   - An email that is turned off says so at the top of the editor.
   - **Save** asks first: "Emails of this type not sent yet, and new ones, use this text. Emails already sent do not change." (plus the warning above when the email has no {message}).
   - **Restore default** asks first, then puts back the default text (the email stays on or off as it was).
   *(Item 65, Dec 12, 2026.)*
2a. **Footer** (the card above the table): the text added under every email, after a "--" line. It shows **Default text** or who last edited it and when.
   - **Edit footer** opens the footer: plain text, up to 500 characters, no placeholders, and never {client_name}. The preview shows the "Application received" email with your footer.
   - **Save** asks first: every email not sent yet, and every new one, ends with this text.
   - **Restore default** asks first, then goes back to "This is an automated message. Please do not reply to this email." / "Confiable Manpower Solutions Inc.".
   - The footer is kept when the database is reset for a final test; use **Restore default** to bring back the original.
3. **Turn off** asks first.
   - Applicants stop getting this email; the notice in VERA stays.
   - Emails of this type still waiting to be sent are not sent. The message says how many.
   - **Turn on** sends this email again, for new notices only.
4. VERA records every edit, restore, turn off and turn on (templates and the footer) with your name and the time.

**Email log** (System Settings → **Email log**)
1. Every queued applicant email, newest first: **Created**, **Sent**, **Applicant** (name and email address), **Job**, **Update** (the notice title), **Delivery** and **Attempts**.
2. **Delivery** is one of four:
   - **Pending:** waiting to be sent; VERA tries up to 3 times.
   - **Sent.**
   - **Failed:** 3 tries failed. The short error code shows under the badge. **DETAILS_LOOKUP_FAILED** means VERA could not read the values of the email's placeholders ({job_title} …) from the database; it is not sent with empty details, and each failed try shows the same code while the email is still Pending *(decision 73)*.
   - **Expired:** not sent within 24 hours, so it is never sent.
3. **Filters:** **Delivery**, **From** / **To** (Philippine dates), **Vacancy** and **Applicant** (name or email).
   - The filters stay in the page address, so a copied link keeps them.
   - The log shows 20 emails per page, with **Previous** / **Next**.
4. Two links open the log for one application, with the **One application** chip (remove the chip to see every email):
   - **Email log** on the screening review sheet;
   - **Email log for this application** on the Schedule interview page.
5. **Export CSV** downloads the emails that match the filters, up to 5,000. The file has no email addresses.
6. A failed or expired email is not sent again, but the applicant still has the notice in VERA. If many emails fail, ask the administrator to check the email settings.

### 4.22 Recruitment Reports (HR and Admin; v2, decision 57)
1. The page opens with **Endorsed applicants** for **this month**, grouped by **Job role**. Change the **Report builder** and click **Run report**; the report is kept in the page address, so a copied link shows the same report.
2. **Report type** decides what the table is about (its column is always shown and orders the rows):
   - **Endorsed applicants:** applicants sent to a client (one Notify batch) between From and To, whatever happened to them afterwards.
   - **Prospect pool:** applicants in the talent pool **now** who could be invited: their account is active, they opted in to the talent pool, they have no ongoing application and no pending offer. From / To do not change it. They are counted under the job role and client of their last application.
   - **Deployed:** applications marked Deployed between From and To.
   - **Applications:** applications made between From and To.
3. **Dates** are Philippine calendar days. **This week** = Monday to today, **This month** = the 1st to today, **This year** = January 1 to today (they replace the old Week / Month / Year sample tabs). **All time** = January 1, 2025 (before VERA's first record) to today; the tiles, the print view and the CSV file names show that real range.
4. **City / Municipality** is the **applicant's** city on their profile (not the job's deployment cities), so each applicant counts once. Profiles made before the PSGC address are under **No city on profile**. Vacancies made before job roles existed are under **No job role**.
5. **Columns:** tick **Job role** or **Client** to split the rows by it as well; tick the numbers to show. A row shows when one of its shown numbers is above 0.
6. **Tiles:** **Deployed** shows "N% of endorsed" (Deployed ÷ Endorsed applicants in the same range, a whole percent). It can be **more than 100%** when people endorsed before the range were deployed within it. **Avg final score** is the average final score of the endorsed applicants (2 decimals); "—" when nobody was endorsed.
7. The **Total** row equals the tiles. **Export CSV** downloads the table with its Total row (names of clients and job roles, numbers; no applicant names, emails or phone numbers). There are no saved reports.
8. **Deployed applicants** *(v2, decision 64)*: with the report type **Deployed**, a list under the table shows every applicant deployed between From and To with the same filters: **Applicant** (full name), **Job title**, **Client** and **Deployed on**, newest first, 25 per page. Its count equals the **Deployed** tile. **Export names (CSV)** downloads the whole list (`vera-deployed-applicants-<from>-to-<to>.csv`; names with ñ and other accents read correctly in Excel). Only HR and the admin see it; no other report shows applicant names. Someone deployed before From is not in the list: widen the range or use **All time**.
9. **Print / Save as PDF** *(decision 64)* opens the report on its own page (title, filters, tiles, the table with its Total row and, for Deployed, every deployed applicant). Click **Print / Save as PDF** there and choose **Save as PDF** in the browser's print window; **Back to Recruitment Reports** returns to the same report.

### 4.23 Application Board (HR and Admin; v2, decision 58; since decision 71: Board view of Endorsement Management)
**Where:** **Endorsement Management** → the **Board** tab (it opens first; on a phone the **Endorsements** tab). From a vacancy's Outcomes page, **View on the board** opens that vacancy here. Old bookmarks to the board still work. Switching to the **Outcomes** tab sends a waiting move at once, like leaving the page.

*Item 89 (Dec 22, 2026; owner request): on a computer the board fits your window. Each column scrolls its own cards (its name and count stay at the top), so the page no longer grows with the cards; a card you drag is shown whole above the page and can be dropped anywhere on a column, an empty one too. While you drag, the columns slide sideways near the edge to reach a stage off screen. After you confirm a move, the card is shown in its new column; the other columns stay where you scrolled them. On a phone the board is as before.*

*Item 85 (Dec 21, 2026; owner decision; changes item 81's notes below and points 2–7):*
- *Where: **Endorsement Management** → a vacancy. The vacancy's page **is** the board: there is no **List** any more and no switch. An archived vacancy shows its endorsements read-only (each batch with its **Printable page**, the stages, the final interview and remarks; no buttons).*
- *Cards move **forward only**, one stage at a time. Dropping a card on an earlier column is refused ("Stages only move forward."). While you drag, the columns the card can't go to look faded.*
- ***Every move asks first** — there is no 6-second Undo. **Proceed**, **Training passed** and **For orientation** show "Move {name} from {stage} to {stage}? This can't be moved back on the board." with **Cancel** and **Move**; Cancel is selected first, so pressing Enter cancels. **Mark as deployed**, **Not hired**, **Remove from endorsement** and **Training failed** open their usual dialog with the same sentence at the top. While you decide, the card shows in its new column; **Cancel** (or Escape) puts it back. If VERA can't save the move, it says why and the card goes back.*
- *What the List showed is now on the board: **Printable pages** at the top (one per endorsement sent) and **Endorsement details** (the ⓘ button) on each card: rank, first-time or experienced, the client's decision, the final interview and instructions, your remarks, the endorsement with its printable page, and **Schedule final interview** / **Change time**. An Endorsed card shows its final interview time.*
- *v2, item 92 (Dec 24, 2026): **Printable pages** now lists, under each "Endorsement sent {date}", a **Score sheet PDF: {name}** for every applicant of that endorsement who is still with the client or deployed (the score sheet with the resume, §4.20a; a Word resume comes as a second file). An endorsement with nobody left says "No applicants left in this batch". The endorsement's printable page is still in each card's **Endorsement details** and in an archived vacancy's read-only view.*
- *Keyboard, **Move to…** and phones work the same way and offer only the later stages; each choice asks first.*

*Item 81 (Dec 16, 2026; adviser revision; changes the Where above and points 1–3 below):*
- *Where: **Endorsement Management** (the list of vacancies; on a phone the **Endorsements** tab) → a vacancy → **Board** (the **List \| Board** switch under the vacancy's header). **List** is the vacancy's endorsement page as before. Switching to **List**, or leaving the page, sends a waiting move at once. An archived vacancy has no Board. Old bookmarks open the vacancy's Board (or the list when they name no vacancy).*
- *The board shows only **this vacancy's endorsed applicants**: **Endorsed / Final interview**, **For training**, **For requirements**, **For orientation**, **Deployed** and **Closed** (only applicants who were endorsed and then left: not hired, training failed, removed; never someone closed at screening or the interview). On a phone the chips start on **Endorsed / Final interview**.*
- *No **Vacancy**, **Client** or **City / Municipality**, no "N applicants · M slots", no **Other jobs** and no **Not applied to a job** (find any applicant in User Management → **Applicant accounts**). **Search name or email** stays and only hides cards on your screen.*
- *The moves of point 2 that remain: **Proceed** (For training), **Training passed** (For requirements), **For orientation** (6 seconds with **Undo**), **Mark as deployed**, and in **Closed**: **Not hired**, **Remove from endorsement**, **Training failed**. Schedule interview, Evaluate, Notify and endorse, Drop application and Mark no-show are no longer on any board: use Resume Screening, Interview Assessment and the Ranking tab. The cards and their **⋯ Account actions** menu are unchanged.*
1. The board shows **one vacancy**. It opens on the newest open vacancy; pick another under **Vacancy** (choosing a **Client** first shortens the list). **City / Municipality** shows only applicants living there. **Search applicant** only hides cards on your screen. *(Decision 74: it is **Search name or email** now and matches emails too; from 2 letters, **Other jobs** below the filters lists matching applicants on other vacancies — click one to open that vacancy with the search kept. The last **Vacancy** choice, **Not applied to a job**, lists applicants with no application on a listed vacancy (never applied, or only on archived vacancies), 20 per page.)*
   *Decision 74:* each card also shows the applicant's **email**, **Updated** (date and time of the last change) and **Inactive** when the account is off; its **⋯ Account actions** menu has **Deactivate / Activate account** (§4.19) and **Early reapply** (§4.5).
2. A card can only do what VERA already lets HR do. Drag it (or open **Move to…** on it) to:
   - **For training / For requirements / For orientation** (one stage forward from the final interview): the move waits **6 seconds** with **Undo** before anything is sent. **Undo** = nothing happened and nobody was told. After the 6 seconds the applicant gets the stage notice ("{Name} moved to For training. They were notified in VERA."). Only **one** move waits at a time: starting another move, changing a filter or leaving the page sends the waiting one at once; **closing the browser tab sends nothing**.
   - **Initial interview** (from Shortlisted): opens the **Schedule interview** page (resume and documents verified first).
   - **Evaluated**: from Shortlisted with ratings on file, opens the review sheet (**Compute final score**); from Initial interview, opens the evaluation page (after the interview time).
   - **Endorsed / Final interview** (from Evaluated): opens **Notify and endorse** for that applicant.
   - **Deployed** (from For orientation): opens **Mark as deployed** (it may fill the vacancy).
   - **Closed**: while you drag, the Closed column shows the card's own choices: **Not hired**, **Remove from endorsement**, **Training failed**, **Drop application** or **Mark no-show**, each with its usual confirmation.
   These moves have **no Undo window**: **Cancel** in the dialog or page is the undo.
3. **Refused moves** go back with the reason, for example "The shortlist is automatic: VERA shortlists the top 2 × slots by matching score." (you cannot drag Applied → Shortlisted), "Stages only move forward.", "One stage at a time. Next: …", "Deployed is final." or "Verify the resume and documents first (Resume Screening)."
4. If someone else changed the application meanwhile, the card goes back, VERA shows the server's message and reloads the board.
5. **Keyboard:** Tab to the card's drag handle, **Space** (or Enter) to pick it up, the **arrow keys** to choose a stage, **Space** to drop, **Escape** to cancel; a screen reader hears where the card is and what the drop would do.
6. **Phones:** tap a stage chip to see its cards, tap a card, then choose from **Move to…** (only the moves allowed now, or the reason when there is none).
7. Not on the board: Board settings, Undo after a move was sent.

### 4.24 Client approval of vacancies (HR, Admin and Client; v2, decision 59)
1. **Client accounts** (User Management → **Client accounts**, HR and Admin): **Add client account** asks for the **Company**, **Full name**, **Email**, **Password** and **Confirm password**, then asks first ("Create the client account for …?"). The account can sign in at once; VERA sends no email, so give the password to the client. One company per account, for good: to move a client to another company, deactivate the account and add a new one. **Edit** changes the full name or the password (never the email or the company). **Deactivate** / **Activate** work as for staff.
   - *Quick way (v2, decision 70):* right after **Add company** saves a new company, VERA asks "Create a client account for {company}?". **Yes** opens User Management → **Add client account** with that company already chosen (you can still choose another); **Not now** stays on the Company List. **Manage client accounts** in the company window does the same. Nothing is created until you save the client account.
2. **Requires client approval** (Company List → **View** → **Client approval**): **Turn on** asks first: "Vacancies of {company} must be approved by the client before they are published. Published vacancies are not affected." **Turn off** asks first: "Vacancies waiting for or approved by the client are taken back; the client is told in VERA." The message after it says how many were taken back ("Client approval turned off.", "… 1 vacancy taken back.", "… N vacancies taken back."). The Company List shows **Required** in its **Client approval** column.
3. **Send for approval** (vacancy page → **Client approval** card): for a draft of such a company that is not sent yet or was sent back. It asks first ("Send {job} to {company} for approval?") and needs at least one **active** client account of the company ("… has no active client account yet. Add one in User Management."). Every active client account of the company gets "Vacancy to approve: {job}".
   - *From the form (v2, decision 68):* **Save and send for approval** on the vacancy form does the same in one step: it saves the draft, then sends it. If sending fails, the draft is still saved and its page says "Saved as a draft, but not sent for approval: {reason}" (once; a refresh does not show it again); when the company has no active client account it adds **Add a client account**, which opens User Management → Add client account with the company chosen. While the draft waits for the client the button is disabled with "Waiting for client approval.".
4. **The client** (Approve job vacancies): picks a vacancy under **Needs approval**, reads it, then either **Approve vacancy** (a comment is optional) or **Request changes** (a comment of 5–1000 characters is required: "Tell the agency what to change"). Both ask first. HR gets "Client approved: {job}" or "Changes requested: {job}" with the comment. **Approved** and **Sent back** are read-only and show the decision date and the client's comment.
5. **Publishing:** for a company that requires client approval, **Publish** (vacancy page) is disabled with "Waiting for client approval." until the client approved the vacancy; on the form, **Save and publish** is replaced by **Save and send for approval** until then (decision 68). After the approval HR publishes as usual (pool matching starts on publish). Job vacancy cards show the draft's badge (**Not sent to the client** only for a company that requires approval; **Waiting for the client**, **Approved by the client**, **Changes requested**).
6. **Sent back:** edit the draft, then **Send for approval** again.
7. **Taken back** (the vacancy goes back to "not sent", one history line, and the client gets "Vacancy taken back: {job}"): a pending or approved draft is taken back when HR changes something the client sees (job title, employment type, deployment cities (and so the location line), slots, job description, key responsibilities, required skills or their order, experience, age, gender, education, height), archives it, or turns the company's flag off. Changing only internal settings (job role, application cap, endorsement count, matching threshold, passing score, section weights, reapply rule) keeps the approval. The form warns: "Changing what the client sees takes this vacancy back; send it again for approval." A vacancy that was ever sent keeps its company ("Sent to this client already. Start a new vacancy for another client.").
8. **History:** the card lists every round, newest first ("Sent to the client", "Approved by the client", "Changes requested: …", "Taken back (edited / archived / client approval turned off)"), with the date and who did it. Nothing in it can be edited or deleted.
9. **Known limitations** (not built):
   - There is **no manual take-back button**: to take a vacancy back, edit a client-visible field, archive the draft, or turn the company's flag off.
   - **Client-account and flag changes are not in `audit_log`** (like staff accounts); the vacancy approval history is the record of each round.
   - **Reopen is not guarded:** a closed vacancy can be reopened without a new approval (it was published before).
   - The client gets **in-app notices only** (no email).

### 4.25 Unsaved form drafts: "Restore draft?" (HR, Admin and Applicant; v2, item 72)
1. **Which forms:** the vacancy form (Create job vacancy and editing a draft; not a published vacancy), Add / Edit company, the email template editor and the email footer (System Settings → Email templates), and the applicant's **Set up your profile**.
2. **What is kept:** what was typed, in this browser tab only, for the signed-in user and that record. Closing the tab ends it. Never a password, a file or a profile photo. On Setup it also keeps what VERA read from the resume, so a reload can go back to **Check your file** or the review.
3. **Reopening the form** (after a reload, Cancel or closing the dialog) shows **Restore draft?** with **Restore** and **Discard**. Nothing is filled in until you choose Restore, and nothing new is kept until you answer. For a new vacancy the question shows on the New vacancy chooser too.
4. **Saving is unchanged:** Restore only fills the fields. Every save still asks its question (and the declaration on Setup), and VERA checks it again, so an old draft can still be refused.
5. **Removed** after a successful save (also Restore default on an email or the footer), on **Discard**, when the form is back to its saved values, and on every sign-out (Log out, an expired session, a deactivated account). On Setup, a new upload or **Upload a different resume** removes it; if the uploaded resume is no longer waiting when you confirm, Setup says "We could not find the resume you uploaded. Upload it again to continue." and starts at the upload.
6. **Known limitation:** if an applicant uploads again in another tab, a draft restored in the first tab is about the older file, while VERA keeps the newer one.

## 5. Scoring in plain words

### 5.1 Matching score (0–100)
1. **What is compared:** the job's **Required skills** and **Experience requirement**, phrase by phrase, with the applicant's resume:
   - skills are compared with the resume's **Skills section** only (if the resume has no Skills heading, the whole resume is used);
   - experience is compared with the resume's **Experience section** (or the whole resume if there is none).
2. **How:** **Sentence-BERT** (all-MiniLM-L6-v2) turns each phrase into a vector; **cosine similarity** (0 to 1) says how close two phrases are in meaning (e.g. "Cash handling" vs "Handled cash" is close, vs "welding" is not). Abbreviations are written one way first ("point-of-sale" → "POS").
3. **Credit:** each job phrase earns the similarity of its **best-matching** resume phrase as its credit (0–1; the raw cosine).
4. **Skills score** = average credit of the job's skills; **Experience score** = average credit of the job's experience phrases.
5. **Weights by applicant type:**
   - **First-time job seeker:** skills only (100% skills);
   - **Experienced:** 50% skills + 50% experience;
   - a job with **no experience requirement**: skills only for both groups.
6. **Matching score** = 100 × the weighted average, rounded **half-up** to 2 decimals.
7. **Threshold:** below the vacancy's matching threshold (default **40**) → *Not shortlisted* (Below threshold).
8. **Missing skills (display only):** a required skill whose best similarity is **0.35 or lower** is listed as *missing*; the others as *matched*. This list never changes the score.
9. Years worked are shown to HR but never scored. Age, gender, education, and height are prescreen only.

### 5.2 Interview score (0–100): two-level Weighted Sum Model
1. HR rates **15 items** from 1 to 5 in three sections *(v2, decision 54: the default list; HR and the admin may edit it, see §4.20; a section's score is still the average of its items, so the top score stays 100)*:
   - **A. Communication and Interpersonal Skills** (3 items),
   - **B. Personal Effectiveness Skills and Traits** (9 items),
   - **C. Job Specific Skills and Experience** (3 items).
2. Rating meanings: 1 Does not achieve expectations · 2 Partially achieves expectations · 3 Achieves expectations · 4 Exceeds expectations · 5 Greatly exceeds expectations.
3. **Section score** = (average rating of the section − 1) ÷ 4 × 100 (1 → 0%, 3 → 50%, 5 → 100%).
4. **Interview score** = Σ (section weight × section score) ÷ 100, with the vacancy's weights (total 100%).
5. **Overall rating of probability of success** (information only): 80–100 → 5 · 60–79.99 → 4 · 40–59.99 → 3 · 20–39.99 → 2 · below 20 → 1.

### 5.3 Final score and passing
1. **Final score** = (matching score + interview score) ÷ 2.
2. **Passed** when final ≥ the vacancy's **passing score**; otherwise **Did not pass**.
3. All scores are rounded **half-up** to 2 decimals (e.g. 74.315 → 74.32), the same everywhere (matching service, server, database, screen).

### 5.4 Worked example (Cashier, passing score 75, weights A 30 / B 30 / C 40)
*Similarities are illustrative.*
- Skills: Cash handling 0.92 · POS system operation 0.71 · Customer service 0.88 · Issuing receipts 0.50 → **skills 0.7525**.
- Experience: 0.80 · 0.66 · 0.55 → **experience 0.67**.
- **Experienced:** 100 × (0.5 × 0.7525 + 0.5 × 0.67) = 71.125 → **matching 71.13**. **First-time:** 100 × 0.7525 = **75.25**.
- Ratings A = 5, 4, 4 · B = 4, 4, 4, 4, 5, 4, 3, 4, 4 · C = 4, 4, 4 → sections **A 83.33%**, **B 75.00%**, **C 75.00%**.
- **Interview** = 30 × 83.33 / 100 + 30 × 75 / 100 + 40 × 75 / 100 = **77.50** → overall rating **4** (Good).
- **Final (Experienced)** = (71.13 + 77.50) ÷ 2 = 74.315 → **74.32** → **Did not pass** (below 75).
- **Final (First-time)** = (75.25 + 77.50) ÷ 2 = 76.375 → **76.38** → **Passed**.

---

## 6. Notifications
All notices are in-app (bell and **Recent notifications**). *(v2, decision 55 core:)* every **applicant** notice below is also **emailed** from the agency Gmail (plain text, "Hello {first name},", the notice, a link to VERA, and a no-reply footer; never the company) when the email sender is switched on; staff notices stay in-app. *(v2, decision 55 remainder:)* In **System Settings**, HR and the Admin can:
- edit the text around each notice, edit the footer (item 65), or turn an email off, in **Email templates**;
- see each email's delivery in **Email log** (§4.21). Applicant notices show the **job title only**: never the company, a score, or an internal reason. Staff notices go to **every active HR and Admin account**.

### 6.1 To the applicant
| Event | Title |
|---|---|
| Application accepted into the waiting pool (also after applying from an invitation) | Application received |
| Prescreen failed / below threshold | Not shortlisted for {job} |
| Shortlisted | Under review: {job} |
| Pushed back to the waiting pool by a higher score | Back in line for {job} |
| HR requests a document | Document requested: {document} |
| Dropped (incl. no-show) | Application closed: {job} |
| Interview scheduled *(v2, decision 53: the message names the interviewer, or "your interviewer", and the meeting link; never their email)* | Interview scheduled: {job} |
| Interview time edited, or reschedule approved | Interview time changed: {job} |
| Reschedule request declined | Reschedule request declined: {job} |
| Did not pass (interview or reused ratings) | Application update: {job} |
| Notified for endorsement (with the final interview; nothing to answer, decision 37B) | Selected for endorsement: {job} |
| Removed from the endorsement by HR (decision 37B) | Application closed: {job} |
| Endorsed to the client *(no longer sent since decision 37B: "Selected for endorsement" is the one notice; older records only, never emailed)* | Sent to the employer: {job} |
| Not included in the endorsement, or vacancy filled/archived after passing | Kept in our applicant pool: {job} |
| Vacancy filled/archived before the application finished | Job closed: {job} |
| Final interview scheduled (only for an older Endorsed record) / changed (Change time) *(decision 39-3: Notify itself sends no separate schedule notice)* | Final interview scheduled: {job} / Final interview time changed: {job} |
| Proceed after the final interview (decision 37C) | For training: {job} |
| Training passed | For requirements: {job} |
| Requirements completed | For orientation: {job} |
| Deployed | Deployed: {job} |
| Not hired | Employer decision: {job} |
| Training failed | Training update: {job} |
| Rematch offer | Another job for you: {job} |
| Job invitation | Job invitation: {job} |
| Offer or invitation no longer valid | Job no longer available: {job} |

### 6.2 To staff (HR and Admin)
| Event | Title |
|---|---|
| ~~Applicant confirmed the interview~~ (never sent since decision 37: nobody confirms) | ~~Interview confirmed: {applicant}~~ |
| Applicant asked for a new interview time | Reschedule requested: {applicant} |
| Applicant uploaded a requested document | Requested document uploaded: {document} |
| ~~Applicant confirmed / declined the endorsement~~ (never sent since decision 37B) | ~~Endorsement confirmed / declined: {applicant}~~ |
| Rematch offer sent / accepted / declined | Rematch offer: {applicant} / Rematch accepted: {applicant} / Rematch declined: {applicant} |
| Job invitation accepted / declined | Invitation accepted: {applicant} / Invitation declined: {applicant} |
| Pool matching finished | Pool matching finished: {job} (invited, skipped, failed) |
| The client approved a vacancy (v2, decision 59) | Client approved: {job} (with the client's comment, if any; the title opens the vacancy) |
| The client asked for changes (v2, decision 59) | Changes requested: {job} ("{company} asked for changes to {job}: {comment}") |

### 6.3 To the client (v2, decision 59; in VERA only, no email)
| Event | Title |
|---|---|
| HR sent a vacancy for approval | Vacancy to approve: {job} (the title opens it on the right tab) |
| HR took a vacancy back (edit, archive, or client approval turned off) | Vacancy taken back: {job} |

No notice is sent when an applicant **passes** the evaluation (they hear only when HR clicks **Notify**), and there are no interview reminders.

---

## 7. Troubleshooting

### 7.1 Common messages
| Message | Meaning / what to do |
|---|---|
| "This PDF has no selectable text. Upload a text-based PDF, a DOCX, or a clear scan." | The PDF has no text and no picture to read. Export it again from Word / Google Docs, or upload a clear scan. |
| "We could not read text from this file. Upload a clearer scan, a text-based PDF or a Word (DOCX) file." | The scan or photo is too unclear for OCR. Retake it in good light, flat and straight on, or upload the PDF / Word file. |
| "Images and scanned PDFs cannot be read right now (OCR is not set up on the server)…" | The server has no OCR yet (admin: install Tesseract 5, see TRD §13). Upload a text-based PDF or a Word file instead. |
| "Old Word files (.doc) cannot be read…" | Save the resume as .docx or PDF in Word and upload again. |
| "Google Calendar must be reconnected by the admin (System Settings → Google Calendar)…" | Testing mode ended the connection (7 days) or the account was revoked. The Admin clicks **Reconnect**; meanwhile tick **Use my own meeting link instead** (decision 53). |
| "Google Calendar is not reachable. Use your own meeting link or try again." | Google did not answer; nothing was saved. Try again, or schedule with your own link. |
| "The connection timed out. Start the connection again." (System Settings → Google Calendar) | The connection was started more than 10 minutes ago, or the server restarted meanwhile. Click **Connect** (or **Reconnect**) again. |
| "The calendar was just updated for this interview. Reload and try again." | The calendar event changed while you were editing; reload the page. |
| "The resume service is unavailable. Try again later." | The matching service (svc) is not running or not reachable. See §7.2. |
| "You already have an ongoing application. You can apply to another job once it is finished." | One ongoing application at a time (§4.2). |
| "You are already hired through Confiable Manpower, so you cannot apply to another job." | Deployed (hired) applicants cannot apply to another job. |
| "This job is not available for your application." | The client's reapply rule blocks this job (v2, decision 52; by default a failed result there within 1 year), shown without the reason. |
| "You already applied for this job." | One application per vacancy, ever. |
| "Applications for this job just closed." | The cap was reached or HR closed it a moment ago. |
| "Answer your pending job offer or invitation first." | Resume replacement waits until the pending offer/invitation is answered. |
| "Select a document type" | **Upload document** stays disabled until a type (Certificate, Diploma, or Other, §4.11) and a PDF are chosen. |
| "Name this document" | A document of type **Other** needs a name (e.g. "NBI clearance"). |
| "You have used both reschedule requests. Please contact Confiable Manpower." | Two requests already used for this application. |
| "The interview time has passed. Please contact Confiable Manpower." | Too late to request a reschedule online (the button is gone after the interview time). |
| "Answer the reschedule request first." | HR must approve or decline before editing the time, no-show, or evaluating. |
| "The interview has not started yet." / "Available after the interview time" | **Evaluate** opens only after a confirmed interview's start time. |
| "Old unconfirmed interview: mark a no-show" | Only on an interview scheduled before decision 37 that was never confirmed; use **Mark no-show**. |
| "The applicant can still confirm. Mark a no-show after the confirmation deadline." | Old unconfirmed interviews only: too early for a no-show. |
| "Verify the resume and every document before scheduling the interview." | Something is unverified or a request is pending. |
| "This applicant has ratings on file. Compute the final score with the reused ratings instead." | Use **Compute final score (reused ratings)** (§4.13). |
| "Section weights must total 100% before publishing (now X%)." | Fix the competency weights. |
| "The application cap can only be raised (now N)." | Caps never go down after publishing. |
| "Only passed applicants can be notified. Refresh the ranking." | Someone's status changed; refresh. |
| "Remove the company name: applicants never see the client company." | The Notify message or final-interview instructions named the client. |
| "Only an applicant at the final interview can be removed. Refresh the page." | **Remove** works only at the Final interview step (someone else may have moved the applicant on). |
| "Only passed applicants (or accepted job offers waiting for the endorsement) can be notified. Refresh the ranking." | Someone else notified the applicant meanwhile, or the row is no longer passed. |
| "Enter the date and the time." / "Enter the final interview details." | Notify needs the client's final interview. |
| "Move the applicant through training, requirements and orientation first." | **Mark as deployed** works only from **For orientation** (decision 37C). |
| "This applicant is not at the step before that stage. Refresh the page." | A stage button was used out of order, or someone else moved the applicant; refresh. |
| "Training can be marked failed only at For training. Refresh the page." | **Training failed** is only at **For training**. |
| "Record the client's decision for every endorsed applicant before archiving this vacancy." | Archive is refused while anyone is with the client. |
| "This applicant's application changed meanwhile. Refresh the page." | **Deactivate** on Applicant Management: the applicant's application moved (or they applied) while the dialog was open. Refresh and try again (decision 39-4; the old pool message "This applicant has an ongoing or hired application" is gone). |
| "Keep at least one active admin." / "You cannot deactivate your own account." | User Management safety rules (§4.17). |
| "An account with this email already exists." | Use a different email for the new HR account (or client account, decision 59). |
| "Waiting for client approval." | (v2, decision 59) The company requires client approval and the client has not approved this draft yet: **Send for approval**, wait for the client, then publish (§4.24). |
| "This vacancy is no longer waiting for your approval." | (Client) The agency took it back or changed it meanwhile; the list refreshes. |
| "This client account is not linked to a company. Contact the agency." | (Client) The account was only half made; see §7.6. |
| "… was changed by someone else. Refresh and try again." / "… Refresh the page." | Two people acted at the same time; refresh and look again. |

### 7.2 The matching service (svc) is down
- Profile setup, resume replacement, and applying need it: they show "The resume service is unavailable. Try again later." Nothing is saved; try again once it runs (`pnpm dev` starts it on port 8000; the first start downloads the model).
- Pool matching counts each failed call as **failed**: use **Run pool matching again** later.
- The rematch says "The rematch did not run; they stay in the applicant pool and are matched when a new job is published." There is no manual rematch (decision 39-2): the applicant stays on **Returned by Client** and pool matching invites them when a new job that fits is published.

### 7.3 Evaluate is not enabled yet
It needs both: the interview **start time has passed** (Philippine time) and **no reschedule request** is waiting. (Since decision 37 nobody confirms; only an old interview that was never confirmed cannot be evaluated.)

### 7.4 No rematch offer after Not hired
Possible reasons: no other vacancy is **open**; the client's reapply rule blocks the applicant (by default a failed result there within 1 year); their endorsement is full; the applicant already applied there or was offered it; prescreen fails; matching is below the threshold; or the final score (original ratings × that vacancy's weights) is below its passing score. There is no manual rematch (decision 39-2): the applicant stays on **Applicant Pool → Returned by Client**, and pool matching invites them when a suitable vacancy is published.

### 7.5 Pool matching invited nobody
Possible reasons: nobody in the pool is free (all have an ongoing or hired application, or a pending offer/invitation); they fail the prescreen; their matching is below the threshold; they were already invited to or applied for this vacancy; the client's reapply rule blocks them; they did not opt in to the talent pool (v2, A8); their city is outside the job's deployment cities (v2, decision 47); or their account is **Inactive** (Applicant Pool, decision 37D). The **Pool invitations** tab shows invited / skipped / failed; reopening a vacancy does not run it again.

### 7.6 A client account that was only half made (v2, decision 59)
**Add client account** first creates the sign-in in Supabase Auth, then the VERA rows (the account and its company link) in one step. If that VERA step fails, VERA deletes the sign-in again and shows an error (try again). If that delete **also** fails, the API log has `CLIENT_ACCOUNT_ORPHAN` with the user's id only (never the email), and the address cannot be used again yet ("An account with this email already exists."):
- The half-made account is harmless: it has no company link, so every client page answers "This client account is not linked to a company. Contact the agency." and it is not listed under Client accounts.
- **Recovery (owner):** Supabase dashboard → **Authentication → Users** → find the user by that id → **Delete user** (the VERA account row is removed with it). Then add the client account again.

---

## 8. Glossary
| Term | Meaning |
|---|---|
| **Waiting pool** (status) | Qualified applicants of **one vacancy** waiting for a shortlist slot. |
| **Applicant Pool – Waiting** (page tab) | Applicants whose application ended **before the client** (not shortlisted, dropped, did not pass, not selected, standby). Not the same as the waiting pool. |
| **Applicant Pool – Returned by Client** | Applicants the client did not hire, or whose training failed. |
| **Shortlist** | The top 2 × slots per applicant group, chosen automatically by matching score. |
| **Locked slot** | A shortlisted applicant HR has started verifying; never pushed out. |
| **Prescreen** | The vacancy's basic conditions (age, gender, education, height, and *(v2)* location), checked before matching; never part of a score. |
| **Matching score** | How well the resume fits the job's skills and experience (0–100), from Sentence-BERT + cosine similarity. |
| **Threshold** | Minimum matching score to stay in line (default 40). |
| **Interview score** | 0–100 from the 15 ratings and the vacancy's section weights (two-level WSM). |
| **Final score** | (matching + interview) ÷ 2; passed when ≥ the passing score. |
| **Rating reuse** | Using an applicant's earlier 15 ratings instead of a new interview. |
| **Notify** | HR's notice to passed applicants that they are selected for endorsement (with the final interview). Decision 39-3: it IS the endorsement: one batch, the applicants go to Final interview at once and answer nothing. |
| **Remove (from endorsement)** | HR's action for an applicant who will not continue, at the Final interview step: Archived, neutral (decision 39-3; before: decision 37B). |
| **Endorsement** | Sending notified applicants to the client company (one batch per Notify; per-applicant packets; *item 92: per-applicant score sheet PDFs*). |
| **Endorsement packet** | One PDF per applicant: competency cover + resume, for the client. *(Removed by item 92, Dec 24, 2026: replaced by the score sheet PDF with the resume, §4.20a.)* |
| **Final interview** | The client's own interview after endorsement, recorded by HR. |
| **For hiring** | Old records only (before decision 37C): the applicant proceeded after the final interview; the client's hiring decision is pending. |
| **For training / For requirements / For orientation** | The client stages after the final interview, in this order (decision 37C). |
| **Deployed** | The applicant completed every stage and works for the client (the `hired` status). Final. |
| **Stage tracker** | The row of five steps on the Outcomes tab showing where each applicant is. |
| **Standby** | Passed the agency assessment but will not go to the client this time; kept in the pool. |
| **Not selected** | The vacancy filled or was archived before the application finished. |
| **Rematch / job offer** | VERA's automatic offer of another open job after a client rejection; accepting goes straight to For endorsement. |
| **Job invitation** | VERA's invitation to a pool applicant when a fitting job is published; accepting creates a normal application. |
| **Company block** / **Reapply rule** | Exclusion from a client's vacancies after an earlier result there, for the wait set in the reapply rule (v2, decision 52; default: 1 year after a failed outcome). |
| **Close-out** | The automatic closing of every unfinished application when a vacancy fills or is archived. |
| **Unarchive** | HR's action that brings an archived vacancy back to Closed, Filled, or Draft (never open); the close-out is not undone (decision 40-5). |
| **svc** | VERA's internal matching service (PDF reading + Sentence-BERT). |

---

## 9. Where the older documents differ from the app
The app (code) is what this guide follows. These older statements no longer match it:

1. **Routes not built** (APP_FLOW §1): `/signup/verify` (6-digit code), `/forgot-password`, `/reset-password`, `/admin/competencies` do not exist *(v2, decision 54: the competency list is edited on **Interview Assessment → Competency profile**, `/admin/interviews/competency-profile`, by HR and the admin)* (*v2, decision 51:* `/admin/settings` now exists as **System Settings**). `/admin/reports` was only a **preview with sample data** (decision 34) until v2: *decision 57 (Dec 6, 2026) replaced it with real reports and Export CSV (§4.22); there is no Export PDF / Excel any more*. *(v2, decision 41: sign-up now uses the 6-digit code as PRD FR-AUTH-06 describes, inside the sign-up page instead of a separate `/signup/verify` route.)* **Google sign-in** and **Forgot password** are not shown (FR-AUTH-04/05) *(items 93 + 94, Dec 24, 2026: **Forgot password** is built at `/forgot-password` with a 6-digit code instead of a link, for admin and applicant accounts (§1.3); there is no `/reset-password` page; Google sign-in is still not shown)*; there is no Competencies page (v2: System Settings exists, decision 51; the Competency profile page exists, decision 54).
2. **Scheduled jobs** (APP_FLOW §7) do not exist: no automatic expiry of document requests, interview confirmations, or endorsement confirmations, no interview reminders (FR-INT-07), no draft purge. *(v2, decision 55 core: applicant emails are sent by a background worker every 15 s when it is switched on.)* Deadlines are shown only (§4.4).
3. **Menu names:** **Company List** opens a page titled **Company Management**. (Fixed Oct 19: the sidebar now says **Interview Assessment** like the page titles, and **Log out** in both places; the staff notice for a reschedule request says "Interview Assessment" too. DESIGN.md still keeps the mockup's "Interviews Assessment".)
4. **Vacancy setup** (APP_FLOW §4.1): there is no **Find matches in talent pool** step; pool matching runs automatically on publish. The form sections are **Company & position · Job description · Requirements · Qualifications (prescreen) · Selection Settings · Competency weights** (docs: "Details · Requirements · Prescreen · Pipeline · Competencies & weights"; named "Pipeline settings" before decision 35).
5. **Endorsement Management** (APP_FLOW §1.3, §4.4): Outcomes only (decision 39-3; it had Candidates and Outcomes tabs until Oct 25; no Post-hiring tab); there is no **Generate form** (PDF + XLSX) or **Send to company**: HR uses **Notify** (which creates the endorsement), **Printable page**, and the packet **Download** on the Ranking tab (decision 33; it was on Outcomes before Oct 20). *(v2, item 92, Dec 24, 2026: the packet and its Download are removed; HR sends the score sheet PDF with the resume, §4.20a.)*
6. **Applicant Pool** (APP_FLOW §1.3): tabs are **Waiting** and **Returned by Client** (not "Waiting · Invited"); manual HR invitations do not exist (APP_FLOW §3.3 "Suggested vacancy" is now the automatic rematch offer).
7. **Resume Screening tabs** (APP_FLOW §4.2): labelled **Applicants with Work Experience** and **First-Time Job Seekers** (docs: "Experienced | First-time").
8. **Unused notification types:** `document_verified`, `interview_reminder`, `post_hiring_details`, and `pool_invitation` exist in the code's list but are never sent.
9. **Applicant detail page** (`/admin/applicants/:id`) is a placeholder; HR sees an applicant's profile and documents in the Resume Screening review sheet.
10. **Document types** (decision 29): older documents list ten supporting types (TOR, NBI / police / barangay clearance, valid ID, birth and medical certificates, …); the app offers only **Certificate, Diploma, Other**, for uploads and HR requests. The upload dialog has no "PDF only, up to 10 MB. HR verifies each document." line (decision 30); the rules still apply.
11. **Final interview notice** (decision 32, Oct 20): older documents (APP_FLOW before Oct 20, decisions 14–15, TC-103) describe a separate **Schedule final interview** step after the endorsement that always notifies the applicant. Now the final interview is in the **Notify** message the applicant confirms, and **Create endorsement** sets it on everyone at once without a second notice (only a changed time, or an applicant from a rematch, gets one). The DFD keeps its processes and flows (9.4 still records the schedule; 11.1's notice now carries it).
12. **Profile photo** (decision 35, Oct 23; amends decision 31): **Set up your profile** has an **Upload photo** button that shows the chosen image in the avatar as a **local preview only**. Nothing is uploaded, stored, or sent to the API, and the preview is gone after a refresh. **My Profile** shows only the initials avatar (no photo button). The manuscript must not describe stored profile photos. **v2 (decision 48, Dec 2, 2026) replaces this:** the photo is stored (Setup after Confirm profile, My Profile → Profile photo) and shown to HR, on the packet and on the printable endorsement; the v2 manuscript describes stored photos. Decision 35 also shortened several screen texts (e.g. **Selection Settings** instead of "Pipeline settings"); the rules behind them did not change, including the application cap of at least slots × 4 (a lower cap needs a database change and was not built).
13. **Screen texts and name** (decision 36, Oct 24): most page headers have **no description line** (Applicant Management, Resume Screening, Interview Assessment, Endorsement Management, Applicant Pool, User Management, Recruitment Reports, My Profile, My Documents), and the company details window (the company drawer before decision 62) and **Add HR account** dialog have none either. Empty lists show **only their title** (e.g. "No upcoming interviews", "No interviews scheduled", "Nobody to endorse yet", "No endorsement yet", "Nobody was returned by a client", "No requests"). The Candidates tab shows only "N notified applicant(s) still to answer." when someone is still to answer. A closed vacancy's Ranking tab shows only "Notify is closed for this vacancy". Resume Screening says "Locked slots stay with their applicants." and "No one is waiting.". The Reports chart is titled **Applicant progress**, and the outcome chart has no "What happened to…" line. The long name is now **Virtual Employment and Recruitment Assistant** (Login page). No rule changed. Older documents and screenshots with the old texts or the name "Verified Evaluation and Recruitment Assistant" are out of date; the manuscript title page, abstract and Chapter 1 must use the new name.
14. **Interviews are notify only** (decision 37A, Oct 24): older documents (PRD FR-INT-02/03 before Oct 24, APP_FLOW §3.3/§5.3, decision 20's "the applicant confirms the new time", TC-43/44/45) describe a **Confirm attendance** step, a confirmation pop-up, a 3-day confirmation deadline, and the meeting link "after confirming". Now the interview is **set when HR schedules it**, the applicant is only notified, the link shows at once, an approved reschedule is set at once, and **Request reschedule** disappears once the interview time has passed. The staff notice "Interview confirmed: {applicant}" (`hr_interview_confirmed`) is no longer sent. The status value `interview_confirmed` now means "the interview is set" (HR label **For interview**, applicant label *Interview scheduled*); `interview_scheduled` / `pending_confirmation` exist only on old rows. The applicant's **Upcoming interviews** card also lists the client's **final interview**. DFD: **9.2** is renamed **Send Interview Notice** (no Applicant → 9.2 confirmation flow); no database or ERD change.
15. **No endorsement confirmation** (decision 37B, Oct 24): older documents (decision 32, PRD FR-END-03/04, APP_FLOW §4.4, TC-52, DEFENSE_DEMO_CHECKLIST before Oct 24) describe "Please confirm: {job}", a 3-day answer deadline, the **Confirm your endorsement** pop-up with **Confirm endorsement / Decline**, and the staff notices "Endorsement confirmed / declined". Now **Notify** sends "Selected for endorsement: {job}" (HR's message + the final interview), the applicant becomes **For endorsement** at once, and answers nothing. The applicant can no longer decline in VERA; HR uses **Remove from endorsement** (reason required) when the applicant says they will not continue (**Archived**, neutral). The final interview comparison at Create endorsement (decision 32) is unchanged. `passed_awaiting_confirmation` exists only on old rows. DFD: **11.2** is renamed **Send Endorsement Notice** (no Applicant → 11.2 confirmation flow) and a new process **11.4 Remove from Endorsement** (HR → 11.4 → D6, neutral notice to the Applicant) is added; no database or ERD change.
16. **Applicant Pool search and account status** (decision 37D, Oct 24): older documents (APP_FLOW §4.6 S17 "No tabs, search, filter", decision 19 "admin manages HR accounts" only) do not have a search or applicant deactivation. Now the pool has **Search name or email** on both tabs and an **Active / Inactive** control per applicant (HR and Admin): Deactivate (reason required) blocks the applicant's sign-in like a staff account, ends a pending offer or invitation, and keeps them out of pool matching and the rematch; inactive applicants stay listed with the reason and **Activate**. The reason was stored in the existing `talent_pool.remarks` and the entry is marked `unavailable` (both were unused); no database or ERD change. *(Superseded in part by item 20, decision 39-4.)* DFD: **1.3 Manage User Accounts** gains an HR → 1.3 "Applicant Account Status + Reason" flow (→ D1 and D10), and **3.1** reads D1 / D10 to skip inactive applicants.
17. **Client-outcome stages** (decision 37C, Oct 24): older documents (decision 15, PRD FR-END-07/08 before Oct 24, APP_FLOW §4.5, TC-56/82/104, DEFENSE_DEMO_CHECKLIST before Oct 24) describe **Proceeds → For hiring → Mark as hired / Not hired** and **Training failed after Hired**. Now the order is fixed: **Final interview → Proceed → For training → Training passed → For requirements → For orientation → Mark as deployed**, shown with a stage tracker and only the next valid buttons. **Hired** is shown as **Deployed** in status badges, notices and the Endorsement Management cards (the Dashboard tile, the Applicant Management filter, the Job Vacancies card counts, the company summary and the Reports preview keep the word "Hired"); **Training failed** is only at For training (Deployed is final); **Not hired** is allowed at every stage. Not hired / Training failed applicants are no longer listed on the Outcomes tab, and **Run rematch again** moved to the Applicant Pool → Returned by Client row. Three new notices ("For training", "For requirements", "For orientation"); "For hiring: {job}" is no longer sent and `for_hiring` exists only on old records. Database: three new status values (`for_training`, `for_requirements`, `for_orientation`, migrations `20261024000000` / `20261024010000`); no ERD entity or column change. DFD: **Figure 21 (12.0)** is redrawn: **12.3 Record Training Result** moves before the hiring decision and **12.2** becomes the stage updates up to Deployed.
18. **No manual rematch** (decision 39-2, Oct 25): older documents (PRD FR-END-10 / BR-23 sprint note, TRD `POST /api/admin/applications/:id/rematch`, APP_FLOW §3.7 / §4.6, decision 37C, DEFENSE_DEMO_CHECKLIST before Oct 25) describe **Run rematch again** on the Outcomes tab or the Applicant Pool. It no longer exists (the route answers 404): the rematch runs only automatically after **Mark as not hired**. After a decline, an expired offer or a failed rematch the applicant stays in the pool (**Returned by Client**), where pool matching on publish may invite them. No database, ERD or scoring change.
19. **Notify = the endorsement** (decision 39-3, Oct 25): older documents (decisions 32 and 37B, PRD FR-END-03..06 before Oct 25, APP_FLOW §4.4–4.5, TC-52/54/55/119/125, DEFENSE_DEMO_CHECKLIST before Oct 25) describe Notify moving applicants to **For endorsement**, a **Candidates** tab with **Create endorsement** (the schedule typed again, a "differs from the Notify message" warning, the remaining passed applicants moved to Standby) and **Remove from endorsement** before the endorsement. Now **Notify** creates the endorsement batch at once (Endorsed → Final interview, one notice, the final interview in Upcoming interviews), Endorsement Management shows **Outcomes only**, passed applicants who are not notified stay **Passed** until the close-out, and **Remove** is at the Final interview step (applicant label **Application closed**). `POST /api/admin/endorsements` and `/applications/:id/remove-from-endorsement` answer 404. No database, ERD or scoring change.
20. **Applicant accounts on Applicant Management** (decision 39-4, Oct 25): older documents (decision 37D, PRD FR-POOL-01 before Oct 25, APP_FLOW §4.6, TC-126, item 16 above) put **Deactivate / Activate** on the Applicant Pool, only for free applicants (refused with an ongoing or hired application), with the reason in `talent_pool.remarks`. Now the control is on **Applicant Management** for **every** applicant (§4.19): an ongoing application is closed (**Application closed**, neutral, no notice), a Deployed one stays, and the pool shows the status read-only. The reason moved to the new column `user_account.deactivation_reason` (migration #16; ERD attribute). `PATCH /api/admin/pool/:talentPoolId/account` answers 404. DFD: **1.3** writes the reason to D1 (not D10) and also writes D6 / D9 / D10 / D11.
21. **Screen texts and small changes** (decision 40-1, Oct 25): older documents and screenshots (APP_FLOW §4.7 before Oct 25, decision 38, Phase 3 answer 15, design 05 / 20) show the Dashboard **Waiting pool** tile (now 7 tiles; the Applicant Management filter keeps Waiting pool), the company **Awaiting client** count, the score breakdown title "Matching (SBERT)" with the WSM-01 rounding caption (now "RESUME MATCHING", no caption), the review sheet's matching "Note: …" lines, the Evaluate page's "Final = (matching + interview) ÷ 2 · passing score" line, the My Documents notes about one current resume / replacing a document, and "Email: … (cannot be changed)" / "VERA sends no email" in the Edit account dialog. All are gone; the rules behind them are unchanged (one current resume, final = (matching + interview) ÷ 2, the email is not editable, VERA sends no email). Password fields in User Management have a show / hide button. No API, database or diagram change.
22. **Archiving vacancies** (decision 40-3, Oct 25): older documents (PRD FR-VAC-03 before Oct 25, APP_FLOW §5.2, TC-79, check-s16 before Oct 25) say archive works only from Draft or Closed and that a filled vacancy cannot be archived; the vacancy list showed archived vacancies under "All statuses". Now a **filled** vacancy can be archived (status only), **Archive vacancies** archives several at once, and archived vacancies are hidden unless the **Archived** filter is chosen. No database change (the Archived status already existed).
23. **Upcoming interviews from the start of today** (decision 40-2, Oct 25): older documents (PRD FR-ADM-01, DATABASE_SCHEMA §6.5 before Oct 25) say the Dashboard lists interviews "from now". It now lists them from midnight today, Philippine time, so an interview that already started today stays on the list.
24. **Recruitment Reports period** (decision 40-4, Oct 25): screenshots taken before Oct 25 have no **Week / Month / Year** selector. The selector only switches between three sets of **sample** numbers; the page is still a layout preview with placeholder data (no API, no real records, exports inactive), so it is still not a results figure (§9 items on decision 34). *(v2, decision 57: the selector became the date presets of the real Report builder, §4.22; Reports now shows VERA's own records.)*
25. **Archive is no longer final** (decision 40-5, Oct 25): older documents (APP_FLOW §5.2 before Oct 25, item 22 above, the archive dialog's old text "can no longer be edited, published, or reopened") treat **Archived** as the end. Now **Unarchive** on an archived vacancy's page returns it to **Closed**, **Filled** (Deployed = slots) or **Draft** (never published), never straight to open. Nothing the archive changed is restored (closed-out applicants stay Not selected / Standby, expired invitations stay expired, no notice). No database change.
26. **Interview notices, calendar and deactivation** (v2, decision 53, Dec 2026): older documents (TRD §9 "the meeting link is never in a notification", S13; UI_REDESIGN §5 "VERA keeps the 560px dialog") no longer match: the interview notice and its email now carry the interviewer's name and the meeting link, and Schedule / Edit time / Approve open the **Schedule interview** page. **A 39-4 account deactivation sends the applicant no notice** (Q4-b), so **the applicant's own calendar keeps the .ics entry** of a cancelled interview; only the agency calendar's event is deleted. (A close-out's **Job closed** email does carry the cancellation.)
27. **Application Board** (v2, decision 58, Dec 2026): the panel mockup (p13) shows a **Board settings** button, the text "The applicant is emailed on every move", a toast "Email and calendar invite sent · Undo" and a drag from Applied to Shortlisted. VERA has no Board settings (A18); Undo works **before** anything is sent (6 seconds, simple stage moves only); moves with consequences open their usual dialog instead; Applied → Shortlisted is refused (the shortlist is automatic); emails follow the email templates (a move always notifies in VERA); scores show 2 decimals.
28. **Board inside Endorsement Management** (v2, decision 71, Dec 12, 2026): older documents and screenshots (decision 58, mockups p13 / p15, TC-185 / TC-193 / TC-221 before Dec 12, the manuscript's navigation figures) show a menu item **Application Board** after Resume Screening and a phone tab **Board**. Now the board is the **Board** tab of Endorsement Management (opened first), the phone bar is **Home · Screening · Endorsements · Reports**, and the old board address opens the Board tab. The board itself works as before. No API, database or diagram change.
29. **Applicant Management removed** (v2, decision 74, Dec 12, 2026): older documents and screenshots (S18, decisions 38, 39-4, 40-1, 50 Part B, 52, 61; APP_FLOW §4.7; this guide's §2.2 row, §2.4, §4.5, §4.19 before Dec 12; DEFENSE_DEMO_CHECKLIST) show an **Applicant Management** page in the menu with the status filter, the **Account** column and **Early reapply**. The app has no such page: `/admin/applicants` opens **Endorsement Management → Board** (any search in the old link is dropped). There, each card shows the email, **Updated** and **Inactive**, and its **⋯ Account actions** menu holds **Deactivate / Activate account** and **Early reapply**; **Search name or email** also lists **Other jobs**; **Vacancy → Not applied to a job** lists applicants without an application. The Dashboard's **Total applicants** opens the board and **Deployed** opens the Deployed report (All time); the Skills Bank's **View all** is **Show all** in the panel. The menu has 11 items. No database or diagram change.
30. **System Settings gear and the header photo** (v2, item 75, adviser revision, Dec 15, 2026): older documents and screenshots (decision 51, this guide's §2.2 row and item 29 above, UI_GUIDELINES, TC-263 / TC-273 before Dec 15) show **System Settings** as the last menu item and an 11-item menu. The HR / Admin menu now has **10 items**; System Settings is the **gear** button beside **Log out** (sidebar and phone menu drawer; "System settings" on hover; highlighted on every Settings tab). The page and its address are unchanged. The header's round picture now shows the applicant's own photo (before: the initials only) and follows every upload or removal at once. No database or diagram change.
31. **No My Applications menu item** (v2, item 76, adviser revision, Dec 15, 2026): older documents and screenshots (A12, decision 61, this guide's §2.4 before Dec 15, UI_GUIDELINES, UI_REDESIGN) show an applicant menu item **My Applications** and a phone tab **Applications**. The applicant menu is now **My Profile · Job Vacancies · My Documents** and the phone bar **Profile · Jobs · Documents**. The **My applications** card on My Profile is unchanged, and an old link to it still opens My Profile at the card. No database or diagram change.
32. **Skills in columns; a chosen skill can't be clicked again** (v2, item 77, adviser revision, Dec 16, 2026): older documents and screenshots (decision 50's "click again to remove", this guide's vacancy form steps before Dec 16, the panel mockups p2 / p14) show skills as a wrapping row of chips or a comma list ("Matched skills: a, b" on the score sheet and the printable endorsement), and a vacancy picker where clicking a chosen skill again removes it. Now every list of skills is shown **in columns** (1 on a phone, 2 on a tablet, up to 3 on a wide screen or on paper) in the same order with the same labels, Matched and Missing (and each picker category) each in their own columns; on the applicant job page the skills are bullets in columns above the other qualifications; the score sheet shows **Total experience** on its own line. In the picker a chosen skill cannot be clicked again; only its **×** removes it, and Enter in the search box does nothing. The New vacancy preview's "N fields filled" always matches its "Autofilled · editable" tags. No database, matching, score or diagram change. *(Item 86, Dec 21, 2026: a long list now also scrolls inside its own box; see 38.)*
33. **Photo requirements before choosing a photo** (v2, item 78, adviser revision, Dec 16, 2026): older documents and screenshots (decision 48, this guide's Setup and My Profile photo steps before Dec 16, TC-121 / TC-220 / TC-270, the panel mockup p3) show **Upload photo** or **browse** opening the file picker at once and a dropped photo shown at once. Now a **Photo requirements** card comes first, every time: what a formal, ID-style photo needs (last 6 months, plain white background, formal attire, facing the camera, neutral expression, no hats / sunglasses / filters, clear and well lit, only you) and the file line (JPG or PNG · up to 2 MB · at least 400 × 400 px). **Choose photo** opens the file picker; a dropped photo waits for **Use this photo**; **Cancel** changes nothing. VERA does not check the picture itself; the type, size and pixel checks and the upload confirm are as before. No database or diagram change.
34. **Recommended jobs first** (v2, item 79, adviser revision, Dec 16, 2026): older documents and screenshots (decisions 47 and 63, this guide's Job Vacancies row before Dec 16, TC-26 / TC-217 / TC-219 / TC-300, the panel mockup p5) show the applicant job list as one list in the chosen sort. Now jobs that need at least one of the applicant's skills come first under **Recommended for you** (most matched skills first, then the larger share of the job's skills, then the chosen sort), each card saying "Matches N of M required skills", and the rest follow under **Other jobs** in the chosen sort. No job is hidden; the count line and every filter count are as before. The job page marks each required skill the applicant has with a check. The skills are the ones VERA read from the applicant's latest resume upload (like the Skills Bank counts, not updated when HR adds another name for a skill later; it counts from the next upload). Without any skill: "Upload a resume with your skills to see jobs recommended for you." Not a score: matching, the shortlist and the interview scores are unchanged. No database or diagram change.
35. **Applicant accounts in User Management** (v2, item 80, adviser revision, Dec 16, 2026): older documents and screenshots (decision 74, item 29 above, this guide's §1.3, §2.2 rows, §4.17 and §4.19 before Dec 16, TC-273 / TC-277 before Dec 16, UI_GUIDELINES) say the applicant accounts are managed only on the board (a card's **⋯** menu, **Not applied to a job**, **Other jobs**), that `/admin/applicants` and the Dashboard's **Total applicants** open the board, and that HR's User Management shows the client accounts without tabs. Now **User Management** has a tab **Applicant accounts** (HR: Client accounts · Applicant accounts; the admin: Staff · Client · Applicant accounts): every applicant who finished the setup, 20 per page, most recently updated first, with email, current application (a link to the job) and account status; **Search**, **Account** and **Application** filters; the **⋯** menu with **Deactivate / Activate account** and **Early reapply** (unchanged). **Not applied to a job** here means never applied (the board's list also counts applicants whose only application is on an archived job). `/admin/applicants` and **Total applicants** open this tab. The board still has its menu and lists. No database or diagram change.
36. **The board inside each vacancy's endorsement page** (v2, item 81, adviser revision, Dec 16, 2026): older documents and screenshots (decisions 58, 71 and 74, items 28, 29 and 35 above, this guide's §2.2 rows, §2.4 and §4.23 before Dec 16, TC-185 / TC-193 / TC-221 / TC-261..265 / TC-273..282 / TC-324, APP_FLOW §4.9, UI_GUIDELINES, the panel mockups p13 / p15) show **Endorsement Management** with the tabs **Board** (the default) and **Outcomes**, and a board with **Vacancy / Client / City / Municipality**, "N applicants · M slots", **Other jobs**, **Not applied to a job** and the columns **Applied**, **Shortlisted**, **Initial interview** and **Evaluated**. Now **Endorsement Management** is the list of vacancies (no tabs; the Dashboard's **For endorsement** opens it), and each vacancy's page has **List \| Board** under its header: **List** is the page as before; **Board** shows only that vacancy's endorsed applicants in **Endorsed / Final interview**, **For training**, **For requirements**, **For orientation**, **Deployed** and **Closed** (only applicants who left after being endorsed), with the same moves, Undo, dialogs and **⋯** menu, and **Search name or email**. The earlier stages are worked in Resume Screening, Interview Assessment and the Ranking tab; the applicant accounts in User Management → **Applicant accounts**. An archived vacancy has no Board. Old board addresses open the vacancy's Board (or the list). No database or diagram change.
37. **Endorsement Management is the board only** (v2, item 85, owner decision, Dec 21, 2026): older documents and screenshots (decision 58, items 36 above, this guide's §4.23 before Dec 21, TC-325 to TC-332, APP_FLOW §4.9, the panel mockups p13 / p15) show a vacancy's endorsement page with a **List \| Board** switch and a 6-second **Undo** after a stage move. Now the page is only the board; cards move only to a later stage and every move asks first ("This can't be moved back on the board."); the List's printable pages and per-applicant details are in the **Printable pages** menu and each card's **Endorsement details**; an archived vacancy shows a read-only list. No database or diagram change.
38. **Long skills lists scroll inside their own box** (v2, item 86, owner request, Dec 21, 2026): older screenshots (item 32 above, before Dec 21) show a long list of skills making the whole page longer. Now every list of skills (Setup, the Replace resume review, My Profile, the vacancy form and its skills bank, the vacancy page, the job page, the client's approval panel, Resume Screening, the Score breakdown, Resume history, the Skills Bank's other names, the score sheet and the printable endorsement) keeps its columns but is at most about 8–10 rows tall and scrolls inside its own box. While there is more below, the bottom edge fades; at the end the fade goes and the page scrolls on. With the keyboard, Tab reaches a box that scrolls and the arrow keys scroll it. A newly added skill scrolls into view; the search, **Add** and any message stay below the box. In the vacancy form's skills bank the category name stays at the top while its skills scroll. On paper every skill is printed. No database, matching, score or diagram change.
39. **Plain skill chips, required marks and the list of fields to fix** (v2, item 88, owner request, Dec 22, 2026): older documents and screenshots (decision 50 Part B, items 32 and 34 above, this guide's Setup, My Profile and Job Vacancies rows before Dec 22, TC-299, TC-307) show chips labelled **Skills bank**, **→ the bank's name** or **Not in the bank**, a "· Check this" label, job cards titled **Current job** / **Previous job**, the sentences "These are matched to each job's required skills." and "… experience requirement.", a bare "Some fields are invalid" message, and recommended job cards saying "Matches N of M required skills". Now a chip shows only the skill name as you wrote it (a skill VERA could not read well is amber, with the line "Skills in amber were hard to read. Please check them."); job cards have no title (a current job reads "Present"; a job without a name is "Work history N"); every required field shows **(Required)**; **Confirm profile** checks everything at once and names each field to fix at the bottom, each a button that takes you there; the two sentences and the "Matches N of M" line are gone (the recommended order is the same). What is saved and matched is unchanged. No database, matching, score or diagram change.
40. **The board fits the window** (v2, item 89, owner request, Dec 22, 2026): older screenshots (item 37 above, this guide's §4.23 before Dec 22) show the endorsement board growing with its cards, so the whole page scrolled. Now, on a computer, the board ends at the bottom of the window (at least about 24rem tall) and each column scrolls its own cards, with its name and count always visible; a dragged card is shown whole above the page; the row slides sideways near the edge while dragging; after a confirmed move the card is shown in its new column and the other columns stay where they were; every card still prints. Phones and the read-only view of an archived vacancy are unchanged. No database or diagram change.
41. **Skills and jobs read from the resume's layout; blanks left for you; OJT counts** (v2, item 90, owner decision, Dec 22, 2026; applied, waiting for the team's live test): older documents (decision 45, items 83 and 88 above) describe a review whose skills could hold a sidebar's lines, whose jobs took the line above the dates as the title and dropped a job with an unreadable month, and where any change to a job counted as an edit. Now, for a resume uploaded after Dec 22, 2026 (extractor 1.6.0): a sidebar and the main column are read apart; each skill is its own chip (a "Computer Skills:" label is dropped); a duty line is never a job title or a company; a title, company or month VERA cannot read for sure is left **blank**, and the job card says **"Dates not found. Please add them."** when a month is missing; **Confirm** (Setup) and **Use this resume** (Replace resume) list each blank field by name, and nothing is sent until you fill it in. Filling in only those blanks does not count as changing your work history. An **internship, OJT, on-the-job training or practicum** counts as work experience, also when it is listed under Education; **work immersion** does not. Resumes uploaded earlier keep their reading until a new upload. My Profile still does not change jobs (upload a new resume to change your work history). No database or diagram change.
