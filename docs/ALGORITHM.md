# VERA — Algorithms and Code Review Guide

> How VERA matches resumes to job descriptions with **Sentence-BERT + cosine similarity**, and how it turns interview ratings into a ranking with the **Weighted Sum Model**. Every step is tagged in the code with a `VERA-ALGO[ID]` marker so the panel can follow it line by line.
> Generated companions: [ALGORITHM_INDEX.md](./ALGORITHM_INDEX.md) (where each step lives) · [ALGORITHM_CODE.md](./ALGORITHM_CODE.md) (printable code handout).
> Related: [PRD](./PRD.md) BR-04..07 · [DATABASE_SCHEMA](./DATABASE_SCHEMA.md) §6 · Thesis Chapter 3 §3.3.

---

## 1. Pipeline at a glance

```mermaid
flowchart TD
  subgraph SVC["apps/svc (Python)"]
    A[EXT-01 File validation + PDF text extraction] --> B[EXT-02 Cleaning + standardization]
    A5[EXT-05 OCR with per-word confidence] --> B
    A6[EXT-06 DOCX text] --> B
    B --> C[EXT-03 Section segmentation]
    C --> D[EXT-04 Profile entity extraction]
    C --> W[EXT-07 Work history entries, informational]
    C --> E[MAT-01 Chunk requirements and resume into short phrases]
    C --> S8[EXT-08 Sections from the canonical text, item 90: nothing lost, else EXT-03's; internship move; one skill per chip]
    S8 --> W
    S8 --> E
    E6[MAT-06 Alias mapping of skill chips to the skills bank, v2] --> E
    E --> F[SBERT-01 Load all-MiniLM-L6-v2]
    F --> G[SBERT-02 Encode phrases into unit-length 384-d vectors]
    G --> H[COS-01 Cosine similarity matrix]
    H --> I[COS-02 Best match per requirement + similarity-to-credit ramp]
    I --> J[MAT-02 Skills score]
    I --> K[MAT-03 Experience score = relevance]
    J --> L[MAT-04 Weighted combination by applicant type]
    K --> L
    L --> M[MAT-05 Explainability: matched / missing skills]
  end
  subgraph API["apps/api (Node) + Postgres"]
    N0[RANK-06 Reapply rule] --> N
    N[RANK-01 Prescreen hard filters] --> O[RANK-02 Threshold + shortlist ranking]
    P[WSM-01 Interview score - two-level Weighted Sum Model] --> Q[FIN-01 Final score + pass rule]
    P --> P2[WSM-02 Overall rating of probability of success]
    Q --> R[RANK-03 Final ranking]
  end
  M -->|matching score 0-100| O
  O -->|shortlisted, verified, interviewed| P
```

---

## 2. Algorithm registry

> **Solo sprint:** the matcher stays in `apps/svc/app/matchers/algorithm.py` (+ `rules.py`). The "Target location" column describes the post-defense module split (deferred, ROADMAP §6). During the sprint, `COS-01` is the explicit `cosine_similarity_matrix` function inside `algorithm.py` (added in S5). The "Tests" column lists the sprint test files.

`scripts/algo-map.mjs` reads **this table**. Keep one row per step. Status: `implemented` (code exists and is marked), `partial` (exists, needs the change in the Notes), `planned` (not built yet). `pnpm algo:check` fails if an `implemented`/`partial` step has no marker in the code.

