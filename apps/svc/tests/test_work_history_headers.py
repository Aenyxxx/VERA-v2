"""Item 90 fix diff (owner, Dec 22, 2026): EXT-07's header lines. Made-up fixtures only.

1. Company endings: "Inc.", "Corp.", "Co.", "Ltd.", "Company." end a name, not a sentence; ", Inc." never splits a name.
2. Place lines above the dates ("Quezon City", "Malolos, Bulacan", "Makati City, Metro Manila", "Brgy. ...", by
   regex.py's address rules) are never a title or an employer: skipped, kept in the duties. An unknown "Town, Something"
   is a place when a job word or a company is in the lines above it; otherwise the title stays blank.
3. Job titles that hold a company word ("Bank Teller", "Store Keeper", ...): EXT-07's own TITLE_WORDS, on top of
   regex.JOB_WORDS, which the profile reads and which is unchanged.
4. Bulleted job lines ("• Cashier - SM (Jan 2020 - Dec 2021)") are jobs without the bullet; a bulleted sentence or a
   duty-verb line that mentions dates ("• Promoted in March 2021 - June 2021 as team leader") starts no job.
L1–L8 (tests/resume_fixtures.py L_FIXTURES, each example as a PDF with "•" glyphs and as a DOCX with "•" typed); over
all 62 fixtures (42 + K1–K12 + L1–L8): no title or employer starts with a bullet, is a place, or is only an ending.
"""
import pytest
from fastapi.testclient import TestClient

import app.api.extract as extract_api
from app.extractors.canonical_sections import read_sections
from app.extractors.regex import JOB_WORDS
from app.extractors.sections import split_sections
from app.extractors.work_history import _location, _short, _town, extract_work_history
from app.extractors.work_words import DUTY_PAST, TITLE_WORDS, starts_with_duty
from app.main import app
from tests.conftest import TEST_INTERNAL_KEY
from tests.resume_fixtures import FIXED_TODAY, L_EXPECTED, L_FIXTURES, L_PLACES, WITH_L, fixed_today, pair_jobs
from tests.test_ocr import needs_tesseract

client = TestClient(app)
HEADERS = {"X-Internal-Key": TEST_INTERNAL_KEY}
DATES = "June 2021 - May 2024\n• Handled cash"
_bodies: dict = {}


def heads(text: str) -> list[tuple]:
    return [(e["title"], e["employer"], e["start"], e["end"]) for e in extract_work_history(text)]


def body_of(key: str) -> dict:
    if key not in _bodies:
        _, filename, build, _, _ = WITH_L[key]
        with fixed_today(FIXED_TODAY):
            response = client.post("/extract", files={"file": (filename, build(), "application/octet-stream")},
                                   headers=HEADERS)
        assert response.status_code == 200, response.status_code
        _bodies[key] = response.json()
    return _bodies[key]


# ------------------------------------------------------------------ 1. company endings
@pytest.mark.parametrize("header, title, employer", [
    ("Cashier\nPuregold Price Club, Inc.", "Cashier", "Puregold Price Club, Inc."),
    ("Kabayan Mart Inc.\nCashier", "Cashier", "Kabayan Mart Inc."),
    ("Data Encoder\nABC Trading Corp.", "Data Encoder", "ABC Trading Corp."),
    ("Cashier - Puregold Price Club, Inc.", "Cashier", "Puregold Price Club, Inc."),
    ("Kabayan Mart, Inc. - Cashier", "Cashier", "Kabayan Mart, Inc."),
    ("Bagger\nClayGo Trading Co.", "Bagger", "ClayGo Trading Co."),
    ("Store Crew\nUnited Retail Ltd.", "Store Crew", "United Retail Ltd."),
    ("Cashier\nThe Kabayan Mart Company.", "Cashier", "The Kabayan Mart Company."),
])
def test_a_company_ending_is_no_sentence_and_never_splits_a_name(header, title, employer):
    assert heads(f"{header}\n{DATES}") == [(title, employer, "2021-06", "2024-05")]


def test_short_takes_a_company_ending_but_still_refuses_a_sentence():
    assert _short("ABC Trading Corp.") and _short("Puregold Price Club, Inc.") and _short("Kabayan Mart Co.")
    assert not _short("Handled the cash.") and not _short("Cleaned the aisles every day.")


# ------------------------------------------------------------------ 2. place lines above the dates
@pytest.mark.parametrize("header, place, title, employer", [
    ("Cashier\nKabayan Mart", "Quezon City", "Cashier", "Kabayan Mart"),
    ("Cashier - Kabayan Mart", "Malolos, Bulacan", "Cashier", "Kabayan Mart"),
    ("Bagger\nClayGo", "Makati City, Metro Manila", "Bagger", "ClayGo"),
    ("Utility Staff - Kabayan Mart", "Brgy. San Jose, Malolos", "Utility Staff", "Kabayan Mart"),
    ("Store Crew - United Supermarket", "San Rafael, Talavera", "Store Crew", "United Supermarket"),  # unknown, evidence
    ("Kabayan Mart", "Quezon City", "", "Kabayan Mart"),                                          # a lone company line
])
def test_a_place_line_above_the_dates_is_skipped_and_kept_in_the_duties(header, place, title, employer):
    jobs = extract_work_history(f"{header}\n{place}\n{DATES}")
    assert [(j["title"], j["employer"]) for j in jobs] == [(title, employer)]
    assert jobs[0]["duties"] == f"{place}\nHandled cash"


