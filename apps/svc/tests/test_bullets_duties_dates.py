"""Item 90, Stop 2b (owner review, Dec 22, 2026). Made-up fixtures only.

1. Bullets: strip_icons drops every bullet glyph (the root cause), so NORMALIZE's items keep the fact ("bullet") and
   EXT-08 writes one "• " back (outside the header and the contact details); the personal text and hints stay
   byte-identical. PDF glyphs, a bullet placed apart (a tab), a "•" typed in Word, a Word bulleted list (numPr; a
   numbered list is not one) and private-use bullets (U+F0B7).
2. Duty lines: a company word is evidence only on a line that looks like a name; a duty is never a title, an employer,
   a job or a moved internship entry; "a comma alone is no company".
3. The OJT entry in three lines under Education moves; a lone company line is the employer, the title blank; dates
   first, then title and company.
4. References and skills side by side are no unclear columns; a plain page 2 continues the main column.
5. Dates: misspellings, Marso / Mayo, months of one year, full dates with days, numeric dates, Presently / Currently;
   the work history and the total years agree on every form.
6. K1–K12: the reading, the fields, the scores against the seed jobs; over all 54 fixtures (42 + K): no duty is ever a
   title or an employer.
"""
import datetime as dt

import fitz
import pytest
from fastapi.testclient import TestClient

import app.api.extract as extract_api
from app.extractors.canonical_sections import (
    _bullet_lists,
    docx_section_blocks,
    interleaved,
    move_internships,
    read_sections,
    section_lines,
)
from app.extractors.docx_text import _open
from app.extractors.layout import page_hints, pdf_page_layout, strip_icons
from app.extractors.normalize import normalize_pages
from app.extractors.sections import split_sections
from app.extractors.work_history import extract_work_history, internship_entry
from app.extractors.work_words import DUTY_VERBS, looks_like_name, names_company, starts_with_duty
from app.main import app
from app.matchers.algorithm import _lines
from app.matchers.rules import find_date_ranges, total_years
from tests.conftest import TEST_INTERNAL_KEY
from tests.resume_fixtures import (
    EVERY_FIXTURE, FIXED_TODAY, K_EXPECTED, K_FIXTURES, OWNER_DUTIES, WITH_K, fixed_today, pair_jobs,
)
from tests.test_canonical_sections import SEED_JOBS, THRESHOLD, todays_sections
from tests.test_ocr import needs_tesseract
from tests.test_similarity import real_model  # noqa: F401 (a pytest fixture)

client = TestClient(app)
HEADERS = {"X-Internal-Key": TEST_INTERNAL_KEY}
_bodies: dict = {}


def body_of(key: str) -> dict:
    if key not in _bodies:
        _, filename, build, _, _ = WITH_K[key]
        with fixed_today(FIXED_TODAY):
            response = client.post("/extract", files={"file": (filename, build(), "application/octet-stream")},
                                   headers=HEADERS)
        assert response.status_code == 200, response.status_code
        _bodies[key] = response.json()
    return _bodies[key]


def lines_of(key: str) -> list[tuple[str, str, bool]]:
    _, filename, build, _, _ = WITH_K[key]
    return section_lines(extract_api._read_text(filename, build())[6])


def heads(text: str) -> list[tuple]:
    return [(e["title"], e["employer"], e["start"], e["end"]) for e in extract_work_history(text)]


# ------------------------------------------------------------------ 1. bullets
@pytest.mark.parametrize("glyph", ["•", "●", "▪", "◦", "➢", "✓", "\xb7", ""])
def test_the_root_cause_strip_icons_drops_every_bullet_glyph(glyph):
    assert strip_icons(f"{glyph} Restocked store shelves") == "Restocked store shelves"


def _layouts(data: bytes) -> list[dict]:
    pdf = fitz.open(stream=data, filetype="pdf")
    try:
        return [pdf_page_layout(page) for page in pdf]
    finally:
        pdf.close()


def test_an_item_keeps_its_bullet_and_its_text_is_unchanged():
    items = {item["text"]: item for item in _layouts(K_FIXTURES["K1"][2]())[0]["items"]}
    assert items["Maintained store cleanliness"]["bullet"] is True
    assert items["Packed groceries for customers"]["bullet"] is True     # the bullet placed apart (a tab)
    assert "bullet" not in items["Cashier"] and "bullet" not in items["ALMA R. DIZON"]
    assert not any(text.startswith(("•", "|")) for text in items)  # item text as before: no glyph in it