| ID | Step | Status | Target location (after P4.1) | Today (uploaded code) | Thesis ref | Tests |
|---|---|---|---|---|---|---|
| `EXT-01` | File validation and PDF text extraction (v2 decision 43: PDF, DOCX, JPG, PNG by signature; column-aware text layer) | implemented | `apps/svc/app/validators/file_validator.py` → `validate_file`, `detect_type`; `apps/svc/app/validators/pdf.py`; `apps/svc/app/extractors/pdf_text.py` → `extract_page_text` | same; `apps/svc/app/api/extract.py` → `_read_text` picks the reader by type | §3.3 text preprocessing | `tests/test_processing.py`, `tests/test_file_validator.py`, `tests/test_text_pdf_identity.py` |
| `EXT-05` | OCR with per-word confidence (v2 decision 43): images and scanned PDF pages, Tesseract 5, English | implemented | `apps/svc/app/extractors/ocr.py` → `ocr_image`, `summarize_confidence` | new (v2); scanned PDF pages rendered at 300 dpi (`render_pdf_page`); *item 83 Part B:* image cleanup (`preprocess`) and a second reading of a low-confidence page (`ocr_page`) | §3.3 text preprocessing (OCR) | `tests/test_ocr.py` |
| `EXT-06` | DOCX text, paragraphs and tables in document order (v2 decision 43; standard library, no python-docx) | implemented | `apps/svc/app/extractors/docx_text.py` → `extract_docx_text` | new (v2) | §3.3 text preprocessing | `tests/test_docx_text.py` |
| `EXT-07` | Work history entries from the experience section (v2 decision 45; informational, never scored; item 90: titles / employers only from evidence, blanks never guessed, internship entries, duty / company / place guards) | implemented | `apps/svc/app/extractors/work_history.py` → `extract_work_history` | new (v2); pre-fills the applicant's Employment history at Setup | §3.3 text preprocessing | `tests/test_work_history.py`, `tests/test_bullets_duties_dates.py`, `tests/test_work_history_headers.py` (item 90) |
| `EXT-08` | Sections from the canonical text (item 90): nothing lost, else the reader's text; internship rule; one skill per chip | implemented | `apps/svc/app/extractors/canonical_sections.py` → `read_sections` | new (v2, item 90) | §3.3 section-based extraction | `tests/test_canonical_sections.py`, `tests/test_bullets_duties_dates.py` |
| `EXT-02` | Text cleaning and standardization (spelling variants, spelled-out abbreviations) | implemented | `app/cleaners/text.py` → `normalize_whitespace`; `app/standardizers/resume.py` → `standardize_text` | same; applied to resumes (`/extract`) and job text (`/match`) | §3.3 text preprocessing | `tests/test_processing.py`, `tests/test_similarity.py` |
| `EXT-03` | Section segmentation (skills, experience, education…; item 90: internship headings = experience, work immersion = other) | implemented | `app/extractors/sections.py` → `split_sections` | same | §3.3 section-based extraction | `tests/test_sections.py` |
| `EXT-04` | Profile entity extraction for the auto-filled card | implemented | `app/extractors/regex.py` → `extract_regex_entities`; `app/extractors/profile.py` → `build_profile`, `extract_education_level` | same | §3.3 information extraction | `tests/test_regex.py`, `tests/test_profile.py`, `tests/test_extract_endpoint.py`, `tests/test_extraction_accuracy.py` (item 83), `tests/test_layout.py` (item 83 Part B: layout hints) |
| `MAT-01` | Chunk job requirements and resume evidence into short phrases; whole-resume fallback for a missing skills or experience section (decision 12; item 90: the block is unchanged, its bare-date-line skip reads the wider `rules.DATE_RANGE_RE`) | implemented | `app/matchers/chunking.py` → `requirement_lines`, `prepare_resume`; *(v2, decision 44)* the input sections: `packages/shared/src/matchInput.js` → `skillPhrases`, `matchSectionsFor` | `app/matchers/algorithm.py` → `_lines`, `prepare_resume` (skill evidence = Skills section only, decision 26); the input = the applicant's confirmed data (decision 44) | §3.3 input representation | `tests/test_matcher_math.py` |
| `SBERT-01` | Load the Sentence-BERT model (`SBERT_MODEL`, default all-MiniLM-L6-v2) | implemented | `app/matchers/embedding.py` → `load_model` | `algorithm.py` → `model_name`, `_get_model` | §3.3 Self-Attention | `tests/test_match_endpoint.py` (model name) |
| `SBERT-02` | Encode phrases into L2-normalized sentence embeddings | implemented | `app/matchers/embedding.py` → `encode` | `algorithm.py` → `embed` | §3.3 Pooling and Sentence Embedding | `tests/test_similarity.py` (real model, TC-70) |
| `COS-01` | Cosine similarity matrix (requirements × evidence) | implemented | `app/matchers/similarity.py` → `cosine_similarity_matrix` | `algorithm.py` → `cosine_similarity_matrix`, called by `_coverage` | §3.3 Cosine Similarity | `tests/test_similarity.py` (TC-68) |
| `COS-02` | Best match per requirement and similarity-to-credit ramp | implemented | `app/matchers/coverage.py` → `ramp`, `coverage` | `algorithm.py` → `ramp`, `_coverage` | §3.3 matching score | `tests/test_matcher_math.py` (TC-69) |
| `MAT-02` | Skills score | implemented | `app/matchers/scoring.py` → `skills_score` | `algorithm.py` → `skills_score` | §3.3 matching score | `tests/test_matcher_math.py` |
| `MAT-03` | Experience score = relevance (no minimum years, decision 11; years worked are shown, never scored) | implemented | `app/matchers/experience.py` → `experience_score` | `algorithm.py` → `experience_score` (`rules.py` → `total_years` is informational, no block) | §3.3 matching score | `tests/test_matcher_math.py` |
| `MAT-04` | Weighted combination by applicant type | implemented | `app/matchers/scoring.py` → `run_algorithm` | `algorithm.py` → `run_algorithm`; weights per type in `packages/shared/src/matching.js` → `MATCHING_WEIGHTS`, `resolveMatchingWeights` (sent by the API, S11) | §3.3 matching score | `tests/test_matcher_math.py`, `tests/test_match_endpoint.py`, `apps/api/tests/applications.test.js` (TC-32/33), `apps/api/tests/matchingWeights.test.js` |
| `MAT-06` | Alias mapping of the applicant's skill chips to the skills bank (v2 decision 50 Part B); only an alias hit changes the matching input | implemented | `packages/shared/src/skillMapping.js` → `normalizeSkillTerm`, `buildSkillIndex`, `mapSkills` (EXT-02 port: `packages/shared/src/standardize.js`) | new (v2); `apps/api/src/domain/skillMapping.js` loads the active bank; `domain/dataVersions.js` → `prepareVersion({ mapSkills })` | §3.3 input representation | `apps/api/tests/skillMapping.test.js`, `matchInput.test.js`, `dataVersions.test.js` |
| `MAT-05` | Explainability: matched and missing skills | implemented | `app/matchers/scoring.py` → `explain` | `algorithm.py` → `explain` | §3.3 explainability | `tests/test_matcher_math.py`, `tests/test_match_endpoint.py` |
| `RANK-01` | Prescreen hard filters (age, gender, education, height, location — v2 decision 47) | implemented | `apps/api/src/domain/prescreen.js` → `prescreen` | same (S11); called by `modules/applications/applications.service.js`, pool matching (RANK-05), the rematch scan (RANK-04) and both offer accepts | §3.3 / PRD FR-APP-03 | `apps/api/tests/prescreen.test.js` |
| `RANK-02` | Matching threshold and shortlist ranking per applicant type | implemented | `apps/api/src/domain/shortlist.js` → `refreshShortlist` | `shortlist.js` → `storedMatchingScore`, `meetsThreshold`, `compareCandidates`, `selectShortlist`, `refreshShortlist` (S11); rematch applications left out of the occupied count (S15, BR-23) | PRD BR-01, BR-05, BR-11, BR-12, BR-23; *(v2, decision 44)* also after a recompute before the interview (`apps/api/src/domain/dataVersions.js` → `applyRecompute`) | `apps/api/tests/shortlist.test.js`, `apps/api/tests/dataVersions.test.js` |
| `WSM-01` | Interview score: two-level Weighted Sum Model over the Competency Profile (the active items, 15 by default → 3 section % → weighted sum) | implemented | `packages/shared/src/scoring.js` → `sectionScores`, `interviewScore` | same (S14; shared so the API stores and the evaluation page previews the same numbers); the API recomputes from the ratings in `apps/api/src/domain/scoring.js` → `buildEvaluation` (validation, no formula) | §3.3 Weighted Sum Model | `apps/api/tests/scoring.test.js`, `apps/api/tests/evaluations.test.js` |
| `WSM-02` | Overall rating of probability of success (band of the interview score; informational) | implemented | `packages/shared/src/competencies.js` → `SUCCESS_PROBABILITY_BANDS`, `successProbabilityFor`; `supabase/migrations/20261007000000_competency_profile_rubric.sql` (`final_evaluation.overall_rating` generated column) | same (S14); `packages/shared/src/scoring.js` → `overallRating` calls the band rule | Competency Profile form | `apps/api/tests/scoring.test.js` (band edges, SQL thresholds), `apps/api/tests/competency-rubric.test.js` |
| `WSM-03` | Rating reuse: the original interview's own item ratings (grouped by the section each item was rated in) × the new vacancy's section weights (no new interview) | implemented | `apps/api/src/domain/reuse.js` → `reusedRatingsSource`; `apps/api/src/domain/scoring.js` → `buildReusedEvaluation` (v2 decision 54); scored with `packages/shared/src/scoring.js` (WSM-01, FIN-01) | source lookup (S12); `POST /api/admin/applications/:id/evaluation/reuse` in `apps/api/src/modules/evaluations/evaluations.service.js` → `reuseRatings` (S14) | §3.3 Weighted Sum Model | `apps/api/tests/reuse.test.js`, `apps/api/tests/evaluations.test.js` (TC-78, TC-84), `scripts/check-s14.ps1` (real DB) |
| `FIN-01` | Final score and pass rule | implemented | `packages/shared/src/scoring.js` → `finalScore`, `isPassed`; `supabase/migrations/20261006000000_initial_schema.sql` (`final_evaluation` generated columns `final_score`, `passed`) | same (S14); the API compares the stored generated columns with the JS result and fails the transaction if they differ | §3.3 composite score | `apps/api/tests/scoring.test.js`, `apps/api/tests/evaluations.test.js` |
| `RANK-03` | Final ranking per vacancy | implemented | `apps/api/src/domain/ranking.js` → `compareRanking`, `rankApplications` | same (S15); called by `apps/api/src/modules/ranking/ranking.service.js` → `getRanking` (`GET /api/admin/vacancies/:id/ranking`) | PRD FR-END-01, FR-VAC-06 | `apps/api/tests/ranking.test.js`, `apps/api/tests/rankingApi.test.js` |
| `RANK-04` | Rematch ranking after a client rejection: keep matching ≥ threshold and final ≥ passing; order matching DESC, final DESC, vacancy id ASC; rank 1 is offered | implemented | `apps/api/src/domain/rematch.js` → `excludedReason`, `compareRematch`, `rankRematch` | same (S17); the scan (RANK-01, MAT-04, RANK-02, WSM-01/03, FIN-01 per vacancy) and the automatic offer in `apps/api/src/modules/rematch/rematch.service.js` → `runRematch` | PRD BR-23, FR-END-10 | `apps/api/tests/rematch.test.js`, `apps/api/tests/rematchApi.test.js`, `scripts/check-s17.ps1` (real DB) |
| `RANK-05` | Pool matching on publish: invite a free pool applicant iff they opted in to the talent pool (v2, decision 42 / A8), prescreen passes and M ≥ threshold (source applicant type's weights); no ranking | implemented | `apps/api/src/domain/poolMatching.js` → `invitationExclusion` | same (Phase 3); the background run (RANK-01, MAT-04, RANK-02, 15 s svc timeout) and the invitations in `apps/api/src/modules/invitations/invitations.service.js` → `runPoolMatching` | PRD FR-VAC-02, FR-POOL-02, decision 17 | `apps/api/tests/poolMatching.test.js`, `apps/api/tests/invitations.test.js`, `scripts/check-p3.ps1` (real DB) |
| `RANK-06` | Reapply rule (v2, decision 52; replaces the fixed 1-year company block of decision 5): an earlier finished application at the vacancy's client blocks it for the vacancy's wait; one early reapply per client | implemented | `apps/api/src/domain/eligibility.js` → `reapplyBlock` (SQL), `blocksReapply` / `reapplyOpensOn` (JS mirror) | same (v2); used by apply and its re-check (`applications.repository.js` → `isReapplyBlocked`), the applicant job list / counts / detail (`public-vacancies.repository.js`), pool matching (`invitations.repository.js` → `listPoolCandidates`) and the rematch scan (`rematch.repository.js` → `listRematchVacancies`); consumed by `consumeReapplyException` | PRD BR-19 (v2 rule), FINAL_DESIGN_DECISIONS 52 | `apps/api/tests/eligibility.test.js`, `apps/api/tests/earlyReapply.test.js` |

---

## 3. Marker convention (how the code is highlighted)

Wrap each step in a BEGIN/END pair. The tag must come **right after** the comment symbol so editors and the scanner can find it.

```python
# VERA-ALGO[COS-01] BEGIN Cosine similarity matrix between requirements and resume evidence
# Formula: cos(a, b) = (a · b) / (‖a‖ · ‖b‖)      Ref: docs/ALGORITHM.md §4 COS-01
def cosine_similarity_matrix(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ...
# VERA-ALGO[COS-01] END
```
```js
// VERA-ALGO[WSM-01] BEGIN Interview score (two-level Weighted Sum Model)
// Formula: Sₛ = (mean rating of section s − 1) / 4 × 100;  I = Σ wₛ · Sₛ / 100, Σ wₛ = 100        Ref: docs/ALGORITHM.md §4 WSM-01
export function interviewScore(weights, ratings) { ... }
// VERA-ALGO[WSM-01] END
```
```sql
-- VERA-ALGO[FIN-01] BEGIN Final score = plain average of matching and interview scores
...
-- VERA-ALGO[FIN-01] END
```

**Rules**
1. IDs come from the registry above. New step → add a registry row first.
2. A block covers the smallest code that implements the step: the function plus any constants it needs.
3. The line after BEGIN states the formula (or rule) and `Ref: docs/ALGORITHM.md §4 <ID>`.
4. One ID may appear in more than one place (e.g. `FIN-01` in JS and SQL). Blocks of the same ID must not nest.
5. Moving or refactoring code → move the markers with it, then run `pnpm algo:check`.
6. Library code (inside `sentence-transformers`) is **not** marked; we mark where we call it and how we configure it (§5).

**Tooling**

| Command | Does |
|---|---|
| `pnpm algo:check` | Validates markers vs the registry (balanced BEGIN/END, known IDs, every implemented/partial step present). Exit code 1 on problems. |
| `pnpm algo:map` | Regenerates `docs/ALGORITHM_INDEX.md` with file and line links. |
| `pnpm algo:snippets` | Also regenerates `docs/ALGORITHM_CODE.md`, the printable handout of every block in pipeline order. |
| VS Code + Todo Tree | `.vscode/settings.json` highlights every `VERA-ALGO` line in yellow on navy and lists all blocks in the Todo Tree sidebar. |

---

## 4. Step-by-step

Notation: requirement phrases **J** = {j₁ … jₘ}, resume evidence phrases **E** = {e₁ … eₙ}, embedding function **f**.

### EXT-01 … EXT-07 — Extraction
1. **EXT-01** Validate the upload *(v2, decision 43: a PDF, Word (DOCX), JPG or PNG)* and read it.
   - **Type:** it comes from the file's first bytes:
     - `%PDF-`;
     - `PK\x03\x04` with `word/document.xml` inside;
     - `FF D8 FF`;
     - `89 50 4E 47 0D 0A 1A 0A`.

     The extension must name the same type (a renamed file is refused), ≤ 10 MB.
   - **PDF:** text is read page by page; `extract_page_text` detects two-column layouts and reads the left column before the right, so sentences are not interleaved.
   - **Text PDFs are read exactly as before 43:** byte-identical text, sections and scores (`tests/test_text_pdf_identity.py` against a snapshot taken before the change).
   - **Other paths:** a page with no text layer but an image goes to **EXT-05**; a Word file goes to **EXT-06**. Every path then runs the same EXT-02…EXT-04 and MAT steps.
   - **Source:** `/extract` returns `pdf_text`, `docx` or `ocr`. A PDF with any OCR'd page is `ocr` (owner), with the confidence of the OCR'd pages only.
2. **EXT-02** Normalize whitespace and standardize spelling variants and spelled-out abbreviations (e.g. "Node js" → "Node.js", "point-of-sale" → "POS") so the same skill is written one way. It runs on the resume (`/extract`) **and** on the job requirements (`/match`). Why the abbreviation rule: the model scores "POS system operation" vs "point-of-sale terminal" only ≈ 0.22 (listed as missing, MAT-05) but vs "POS terminal" ≈ 0.65.
3. **EXT-03** Split the text into sections by heading (summary, experience, education, skills, certifications…). Matching uses only **skills** and **experience**. *(Item 90, Dec 22, 2026, flagged, owner rule: Internship(s), Internship Experience, OJT, On-the-job Training and Practicum headings are **experience**; Work Immersion is **other**; either alone on a line is a job line instead when the next line is a date range. The heading words live in `app/extractors/work_words.py`. Since item 90 these sections are the fallback reading of EXT-08.)*
4. **EXT-04** Extract profile fields to pre-fill the profile card (`app/extractors/profile.py → build_profile`): name, contact, birthdate (→ `YYYY-MM-DD`; numeric dates read as MM/DD/YYYY), gender, height (→ cm; 1 ft = 30.48 cm, 1 in = 2.54 cm), address line (house no./street/barangay before the city), city, province, and **education level** (the highest level found; degree abbreviations and SHS strand names count only inside the education section and never as "MS Office/Word/Excel…"; "Doctor" counts only as "Doctor of …"/"Doctorate"; an in-progress degree counts one level lower; an old-curriculum "High School" counts as `senior_high`, PRD FR-PROF-02). These fields are **never** used in the matching score; they are only used by prescreening after the applicant confirms them.
   - *(Item 83, Dec 16, 2026, adviser revision 9 of 9: Philippine resume layouts. The profile also returns **`barangay`** and **`zipCode`**; the address line keeps the house no. / street / purok / lot only. Matching input is unchanged.)*
   - **Where:** the header lines **and** a Personal Information / Details / Data / Bio-data section anywhere in the resume.
   - **Name:** labelled fields first (Last Name / Surname, First / Given Name, Middle Name, Name Extension; the value on the same line or, for a table cell, on the next line), then "Name: …", then the first name-like line of the top 8.
     - Skipped as the name: titles (RESUME, Résumé, CURRICULUM VITAE, BIO-DATA, PERSONAL DATA SHEET, …), section headings, lines with a digit, ":" or "@", and address lines (Brgy. / Purok / Blk / Lot, "… City", "City of …", a known province last).
     - Leading titles (Engr., Atty., Dr., Arch., Prof., Mr., Mrs., Ms., Hon.) and post-nominals after a comma (RN, LPT, CPA, RMT, RPh, RSW, RND, REE, RME, MBA, MAEd, MAN, MSc) are dropped.
     - "Surname, Given Middle" is read surname-first. A middle initial ("P.") splits first name / surname. "Ma." joins the next given name. A one-word line + a short name-like line in the same case is one name ("RAMON" / "DE GUZMAN III"), never a job title or heading.
     - ALL-CAPS words are written in Title Case ("DELA CRUZ" → "Dela Cruz"; "JR." → "Jr."; III kept).
   - **Phone:** a PH mobile (+63 / 63 / 0, then 9 + nine digits, any spaces, hyphens, dots or brackets) in the header first, then a landline (0 + area code, 9–10 digits), then the same before References. A government ID is never a phone: SSS 2-7-1, TIN 3-3-3(-3), PhilHealth 2-9-1 and Pag-IBIG 4-4-4 shapes, or a number right after an ID label. Dots become hyphens.
   - **Birth date:** + "Born", ordinals, "July 10,2002", "10-Jul-2002", ISO. Numeric dates stay **MM/DD/YYYY**; only when the first number is over 12 is it the day (25/01/1998 → 1998-01-25).
   - **Gender:** + a labelled "M" / "F" → male / female. **Height:** + 5'9'', 5’3”, 5′9″, 5 ft 9 in.
   - **Address:** + Present / Residential / Mailing / Complete / Provincial labels (present / current before permanent / provincial); a label alone takes the next line; a line ending with "," continues; a trailing 4-digit ZIP (or "ZIP Code: …") → `zipCode`; a Brgy. / Bgy. / Barangay part → `barangay`; a "… City" last part is accepted without a province (labelled, or a short line such as "Quezon City").
   - **Accuracy on 7 fake resumes** (`apps/svc/tests/resume_fixtures.py`; text PDF, two-column PDF, scanned PDF, PNG, two DOCX): 54/105 → **104/105** fields. The one miss: OCR drops the dot of an email. Known limits: a lone municipality line above the name; a first name that is also a province alone on its line ("ISABELA" / "REYES"); a landline written 3-3-3 reads as an old TIN.
   - *(Item 83 Part B, Dec 16, 2026: **layout hints for the personal fields only**, `app/extractors/layout.py`. The matching never reads them: `rawText`, `standardizedText`, `sections`, `workHistory`, `warnings` and `yearsExperience` of every text PDF and DOCX are byte-identical to Part A (pinned against `tests/fixtures/extraction_part_a.json`). The hints are never returned by `/extract`, never stored and never logged.)*
     - **Readers:** a text PDF page → PyMuPDF glyph boxes (`get_text("rawdict")`); an OCR'd page → Tesseract word boxes; a DOCX → each EXT-06 line with its font size (the run's `w:sz`, else its character style, else the paragraph style with `basedOn`, else `docDefaults`, else 10 pt).
     - **Items:** glyphs or words overlapping vertically by half are one row; a row is cut where the gap is wider than 2 × the font size (columns; a label cell and its value cell). Letter-spaced glyphs are rebuilt into words by their gaps ("J U A N  D E L A  C R U Z" → "JUAN DELA CRUZ"): a word ends where the gap > max(1.8 × the median gap, median + 0.25 × the font size).
     - **Name hint:** the largest-font line in the top 35% of page 1 (DOCX: the first 12 lines) that passes the name rules above and is not a label or a job title (`JOB_WORDS`), only when its size ≥ 1.25 × the body text's (the median over characters); a same-size line right below it is joined ("JOSE MARI L." / "AQUINO"). All lines the same size → no hint.
     - **Label pairs:** a known label (Birthday, Sex, Height, Mobile No., Email, Present Address, …) and the next item to its right on the same row, within 45% of the page width → "Label: value". **Only in the applicant's own details**, the scope the fields above are read in: before the first section heading (Experience, Education, Skills, Trainings, References, …; a summary / objective heading does not end it), or under a Personal Information / Details / Data / Bio-data heading on any page; never under References / Character References or any other heading. Each page is walked in EXT-01's reading order (column by column, `pdf_text.find_column_split`), and a heading carries over a page break. The value is never a label or a heading, and never a line of another column under that column's own Experience / Education / References heading.
     - **Text cleanup (every source, profile only):** icon glyphs and bullets (private use, U+FFFD, control characters, arrows, symbols, dingbats, emoji, • and ·) are removed at the ends of a line and become a separator between items; a line holding a phone or an email is read one item per line ("0917 … · a@b.com · Pasig City, Metro Manila"); a letter-spaced line is joined; a line of punctuation only (a ":" table cell) is dropped.
     - **Use:** the profile reads the name hint, then the pairs, then the cleaned lines. The precedence is unchanged: labelled name fields, then "Name: …", then the first name-like line (the layout name is now the first line). The education level still reads the original text and sections.
     - **Never breaks an upload:** any error while building the hints → no hints (the Part A reading, with the text cleanup) and one log line naming the error class only (rule 9).
     - **Parser additions:** a label alone without its colon ("Birthday", "Sex") is never the name; the template headings About me, Hello, Hi, Contact me, Get in touch, Personal / Career / Profile summary, history or objective are skipped as the name; "(+63) 917 …" and "(63) 917 …" are mobiles; 22 more job words (waiter, bagger, promodiser, housekeeper, utility, …).
     - **Accuracy on 16 fake resumes** (Part A's 7 + 9 real-world layouts G1–G9: a Canva two-column PDF with icons, a letter-spaced name, labels and values in two text boxes, a Word template with the name in a header table, a skewed phone photo with a shadow, a JobStreet-style PDF, a header photo with a one-line contact strip, a small scanned biodata in two columns, Character References on page 2): F1–F7 **104/105** (unchanged), G1–G9 **106/135 → 135/135**, total **239/240**.
     - **Not yet right on real resumes** (owner's live check, Dec 16, 2026, 10 real PDFs): the names were right on all 10; addresses, birthdays, skills and experience were still often wrong. Item 83 Part C continues.
   - *(Item 83 Part C, Phase 1, Dec 21, 2026: **NORMALIZE, the canonical text for the personal fields only**, `app/extractors/normalize.py`, no VERA-ALGO block (like `layout.py`). The matching never reads it: the whole `/extract` response except `profile` and `extractorVersion`, plus the MAT-01 output, and `rawText` are byte-identical for all 26 fake fixtures, pinned by SHA-256 in `tests/test_part_c_matching_unchanged.py`. `extractorVersion` 1.5.0.)*
     - **What:** each resume is rebuilt in memory into the shape of a clean one-column resume with clear labels; `build_profile(text, sections, hints, personal_text)` reads the personal fields from it (EXT-04's rule line, flagged). The education level still reads the text and sections. The file is never changed; the canonical text is never returned, stored or logged. It is built only when the layout hints were; any error → the Part B profile and one log line with the error class name.
     - **Stage A, blocks of rows (no text changed):** from the page layouts Part B already builds (glyph items; OCR word boxes, so no page is OCR'd twice) or, for a DOCX, its table rows (`docx_text.docx_rows`; a nested table read once; a 1 × 1 box read line by line). Columns: EXT-01's `find_column_split`, else a **sidebar**: an empty vertical strip ≥ 2% of the page width with ≥ 3 items on each side, each side ≥ 25% of the height the page's text spans, and neither side mostly date ranges (`rules.DATE_RANGE_RE`: a column of right-aligned job dates is not a sidebar). A **label \| value table** (≥ 50% of the right side's items beside a left-side label) is never split; its rows are read across. The main column and the sidebar are separate blocks, never interleaved. Page 1's head and columns start in the header; the tail and later pages continue the section before them.
     - **Stage B, the scope:** a one-item row that is a heading synonym starts a section. **Only in the applicant's own details** (the header and PERSONAL INFORMATION): a label and the next item on its row are one line (":" cells skipped); a label above its value is one line; a wrapped address continues while the joined line names more parts (barangay, city, province, ZIP), a wrapped birthday while only the joined text is a date (at most 3 rows; never a phone or email line); a label is rewritten **only when its whole text is a known synonym** ("D.O.B." → Birthday, "Present Add." / "Address (Present)" → Present Address, "Address (Permanent)" → Permanent Address, "Contact No." → Mobile No.; "Contact Person No." and "Emergency Contact No." stay as written); a Birthday value becomes YYYY-MM-DD. **Under every other heading each line stays exactly as read.**
     - **Headings** (canonical, in the order written; References last): PERSONAL INFORMATION (Personal Information / Details / Data / Profile / Particulars, Bio-data, Contact, Contact me, Get in touch, …), SUMMARY (Profile, Objective, About me, Personal summary, …), WORK EXPERIENCE (Experience, Career / Work / Employment History, Employment Record, Career, Positions Held, …), EDUCATION, SKILLS (Key / Technical / Core Skills, Core Competencies, Areas of Expertise, Strengths, …), CERTIFICATIONS (+ Licenses, Eligibility), TRAININGS (+ Seminars, Workshops), PROJECTS, AWARDS, AFFILIATIONS, LANGUAGES, INTERESTS, DECLARATION, REFERENCES (+ Emergency Contact, In case of emergency, Person(s) to contact, Contact Person(s)). Each is a heading `sections._heading_name` and the regex scopes already know. OJT / internship: not mapped (Phase 2 asks the owner).
     - **Birthdays** (read from the start of the value): month name first, day first or year first, with -, /, ., spaces, ordinals, "the … of", "day of" ("Jan-05-1998", "05/Jan/1998", "1998/01/05", "1998 January 5", "the 5th of January, 1998", "Sept. 9, 1997"); numbers only → MM/DD, day first only when the first number is over 12 (the Part A rule, through `normalize_birthdate`). "Age" is never a birthday. Left as written: two-digit years, a month and year only, no year, an impossible date.
     - **Accuracy:** 10 owner-reported patterns with made-up values (H1–H10: narrow left / right sidebars, a personal table with a ":" column and a contact person, Career History with job lines that look like personal details, wrapped address and birthday, "Age" + "DOB", Permanent before Present, a JobStreet-style export, a DOCX table, a scanned two-column page) **112/150 → 150/150**; F1–F7 + G1–G9 **239/240** unchanged. NORMALIZE alone ≈ 0.03 s for a 10-page scan and a dense 10-page PDF.
     - **Phase 2 (not started):** sections and work history from the canonical text (changes matching on purpose) would add a step `EXT-08` and need a before / after score table and the owner's yes. *(Built as item 90, Dec 22, 2026, with the owner's yes on the score table: step 8, **EXT-08**, below.)*
5. **EXT-05** *(v2, decision 43)* OCR for a JPG / PNG and for scanned PDF pages.
   - **Engine:** Tesseract 5 `image_to_data`, English (`eng`, A29), page segmentation mode 3.
   - **Scanned pages:** a scanned PDF page is first rendered at **300 dpi**. A phone photo is turned upright from its EXIF rotation.
   - **Words:** each word comes with a confidence 0–100. Layout boxes (`conf = -1`) and blanks are dropped, and the words are joined into lines in Tesseract's (block, paragraph, line) order.
   - **Low confidence:** `meanConfidence` is the mean over the words; **low-confidence** words are those with `conf < 60` (at most 200 listed, with page and line). The applicant's Capture check highlights them.
   - **Effect on the score:** scans were refused before 43; their score now depends on how well the scan reads.
   - *(Item 83 Part B, Dec 16, 2026, **flagged: changes the text of scans and photos**; new uploads only, nothing stored is recomputed.)*
     - **Cleanup** (`preprocess`, before Tesseract): greyscale → shadows flattened (each pixel divided by the paper's brightness around it: a 5 × 5 maximum and a blur on a 4× smaller copy) → autocontrast (0.1% dark cut) → enlarged 2× (LANCZOS) when narrower than 1500 px, no side over 4000 px → straightened (the angle from −5° to +5° in 0.5° steps, measured on a copy at most 800 px, whose rows of ink are sharpest; 0° wins a tie; a tilt under 0.5° is left alone) → 3 × 3 median.
     - **Second reading** (`ocr_page`): pass 1 is `--psm 3`. When its mean confidence is under 70, and only on the first 2 OCR'd pages of a file, the page is also read turned upright by Tesseract's orientation check (`--psm 0`, when it says 90 / 180 / 270 with orientation confidence ≥ 2) and as one block of text (`--psm 6`); the reading with the highest mean confidence wins (a tie keeps pass 1). The words, line numbers, `meanConfidence` and `lowConfidenceWords` come from the winner. `ocr_image` stays as a wrapper.
     - **Word boxes** are kept for the layout hints (EXT-04) only.
     - **On the fake fixtures:** F7 (PNG) reads the same text (confidence 94.7 → 95.0); F3 (scanned PDF) and G8 (small scan) change one personal line each ("cristina v@" → "cristina. v@"; "5 ft Gin" → "5 ft 6in"), with identical sections for the matching and identical scores; **G5 (a tilted phone photo with a shadow)** was read almost blank and is now read in full: its experience section is found (work history 1 job, 3.0 years, no warning), so its Cashier score is 60.11 → 52.53 (experience 53.30 → 38.14: before, the whole resume stood in for the missing experience) and Store Crew 53.74 → 53.60.
     - **Time** (full `/extract`, the development machine): one page 0.9–1.8 s; a 10-page scan 17.1 s; 10 phone-photo pages 20.4 s, 25.1 s with the second reading forced on pages 1–2 (worst case). The API waits 60 s for `/extract`. Before Part B, those 10 photographed pages could not be read at all (400).
6. **EXT-06** *(v2, decision 43)* Word (DOCX) text is read with Python's standard library (`zipfile` + `xml.etree`).
   - **Not python-docx:** its lxml dependency was blocked by Windows Application Control on the development machine.
   - **Order:** the first section's header paragraphs, then the body's paragraphs **and table cells in document order**, one line each. `w:tab` is a space, `w:br` a new line, and blank lines are dropped. A vertically merged cell repeats as an empty cell, so it counts once.
   - **Text boxes** *(item 83, Dec 16, 2026)*: a text box's paragraphs (and tables) follow the paragraph that anchors it, one line each; they are no longer glued into the anchor's line. Of an `mc:AlternateContent`, only the first alternative with text is read (Word's `mc:Fallback` copy is not read twice). A DOCX without text boxes or alternate content reads byte-identically. **Flagged:** a Skills sidebar in a text box is now a Skills section; on the fake F6 resume the Cashier score went 60.57 → 65.46 (skills 55.96 → 65.73) and Store Crew 34.37 → 32.72 (skills 30.45 → 27.16); experience and work history unchanged. New uploads only; stored scores are never recomputed.
   - *(Item 83 Part B: the lines are read once with the paragraph they come from (`_block_entries`), so the layout hints can take each line's font size (`docx_layout`, outside the block). The text is byte-identical.)*
   - **Safeguards:** at most 500 zip entries; at most 20 MB read from any XML part, whatever size the zip declares; no DTD or entity declarations. Any of these gives a 400 "could not read".
7. **EXT-07** *(v2, decision 45)* Work history entries from the experience section: `[{ title, employer, start, end, duties }]`, returned by `/extract` as `workHistory`.
   - **Jobs:** each line with a date range (the same `DATE_RANGE_RE` as the total years) starts a job.
   - **Months:** `rules.parse_range` gives the months, so a job counts the same months as `yearsExperience`. `start` / `end` are `YYYY-MM`; `end` is the last month worked, or `null` for "Present" / "Current" / … (the result never depends on today).
     - Year-only dates: "2019 – 2021" → 2019-01 … 2020-12; "2021 – 2021" → one year.
   - **Title and employer:** the job line is the date line without its date, else the line above it (if it is not a bullet). It is split at the first " - ", " – ", " — ", " | ", " at " or ", ", e.g. "Cashier - Kabayan Mart" → Cashier / Kabayan Mart. With no separator the employer stays empty.
   - **Duties:** the lines after the date up to the next job's line, with bullets stripped.
   - **Limits:** at most 20 jobs and 2,000 characters of duties each; a range that does not parse is skipped; no experience section → `[]`.
   - **Informational only:** the entries pre-fill the applicant's Employment history at Setup, where the applicant corrects them and adds the reason for leaving (A11). *(Decision 66: they are corrected in the review right after an upload, Setup or Replace resume; afterwards only the reasons and gap notes change on My Profile.)*
     - The total experience and the gaps (≥ 2 months between jobs) are computed from those rows: inclusive months, overlaps once.
     - **None of this is scored:** MAT-03 still reads the experience section text (`S_exp = R`).
     - Decision 44 makes edited work history an input to MAT-01 (built; see **The input sections** under MAT-01).
   - **Text PDFs:** apart from the new `workHistory` field, they are read byte for byte as before (the identity snapshot gained only that key).
   - *(Item 90, Dec 22, 2026, flagged; owner rules "never guess", Q1–Q4; `extractorVersion` 1.6.0.)* EXT-07 reads the experience section EXT-08 returns.
     - **Jobs:** a full `DATE_RANGE_RE` range anywhere on a line starts a job, as before; a range with one unclear or missing side ("Jan 20", "06/21", "'20" without a month, nothing after the dash) only when it is the whole date line or the item after " \| ": the readable side is kept, the other is `""`; two unclear sides give `""` / `""`. A line that is only "Jan 2020 -" joins a next line that is only an end date. An internship entry line without a date starts a job with `""` / `""` (hours stay in the duties). A dated line that starts with a past-tense duty verb ("Receiving Clerk - …", "Lead Cashier - …" stay jobs), or a bulleted line whose text is a sentence (> 6 words or a final "."), starts no job ("Promoted in March 2021 - June 2021 as team leader").
     - **Months:** `end` is `null` only for Present / Current / Presently / Currently / Now / To date / Ongoing; `""` = unknown, never a current job. "November - February 2024" (a first month later than the end) keeps `start` `""`.
     - **Header:** the date line without its date (and without a bullet), plus at most two **short** lines (≤ 6 words, no final "." unless it is a company ending "Inc." / "Corp." / "Co." / "Ltd." / "Company.", no bullet, no date, no work immersion, no past-tense duty verb first) right above it, or right below it when nothing is above. Each line is used only with evidence: a separator (" - ", " – ", " — ", " \| ", " at ", ", " — never before a company ending; title / employer swapped when only the second part names a job; "Company, Town" is one employer line); a job word (`regex.JOB_WORDS` + EXT-07's own `TITLE_WORDS` + intern / trainee / OJT) = the title; a company word on a line that looks like a name (no duty verb first; main words capitalised) = the employer; the first lines under the heading; or the same shape another entry showed with such evidence. A lone company line is the employer (the title only from a job-word line right below the dates, else blank). A **place line** right above the dates (regex.py's address rules: Brgy. / Purok / Blk / Lot, "… City", a known province last; or an unknown "Town, Something" with a job word or a company in the two lines above it) is skipped and kept as the job's first duty line; an unknown town without that evidence leaves the title blank. Without evidence the title is the line beside the dates (as before, never a duty or a place) and the employer stays blank.
     - **Measured** (made-up fixtures, item 90): F / G / H / J (42), K1–K12 and L1–L8 in `tests/resume_fixtures.py`; job fields of K1–K12 today → item 90: titles 8 → 31 of 31, employers 6 → 31 of 31.
8. **EXT-08** *(item 90, Dec 22, 2026; item 83 Part C, Phase 2; owner yes on the score table)* The matching sections from the canonical text (`app/extractors/canonical_sections.py` → `read_sections`).
   - **Walk:** NORMALIZE's blocks (a sidebar and the main column apart; the head, each column, the tail) in reading order, every line as read. A heading row starts its canonical section; a block without a heading continues the last section of the **same column** (a one-column page after two columns continues the main column, the one with more text). A row of one date item and other items is written as its first item, then the dates, then the rest (a bare date line is no MAT-01 phrase). A line whose first glyph was a bullet (an item's `bullet` flag; a Word bulleted list; a "•" typed in Word; private-use Word / Canva bullets) is written with one "• " (never in the header or the contact details).
   - **Nothing lost:** used only when the words and the other visible characters (whitespace, "\|", icons and bullets aside; letter-spaced words compared letter by letter) of this text equal those of rawText, minus the second copy of a DOCX table nested in a cell that EXT-06 reads twice, **and** no row mixes two text blocks of ≥ 3 lines (`MULTI_LINE`; PDF text blocks, Tesseract blocks on scans) unless the left one is a label, either is a date item or has no letters, or the row is under REFERENCES / SKILLS with no date and no other heading in either block. Otherwise, or on any error, the sections of rawText (EXT-03) as before, with one log line naming the reason or the error class only.
   - **Then, on both readings:** (a) **internship move** (owner, BR-24): under Education or Other, an internship entry line (an internship word, no bullet, ≤ 10 words, not a sentence, no duty verb first, with a date, a company (not a comma alone) or hours beside it or next, or a company line then dates: "Intern" / "Kabayan Mart, Malolos" / "June 2023 - August 2023"), its date / hours lines and its bullets move to the end of the experience section; a line naming work immersion never moves. (b) **One skill per chip:** in Skills, " \| ", "·" and "•" become ", "; a leading label made only of generic words (`SKILL_LABELS`, + "skill(s)", "and", "&") and a lead ("Proficient in", "Knowledgeable in", "Familiar with") are dropped; any other label is a skill itself ("Microsoft Office: Excel" → Microsoft Office, Excel).
   - **Unchanged:** rawText, `standardizedText`, every profile (EXT-04 still reads the reader's sections and Phase 1's personal text), MAT-01 … MAT-06, WSM, RANK.
   - **Measured** (made-up fixtures; the owner's approved table): 42 fixtures × 2 seed jobs; eligibility changes G6 / H8 first-time ✗→✓ (both jobs: the "·" skills split), H4 Store Crew experienced ✓→✗ (Career History found), J2 Cashier experienced ✗→✓, J9 and K9 Store Crew experienced ✗→✓ (internship). Fallbacks: J15 and J16 (columns unclear). EXT-08 alone ≤ 0.06 s on a 10-page file.

### MAT-01 — Chunking
*(Item 90, Dec 22, 2026, flagged: the block is unchanged. Its bare-date-line skip reads `rules.DATE_RANGE_RE`, which now also matches "Jan. '20 - Dec. '21", "January - March 2024", "January 5, 2020 - …", "01/05/2020 - …" and "… - Presently", so such a line alone is no experience phrase; a leading "•" (EXT-08's bullet mark) is stripped as before, so the marks never change a phrase. The total years read the same ranges as EXT-07: a month is a whole month name or its usual abbreviation (+ the misspellings the old pattern read: Febuary, Feburary, Febrary, Janaury, Januray, Setember, Septmber, Novemeber, Decemeber; Filipino Marso, Mayo) on the same line as its year; two-digit years only with an apostrophe and a month name, '00–'49 → 2000s, a future one adds nothing; the day of a full date is ignored; "01/05/2020" is month first, day first only when the first number is over 12.)*
SBERT works best on short phrases, and all-MiniLM-L6-v2 truncates input after 256 word pieces. Comparing a whole resume against a whole job description would also hide *which* requirement matched.
- Job: `required_skills` → one phrase per line/comma; `experience_requirement` → job title + one phrase per duty sentence.
- Resume: **skill evidence = the Skills-section phrases only** (decision 26, Oct 19, 2026). Experience duty bullets are **not** skill evidence and no other section (summary, certifications…) is read for skills; every evidence phrase counts the same. The experience lines are kept separately for MAT-03. *(Before Oct 19 each experience bullet was also skill evidence at weight 0.90, `BULLET_DISCOUNT`; removed with the evidence weights.)*
- Date-range lines are removed; duplicates are dropped (case-insensitive).
- **Fallback per section (decision 12, Oct 13, 2026).** If EXT-03 found no **skills** section, the whole resume text (every stored section joined, heading lines excluded) is the skills input. If it found no **experience** section, the whole resume text is the experience input (the lines MAT-03 compares). Both missing → the whole text is used for both. A detected section is used as is. Years worked come only from a detected experience section (shown, never scored). A missing section is never a reason to reject by itself; the matching score and the threshold decide. Warnings: "no skills section found: the whole resume was used for skills" (same for experience). First-time applicants are matched on skills only, so only the skills fallback affects them.

**The input sections** *(v2, decision 44)*.
- svc `/match` receives the stored `sections` of the applicant's current **data version** (`applicant_data_version.match_sections`), never the file.
- **Unedited data gives byte-identical input:** the version's sections are the resume's own stored text, so the scores are identical to before decision 44. This is proven on the svc golden snapshot (`apps/api/tests/matchInput.test.js`).
- **Corrected skills:** when the applicant changes the skill chips (Setup review or the Replace resume review; Review extracted details until decision 66 removed it), only `skills` changes, to the confirmed phrases joined by ", ".
  - The chips use the **same split as `_lines(split_commas=True)`** (`skillPhrases`; one shared fixture, `apps/svc/tests/fixtures/skill_phrases.json`, passes both).
  - So svc splits the joined text back into exactly those chips. A chip must be ≥ 3 characters with no "," or ";".
  - An empty list keeps decision 12's fallback.
- **Edited work history:** when the applicant changes the job content (decision 45; since decision 66 only in the review right after an upload: a job edited, added or removed compared with the file's own jobs), `experience` becomes one line per job: "Title, Employer: duties". Jobs left as read (any order, reasons added) keep the file's text byte for byte.
  - Reasons for leaving, gap notes and the other profile fields never change the input.
  - It stays so until the next upload, which starts from the new file's text.
- **Recompute (A1):** a new version whose input differs (= the skills or the work history changed) recomputes the ongoing application while it is `waiting_pool` or `shortlisted`. svc is called before the transaction; then RANK-02 runs (below).

### SBERT-01 / SBERT-02 — Sentence embeddings
`f(x)` is Sentence-BERT **all-MiniLM-L6-v2** (configurable with `SBERT_MODEL`, §5): a 6-layer MiniLM transformer → mean pooling → L2 normalization → a **384-dimensional** vector.
- Self-attention inside each layer: `Attention(Q, K, V) = softmax(QKᵀ / √dₖ) V` (inside the library).
- Mean pooling over the token vectors hₜ: `u = (1/T) Σₜ hₜ` (inside the library).
- Normalization: `v = u / ‖u‖` (we request it with `normalize_embeddings=True`).
- The model is loaded once at service start (FastAPI lifespan) and embeddings are cached per distinct phrase.

### COS-01 — Cosine similarity
```
cos(jᵢ, eₖ) = ( f(jᵢ) · f(eₖ) ) / ( ‖f(jᵢ)‖ · ‖f(eₖ)‖ )        range −1 … 1
```
Computed for all pairs at once as a matrix **S** (m × n). Because the vectors are unit length, the denominator is 1 and **S = F_J · F_Eᵀ**; `cosine_similarity_matrix` still keeps the norms explicit so the code reads exactly like the formula and stays correct if normalization is ever turned off (a zero vector gives 0, never a division error):
```python
def cosine_similarity_matrix(a, b):
    a_norm = np.linalg.norm(a, axis=1, keepdims=True)
    b_norm = np.linalg.norm(b, axis=1, keepdims=True)
    return (a @ b.T) / np.clip(a_norm @ b_norm.T, 1e-12, None)
```

### COS-02 — Best match and credit
For each requirement, take its best-matching evidence phrase (every phrase counts the same since decision 26; the evidence weight `wₖ` was removed with `BULLET_DISCOUNT`):
```
bᵢ = maxₖ Sᵢₖ
cᵢ = clip( (bᵢ − LOW) / (HIGH − LOW), 0, 1 )      LOW = 0, HIGH = 1   →   cᵢ = clip(bᵢ, 0, 1)
```
**The credit is the raw cosine similarity** (decision 27, Oct 19, 2026); only a negative cosine is clipped to 0. A clear paraphrase earns about 0.9, an unrelated phrase about 0.1–0.3. *(Before Oct 19 the ramp used LOW = 0.35, HIGH = 0.65: ≤ 0.35 gave 0, ≥ 0.65 gave 1, linear in between. The team chose the raw cosine after measuring both on the worked example and the demo resume; FINAL_DESIGN_DECISIONS row 27. Scores stored before that keep their numbers; nothing is recomputed.)*

### MAT-02 — Skills score
`S_skills = (1/m) Σᵢ cᵢ` over the job's skill phrases, compared with the Skills-section phrases (MAT-01).

### MAT-03 — Experience score
- Relevance: the same coverage as COS-02 between the job's experience phrases and the resume's experience lines (the whole resume when no experience section was found, MAT-01): `R = (1/m′) Σ cᵢ′`.
- **`S_exp = R`.** There is no minimum years of experience (decision 11, Oct 13, 2026; the earlier years factor `R · (0.60 + 0.40 · min(Y/N, 1))` and `EXP_YEARS_SHARE` are removed). Years worked `Y` (date ranges in the experience section, merged so overlaps count once — `rules.py → total_years`) are still reported in the matching details and pre-fill the profile, but never enter a score.
- **Empty job text (svc behavior, unchanged):** when the job has no experience phrases (m′ = 0), `_coverage` returns `R = 1.0` (there is nothing left to match), whatever the resume contains. The API avoids giving that 1.0 any weight when the job has no experience criterion (MAT-04 rule below).

### MAT-04 — Weighted combination by applicant type
```
matching = 100 · ( w_s · S_skills + w_e · S_exp ) / ( w_s + w_e )
first-time job seeker:  w_s = 1,   w_e = 0      → skills only
experienced applicant:  w_s = 0.5, w_e = 0.5
no experience criterion (experience text blank):  w_s = 1, w_e = 0 for every applicant type
```
The result is rounded to 2 decimals, **half-up on the decimal value** (`round2`: `Decimal(repr(x))` quantized with `ROUND_HALF_UP`, the same rule as the API's `roundHundredths`, so 71.125 → 71.13 and 39.995 → 40.00; Python's own `round` would give 71.12 and 39.99) (`matching_result.matching_score` is `numeric(5,2)`). This combination is itself a Weighted Sum Model over two criteria (skills, experience), the same WSM described in Chapter 3 §3.3.5. The API chooses the weights with `resolveMatchingWeights(applicantType, vacancy)` (`packages/shared/src/matching.js`) from the applicant's radio-button choice, sends them to `/match`, and stores the weights actually used in `matching_result.weights`.

**Why the no-experience rule:** a vacancy without experience text gives the svc nothing to compare, so `S_exp = 1.0` (MAT-03). At 0.5 / 0.5 that would hand every Experienced applicant a free 50-point floor (`matching = 50 + 0.5 · S_skills`): they could never fall below a threshold of 40, and they would outrank First-time applicants with the same skills. Matching such a vacancy on skills only scores both groups by the one criterion the job actually states. A vacancy with experience text keeps 0.5 / 0.5. (Minimum years no longer exist, decision 11; `job_vacancy.min_years_experience` is unused and dropped in the final cleanup.)

### MAT-06 — Alias mapping to the skills bank *(v2, decision 50 Part B)*
```
key(t) = lowercase( trim+collapse spaces( EXT-02(t) ) )
alias hit:  key(chip) = key(alias of an active skill)   → the chip becomes the skill's name in the matching input
name hit:   key(chip) = key(an active skill's name)      → the chip keeps its own text (no input change); recorded as the skill
no hit:     the chip stays as written; recorded as an unmapped term for HR's Review terms
```
- **What it does:** a resume or applicant wording the agency has listed as "Also read as" (e.g. "Cashiering" for **Cash handling**) is matched as the skill itself, so a job requiring "Cash handling" finds it as an exact phrase (cosine ≈ 1.0).
- **UI label** (decision 69): the Skills Bank calls aliases **"Other names on resumes"** (previously "Also read as"); one entry is "another name for" the skill. Code identifiers (`skill_alias`, `aliases`) are unchanged.
- **A name hit changes nothing** (owner). The chip already says the skill, only in another case, spacing or EXT-02 spelling, so its text is kept byte for byte. The skill is still counted (`applicant_skill`) and labelled "Skills bank".
- **Index rules:**
  - only **active** skills and their aliases;
  - a key that is both a name and an alias (EXT-02 can merge "node js" / "nodejs") belongs to the **name**;
  - a skill name MAT-01 would split (a "," or ";", or under 3 characters) is not put into the input; the chip keeps its text, and the skill is recorded.
- **When it runs:** only when a data version **builds the skill list**: confirm (Setup), resume replace (upload); Review extracted details (owner) until decision 66 removed it. Profile and employment-history saves keep the previous version's skills and mapping, so A26 holds.
- **Never retroactive.** HR adding an alias, mapping a term, renaming or deactivating a skill changes no version, no `match_sections`, no `matching_result` and no ongoing application. The applicant meets the new alias at their next skills save or new file.
- **Identity:**
  - With an empty bank, no hit, or only name hits, `match_sections` stays byte-identical and svc is not called. This is proven on both golden resumes: empty bank, unrelated bank, exact names, and names differing only by case / spacing / EXT-02.
  - An alias hit changes `skills` (the canonical list joined by ", ") **for that version only**, and decision 44's recompute rules apply.

### MAT-05 — Explainability
```
missing = { jᵢ : bᵢ ≤ 0.35 }      matched = { jᵢ : bᵢ > 0.35 }        (MISSING_SIMILARITY = 0.35)
```
For each requirement: the best evidence phrase, its similarity, and its credit (`skillMatches`), plus `matchedSkills` / `missingSkills` from `explain`. Shown in **View matching details**. **Display only (decision 27):** the 0.35 cut-off never enters a score; a missing skill still adds its raw cosine to `S_skills`. It is the old no-credit cut-off, so HR sees the same lists as before, and it is compared with the similarity HR sees (3 decimals). *(Before Oct 19: missing = credit 0, which no longer happens with raw-cosine credit.)*

### RANK-01 — Prescreen
Hard filters from the confirmed profile:
- age range (age computed from birthdate, inclusive limits);
- gender requirement (`any` always passes);
- minimum education level (ordered enum, "at least");
- minimum height (a profile without a height fails a set minimum);
- **location** *(v2, decision 47)*: the applicant's city / municipality (`applicant.city_code`, PSGC, decision 46) must be one of the vacancy's deployment cities (`job_vacancy_city`). A vacancy without cities accepts any location. A profile without a city code fails a set list and is told to complete the address; Apply already blocks such profiles. The reason shown is "Your city or municipality is outside this job's area."

An unset condition always passes. Failing any → `prescreen_failed`, the svc is not called, and the notification names every unmet condition (the posting never shows age or gender, RA 10911). Pool matching (RANK-05) and the rematch scan (RANK-04) run the same function, so an applicant outside a vacancy's cities is never invited or offered it. Prescreen fields never enter any score.

### RANK-06 — Reapply rule *(v2, decision 52; replaces decision 5's fixed 1 year)*
Before anything else (apply, the job list, pool matching, the rematch scan), RANK-06 asks whether the vacancy's **reapply rule** blocks the applicant.

**The rule.** Every vacancy carries its own rule, copied from its client's rule (System Settings → Reapply rules) or the default rule when it is saved; HR may override it, and it is locked after publishing:
- **wait**: 1–120 months or years;
- **applies to**: which earlier results count:
  - any failed result (did not pass, not hired, training failed, dropped);
  - not hired or training failed;
  - not hired only;
  - any finished application (failed or neutral);
- **counts from**: the result date (`status_changed_at`) or the application date (`applied_at`);
- **early reapply**: whether HR may let the applicant apply early, once.

**The check.** Blocked ⇔ the applicant has an earlier application at the same client whose status is in the scope and whose date is after `now − wait`. It is not blocked while the vacancy allows early reapply and HR granted an unused early reapply for that client.

**Every vacancy made before decision 52** has the defaults: 1 year from the result, any failed result, early reapply off. That is the old rule exactly. The test proves it on dates and on the SQL text.

**Where it applies.** One SQL fragment is used everywhere. Blocked jobs are hidden from the applicant's list and the detail answers like a closed job, with no date (rule 4). HR sees the "can apply again on" date in the early reapply dialog.

**Early reapply.** The next application to that client uses it up: one use.

### RANK-02 — Threshold and shortlist
```
stored = round₂(matchScore)                (hundredths, half-up: 39.995 → 40.00)
below_threshold  ⇔  stored < threshold     (default 40)
open slots = 2 × slots − occupied          (occupied = locked shortlisted + past-screening incl. Phase 2's final_interview_scheduled / for_hiring, never application_source = rematch: S15, BR-23)
shortlist  = top open-slots candidates by matching DESC, applied_at ASC, application_id ASC
```
The score from `/match` is rounded **once**, stored in `matching_result.matching_score`, and the threshold is checked on that stored value. Otherwise the application enters the waiting pool and its group's shortlist is refreshed under the vacancy row lock: candidates are the `waiting_pool` and unlocked `shortlisted` applications of that group, **every** application included (invitations and applications whose ratings will be reused compete like the rest, PRD BR-21); the top ones become `shortlisted` and the remaining unlocked shortlisted go back to `waiting_pool`. Slots locked by verification (`verification_started_at`) are never displaced (DATABASE_SCHEMA §6.2). The ranking is sorted in JS (`compareCandidates`) so it can be read and tested. Refresh moves are recorded as system changes (`changed_by` null, reason "shortlist refresh"). The application cap counts qualified applications only (not `prescreen_failed` / `below_threshold`; PRD FR-APP-07).

**After a recompute** *(v2, decision 44; A1)*. A new data version changes the matching input while the application is `waiting_pool` or `shortlisted`; svc `/match` runs on the new input before the transaction. Then, under the vacancy → applicant → application locks:
1. The new score replaces `matching_result` (`computed_at` updated). `application.data_version_id` points to the version; a new file also becomes the application's resume (it starts unverified).
2. **Threshold:** the same rule (`stored < threshold`).
   - An **unlocked** application below it → `below_threshold` (applicant pool, the usual "not shortlisted" message; the applicant is never told the score, A27).
   - A **locked** slot (verification started) keeps its place with its new score (rule 3).
3. The shortlist refresh above runs for the group, so a better score can be promoted and a worse one displaced.

From `interview_confirmed` on, nothing is recomputed: the score is frozen, and HR sees "Changed after interview scheduled".

### RANK-04 — Rematch ranking *(S17; PRD BR-23)*
After a client rejection (`not_hired`), every open vacancy is a candidate unless the vacancy's reapply rule blocks the applicant (RANK-06, v2 decision 52: the same `reapplyBlock` rule as applying; with the default rule, a not_hired result at that client within the last year), its endorsement is full (notified + confirmed + endorsed ≥ endorsement count), the applicant already applied there (BR-14), it was already offered from this pool entry (a declined or expired offer is skipped on a re-run), or prescreen (RANK-01) fails. For each remaining vacancy:
```
M  = round₂(/match score)  with MAT-04 weights of the CARRIED-OVER applicant type      (RANK-02 storedMatchingScore)
     excluded if M < threshold                                                         (RANK-02 meetsThreshold)
I  = WSM-01(original interview ratings via WSM-03, THIS vacancy's section weights)
F  = (M + I) / 2, half-up hundredths                                                   (FIN-01)
keep F ≥ passing score of THIS vacancy
order: M DESC, then F DESC, then vacancy_id ASC   →  rank 1 is offered to the applicant automatically
```
Matching decides first (the vacancy that fits the resume best), the final score breaks ties, and the vacancy id makes the order deterministic. `excludedReason` names why a matched vacancy is left out (`below_threshold`, `below_passing`). **Sprint decision (Oct 10, 2026):** rank 1 is offered automatically instead of being suggested to HR; HR sees every offer and can run the rematch again. Only the offer is stored (`pool_invitation` with M, I, F, section scores, the svc result, and the ratings source), so the accept creates the application without calling svc again. On accept the application (source `rematch`) starts at `for_endorsement` with `final_evaluation.ratings_source_application_id` = the original interview; I and F are recomputed under the locks with the vacancy's current passing score and the stored values must equal the JS (FIN-01). **RANK-02 change (S15):** accepted rematch applications do not count as occupied shortlist slots.

### RANK-05 — Pool matching on publish *(Phase 3; decision 17, PRD FR-VAC-02, FR-POOL-02)*
When HR publishes a vacancy (or clicks **Run pool matching again**), VERA runs in the background — the publish has already answered — over every **free** applicant-pool entry (no ongoing or hired application, no pending offer or invitation on the entry, never invited to or applied for this vacancy, not blocked by the vacancy's reapply rule, RANK-06):
```
not opted in to the talent pool (A8, decision 42)      → not invited (checked first; svc is not called)
prescreen (RANK-01) fails                              → not invited (svc is not called)
M = round₂(/match score)  with MAT-04 weights of the pool entry's SOURCE application type (no radio button: answer 7)
M < threshold of THIS vacancy (RANK-02 meetsThreshold) → not invited
otherwise                                               → invited (job title and deadline only; no ranking, no limit)
```
Each svc call has a 15 s timeout (a timeout counts as *failed*, the run continues). The run stores `{ invited, skipped, failed }` on the vacancy and notifies HR. The invitation stores M and the svc result, so **accept** creates a normal application (`waiting_pool`, source `talent_pool`, then RANK-02's shortlist refresh) **without calling svc again**, after re-checking prescreen and M ≥ the current threshold under the locks. Unlike a rematch offer (RANK-04), an accepted invitation goes through screening and the interview (or rating reuse) like any application.

*v2 (decision 42, answer A8, Dec 2, 2026):* only applicants who **opted in** to the talent pool are invited.
- The choice is made at sign-up and can be changed on My Profile (`user_account.talent_pool_opt_in`, default false; history in `consent_record`).
- It is the first exclusion (`"not_opted_in"`, counted as *skipped*), so svc is never called for them.
- The invite step re-checks it under the applicant lock, so an opt-out during the run is respected.
- Scores do not change; only who may be invited. The rematch offer (RANK-04) does not use it (A8).

### WSM-01 — Interview score (two-level Weighted Sum Model)
The rubric is the agency's **Competency Profile**: 3 sections, 15 items. HR rates **every item** `r ∈ {1…5}` in every interview (so the ratings can be reused with another vacancy's weights). The vacancy weights the **sections** `wₛ` (percent, Σ wₛ = 100; a section may be 0%).

*v2, decision 54:* the 15 items below are the **seed default**. HR and the admin edit the profile (rename, add, remove, reorder; sections A, B, C fixed; each keeps 1–20 items), so an interview rates **the active items**, and a section's count `n` can differ between interviews. The formula does not change: Sₛ is the mean of the section's rated items, so the maximum stays 100 whatever the count (the mockup's "changes the maximum score" note was replaced, A23). Changes apply to new evaluations; saved ratings keep their wording (`competency_rating.competency_label`).

| Section | Items (each rated 1–5) |
|---|---|
| **A. Communication and Interpersonal Skills** | Oral Communication/Listening · Co-Worker Relations/Teamwork · Customer Relations |
| **B. Personal Effectiveness Skills and Traits** | Problem Solving · Time Management · Quality · Initiative and Perseverance · Personal Integrity · Adaptability · Stress Tolerance · Self-Development · Commitment |
| **C. Job Specific Skills and Experience** | Experience · Education / Training · Technical Skills |

Level 1 — each section's score, from the mean of its item ratings (1 → 0%, 3 → 50%, 5 → 100%):
```
Sₛ = ( mean(rᵢ, i ∈ s) − 1 ) / 4 × 100
```
Level 2 — the weighted sum of the section scores:
```
interview = Σₛ wₛ · Sₛ / 100          range 0 … 100
```
**Exact rounding (identical in JS and SQL).** Work in hundredths with integers and round half-up (for these non-negative values, Postgres `round()` behaves the same):
- section hundredths `hₛ = round_half_up( (Σrᵢ − n) × 2500 / n )` (n = items in the section) → `Sₛ = hₛ / 100` (2 dp; stored in `final_evaluation.section_scores`);
- interview hundredths `= round_half_up( Σₛ round(wₛ × 100) × hₛ / 10000 )` → `interview` (2 dp).

The rating interpretations shown next to the 1–5 buttons:

| Rating | Interpretation |
|---|---|
| 1 | Does not achieve expectations / Major development need |
| 2 | Partially achieves expectations / Development need |
| 3 | Achieves expectations / Neither strength nor development need |
| 4 | Exceeds expectations / Strength |
| 5 | Greatly exceeds expectations / Major strength |

For an applicant whose ratings are reused (WSM-03), `r` are the ratings of their original interview (its own items, decision 54) and `wₛ` the **new** vacancy's section weights.

### WSM-03 — Rating reuse (no new interview)
PRD BR-21 *(decided Oct 7, 2026)*: an applicant with a completed evaluation from an earlier application is not interviewed again.
```
source  = ratings_source_application_id of the applicant's most recent completed final_evaluation
r       = the competency_rating rows of `source`, each in the section of its item    (the original interview's own items)
wₛ      = section weights of the NEW vacancy
I       = WSM-01(r, wₛ)                                     (same formula, new weights)
final   = (M_new + I) / 2;   passed = final ≥ passing score of the new vacancy      (FIN-01)
```
- **Why follow `ratings_source_application_id`:** a reused evaluation has no `competency_rating` rows of its own. Its `ratings_source_application_id` already points at the interviewed application, so taking it from the most recent evaluation resolves any chain of reuses (Cashier interview → Store Crew reuse → a third vacancy) to the original interview in one step. The new evaluation stores the same id.
- **Decision 54 (V2 Q31): the source's own items.** `buildReusedEvaluation` groups the source interview's ratings by the section each item was rated in, whatever the Competency Profile holds now. An item added later is not missing from an old interview, and an item removed later still counts where it was rated; renaming or reordering changes nothing (an item never moves to another section). On every interview rated before decision 54 (the 15 default items) this is **byte-identical** to the old rubric mapping: the section score reads only each section's sum and count. Pinned by a 2,000-result golden sweep and its digest (`apps/api/tests/scoring.test.js`). DATABASE_SCHEMA §6.3's SQL already grouped the source's rows by section.
- The most recent completed evaluation is used even if it was `did_not_pass`.
- Matching is **never** reused: `M_new` is this application's own `/match` score (BR-20).
- Shortlisting (RANK-02) and document screening still apply; only interview scheduling and rating are skipped. HR starts the computation (**Compute final score (reused ratings)**) after verification.

### WSM-02 — Overall rating of probability of success
Automatic and **informational only** (pass/fail is still FIN-01). A band of the interview score:

| Interview score | Overall rating of probability of success |
|---|---|
| 80–100 | **5** — HIGH — Very good probability of success (80–100%) |
| 60–<80 | **4** — Good probability of success (60–80%) |
| 40–<60 | **3** — MODERATE — Moderate probability of success with adequate training and coaching (40–60%) |
| 20–<40 | **2** — Poor probability of success; training unlikely to correct problem areas (20–40%) |
| 0–<20 | **1** — LOW — Very poor probability of success; training extremely unlikely to correct problem areas (0–20%) |

Stored as the generated column `final_evaluation.overall_rating` (same thresholds as `@vera/shared` `SUCCESS_PROBABILITY_BANDS`, checked by a test).

### FIN-01 — Final score and pass rule
```
final  = (matching + interview) / 2          (= WSM with weights 0.5 / 0.5)
passed = final ≥ passing_score
```
Enforced twice: `packages/shared/src/scoring.js → finalScore`, `isPassed` (shown live on the evaluation page and recomputed by the API from the ratings) and the `final_evaluation` generated columns (the stored truth). Both round to 2 decimals. In hundredths: `final_h = round_half_up((M_h + I_h) / 2)` with `I_h` the stored, rounded interview hundredths, e.g. (8000 + 7667) / 2 = 7833.5 → **78.34**. The applicant type only changes the matching score (MAT-04), never this step. The API decides `passed` / `did_not_pass` from the stored `passed` column and rolls the transaction back if the stored `final_score`, `passed`, or `overall_rating` differs from the JS result (S14).

### RANK-03 — Final ranking
Combined groups per vacancy (PRD FR-END-01):
```
order: final DESC, then matching DESC, then applied_at ASC, then application_id ASC      rank = position 1..n
```
- **Rows:** every evaluated application of the vacancy (it has a `final_evaluation`), whatever its status now, so the ranking stays a record; only `passed` applications can be notified (FR-END-03, S15).
- **Numbers:** the stored ones, `final_evaluation.final_score` (the FIN-01 generated column) and `matching_score` (RANK-02's stored value). No rounding happens in the ranking.
- **Ties:** the application id makes every rank unique and the order deterministic, like RANK-02. The sort is done in JS (`domain/ranking.js → compareRanking`) so it can be read and tested; DATABASE_SCHEMA §6.4 shows the same order in SQL.
- Example (`ranking.test.js`): finals 88.44, 82.50, 78.41, 64.66 from both groups → ranks 1–4 in that order; equal finals 78.34 → the higher matching (80.00 over 76.67) ranks first.

---

## 5. Parameters

| Name | Value | Where | Why |
|---|---|---|---|
| Model | `SBERT_MODEL` in `apps/svc/.env`, default `all-MiniLM-L6-v2` (384-d) | `SBERT-01` | small, fast on CPU, strong sentence-similarity benchmark results. A copy in `app/matchers/model/` is loaded instead (offline) when present. Another model changes the vector size and the similarity scale: re-check `MISSING_SIMILARITY` and the threshold, and re-run the tests. The name is returned with every result (`modelName`). |
| Abbreviation map | `point-of-sale` / `point of sale` → `POS` | `EXT-02` | the model scores the spelled-out form ≈ 0.22 against "POS"; standardizing both texts restores the match (≈ 0.65) |
| `LOW`, `HIGH` | 0.00, 1.00 (credit = raw cosine) | `COS-02` | decision 27 (Oct 19, 2026), chosen after measuring the worked example and the demo resume (FINAL_DESIGN_DECISIONS row 27); before: 0.35, 0.65 |
| `MISSING_SIMILARITY` | 0.35 | `MAT-05` | display only: a skill whose best similarity is ≤ 0.35 is listed as missing; never in a score (decision 27; the old no-credit cut-off) |
| Skill evidence | the Skills section only (all phrases equal) | `MAT-01` | decision 26 (Oct 19, 2026): `BULLET_DISCOUNT` (0.90 for a duty bullet) and `EXTRA_SKILL_SECTIONS` removed |
| Fallback input | whole resume text (all stored sections joined) for a missing skills or experience section | `MAT-01` | decision 12: a missing heading is never a reason to score 0 |
| Weights first-time / experienced | (1, 0) / (0.5, 0.5); (1, 0) for both when the vacancy has no experience criterion (blank experience text) — `MATCHING_WEIGHTS` / `resolveMatchingWeights` in `@vera/shared`, sent by the API to `/match` | `MAT-04` | PRD BR-04 |
| Matching threshold | 40 (per vacancy), compared with the stored score rounded to 2 dp half-up | `RANK-02` | PRD BR-05 |
| Rubric | Competency Profile: 3 sections (A 3 items, B 9, C 3) as the seed default; v2 decision 54: HR and the admin edit the items (each section 1–20) | `WSM-01` | the agency's interview form; HR rates every active item |
| Default section weights | A 30 / B 30 / C 40 (A32; `competency_section.default_weight`), copied into a new vacancy unless a template or past posting brings its own | `WSM-01` (the vacancy's weights) | v2 decision 54 (Q32); each vacancy keeps its own weights |
| Rating scale | 1–5 per item; section % = (mean − 1) / 4 × 100 | `WSM-01` | PRD BR-06 |
| Section weights | per vacancy, 0–100 each, total 100 | `WSM-01` | PRD FR-VAC-01 |
| Rounding | 2 dp, half-up, computed in exact hundredths (`round2` in `algorithm.py` for MAT-04, on the decimal value like the API; `apps/api/src/domain/round.js` for RANK-02; integer hundredths in `packages/shared/src/scoring.js` for WSM-01 / FIN-01) | `RANK-02`, `WSM-01`, `FIN-01` | same numbers in JS, SQL, and the UI |
| Probability bands | 80 / 60 / 40 / 20 → ratings 5 / 4 / 3 / 2, else 1 | `WSM-02` | Competency Profile form; informational |
| Final score weights | 0.5 / 0.5 | `FIN-01` | PRD BR-07 |
| `LOW_CONFIDENCE` | 60 (an OCR word with confidence < 60 is highlighted as low confidence; at most 200 listed) | `EXT-05` | v2 decision 43 (p2): the applicant checks those words before the review |
| `OCR_DPI`, language, mode | 300 dpi for scanned PDF pages; Tesseract `eng`, `--psm 3` (automatic page layout) | `EXT-05` | v2 decision 43; English only (A29) |
| `RETRY_BELOW`, `MAX_RETRY_PAGES` | 70 (a page read with mean confidence < 70 is read a second way: upright by the orientation check `--psm 0` (orientation confidence ≥ 2) and as one block `--psm 6`; the highest mean confidence wins); only the first **2** OCR'd pages of a file | `EXT-05` | item 83 Part B (Dec 16, 2026): poor photos and scans; the page bound keeps a long scan inside the API's 60 s (10 photographed pages, worst case 25.1 s) |
| `UPSCALE_BELOW`, `MAX_SIDE` | an image narrower than **1500 px** is enlarged 2×; no side over **4000 px** after cleanup | `EXT-05` | item 83 Part B: small phone photos; the size cap bounds the time |
| Deskew | −5° … +5° in 0.5° steps, measured on a copy ≤ **800 px**; a tilt < 0.5° is left alone | `EXT-05` | item 83 Part B: tilted phone photos |
| Layout hints (personal fields only) | name: top 35% of page 1 (DOCX: first 12 lines), size ≥ 1.25 × the body text, a same-size line below joined (10%); items cut at gaps > 2 × the font size; a label's value within 45% of the page width, only in the applicant's own details; letter-spaced words split at gaps > max(1.8 × median, median + 0.25 × size) | `EXT-04` (`layout.py`, outside the block) | item 83 Part B: never returned, stored or logged; any error → no hints and one log line with the error class name |
| DOCX limits | ≤ 500 zip entries, ≤ 20 MB per XML part, no DTD / entities | `EXT-06` | v2 decision 43 (owner): a hostile or zip-bomb file is refused before it is expanded |
| Alias mapping (MAT-06) | key = lowercase(trim(collapse spaces(EXT-02(text)))); only an **alias** hit replaces the chip (with the skill's name); a name hit keeps the chip's text; active skills only; a name wins a key it shares with an alias; canonical names MAT-01 would split are not substituted; unmapped terms ≤ 100 characters recorded | `MAT-06` | v2 decision 50 Part B (owner: name hits never change the input); runs only on saves that build the skills, never retroactively |
| Work history limits, separators | ≤ 20 jobs, ≤ 2,000 characters of duties; title / employer split at " - ", " – ", " — ", " \| ", " at ", ", " | `EXT-07` | v2 decision 45; informational (the applicant corrects the entries) |
| Employment gap | ≥ 2 months between jobs (`GAP_MIN_MONTHS`, `@vera/shared` employment.js; not a VERA-ALGO step, never scored) | — | v2 decision 45 (p4): the applicant may add a note |
| Reapply rule default | 1 year from the result date, any failed result, early reapply off (`system_setting` `default_reapply_rule`; per client in `company_reapply_rule`; copied into each vacancy) | `RANK-06` | v2 decision 52 (A3): replaces decision 5's fixed 1 year; months are clamped at month end like Postgres intervals |
| Location | applicant city ∈ the vacancy's deployment cities (PSGC city / municipality codes); no cities = any location | `RANK-01` | v2 decision 47 (panel p5): applicants outside the client's area are not shortlisted; a hard filter, never a score |
| Owner word lists (item 90) | `INTERNSHIP_WORDS` (internship, intern, OJT, on-the-job training, practicum) count as work; `NOT_WORK_WORDS` (work immersion) never; `INTERNSHIP_HEADINGS`, `IMMERSION_HEADINGS`; `SKILL_LABELS` (computer, technical, soft, hard, language(s), personal, other, key, tools, software, applications, programs, professional, interpersonal, basic, special, general), `SKILL_LEADS` (proficient in, knowledgeable in, familiar with); `COMPANY_WORDS`; `DUTY_VERBS` (+ -s / -ed / -ing; + promoted, transferred, awarded, completed, participated); `TITLE_WORDS` (EXT-07 only; 49 words); `COMPANY_ENDINGS` (inc, corp, corporation, co, ltd, llc, company) — all in `apps/svc/app/extractors/work_words.py` | `EXT-03`, `EXT-07`, `EXT-08` | owner rules, Dec 22, 2026 (BR-24): the owner may change them in this one file (+ tests) |
| Header limits (item 90) | a title / employer line ≤ 6 words (`SHORT_WORDS`); an internship entry line ≤ 10 words (`ENTRY_WORDS`); ≤ 2 lines above the dates (a place line right above them skipped) | `EXT-07` | never guess: longer lines are duties |
| Two-digit year pivot (item 90) | '00–'49 → 2000s, '50–'99 → 1900s (`TWO_DIGIT_PIVOT` 49, fixed, never from today's date); only with an apostrophe and a month name | `rules.py` (EXT-07, the years) | owner Q1 |
| Columns check (item 90) | a text block of ≥ 3 lines is a column (`MULTI_LINE`); rows mixing two are unclear except under REFERENCES / SKILLS (`SIDE_BY_SIDE`) with no date and no other heading | `EXT-08` | a sidebar read across the main column loses no word, so the word check alone cannot see it |
| Internship sources (item 90) | entries move out of Education and Other (Trainings, …) (`INTERNSHIP_FROM`) | `EXT-08` | owner rule (BR-24) |

Changing any value = update this table, the CHANGELOG, and the tests in the same PR.

---

## 6. Worked example (use it as the unit-test fixture)

*(v2, decision 50 Part B: unchanged — the fixture has no skills bank and no aliases, so MAT-06 changes nothing in it.)*

Vacancy **Cashier**. Required skills: *Cash handling · POS system operation · Customer service · Issuing receipts*. Experience: *Cashier · Process cash and cashless payments · Balance the cash drawer*. Section weights: A 30%, B 30%, C 40%. Passing score 75.

The similarity values below are **illustrative** (chosen to show the math); the real values come from the model.

| Skill requirement | best evidence | bᵢ | credit cᵢ = bᵢ (raw cosine) |
|---|---|---|---|
| Cash handling | "Cash handling" | 0.92 | 0.920 |
| POS system operation | "POS system" | 0.71 | 0.710 |
| Customer service | "Customer service" | 0.88 | 0.880 |
| Issuing receipts | "Receipt issuing" (Skills section; the duty bullet "Processed … and issued receipts" is not skill evidence, decision 26) | 0.50 | 0.500 |

- `S_skills = (0.92 + 0.71 + 0.88 + 0.50) / 4 = 0.7525`
- Experience relevance: b = 0.80, 0.66, 0.55 → c = 0.80, 0.66, 0.55 → `R = 0.67` → `S_exp = R = 0.67` (decision 11; the 0.5 years worked are shown, not scored)
- **Experienced:** `matching = 100 × (0.5 × 0.7525 + 0.5 × 0.67) = 71.125 → 71.13` (half-up, MAT-04 `round2`, the same rule as the API's `roundHundredths`)
- **First-time:** `matching = 100 × 0.7525 = 75.25`
- Missing skills (MAT-05): none (every bᵢ > 0.35)
- *Before decision 27 (Oct 19, 2026; LOW 0.35 / HIGH 0.65) the same similarities gave credits 1, 1, 1, 0.5 → `S_skills = 0.875`, `R = 0.8889`, matching 88.19 / 87.50, finals 82.85 / 82.50.*
- Item ratings: A = 5, 4, 4 · B = 4, 4, 4, 4, 5, 4, 3, 4, 4 · C = 4, 4, 4
- Section scores: A mean 4.3333 → (4.3333 − 1)/4 × 100 = **83.33%** (hundredths: 10 × 2500 / 3 = 8333.3 → 8333); B mean 4 → **75.00%**; C mean 4 → **75.00%**
- `interview = 30 × 83.33/100 + 30 × 75/100 + 40 × 75/100 = 25.00 + 22.50 + 30.00 = 77.50` (hundredths: (3000×8333 + 3000×7500 + 4000×7500) / 10000 = 7749.9 → 7750)
- Overall rating of probability of success: 77.50 → **4** (Good, 60–80%)
- **Final (experienced):** `(71.13 + 77.50) / 2 = 74.315 → 74.32` (half-up; hundredths (7113 + 7750) / 2 = 7431.5 → 7432) → **did not pass** (< 75)
- *Before decision 11 the experienced example used the years factor (`S_exp = 0.7111`, matching 79.31, final 78.41). Applications already scored keep their stored numbers; nothing is recomputed.*
- **Final (first-time):** `(75.25 + 77.50) / 2 = 76.375 → 76.38` (half-up; hundredths (7525 + 7750) / 2 = 7637.5 → 7638) → passed (≥ 75)

**Rating reuse (WSM-03) on Store Crew (ClayGo).** Section weights A 20%, B 80%, C 0%; passing 75. The same applicant applies after the Cashier application ends; the ratings above are reused, matching is computed fresh.
- Section scores are unchanged (same ratings): A **83.33%**, B **75.00%**, C **75.00%**
- `interview = 20 × 83.33/100 + 80 × 75/100 + 0 × 75/100 = 16.67 + 60.00 + 0 = 76.67` (hundredths: (2000×8333 + 8000×7500 + 0×7500) / 10000 = 7666.6 → 7667)
- Overall rating of probability of success: 76.67 → **4** (Good)
- New matching against Store Crew (illustrative): `M_new = 80.00` → **Final:** `(80.00 + 76.67) / 2 = 78.335 → 78.34` (half-up) → passed (≥ 75)
- Same ratings, different weights: Cashier 77.50, Store Crew 76.67. The ratings carry over; the vacancy decides how much each section counts.

**Rematch (RANK-04, S17).** Juan is endorsed for Cashier and Kabayan Mart rejects him (`not_hired`). The rescan:
- Every Kabayan Mart vacancy → excluded before matching (RANK-06: with the default rule a not_hired result there blocks that client for 1 year).
- Store Crew (ClayGo): open, prescreen passes, endorsement 0 of 1 → matched as **Experienced** (carried over); `M = 71.15` (demo, recorded before Oct 19) ≥ threshold; `I = 83.33` (Juan's demo ratings × Store Crew weights, below); `F = (71.15 + 83.33) / 2 = 77.24` ≥ 75 → kept.
- **With decision 27 (raw-cosine credit, Oct 19)** the same resume matches Store Crew at `M = 63.16` → `F = (63.16 + 83.33) / 2 = 73.245 → 73.25` < 75 → `excludedReason = below_passing`: Store Crew would **not** be offered. The stored demo rows keep 71.15 / 77.24 (matching is never recomputed).
- An illustrative second open vacancy with `M = 85.00` but `F = 72.40` against a passing score of 75 → `excludedReason = below_passing`, left out.
- Ranking (recorded before Oct 19): Store Crew is rank 1 → **offered** to Juan automatically (matching 71.15, final 77.24, shown to HR). If Juan accepts, his Store Crew application starts at `for_endorsement` with `final_evaluation.ratings_source_application_id` = the Cashier interview.

Tests: `apps/svc/tests/test_matcher_math.py` injects these similarity values (fixture `fake_similarity` in `tests/conftest.py`) in place of SBERT + `cosine_similarity_matrix` and asserts 0.7525 / 0.67 / 71.13 / 75.25 (decision 27; 71.125 rounds half-up, with a tie test for `round2`), that a skill found only in a duty bullet gets no credit (decision 26; the fixture gives that bullet 0.90 to prove it), that a skill at similarity ≤ 0.35 is listed as missing but still adds its credit (MAT-05), that years never change the score, and the per-section fallback (skills missing, experience missing, both missing, both present unchanged); `tests/test_match_endpoint.py` asserts the same numbers through `POST /match` (a `minYears` from an old caller is ignored); `apps/api/tests/scoring.test.js` asserts 83.33 / 75 / 75, 77.50, rating 4, and keeps 82.85 / 82.50 (from the pre-Oct 19 matching 88.19 / 87.50) and 79.31 → 78.41 as plain FIN-01 arithmetic (stored-value fixtures, not matcher output), the reuse example 76.67 / 78.34, and Juan's demo ratings (below); `apps/api/tests/evaluations.test.js` checks the same numbers through the endpoints plus a reuse chain resolving to the original interview (TC-84); `scripts/check-s14.ps1` compares every stored value with the JS on a real database (S14); `apps/api/tests/rematch.test.js` asserts the RANK-04 exclusions, the order, the 85.00 / 72.40 exclusion, and Juan's Store Crew rematch 71.15 / 83.33 / 77.24 (stored demo values, recorded before Oct 19); `apps/api/tests/rematchApi.test.js` runs the scan, offer, and accept through the endpoints (S17).

**Juan's demo ratings (pinned in `scoring.test.js`).** A = 5, 4, 4 · B = 5, 5, 5, 4, 4, 4, 4, 4, 4 · C = 4, 4, 4 → hundredths A (13 − 3) × 2500 / 3 = 8333.3 → 8333, B (39 − 9) × 2500 / 9 = 8333.3 → 8333, C 7500.
- Cashier (A 30 / B 30 / C 40): (3000×8333 + 3000×8333 + 4000×7500) / 10000 = 7999.8 → **80.00**, rating 5; matching 99.38 (recorded before Oct 19) → final (9938 + 8000) / 2 = **89.69** → passed. With decision 27: matching **78.95** → final (7895 + 8000) / 2 = 7947.5 → **79.48** → passed.
- Store Crew (A 20 / B 80 / C 0): (2000×8333 + 8000×8333 + 0) / 10000 = 8333 → **83.33**, rating 5; matching 71.15 (recorded before Oct 19) → final (7115 + 8333) / 2 = **77.24** → passed. With decision 27: matching **63.16** → final (6316 + 8333) / 2 = 7324.5 → **73.25** → did not pass (< 75).
- Measured Oct 19 with the demo resume PDF, Experienced, real model (FINAL_DESIGN_DECISIONS row 27). First-time: Cashier 93.28, Store Crew 70.32. A welding / forklift job scores 13.80 (below 40).

---

## 7. Defense code-review walkthrough (≈ 10 minutes)

1. Open `docs/ALGORITHM_INDEX.md` — show that every step has a file and line range.
2. `apps/svc/app/api/match.py` → `POST /match` — the entry point the API calls with the stored sections (no PDF re-upload); the job text goes through `EXT-02` first.
3. `MAT-01` chunking → why short phrases.
4. `SBERT-01`/`SBERT-02` → model load + `encode(normalize_embeddings=True)`; run `print(model)` to show *Transformer → Pooling(mean) → Normalize* and `get_sentence_embedding_dimension() == 384`.
5. `COS-01` → the formula line and the matrix code.
6. `COS-02` → `argmax`, `ramp`.
7. `MAT-02`, `MAT-03`, `MAT-04` → scores and weights by applicant type.
8. `apps/api/src/modules/applications/applications.service.js` → prescreen (`RANK-01`), svc call, threshold and shortlist (`RANK-02`).
9. `WSM-01`, `WSM-02`, `FIN-01` → the Competency Profile (the active items, 15 by default → 3 section % → weighted sum), the overall-rating band, and the SQL generated columns side by side; `WSM-03` → reuse on the original interview's own items (decision 54).
10. Run the worked-example tests live: `pnpm --filter svc test -- -k "matcher_math or match_endpoint"` and `pnpm --filter api test scoring`.

Print `docs/ALGORITHM_CODE.md` (`pnpm algo:snippets`) as the handout.

---

## 8. Likely panel questions

| Question | Short answer |
|---|---|
| Why SBERT and not TF-IDF? | TF-IDF only matches identical words; SBERT matches meaning ("Cash handling" vs "Handled cash" ≈ 0.90, vs "welding" ≈ 0.14 with all-MiniLM-L6-v2). Abbreviations are a known weak spot ("POS" vs "point-of-sale" ≈ 0.22), which EXT-02 handles by standardizing both texts. Chapter 3 compares TF-IDF, SBERT, and a cross-encoder: unlike a cross-encoder, SBERT encodes each text separately, so job and resume embeddings are computed once and reused across many applicants. |
| Why cosine similarity? | It compares direction, not length, so phrase length does not inflate the score; SBERT is trained so that cosine reflects semantic similarity. |
| Your code multiplies vectors — where is the cosine? | Embeddings are normalized to length 1, so the dot product *is* the cosine; `cosine_similarity_matrix` keeps the norms explicit to show the formula. |
| Why compare phrase by phrase? | Model input limit (256 word pieces), less dilution, and per-requirement explanations (matched/missing skills). |
| Why is the credit the raw cosine? | Decision 27 (Oct 19, 2026): the credit is the similarity itself, so every number in the breakdown is the model's own output, with no tuned cut-offs in the score. We measured it against the earlier 0.35 / 0.65 ramp before switching: scores are lower (a paraphrase earns ≈ 0.9, not 1), unrelated text earns a little (a welding job vs a cashier resume: 13.80, still below 40). 0.35 survives only as the display cut-off for "missing skills" (MAT-05), never in a score. |
| Why do first-time job seekers get skills only? | They have no work history to compare; scoring experience would rank them at zero by design. They are also ranked in a separate group. |
| Why are skills taken only from the Skills section? | Decision 26 (Oct 19, 2026): a skill counts when the applicant lists it. A duty line ("Processed cash and issued receipts") is experience evidence and is scored in MAT-03; counting it again as a skill would score the same line twice. Without a Skills heading the whole resume is used (decision 12). |
| What if the resume has no Skills or Experience heading? | The missing section is replaced by the whole resume text (decision 12), so a resume is never scored 0 just for its layout; a detected section is used as is. |
| Why no minimum years of experience? | Decision 11: the experience score is how relevant the experience is (`S_exp = R`). Years are shown to HR but never scored, so a long but unrelated work history earns nothing and a short relevant one is not penalized. |
| Does adding an alias in the Skills Bank change existing scores? | v2 decision 50 Part B: no. Mapping (MAT-06) runs only when an applicant's data version builds the skill list (Setup, a new resume file; decision 66 removed Review extracted details). Saved versions, scores and ongoing applications never change when HR edits the bank; the applicant meets the new alias at their next skills save, and then decision 44's recompute rules apply. A chip that only spells a skill's name differently keeps its own text, so it never changes a score. |
| Does my reason for leaving or a gap in my work history affect my score? | v2 decision 45: no. Employment history (jobs, reasons for leaving, total experience, gap notes) is information for HR during screening. The matching score still compares the resume's skills and experience text with the job (MAT-03 unchanged). |
| Can the applicant change the resume after applying? | v2 decision 44: yes, until the interview is scheduled. Every confirmed save is a version (HR sees the history and what changed). If the skills or the work history changed while the application is still waiting or shortlisted, its matching is recomputed from the stored data and the shortlist refreshed; a locked slot keeps its place. From the interview on, the score is frozen and HR sees "Changed after interview scheduled". An unedited upload gives exactly the same score. |
| Can I upload a Word file or a photo of my resume? | v2 decision 43: yes: a PDF, Word (DOCX), JPG or PNG. Photos and scanned PDFs are read by OCR (Tesseract 5, English), and the Capture check highlights the words it was unsure of before you review the details. A text PDF is read exactly as before. *(Item 83 Part B: a photo or scan is cleaned first (shadow, contrast, small size, tilt) and a page read with low confidence is read a second way; the details you review are pre-filled from a better reading. You still check every field.)* |
| If HR edits the Competency Profile, do old scores change? | v2 decision 54: no. Stored scores are never recomputed, and a reused interview is scored on the items it actually had (WSM-03), so adding, renaming, removing or reordering items changes no existing or reused score; the tests prove the old numbers byte for byte. New interviews rate the items active at that time; a section's score is still the mean of its items, so the maximum stays 100. An evaluation page opened before an edit gets 409 and is reloaded. |
| Does the system use age or gender in scoring? | No. Those are vacancy prescreen conditions set by HR; matching and interview scores never use them. |
| Can a rejected applicant apply to the same client again? | v2 decision 52: after the vacancy's reapply wait (by default 1 year from the result, as before). Each client can have its own rule (wait, which results count, from the result or the application date), a vacancy may override it, and HR may allow one early reapply with a reason when the rule allows it. The applicant only sees fewer jobs, never which client or why (RANK-06). |
| How does location work? | v2 decision 47: HR lists the cities the job deploys to; RANK-01 passes only applicants whose address city is one of them (no list = anywhere). It is a yes/no filter like age, so a nearby applicant gets no extra points, and the applicant sees the reason. |
| Is the result deterministic? | Yes, for the same model version and inputs. The model name is stored with every result. |
| Does a high score hire someone? | No. Scores rank and explain; HR verifies, interviews, and the client decides. |
| How fast is it? | Model loaded once; embeddings cached; one match is an m × n matrix of a few dozen phrases — well under a second on CPU after warm-up. |