def test_a_place_line_in_the_second_job_after_bulleted_duties():
    text = (f"Bagger - ClayGo\nJanuary 2019 - May 2021\n• Packed groceries\n• Carried bags\n"
            f"Cashier - Kabayan Mart\nMalolos, Bulacan\n{DATES}")
    jobs = extract_work_history(text)
    assert [(j["title"], j["employer"], j["duties"]) for j in jobs] == [
        ("Bagger", "ClayGo", "Packed groceries\nCarried bags"),
        ("Cashier", "Kabayan Mart", "Malolos, Bulacan\nHandled cash")]


@pytest.mark.parametrize("text", [f"San Rafael, Talavera\n{DATES}", f"• Packed groceries\nSan Rafael, Talavera\n{DATES}"])
def test_an_unknown_town_line_without_evidence_leaves_the_title_blank(text):
    assert [job[:2] for job in heads(text)][-1] == ("", "")


@pytest.mark.parametrize("line, place", [
    ("Quezon City", True), ("Malolos, Bulacan", True), ("Makati City, Metro Manila", True),
    ("Brgy. San Jose, Malolos", True), ("Kabayan Mart, Malolos", False), ("Cashier, Quezon City", False),
    ("SM Supermarket", False), ("Cashier", False),
])
def test_a_place_is_known_by_the_address_rules_of_regex_py(line, place):
    assert _location(line) is place


def test_the_town_shape():
    assert _town("San Rafael, Talavera") and not _town("Kabayan Mart, Malolos") and not _town("Cashier, Talavera")
    assert not _town("San Rafael") and not _town("handled cash, and receipts")


# ------------------------------------------------------------------ 3. titles that hold a company word
OWNER_TITLES = ["Food Attendant", "Bank Teller", "Hotel Receptionist", "Store Keeper", "School Teacher", "Market Vendor",
                "Pharmacy Aide", "Logistics Coordinator", "Shop Attendant", "Food Handler", "Department Head"]
WORKED_BEFORE = {"Food Attendant", "Hotel Receptionist", "School Teacher", "Logistics Coordinator", "Shop Attendant"}


@pytest.mark.parametrize("title", OWNER_TITLES)
def test_a_title_that_holds_a_company_word_is_the_title_in_every_order(title):
    assert heads(f"{title}\nKabayan Mart\n{DATES}")[0][:2] == (title, "Kabayan Mart")
    assert heads(f"Kabayan Mart\n{title}\n{DATES}")[0][:2] == (title, "Kabayan Mart")
    assert heads(f"{title} - Kabayan Mart\n{DATES}")[0][:2] == (title, "Kabayan Mart")
    assert heads(f"{title}\n{DATES}")[0][:2] == (title, "")                       # alone: a title, never an employer


def test_which_owner_titles_the_profile_job_words_already_read():
    """regex.JOB_WORDS (the profile's list) is unchanged; 5 of the 11 titles worked with it alone, the other 6 need
    EXT-07's own TITLE_WORDS."""
    has_job_word = {title for title in OWNER_TITLES if any(word.lower() in JOB_WORDS for word in title.split())}
    assert has_job_word == WORKED_BEFORE
    for word in ("teller", "keeper", "vendor", "aide", "handler", "head"):
        assert word not in JOB_WORDS and word in TITLE_WORDS


def test_the_title_words_are_the_owner_list():
    assert TITLE_WORDS == (
        "attendant", "teller", "receptionist", "keeper", "teacher", "vendor", "aide", "coordinator", "handler", "head",
        "leader", "officer", "technician", "mechanic", "electrician", "carpenter", "welder", "plumber", "guard", "nurse",
        "caregiver", "cook", "chef", "baker", "waitress", "housekeeper", "cleaner", "rider", "courier", "secretary",
        "accountant", "bookkeeper", "engineer", "programmer", "agent", "representative", "specialist", "analyst",
        "trainer", "tutor", "packer", "picker", "checker", "dispatcher", "stockman", "salesman", "saleslady", "laborer",
        "utility")


# ------------------------------------------------------------------ 4. bulleted job lines and dated duty lines
def test_a_bulleted_job_line_is_a_job_without_the_bullet():
    assert heads("• Cashier - SM (Jan 2020 - Dec 2021)\n• Handled cash") == [("Cashier", "SM", "2020-01", "2021-12")]
    assert heads("- Cashier - SM (Jan 2020 - Dec 2021)") == [("Cashier", "SM", "2020-01", "2021-12")]