@pytest.mark.parametrize("key", ["K1", "K3", "K5", "K8", "K9", "K11"])
def test_the_personal_text_and_the_hints_are_byte_identical_with_bullets(key):
    layouts = _layouts(K_FIXTURES[key][2]())
    plain = [{**page, "items": [{k: v for k, v in item.items() if k != "bullet"} for item in page["items"]]}
             for page in layouts]
    assert any(item.get("bullet") for page in layouts for item in page["items"])
    assert normalize_pages(layouts) == normalize_pages(plain)
    assert page_hints(layouts) == page_hints(plain)


BULLETED = {"K1": "Maintained store cleanliness", "K2": "Cleaned food area", "K3": "Restocked store shelves",
            "K4": "Loaded and unloaded delivery trucks", "K5": "Maintained store cleanliness",
            "K8": "Carried groceries to the parking area", "K9": "Assisted the cashiers during peak hours",
            "K11": "Packed groceries", "K12": "Carried boxes to the stockroom"}


@pytest.mark.parametrize("key, duty", list(BULLETED.items()))
def test_ext08_writes_one_bullet_mark_where_the_line_had_one(key, duty):
    lines = lines_of(key)
    section = "education" if key == "K9" else "experience"              # K9's OJT moves after this step
    assert (section, f"• {duty}", False) in lines
    assert not any(line.startswith("• •") for _, line, _ in lines)        # one mark, never two
    assert not any(line.startswith("•") for section, line, _ in lines if section in ("header", "personal"))


def test_contact_icons_in_the_header_are_no_bullets_and_private_use_bullets_are():
    raw, *_ = extract_api._read_text("resume.pdf", K_FIXTURES["K5"][2]())
    assert "" in raw and "☎" in raw                              # the PDF really holds them
    lines = lines_of("K5")
    assert [line for section, line, _ in lines if section == "header"] == [
        "ELENA P. RAMOS", "0921 555 0505", "elena.ramos@example.com"]
    assert ("skills", "• Product knowledge", False) in lines


def test_a_word_bulleted_list_gets_marks_and_a_numbered_list_does_not():
    data = K_FIXTURES["K4"][2]()
    with _open(data) as archive:
        assert _bullet_lists(archive) == {("1", "0")}                      # numFmt "bullet" only
    lines = [line for _, line, _ in section_lines(docx_section_blocks(data))]
    assert "• Counted stocks every week" in lines and "• Forklift operation" in lines
    assert "Forklift Safety Seminar, 2021" in lines                         # numbered: no mark


def test_bullet_marks_never_change_a_matching_phrase():
    for duty in OWNER_DUTIES:
        assert _lines(f"• {duty}") == _lines(duty)
        assert _lines(f"• {duty}", split_commas=True) == _lines(duty, split_commas=True)


# ------------------------------------------------------------------ 2. duty lines and the employer guard
@pytest.mark.parametrize("line, company", [
    ("United Supermarket", True), ("Kabayan Mart, Malolos", True), ("SM Hypermarket", True),
    ("Bank of the Philippine Islands", True), ("KABAYAN MART", True),
    ("Maintained store cleanliness", False), ("Restocked store shelves", False), ("Cleaned food area", False),
    ("Managed bank deposits", False), ("kabayan mart", False), ("Handling Store Deliveries", False),
    ("Responsible for the Store", False),
])
def test_a_company_word_is_evidence_only_on_a_line_that_looks_like_a_name(line, company):
    assert names_company(line) is company


@pytest.mark.parametrize("line, any_form, past", [
    ("Assisted customers", True, True), ("Assists customers", True, False), ("Assisting customers", True, False),
    ("Managed bank deposits", True, True), ("Responsible for the cash", True, True), ("In charge of the stockroom", True, False),
    ("Kept the store clean", True, True), ("Sold load and snacks", True, True),
    ("Receiving Clerk", True, False), ("Cleaning Staff", True, False), ("Cashier", False, False), ("Store Crew", False, False),
])
def test_duty_verbs_with_their_forms(line, any_form, past):
    assert starts_with_duty(line) is any_form
    assert starts_with_duty(line, past_only=True) is past


def test_the_duty_verbs_include_the_owner_examples():
    assert {"assist", "maintain", "manage", "handle", "clean", "restock", "prepare"} <= set(DUTY_VERBS)
    assert looks_like_name("United Supermarket") and not looks_like_name("Restocked Store Shelves")


def test_the_owner_duties_are_never_a_title_an_employer_or_a_job():
    text = "\n".join(["Cashier", "Kabayan Mart", "February 2021 - January 2024", *OWNER_DUTIES[:4], "Bagger",
                      "United Supermarket", "March 2019 - January 2021", *OWNER_DUTIES[4:]])
    assert heads(text) == [("Cashier", "Kabayan Mart", "2021-02", "2024-01"),
                           ("Bagger", "United Supermarket", "2019-03", "2021-01")]
    assert extract_work_history(text)[1]["duties"] == "\n".join(OWNER_DUTIES[4:])


@pytest.mark.parametrize("section", ["education", "other"])
@pytest.mark.parametrize("duty", OWNER_DUTIES[4:])
def test_internship_words_inside_the_owner_duties_never_start_a_job_or_move(section, duty):
    assert not internship_entry([duty, "January 2024 - March 2024"], 0)
    assert move_internships({section: f"Bulacan State University\n{duty}"}) == {
        section: f"Bulacan State University\n{duty}"}


def test_a_comma_alone_is_no_company_but_a_company_name_after_it_is():
    assert not internship_entry(["OJT, scheduling and payroll"], 0)
    assert internship_entry(["OJT, Kabayan Mart"], 0)


# ------------------------------------------------------------------ 3. entry shapes
def test_the_ojt_entry_in_three_lines_moves_and_reads_whole():
    education = ("Bulacan State University\nIntern\nKabayan Mart, Malolos\nJune 2023 - August 2023\n"
                 "• Assisted the cashiers")
    moved = move_internships({"education": education, "experience": "Store Crew - ClayGo\nSeptember 2023 - Present"})
    assert moved["education"] == "Bulacan State University"
    assert moved["experience"].endswith("Intern\nKabayan Mart, Malolos\nJune 2023 - August 2023\n• Assisted the cashiers")
    assert heads(moved["experience"])[1] == ("Intern", "Kabayan Mart, Malolos", "2023-06", "2023-08")


@pytest.mark.parametrize("text, expected", [
    ("Kabayan Mart\n2016 - 2018\nSorted the deliveries", [("", "Kabayan Mart", "2016-01", "2017-12")]),
    ("Kabayan Mart\nJune 2021 - May 2024\nCashier\n- Handled cash", [("Cashier", "Kabayan Mart", "2021-06", "2024-05")]),
    ("June 2021 - May 2024\nCashier\nKabayan Mart\n- Handled cash", [("Cashier", "Kabayan Mart", "2021-06", "2024-05")]),
    ("June 2021 - May 2024\nKabayan Mart\nCashier\n- Handled cash", [("Cashier", "Kabayan Mart", "2021-06", "2024-05")]),
    # the line right above another job's dates belongs to that job
    ("Kabayan Mart\n2016 - 2018\nCashier\n2018 - 2020", [("", "Kabayan Mart", "2016-01", "2017-12"),
                                                         ("Cashier", "", "2018-01", "2019-12")]),
    ("Work Immersion\nJanuary 2020 - March 2020\nCashier - Kabayan Mart\nJanuary 2022 - May 2024",
     [("Work Immersion", "", "2020-01", "2020-03"), ("Cashier", "Kabayan Mart", "2022-01", "2024-05")]),
])
def test_a_lone_company_line_and_dates_first(text, expected):
    assert heads(text) == expected


# ------------------------------------------------------------------ 4. columns and pages
@pytest.mark.parametrize("key", ["K6", "K7"])
def test_references_and_skills_side_by_side_are_no_unclear_columns(key):
    _, filename, build, _, _ = K_FIXTURES[key]
    raw, *_, blocks = extract_api._read_text(filename, build())
    rows: dict = {}
    section_lines(blocks, rows)
    assert interleaved(blocks) is True                                  # rows do mix two text blocks ...
    assert interleaved(blocks, rows) is False                           # ... under REFERENCES / SKILLS only
    assert read_sections(todays_sections(raw), raw, blocks)[1] == "canonical"


def _block(rows: list[list[str]], number: int, **extra) -> dict:
    return {"rows": [[{"text": text, "block": number + k, "box": (0, 0, 1, 1)} for k, text in enumerate(row)]
                     for row in rows], "lead": False, "page": 0, "column": None, **extra}


def test_side_by_side_blocks_holding_dates_or_another_heading_stay_unclear():
    skills = [["SKILLS"], ["Cash handling", "Inventory"], ["Customer service", "Packing"], ["POS system", "Filing"]]
    assert interleaved([_block(skills, 1)], {}) is True
    rows: dict = {}
    blocks = [_block(skills, 1)]
    for row in blocks[0]["rows"][1:]:
        row[0]["block"], row[1]["block"] = 1, 2
    blocks[0]["rows"][0][0]["block"] = 1
    section_lines(blocks, rows)
    assert interleaved(blocks, rows) is False
    blocks[0]["rows"][3][1]["text"] = "Jan 2020 - Dec 2021"                # a date in the region: unclear
    blocks[0]["rows"][2][1]["text"] = "Cashier"
    assert interleaved(blocks, rows) is True
    blocks[0]["rows"][3][1]["text"] = "EDUCATION"                          # another heading: unclear
    assert interleaved(blocks, rows) is True