@pytest.mark.parametrize("duty", [
    "• Promoted in March 2021 - June 2021 as team leader",
    "Promoted in March 2021 - June 2021 as team leader",
    "Transferred in May 2019 - June 2019 to the Malolos branch",
    "• Awarded best cashier in January 2021 - March 2021",
    "Completed the inventory audit from Jan 2021 - Mar 2021",
    "• Participated in the sale from Jan 2021 - Mar 2021",
    "• Covered the night shift of the store from Jan 2021 - Mar 2021 for two months",   # a bulleted sentence
])
def test_a_duty_line_with_dates_starts_no_job_and_stays_a_duty(duty):
    jobs = extract_work_history(f"Cashier - SM\nJan 2019 - Dec 2021\n{duty}\n• Handled cash")
    assert [(j["title"], j["employer"], j["start"], j["end"]) for j in jobs] == [("Cashier", "SM", "2019-01", "2021-12")]
    assert jobs[0]["duties"].split("\n")[0] == duty.lstrip("• ")


@pytest.mark.parametrize("line, job", [
    ("Receiving Clerk - ABC Trading | Jan 2020 - Dec 2021", ("Receiving Clerk", "ABC Trading", "2020-01", "2021-12")),
    ("Cleaning Staff (Jan 2020 - Dec 2021)", ("Cleaning Staff", "", "2020-01", "2021-12")),
    ("Lead Cashier - SM, Jan 2020 - Dec 2021", ("Lead Cashier", "SM", "2020-01", "2021-12")),
    ("Support Staff | 2019 - 2021", ("Support Staff", "", "2019-01", "2020-12")),
    ("Training Officer - ABC Trading 2019 - 2021", ("Training Officer", "ABC Trading", "2019-01", "2020-12")),
    ("Packing Staff Jan 2020 - Dec 2021", ("Packing Staff", "", "2020-01", "2021-12")),
    ("Record Clerk 2019-2021", ("Record Clerk", "", "2019-01", "2020-12")),
    ("Work Immersion - ClayGo January 2020 - March 2020", ("Work Immersion", "ClayGo", "2020-01", "2020-03")),  # owner Q4
])
def test_a_dated_job_line_whose_title_starts_like_a_verb_is_still_a_job(line, job):
    """Owner (fix diff, change A): only a PAST-tense duty verb makes a dated line a duty; "Receiving", "Cleaning",
    "Lead", "Support", "Training", "Packing", "Record" and "Work" start job titles."""
    assert heads(f"{line}\n• Handled cash") == [job]


@pytest.mark.parametrize("header", ["Cashier\nSM City Marilao", "Cashier - SM City Marilao"])
def test_sm_city_is_a_company_not_a_place(header):
    """Owner (fix diff, change B): "sm city" is a company word; "Quezon City" stays a place."""
    assert heads(f"{header}\n{DATES}") == [("Cashier", "SM City Marilao", "2021-06", "2024-05")]
    assert not _location("SM City Marilao") and _location("Quezon City")


def test_the_new_duty_verbs():
    assert {"promoted", "transferred", "awarded", "completed", "participated"} <= DUTY_PAST
    assert all(starts_with_duty(word) for word in ("Promoting", "Transfers", "Awards", "Completing", "Participates"))


# ------------------------------------------------------------------ L1–L8 and all 62 fixtures
def test_the_l_fixtures():
    assert list(L_FIXTURES) == [f"L{n}" for n in range(1, 9)] and set(L_EXPECTED) == set(L_FIXTURES)
    assert [L_FIXTURES[key][1] for key in L_FIXTURES] == ["resume.pdf", "resume.docx"] * 4
    assert len(WITH_L) == 62


@pytest.mark.parametrize("key", list(L_FIXTURES))
def test_every_l_fixture_reads_canonically_and_as_a_careful_reader_would(key):
    _, filename, build, _, _ = L_FIXTURES[key]
    raw, _, source, _, _, _, blocks = extract_api._read_text(filename, build())
    assert read_sections(split_sections(raw), raw, blocks, docx=source == "docx")[1] == "canonical"
    body = body_of(key)
    pairs, extra = pair_jobs(L_EXPECTED[key][1], [(j["title"], j["employer"], j["start"], j["end"])
                                                  for j in body["workHistory"]])
    assert extra == 0 and all(job == want for want, job in pairs), key


@pytest.mark.parametrize("key", ["L3", "L4"])
def test_the_place_lines_of_l3_and_l4_stay_in_their_duties(key):
    duties = [job["duties"].split("\n")[0] for job in body_of(key)["workHistory"]]
    assert duties == list(L_PLACES)


ALL_KEYS = [pytest.param(key, marks=needs_tesseract) if WITH_L[key][3] else key for key in WITH_L]


@pytest.mark.parametrize("key", ALL_KEYS)
def test_no_title_or_employer_starts_with_a_bullet(key):
    for job in body_of(key)["workHistory"]:
        for value in (job["title"], job["employer"]):
            assert not value.startswith(("•", "\xb7", "-", "*", "▪", "●", "◦", "")), key


@pytest.mark.parametrize("key", ALL_KEYS)
def test_no_title_or_employer_is_a_place_or_only_a_company_ending(key):
    for job in body_of(key)["workHistory"]:
        for value in (job["title"], job["employer"]):
            assert not _location(value) and not _town(value), key
            assert value.strip(" .,").lower() not in ("inc", "corp", "co", "ltd", "llc", "company", "corporation"), key