def test_a_plain_page_2_continues_the_main_column_not_the_sidebar():
    main = {"rows": [[{"text": "WORK EXPERIENCE"}], [{"text": "Cashier - Kabayan Mart"}], [{"text": "June 2021 - May 2024"}],
                     [{"text": "- Handled cash and card payments at the counter"}]], "lead": False, "page": 0, "column": "right"}
    sidebar = {"rows": [[{"text": "SKILLS"}], [{"text": "Cash handling"}]], "lead": False, "page": 0, "column": "left"}
    page_2 = {"rows": [[{"text": "- Balanced the cash drawer"}]], "lead": False, "page": 1, "column": None}
    assert section_lines([main, sidebar, page_2])[-1] == ("experience", "- Balanced the cash drawer", False)
    assert section_lines([main, sidebar, page_2 | {"page": 0}])[-1][0] == "skills"   # same page: as before
    lines = lines_of("K8")
    assert ("experience", "• Kept the bagging area clean", False) in lines
    assert ("education", "Bulacan State University", False) in lines


# ------------------------------------------------------------------ 5. dates
TODAY = dt.date(2026, 12, 21)


@pytest.mark.parametrize("dates, start, end, years", [
    ("Febuary 2020 - March 2021", "2020-02", "2021-03", 1.2),
    ("Feburary 2020 - March 2021", "2020-02", "2021-03", 1.2),
    ("Febrary 2020 - March 2021", "2020-02", "2021-03", 1.2),
    ("Janaury 2020 - Januray 2021", "2020-01", "2021-01", 1.1),
    ("Setember 2019 - Septmber 2020", "2019-09", "2020-09", 1.1),
    ("Novemeber 2019 - Decemeber 2020", "2019-11", "2020-12", 1.2),
    ("Marso 2017 - Mayo 2017", "2017-03", "2017-05", 0.2),
    ("January - March 2024", "2024-01", "2024-03", 0.2),
    ("November - February 2024", "", "2024-02", 0.0),            # the first month is later: the start stays blank
    ("January 5, 2020 - March 3, 2021", "2020-01", "2021-03", 1.2),
    ("5 January 2020 - 3 March 2021", "2020-01", "2021-03", 1.2),
    ("Jan, 2020 - Dec, 2020", "2020-01", "2020-12", 1.0),
    ("01/05/2020 - 03/03/2021", "2020-01", "2021-03", 1.2),       # month first
    ("25/04/2022 - 30/06/2022", "2022-04", "2022-06", 0.2),       # day first: the first number is over 12
    ("Jul 2023 - Presently", "2023-07", None, 3.5),
    ("Jan 2023 - Currently", "2023-01", None, 4.0),
    ("Jan 20 - Dec 21", "", "", 0.0),                             # still unclear: blank
])
def test_date_forms_read_the_same_in_the_work_history_and_the_years(dates, start, end, years):
    assert heads(f"Cashier\n{dates}\n- Handled cash") == [("Cashier", "", start, end)]   # no "ly" title
    # on the title's line: the same, except an unclear range (only the whole line or the item after " | ", item 90)
    assert heads(f"Cashier {dates}") == ([("Cashier", "", start, end)] if start or end else [])
    assert total_years(find_date_ranges(dates), TODAY) == years
    if start and end:
        months = (int(end[:4]) * 12 + int(end[5:])) - (int(start[:4]) * 12 + int(start[5:])) + 1
        assert round(months / 12, 1) == years


@pytest.mark.parametrize("text", ["Mart 2019 - 2021", "Mary 2019 - 2021", "Mayor 2019 - 2021", "13/13/2020 - 01/01/2021"])
def test_no_new_form_reads_a_non_month(text):
    starts = [job[2] for job in heads(f"Cashier\n{text}")]
    assert starts in ([], ["2019-01"])                             # the years alone, never a month from the word


# ------------------------------------------------------------------ 6. K1–K12 and all 54 fixtures
def test_the_k_fixtures():
    assert list(K_FIXTURES) == [f"K{n}" for n in range(1, 13)] and set(K_EXPECTED) == set(K_FIXTURES)
    assert len(WITH_K) == 54 and len(EVERY_FIXTURE) == 42
    assert len(BULLETED) >= 6 and {WITH_K[key][1] for key in K_FIXTURES} == {"resume.pdf", "resume.docx"}


@pytest.mark.parametrize("key", list(K_FIXTURES))
def test_every_k_fixture_reads_canonically(key):
    _, filename, build, _, _ = K_FIXTURES[key]
    raw, _, source, _, _, _, blocks = extract_api._read_text(filename, build())
    assert read_sections(split_sections(raw), raw, blocks, docx=source == "docx")[1] == "canonical"


K_BLANKS = {("K11", 3, "start"), ("K12", 6, "start"), ("K12", 6, "end")}   # "November - February", "Jan 20 - Dec 21"


@pytest.mark.parametrize("key", list(K_FIXTURES))
def test_k_fields_are_read_as_a_careful_reader_would(key):
    body = body_of(key)
    want_chips, want_jobs = K_EXPECTED[key]
    assert sorted(_lines(body["sections"].get("skills", ""), split_commas=True)) == sorted(want_chips)
    pairs, extra = pair_jobs(want_jobs, [(j["title"], j["employer"], j["start"], j["end"]) for j in body["workHistory"]])
    assert extra == 0
    for n, (want, job) in enumerate(pairs):
        for i, field in enumerate(("title", "employer", "start", "end")):
            assert job[i] == ("" if (key, n, field) in K_BLANKS else want[i]), (key, n, field)


# fixture: ((Cashier skills, experience, experienced total, first-time total), (Store Crew ...)), Stop 2b
K_SCORES = {
    "K1": ((67.34, 61.06, 64.2, 67.34), (29.93, 44.31, 37.12, 29.93)),
    "K2": ((67.34, 61.06, 64.2, 67.34), (30.29, 44.31, 37.3, 30.29)),
    "K3": ((31.31, 46.37, 38.84, 31.31), (43.87, 55.21, 49.54, 43.87)),
    "K4": ((29.93, 42.02, 35.97, 29.93), (41.29, 38.95, 40.12, 41.29)),
    "K5": ((67.34, 61.06, 64.2, 67.34), (29.93, 53.45, 41.69, 29.93)),
    "K6": ((67.34, 58.8, 63.07, 67.34), (29.93, 50.38, 40.15, 29.93)),
    "K7": ((67.34, 25.65, 46.5, 67.34), (48.55, 36.05, 42.3, 48.55)),
    "K8": ((67.34, 58.8, 63.07, 67.34), (43.31, 50.38, 46.84, 43.31)),
    "K9": ((67.34, 58.29, 62.82, 67.34), (35.29, 48.4, 41.85, 35.29)),
    "K10": ((67.34, 61.06, 64.2, 67.34), (37.77, 44.31, 41.04, 37.77)),
    "K11": ((67.34, 61.06, 64.2, 67.34), (35.29, 55.21, 45.25, 35.29)),
    "K12": ((59.5, 58.8, 59.15, 59.5), (41.8, 50.38, 46.09, 41.8)),
}
# against 1.5.0 (measured at Stop 2b): only K9's Store Crew experienced total moves over the threshold (35.67 -> 41.85,
# the OJT under Education now counts as experience); every other K total is the same as 1.5.0's
K_NOW_ELIGIBLE = {("K9", 1, "experienced")}


def test_the_k_score_table_and_its_one_eligibility_change():
    assert list(K_SCORES) == list(K_FIXTURES)
    assert all(K_SCORES[key][job][2] >= THRESHOLD for key, job, _ in K_NOW_ELIGIBLE)


@pytest.mark.parametrize("key", list(K_FIXTURES))
def test_k_scores_against_the_seed_jobs(key, real_model):  # noqa: F811
    sections = body_of(key)["sections"]
    for n, job in enumerate(SEED_JOBS.values()):
        experienced, first = (client.post("/match", json={"resume": {"sections": sections}, "job": job, "weights": w},
                                          headers=HEADERS).json()
                              for w in ({"skills": 0.5, "experience": 0.5}, {"skills": 1, "experience": 0}))
        assert (experienced["scores"]["skills"], experienced["scores"]["experience"], experienced["matchScore"],
                first["matchScore"]) == K_SCORES[key][n]


@pytest.mark.parametrize("key", [pytest.param(key, marks=needs_tesseract) if WITH_K[key][3] else key for key in WITH_K])
def test_no_duty_is_ever_a_title_or_an_employer(key):
    """Over all 54 fixtures (owner, Stop 2b): no title or employer starts with a duty verb or a bullet, and none is one
    of the owner's duty lines."""
    for job in body_of(key)["workHistory"]:
        for value in (job["title"], job["employer"]):
            assert not starts_with_duty(value), (key, "duty")
            assert value not in OWNER_DUTIES and not value.startswith(("•", "-", "\xb7")), (key, "duty")
