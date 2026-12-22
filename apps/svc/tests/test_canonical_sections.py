"""Item 90 (item 83 Part C, Phase 2): EXT-08, the matching sections from the canonical text. Made-up fixtures only.

1. Nothing is lost, on all 42 fixtures (F1–F7, G1–G9, H1–H10, J1–J16): every word and every other visible character of
   rawText is in the canonical reading the same number of times (J12's nested DOCX table, read twice by EXT-06, is the
   one listed exception: 4 lines).
2. Which reading each fixture uses: the canonical text, or today's reading for J15 and J16 (columns unclear). Stop 2b:
   G9's references (a label | value table under REFERENCES, no dates) are no unclear columns any more.
3. Every fixture that changes on purpose has its new sections, jobs, years and warnings written out here; the scores of
   all 42 fixtures against the seed jobs are the table the owner approved (Dec 22, 2026).
4. Fallbacks: a lost word, unclear columns, an error (the log names the reason or the error class only, rule 9).
5. The rules: same column across pages, job rows, headings, skill separators and labels, internship / OJT moves, work
   immersion, nested DOCX tables.
"""
import logging
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import app.api.extract as extract_api
from app.cleaners.text import normalize_whitespace
from app.extractors import canonical_sections as cs
from app.extractors.canonical_sections import (
    docx_section_blocks,
    interleaved,
    move_internships,
    nothing_lost,
    read_sections,
    section_lines,
    split_skill_lines,
)
from app.extractors.sections import split_sections
from app.extractors.work_words import SKILL_LABELS, SKILL_LEADS
from app.main import app
from app.matchers.algorithm import _lines
from app.standardizers.resume import standardize_text
from tests.conftest import TEST_INTERNAL_KEY
from tests.resume_fixtures import (
    EVERY_FIXTURE, EXPECTED, FIXED_TODAY, J_FIXTURES, cells, docx, fixed_today, p, pair_jobs, placed_pdf, table, text_pdf,
)
from tests.test_ocr import needs_tesseract
from tests.test_similarity import real_model  # noqa: F401 (a pytest fixture)

client = TestClient(app)
HEADERS = {"X-Internal-Key": TEST_INTERNAL_KEY}
FALLBACK = {"J15", "J16"}                             # columns unclear: today's reading is used (and is right)
NESTED = {"J12": 4}                                   # DOCX lines EXT-06 reads twice (the listed exception)

_bodies: dict = {}
_readings: dict = {}


def fixture_param(key: str):
    return pytest.param(key, marks=needs_tesseract) if EVERY_FIXTURE[key][3] else key


ALL_KEYS = [fixture_param(key) for key in EVERY_FIXTURE]


def body_of(key: str) -> dict:
    """The /extract response of a fixture (today fixed at 2026-12-21), read once."""
    if key not in _bodies:
        _, filename, build, _, _ = EVERY_FIXTURE[key]
        with fixed_today(FIXED_TODAY):
            response = client.post("/extract", files={"file": (filename, build(), "application/octet-stream")},
                                   headers=HEADERS)
        assert response.status_code == 200, response.status_code
        _bodies[key] = response.json()
    return _bodies[key]


def reading_of(key: str) -> tuple[str, list | None, str]:
    """(rawText, EXT-08's blocks, source) of a fixture, read once."""
    if key not in _readings:
        _, filename, build, _, _ = EVERY_FIXTURE[key]
        raw, _, source, _, _, _, blocks = extract_api._read_text(filename, build())
        _readings[key] = (raw, blocks, source)
    return _readings[key]


def todays_sections(raw: str) -> dict:
    """The reader's sections (EXT-02 + EXT-03), as /extract read them before item 90."""
    return split_sections(standardize_text(normalize_whitespace(raw)))


def jobs_of(body: dict) -> list[tuple]:
    return [(j["title"], j["employer"], j["start"], j["end"], j["duties"]) for j in body["workHistory"]]


# ------------------------------------------------------------------ 1. nothing lost, on all 42 fixtures
def test_the_fixtures_are_f_g_h_and_j1_to_j16():
    assert len(EVERY_FIXTURE) == 42
    assert list(J_FIXTURES) == [f"J{n}" for n in range(1, 17)]
    assert set(EXPECTED) == set(EVERY_FIXTURE)


@pytest.mark.parametrize("key", ALL_KEYS)
def test_nothing_is_lost(key):
    raw, blocks, source = reading_of(key)
    assert blocks is not None
    check = nothing_lost(raw, section_lines(blocks), blocks, docx=source == "docx")
    assert check == {"ok": True, "nested": NESTED.get(key, 0), "reason": ""}


@pytest.mark.parametrize("key", ALL_KEYS)
def test_the_reading_each_fixture_uses(key):
    raw, blocks, source = reading_of(key)
    sections, reading = read_sections(todays_sections(raw), raw, blocks, docx=source == "docx")
    assert reading == ("today: columns unclear" if key in FALLBACK else "canonical")
    assert body_of(key)["sections"] == sections


def test_a_lost_character_is_seen():
    """Words alone are not enough: "C++" read as "C" loses two "+"."""
    assert nothing_lost("C++, Java", [("skills", "C, Java", False)], [], docx=False)["reason"] == "characters differ"
    assert nothing_lost("C++, Java", [("skills", "C++, Java", False)], [], docx=False)["ok"]
    assert nothing_lost("Cash handling", [("skills", "Cash", False)], [], docx=False)["reason"] == "words differ"


def test_icons_whitespace_and_letter_spacing_are_not_counted_as_lost():
    raw = "\u260e0917 555 0142  \u2022  M A R I A\nCash   handling"
    lines = [("header", "0917 555 0142 | MARIA", False), ("skills", "Cash handling", False)]
    assert nothing_lost(raw, lines, [], docx=False)["ok"]


# ------------------------------------------------------------------ 2. every fixture that changes on purpose
CHANGED_SECTIONS = {
    "F4": {"header": "RAMON\nDE GUZMAN III", "personal": "Tel: (02) 8123-4567\nMobile: +63-918-222-3344\nramon.dg@example.com\nAddress:\n21 Kalayaan Ave., Brgy. Pinyahan,\nQuezon City, Metro Manila 1100\nBirthdate: March 12, 1995\nSex: M\nHeight: 5'9''", "skills": "Stock counting\nInventory\nCustomer service", "experience": "Store Crew - ClayGo\nJune 2021 - May 2024\n- Arranged items on shelves\n- Counted stock every week\nSales Clerk - Metro Hypermarket\nJanuary 2018 - April 2021\n- Assisted customers on the sales floor", "education": "Senior High School - TVL Strand"},
    "G1": {"header": "ANGELICA MAE D. TORRES\nCustomer Service Representative", "summary": "Friendly and hardworking crew\nmember with three years in retail.", "personal": "0917 555 0142\nangelica.torres@example.com\nBlk 5 Lot 9, Brgy. Sto. Rosario,\nMalolos City, Bulacan", "skills": "Cash handling\nCustomer service\nInventory", "experience": "Sales Associate - Kabayan Mart\nMarch 2021 - June 2024\n- Assisted customers and handled cash\n- Counted stock every week", "education": "Malolos National High School\nSenior High School - ABM Strand"},
    "G2": {"header": "MARIA LOURDES S. PASCUAL\nSales Associate\nMobile: 0918 333 4455\nEmail: lourdes.pascual@example.com\nAddress: 7 Sampaguita St., Brgy. Malanday, Marikina City, Metro Manila 1805\nBirthday: 02/14/1997\nSex: Female\nHeight: 5'2\"", "experience": "Sales Associate - Marikina Shoe Center\nMay 2020 - April 2024\n- Assisted customers and handled cash payments", "education": "Bachelor of Science in Office Administration", "skills": "Customer service, Cash handling, Inventory"},
    "G3": {"header": "ROSALIE B. GARCIA\nCashier", "personal": "Date of Birth\nAugust 9, 1999\nSex\nFemale\nHeight\n155 cm\nCivil Status\nSingle\nMobile No.\n0919 876 5432\nEmail\nrosalie.garcia@example.com\nPresent Address\nPurok 2, Brgy. Lourdes, Angeles City, Pampanga", "experience": "Cashier - Kabayan Mart\nJuly 2021 - June 2024\n- Handled cash and card payments", "education": "Angeles University Foundation\nBachelor of Science in Hospitality Management", "skills": "Cash handling, Customer service, POS system"},
    "G4": {"header": "JOSE MARI L.\nAQUINO\nWarehouse Staff\n0920 444 5566 | jose.aquino@example.com", "summary": "To work in a warehouse where I can use my inventory skills.", "personal": "Birthday\n:\nJune 3, 1996\nGender\n:\nMale\nHeight\n:\n5'10\"\nCivil Status\n:\nSingle\nAddress\n:\n123 Mabini St., Brgy. San Roque, Tarlac City, Tarlac 2300", "experience": "Warehouse Staff - Northline Logistics\nJanuary 2020 - February 2024\n- Picked and packed orders\n- Counted inventory", "education": "Tarlac State University\nBachelor of Science in Industrial Technology", "skills": "Inventory, Forklift operation, Packing"},
    "G6": {"header": "Kevin John C. Lim\n(+63) 917 246 8101 | kevin.lim@example.com | Pasig City, Metro Manila", "summary": "Reliable store crew with four years in retail.", "experience": "Store Crew\nClayGo\nJan 2021 - Dec 2024\nArranged items on shelves and counted stock.", "education": "Rizal High School\nSenior High School, finished 2018", "skills": "Stock counting, Customer service, Inventory", "other": "English | Filipino"},
    "G7": {"header": "Carmela Joy V. Dizon\nBarista\n0928 135 7913 | carmela.dizon@example.com | Brgy. Pio del Pilar, Makati City", "summary": "Friendly barista who keeps the counter clean and fast.", "experience": "Barista - Kape Tayo\nFebruary 2022 - January 2025\n- Prepared drinks and handled cash payments", "education": "Lyceum of the Philippines University\nBachelor of Science in Hotel and Restaurant Management\n(undergraduate)", "skills": "Cash handling, Customer service, Drink preparation"},
    "G8": {"header": "RICARDO P. MANALO", "personal": "Date of Birth\n11/30/1994\nSex\nMale\nHeight\n5 ft 6in\nCivil Status\nMarried\nMobile No.\n0995 246 1357\nEmail\nricardo.manalo@example.com\nAddress\nLot 3, Brgy. Sta. Cruz, Lubao, Pampanga", "experience": "Warehouse Helper - Northline Logistics\nJune 2019 - May 2023\n- Loaded and unloaded deliveries", "education": "Lubao Vocational School\nTESDA NC II - Warehousing", "skills": "Inventory, Forklift operation"},
    "H1": {"header": "NATHANIEL B. ORTEGA\nWarehouse Associate", "summary": "Reliable warehouse associate with six years of experience in\nreceiving, storing and dispatching goods. Known for careful\nstock counts, safe forklift handling and a clean, orderly work\narea. Ready to work on rotating shifts and to train new\nteam members on the warehouse system and safety rules.", "experience": "Warehouse Associate - Kabayan Mart Distribution\nApril 2020 - March 2024\n- Received deliveries and checked them against the orders\n- Stored pallets with the forklift and kept the bin cards\n- Counted stock every week and reported the variances\nWarehouse Helper - Northline Logistics\nJune 2017 - March 2020\n- Loaded and unloaded trucks and sorted parcels by route\n- Kept the loading bay clean and the aisles clear", "education": "Bulacan State University\nBachelor of Science in Industrial Engineering", "personal": "0917 222 3141\nnathaniel.ortega@example.com\nAddress\nBlk 2 Lot 14, Brgy. Bancal,\nMeycauayan City, Bulacan 3020\nDate of Birth\nJan. 5, 1998\nSex\nMale\nHeight\n5'8\"", "skills": "Inventory\nForklift\nPacking"},
    "H2": {"header": "PATRICIA ANNE L. CRUZ\nCashier", "summary": "Friendly cashier with five years at busy supermarket counters.\nCounts the cash drawer to the centavo, keeps the line moving\nand treats every customer with patience and respect. Can\nopen and close the store and train new cashiers on the POS.", "experience": "Cashier - Kabayan Mart\nMay 2019 - April 2024\n- Processed cash and card payments and issued receipts\n- Balanced the cash drawer at the end of every shift\n- Helped customers find items and answered questions\nBagger - Kabayan Mart\nJune 2017 - April 2019\n- Packed groceries and carried them to the parking area", "education": "Taguig National High School\nSenior High School - ABM Strand", "skills": "Cash handling, POS system, Customer service", "personal": "Mobile\n0918 404 5566\nEmail\npatricia.cruz@example.com\nAddress\n88 Rizal St., Brgy. Wawa,\nTaguig City, Metro Manila 1630\nBirthday\n05-Mar-1999\nSex\nFemale"},
    "H3": {"header": "JOANNA MARIE C. VILLAR\nSales Associate", "personal": "Date of Birth\n:\n5th of January 1998\nSex\n:\nFemale\nHeight\n:\n5'4\"\nCivil Status\n:\nSingle\nMobile No.\n:\n0919 555 7788\nContact Person\n:\nMaria Santos\nContact Person No.\n:\n0918 111 2222\nEmergency Contact No.\n:\n0918 333 4444\nEmail\n:\njoanna.villar@example.com\nPresent Address\n:\nPurok 4, Brgy. Sindalan, City of San\nFernando, Pampanga 2000", "experience": "Sales Associate - Robinsons Department Store\nAugust 2020 - July 2024\n- Assisted customers on the sales floor and handled cash", "education": "Holy Angel University\nBachelor of Science in Business Administration", "skills": "Customer service, Cash handling, Inventory"},
    "H4": {"header": "ROMEO S. VALDEZ\nForklift Operator", "summary": "Hardworking forklift operator with five years in warehouses.", "experience": "Forklift Operator - Northline Logistics\nLocation: Makati City\nMarch 2019 - February 2024\n- Moved pallets and loaded trucks\nSupervisor: Engr. Paolo Reyes\nContact No.: 0917 000 0000\nStatus: Contractual", "skills": "Forklift operation, Inventory, Loading", "education": "Don Bosco Technical Institute\nTESDA NC II - Forklift Operation", "personal": "Mobile No.: 0920 777 1234\nEmail: romeo.valdez@example.com\nAddress: 9 Kalayaan St., Brgy. Pinagsama, Taguig City, Metro Manila 1630\nBirthday: April 2, 1994\nSex: Male\nHeight: 170 cm"},
    "H8": {"header": "Janine S. Velasco\n0917 864 2201 | janine.velasco@example.com | Mandaluyong City, Metro Manila", "summary": "Friendly store crew member with five years in retail.", "experience": "Store Crew\nMar 2021 - Feb 2024\nClayGo\nArranged items on shelves and counted stock.\nSales Clerk\nJun 2018 - Feb 2021\nMetro Hypermarket\nAssisted customers and kept the shelves full.", "education": "Mandaluyong High School\nSenior High School, finished 2018", "skills": "Stock counting, Customer service, Inventory", "other": "English | Filipino", "personal": "Date of birth\n12 March 1997\nGender\nFemale\nHeight\n158 cm"},
    "H10": {"header": "DANICA M. FLORES\nBarista", "experience": "Barista - Kape Tayo\nJune 2020 - May 2024\n- Prepared drinks and kept the counter clean\n-\nHandled cash\npayments", "education": "Holy Angel University\nBachelor of Science in Tourism", "skills": "Drink preparation, Cash handling", "personal": "0918 765 1100\ndanica.flores@example.com\nADDRESS\n21 Luna Street, Brgy. Tabun,\nAngeles City, Pampanga\nBIRTHDAY\nMarch 3, 1996\nSEX\nFemale"},
    "J1": {"header": "MARA T. LOPEZ\nCashier", "experience": "Cashier - Kabayan Mart\nJune 2021 - May 2024\n- Handled cash and card payments\n- Balanced the cash drawer every shift\nBagger - ClayGo\nJanuary 2019 - May 2021\n- Packed groceries for customers", "education": "Bulacan State University\nBachelor of Science in Business Administration", "personal": "0917 111 2020\nmara.lopez@example.com", "skills": "Cash handling\nCustomer service\nPOS system\nInventory"},
    "J2": {"header": "DANTE R. MORALES\nStore Crew", "experience": "Store Crew - ClayGo\nMarch 2022 - Present\n- Stocked and arranged items on shelves\n- Kept the store clean\nUtility Staff - Kabayan Mart\nJuly 2020 - February 2022\n- Cleaned the aisles and the stockroom", "education": "Bocaue National High School\nSenior High School - TVL Strand", "skills": "Stock counting\nShelf arrangement\nCustomer service", "other": "English, Filipino"},
    "J3": {"header": "IRENE D. CASTRO", "experience": "Cashier\n06/2021 - Present\nKabayan Mart\n- Processed cash and card payments\nSales Clerk\nJan 2020 to Mar 2021\nMetro Hypermarket\n- Assisted customers on the sales floor", "skills": "Cash handling, Customer service, POS system", "education": "Malolos National High School"},
    "J4": {"header": "LEA C. SANTOS", "experience": "Cashier, Kabayan Mart\n2019-2021\nHandled cash and gave correct change\nBagger, ClayGo\n2017-2019\nPacked groceries for customers\nUtility Staff, Kabayan Mart\n2016-2017\nCleaned the store every morning", "skills": "Cash handling, Customer service, Packing", "education": "Baliuag National High School"},
    "J5": {"header": "PAULO M. REYES", "experience": "Kabayan Mart\nCashier\nJanuary 2021 - December 2023\n- Handled cash payments\n- Issued receipts\nClayGo\nStore Crew\nMarch 2019 - December 2020\n- Stocked the shelves", "education": "Bocaue National High School", "skills": "Cash handling, Stock counting"},
    "J6": {"header": "RICA V. SORIANO", "experience": "Kabayan Mart\nCashier\nJune 2022 - Present\n- Handled cash and card payments\nBagger\nJanuary 2020 - May 2022\n- Packed groceries for customers", "education": "Malolos National High School", "skills": "Cash handling, Customer service, Packing"},
    "J7": {"header": "GINO P. TAN", "skills": "MS Excel, MS Word\nMicrosoft Office, PowerPoint, Outlook\nCustomer service, complaints, returns\nCash handling\nInventory\nShelf arrangement\nStock counting\nPacking\nProduct display", "experience": "Store Crew - ClayGo\nApril 2021 - March 2024\n- Arranged items on shelves", "education": "Bocaue National High School"},
    "J8": {"header": "PAOLO S. RIVERA", "experience": "Cashier - Kabayan Mart\nApril 2021 - March 2024\n- Handled cash payments", "skills": "Cash handling, Customer service\nWhere I Studied\nHoly Angel University"},
    "J9": {"header": "NICOLE A. GARCIA\nFresh graduate looking for a cashier job.", "experience": "Sales Clerk - Metro Hypermarket\nDecember 2023 - February 2024\n- Assisted the OJT coordinator with the schedules\nStore Operations Intern - ClayGo\n486 hours\nOJT: Kabayan Mart - Cashier Trainee\nJanuary 2024 - March 2024\n- Handled cash at the counter", "education": "Bulacan State University\nBachelor of Science in Business Administration\nWork Immersion - ClayGo", "other": "Food Safety Seminar, 2023\nTrained intern staff on the POS", "skills": "Cash handling, Customer service"},
    "J10": {"header": "BEA L. MANALO", "experience": "Cashier - Kabayan Mart\nJan. '22 - Present\n- Handled cash payments\n- Issued receipts\nBagger - ClayGo\nJan. '20 - Dec. '21\n- Packed groceries\n- Carried groceries to the parking area\n- Kept the bagging area clean", "education": "Bocaue National High School", "skills": "Cash handling, Packing"},
    "J11": {"header": "ARNEL B. QUIZON", "experience": "Cashier - Kabayan Mart\nMay 2021 - April 2024\n- Handled cash payments at the counter\n- Balanced the cash drawer", "education": "Holy Angel University\nBachelor of Science in Accountancy", "skills": "Cash handling\nInventory\nCustomer service", "other": "English, Filipino"},
    "J12": {"header": "JOANA B. CRUZ\n0917 300 4040 | joana.cruz@example.com", "skills": "Cash handling\nCustomer service\nPOS system", "experience": "Cashier - Kabayan Mart\nMarch 2021 - June 2024\nBagger - ClayGo\nJuly 2019 - February 2021", "education": "Bulacan State University"},
    "J13": {"header": "LEO M. BAUTISTA", "experience": "Cashier - Kabayan Mart\nApril 2022 - Present\n- Handled cash and card payments\n- Balanced the cash drawer\nBagger - ClayGo\nJune 2019 - March 2022\n- Packed groceries for customers\n- Carried groceries to the parking area\n- Kept the bagging area clean", "personal": "0918 202 3030\nleo.bautista@example.com", "skills": "Cash handling\nInventory\nCustomer service\nStock counting\nPacking\nShelf arrangement", "education": "Bulacan State University\nBachelor of Science in Business Administration"},
    "J14": {"header": "ROWENA S. DIAZ", "experience": "Cashier\nKabayan Mart\nJanuary 2022 - December 2024\nAssisted customers\nCounted the cash drawer\nBagger\nClayGo\nMarch 2020 - December 2021\nPacked groceries\nAssisted customers\nUtility Staff\nJune 2018 - February 2020\nCleaned the warehouse", "education": "Malolos National High School", "skills": "Customer service, Packing"},
    # Stop 2b: the references' label | value table read row by row (canonical); only its line order differs
    "G9": {"header": "Liza Mae P. Domingo\n0917 555 0101 | liza.domingo@example.com\nPurok 5, Brgy. Bulaon, City of San Fernando, Pampanga", "summary": "To work as a cashier in a busy supermarket.", "experience": "Cashier - Kabayan Mart\nAugust 2020 - July 2024\n- Handled cash and card payments", "education": "Don Honorio Ventura State University\nBachelor of Science in Business Administration", "skills": "Cash handling, Customer service, POS system", "references": "Name\nEngr. Pedro Santos\nPosition\nStore Manager\nCompany\nKabayan Mart\nContact No.\n0918 999 0000\nEmail\npedro.santos@example.com"},
}

CHANGED_JOBS = {
    "F4": [("Store Crew", "ClayGo", "2021-06", "2024-05", "Arranged items on shelves\nCounted stock every week"), ("Sales Clerk", "Metro Hypermarket", "2018-01", "2021-04", "Assisted customers on the sales floor")],
    "G1": [("Sales Associate", "Kabayan Mart", "2021-03", "2024-06", "Assisted customers and handled cash\nCounted stock every week")],
    "G2": [("Sales Associate", "Marikina Shoe Center", "2020-05", "2024-04", "Assisted customers and handled cash payments")],
    "G3": [("Cashier", "Kabayan Mart", "2021-07", "2024-06", "Handled cash and card payments")],
    "G4": [("Warehouse Staff", "Northline Logistics", "2020-01", "2024-02", "Picked and packed orders\nCounted inventory")],
    "G6": [("Store Crew", "ClayGo", "2021-01", "2024-12", "Arranged items on shelves and counted stock.")],
    "G7": [("Barista", "Kape Tayo", "2022-02", "2025-01", "Prepared drinks and handled cash payments")],
    "G8": [("Warehouse Helper", "Northline Logistics", "2019-06", "2023-05", "Loaded and unloaded deliveries")],
    "H1": [("Warehouse Associate", "Kabayan Mart Distribution", "2020-04", "2024-03", "Received deliveries and checked them against the orders\nStored pallets with the forklift and kept the bin cards\nCounted stock every week and reported the variances"), ("Warehouse Helper", "Northline Logistics", "2017-06", "2020-03", "Loaded and unloaded trucks and sorted parcels by route\nKept the loading bay clean and the aisles clear")],
    "H2": [("Cashier", "Kabayan Mart", "2019-05", "2024-04", "Processed cash and card payments and issued receipts\nBalanced the cash drawer at the end of every shift\nHelped customers find items and answered questions"), ("Bagger", "Kabayan Mart", "2017-06", "2019-04", "Packed groceries and carried them to the parking area")],
    "H3": [("Sales Associate", "Robinsons Department Store", "2020-08", "2024-07", "Assisted customers on the sales floor and handled cash")],
    "H4": [("Forklift Operator", "Northline Logistics", "2019-03", "2024-02", "Location: Makati City\nMoved pallets and loaded trucks\nSupervisor: Engr. Paolo Reyes\nContact No.: 0917 000 0000\nStatus: Contractual")],
    "H8": [("Store Crew", "ClayGo", "2021-03", "2024-02", "Arranged items on shelves and counted stock."), ("Sales Clerk", "Metro Hypermarket", "2018-06", "2021-02", "Assisted customers and kept the shelves full.")],
    "H10": [("Barista", "Kape Tayo", "2020-06", "2024-05", "Prepared drinks and kept the counter clean\nHandled cash\npayments")],
    "J1": [("Cashier", "Kabayan Mart", "2021-06", "2024-05", "Handled cash and card payments\nBalanced the cash drawer every shift"), ("Bagger", "ClayGo", "2019-01", "2021-05", "Packed groceries for customers")],
    "J2": [("Store Crew", "ClayGo", "2022-03", None, "Stocked and arranged items on shelves\nKept the store clean"), ("Utility Staff", "Kabayan Mart", "2020-07", "2022-02", "Cleaned the aisles and the stockroom")],
    "J3": [("Cashier", "Kabayan Mart", "2021-06", None, "Processed cash and card payments"), ("Sales Clerk", "Metro Hypermarket", "2020-01", "2021-03", "Assisted customers on the sales floor")],
    "J4": [("Cashier", "Kabayan Mart", "2019-01", "2020-12", "Handled cash and gave correct change"), ("Bagger", "ClayGo", "2017-01", "2018-12", "Packed groceries for customers"), ("Utility Staff", "Kabayan Mart", "2016-01", "2016-12", "Cleaned the store every morning")],
    "J5": [("Cashier", "Kabayan Mart", "2021-01", "2023-12", "Handled cash payments\nIssued receipts"), ("Store Crew", "ClayGo", "2019-03", "2020-12", "Stocked the shelves")],
    "J6": [("Cashier", "Kabayan Mart", "2022-06", None, "Handled cash and card payments"), ("Bagger", "", "2020-01", "2022-05", "Packed groceries for customers")],
    "J7": [("Store Crew", "ClayGo", "2021-04", "2024-03", "Arranged items on shelves")],
    "J8": [("Cashier", "Kabayan Mart", "2021-04", "2024-03", "Handled cash payments")],
    "J9": [("Sales Clerk", "Metro Hypermarket", "2023-12", "2024-02", "Assisted the OJT coordinator with the schedules"), ("Store Operations Intern", "ClayGo", "", "", "486 hours"), ("Cashier Trainee", "Kabayan Mart", "2024-01", "2024-03", "Handled cash at the counter")],
    "J10": [("Cashier", "Kabayan Mart", "2022-01", None, "Handled cash payments\nIssued receipts"), ("Bagger", "ClayGo", "2020-01", "2021-12", "Packed groceries\nCarried groceries to the parking area\nKept the bagging area clean")],
    "J11": [("Cashier", "Kabayan Mart", "2021-05", "2024-04", "Handled cash payments at the counter\nBalanced the cash drawer")],
    "J12": [("Cashier", "Kabayan Mart", "2021-03", "2024-06", ""), ("Bagger", "ClayGo", "2019-07", "2021-02", "")],
    "J13": [("Cashier", "Kabayan Mart", "2022-04", None, "Handled cash and card payments\nBalanced the cash drawer"), ("Bagger", "ClayGo", "2019-06", "2022-03", "Packed groceries for customers\nCarried groceries to the parking area\nKept the bagging area clean")],
    "J14": [("Cashier", "Kabayan Mart", "2022-01", "2024-12", "Assisted customers\nCounted the cash drawer"), ("Bagger", "ClayGo", "2020-03", "2021-12", "Packed groceries\nAssisted customers"), ("Utility Staff", "", "2018-06", "2020-02", "Cleaned the warehouse")],
    "G9": [("Cashier", "Kabayan Mart", "2020-08", "2024-07", "Handled cash and card payments")],
}

CHANGED_YEARS = {
    "F4": 6.3, "G1": 3.3, "G2": 4.0, "G3": 3.0, "G4": 4.2, "G6": 4.0, "G7": 3.0, "G8": 4.0, "H1": 6.8, "H2": 6.9, "H3": 4.0,
    "H4": 5.0, "H8": 5.8, "H10": 4.0, "J1": 5.4, "J2": 6.5, "J3": 6.8, "J4": 5.0, "J5": 4.8, "J6": 7.0, "J7": 3.0, "J8": 3.0,
    "J9": 0.3, "J10": 7.0, "J11": 3.0, "J12": 5.0, "J13": 7.6, "J14": 6.6, "G9": 4.0,
}


def changed_param(key: str):
    return pytest.param(key, marks=needs_tesseract) if EVERY_FIXTURE[key][3] else key


@pytest.mark.parametrize("key", [changed_param(key) for key in CHANGED_SECTIONS])
def test_a_fixture_that_changes_on_purpose_has_these_sections_jobs_and_years(key):
    body = body_of(key)
    assert body["sections"] == CHANGED_SECTIONS[key]
    assert jobs_of(body) == CHANGED_JOBS[key]
    assert body["yearsExperience"] == CHANGED_YEARS[key]
    assert body["warnings"] == []
    assert body["skillsText"] == CHANGED_SECTIONS[key].get("skills", "")
    assert body["experienceText"] == CHANGED_SECTIONS[key].get("experience", "")


@pytest.mark.parametrize("key", ["J15", pytest.param("J16", marks=needs_tesseract)])
def test_unclear_columns_keep_todays_reading_and_read_it_right(key):
    raw, _, _ = reading_of(key)
    body = body_of(key)
    assert body["sections"] == todays_sections(raw)               # the reader keeps each text block together
    assert [job[:4] for job in jobs_of(body)] == EXPECTED[key][1]  # 15 jobs, each right
    assert _lines(body["sections"]["skills"], split_commas=True) == EXPECTED[key][0]
    assert body["yearsExperience"] == 11.0 and body["warnings"] == []


def test_the_changed_list_is_complete():
    """Every fixture outside this list keeps its 1.5.0 match hash (tests/test_part_c_matching_unchanged.py)."""
    assert set(CHANGED_SECTIONS) | {"J15", "J16"} == {
        "F4", "G1", "G2", "G3", "G4", "G6", "G7", "G8", "G9", "H1", "H2", "H3", "H4", "H8", "H10", *J_FIXTURES}


# ------------------------------------------------------------------ 3. field accuracy against EXPECTED
# The only fields left blank or extra on purpose (never guess): J6's second role has no employer line; J8's unknown
# heading "Where I Studied" joins the skills above it.
KNOWN_BLANKS = {("J6", 1, "employer")}
KNOWN_EXTRA_SKILLS = {"J8": {"Where I Studied", "Holy Angel University"}}


@pytest.mark.parametrize("key", ALL_KEYS)
def test_skills_and_job_fields_are_read_as_a_careful_reader_would(key):
    body = body_of(key)
    want_chips, want_jobs = EXPECTED[key]
    chips = _lines(body["sections"].get("skills", ""), split_commas=True)
    assert set(want_chips) <= set(chips)
    assert set(chips) - set(want_chips) == KNOWN_EXTRA_SKILLS.get(key, set())
    got = [job[:4] for job in jobs_of(body)]
    pairs, extra = pair_jobs(want_jobs, got)
    assert extra == 0
    for n, (want, job) in enumerate(pairs):
        assert job is not None
        for i, field in enumerate(("title", "employer", "start", "end")):
            if (key, n, field) in KNOWN_BLANKS:
                assert job[i] == ""                                   # blank, never guessed
            else:
                assert job[i] == want[i], (key, n, field)


# ------------------------------------------------------------------ 4. the approved scores (real SBERT)
# The seed jobs (apps/api/scripts/demo-data.js, read here as text: never imported).
SEED_JOBS = {
    "Kabayan Mart / Cashier": {
        "skills": "Handling cash and giving correct change\nOperating a cash register or POS\nServing and assisting customers"
                  "\nCounting and balancing the cash drawer",
        "experience": "Experience as a cashier or sales staff in a retail store, grocery or supermarket, handling payments "
                      "and serving customers",
    },
    "ClayGo / Store Crew": {
        "skills": "Stocking and arranging items on shelves\nKeeping the store clean and organized\nAssisting customers in "
                  "finding items\nWorking under pressure during busy hours",
        "experience": "Experience as store crew, stock clerk or helper in a retail store, grocery or fast-food restaurant",
    },
}
THRESHOLD = 40   # matchingThreshold of both seed vacancies

# fixture: ((Cashier skills, experience, experienced total, first-time total), (Store Crew ...)), approved Dec 22, 2026
SCORES = {
    "F1": ((67.34, 58.8, 63.07, 67.34), (29.93, 50.38, 40.15, 29.93)),
    "F2": ((41.93, 46.69, 44.31, 41.93), (42.68, 41.64, 42.16, 42.68)),
    "F3": ((67.34, 51.27, 59.31, 67.34), (29.93, 40.88, 35.4, 29.93)),
    "F4": ((41.93, 54.53, 48.23, 41.93), (42.68, 48.93, 45.8, 42.68)),
    "F5": ((31.31, 38.09, 34.7, 31.31), (41.11, 43.82, 42.46, 41.11)),
    "F6": ((59.5, 54.82, 57.16, 59.5), (24.23, 43.61, 33.92, 24.23)),
    "F7": ((67.34, 38.87, 53.11, 67.34), (29.93, 45.87, 37.9, 29.93)),
    "G1": ((67.34, 58.66, 63.0, 67.34), (43.31, 55.01, 49.16, 43.31)),
    "G2": ((67.34, 55.37, 61.36, 67.34), (43.31, 35.84, 39.58, 43.31)),
    "G3": ((67.34, 58.8, 63.07, 67.34), (29.93, 50.38, 40.15, 29.93)),
    "G4": ((29.93, 40.91, 35.42, 29.93), (42.55, 43.0, 42.77, 42.55)),
    "G5": ((67.34, 41.77, 54.56, 67.34), (37.77, 36.54, 37.15, 37.77)),
    "G6": ((41.93, 41.23, 41.58, 41.93), (42.68, 55.21, 48.94, 42.68)),
    "G7": ((67.34, 48.8, 58.07, 67.34), (29.93, 34.32, 32.12, 29.93)),
    "G8": ((29.93, 33.76, 31.84, 29.93), (41.11, 38.74, 39.92, 41.11)),
    "G9": ((67.34, 58.8, 63.07, 67.34), (29.93, 50.38, 40.15, 29.93)),
    "H1": ((29.93, 37.52, 33.72, 29.93), (42.55, 38.74, 40.64, 42.55)),
    "H2": ((67.34, 58.8, 63.07, 67.34), (29.93, 50.38, 40.15, 29.93)),
    "H3": ((67.34, 66.1, 66.72, 67.34), (43.31, 48.38, 45.84, 43.31)),
    "H4": ((29.93, 25.53, 27.73, 29.93), (41.29, 31.7, 36.49, 41.29)),
    "H5": ((67.34, 38.87, 53.11, 67.34), (29.93, 45.87, 37.9, 29.93)),
    "H6": ((35.94, 35.96, 35.95, 35.94), (29.98, 32.95, 31.46, 29.98)),
    "H7": ((38.79, 23.32, 31.06, 38.79), (32.68, 19.43, 26.06, 32.68)),
    "H8": ((41.93, 58.04, 49.98, 41.93), (42.68, 55.99, 49.33, 42.68)),
    "H9": ((23.82, 33.65, 28.74, 23.82), (20.57, 34.55, 27.56, 20.57)),
    "H10": ((59.5, 44.32, 51.91, 59.5), (24.23, 25.23, 24.73, 24.23)),
    "J1": ((67.34, 58.8, 63.07, 67.34), (43.31, 50.38, 46.84, 43.31)),
    "J2": ((41.93, 48.82, 45.37, 41.93), (46.87, 46.48, 46.68, 46.87)),
    "J3": ((67.34, 61.06, 64.2, 67.34), (29.93, 55.99, 42.96, 29.93)),
    "J4": ((67.34, 59.1, 63.22, 67.34), (37.77, 51.09, 44.43, 37.77)),
    "J5": ((59.5, 61.06, 60.28, 59.5), (29.59, 55.21, 42.4, 29.59)),
    "J6": ((67.34, 61.06, 64.2, 67.34), (37.77, 44.31, 41.04, 37.77)),
    "J7": ((67.34, 25.65, 46.5, 67.34), (48.55, 36.05, 42.3, 48.55)),
    "J8": ((67.34, 58.8, 63.07, 67.34), (29.93, 50.38, 40.15, 29.93)),
    "J9": ((67.34, 57.38, 62.36, 67.34), (29.93, 53.0, 41.46, 29.93)),
    "J10": ((59.5, 58.8, 59.15, 59.5), (32.07, 50.38, 41.22, 32.07)),
    "J11": ((67.34, 58.8, 63.07, 67.34), (43.31, 50.38, 46.84, 43.31)),
    "J12": ((67.34, 58.8, 63.07, 67.34), (29.93, 50.38, 40.15, 29.93)),
    "J13": ((67.34, 58.8, 63.07, 67.34), (48.55, 50.38, 49.46, 48.55)),
    "J14": ((37.77, 61.06, 49.42, 37.77), (37.77, 44.31, 41.04, 37.77)),
    "J15": ((67.34, 55.96, 61.65, 67.34), (43.31, 51.15, 47.23, 43.31)),
    "J16": ((67.34, 55.96, 61.65, 67.34), (43.31, 51.15, 47.23, 43.31)),
}

# The owner's eligibility decisions in the table (today -> 1.6.0), each checked against SCORES below.
NOW_ELIGIBLE = {("G6", 0, "first"), ("G6", 1, "first"), ("H8", 0, "first"), ("H8", 1, "first"), ("J2", 0, "experienced"),
                ("J9", 1, "experienced")}
NO_LONGER_ELIGIBLE = {("H4", 1, "experienced")}


def test_the_seed_jobs_are_the_demo_vacancies():
    demo = (Path(__file__).resolve().parents[2] / "api" / "scripts" / "demo-data.js").read_text(encoding="utf-8")
    for job in SEED_JOBS.values():
        assert '"' + job["skills"].replace("\n", "\\n") + '"' in demo
        assert '"' + job["experience"] + '"' in demo
    assert demo.count("matchingThreshold: 40") == 2


def test_the_table_has_every_fixture_and_the_approved_eligibility_changes():
    assert list(SCORES) == list(EVERY_FIXTURE)
    for key, job, kind in NOW_ELIGIBLE:
        assert SCORES[key][job][3 if kind == "first" else 2] >= THRESHOLD
    for key, job, kind in NO_LONGER_ELIGIBLE:
        assert SCORES[key][job][2] < THRESHOLD


@pytest.mark.parametrize("key", ALL_KEYS)
def test_the_scores_against_the_seed_jobs_are_the_approved_table(key, real_model):  # noqa: F811
    sections = body_of(key)["sections"]
    for n, job in enumerate(SEED_JOBS.values()):
        got = []
        for weights in ({"skills": 0.5, "experience": 0.5}, {"skills": 1, "experience": 0}):
            data = client.post("/match", json={"resume": {"sections": sections}, "job": job, "weights": weights},
                               headers=HEADERS).json()
            got.append(data)
        experienced, first = got
        assert (experienced["scores"]["skills"], experienced["scores"]["experience"], experienced["matchScore"],
                first["matchScore"]) == SCORES[key][n]


# ------------------------------------------------------------------ 5. fallbacks (rule 9: the log names a class only)
def ours(caplog) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name in ("app.extractors.canonical_sections", "app.api.extract")]


def test_a_lost_word_gives_todays_reading(monkeypatch, auth_headers, caplog):
    raw, _, _ = reading_of("J1")
    original = cs.section_lines

    def losing(blocks, row_sections=None):
        lines = original(blocks, row_sections)
        return [line for line in lines if line[1] != "Inventory"]            # one skill line dropped

    monkeypatch.setattr(cs, "section_lines", losing)
    caplog.set_level(logging.DEBUG)
    with fixed_today(FIXED_TODAY):
        body = client.post("/extract", files={"file": ("resume.pdf", EVERY_FIXTURE["J1"][2](), "application/pdf")},
                           headers=auth_headers).json()
    assert body["sections"] == todays_sections(raw)
    assert ours(caplog) == ["canonical sections not used: words differ"]


@pytest.mark.parametrize("key", ["J15", pytest.param("J16", marks=needs_tesseract)])
def test_unclear_columns_give_todays_reading_with_one_log_line(key, auth_headers, caplog):
    caplog.set_level(logging.DEBUG)
    _, filename, build, _, _ = EVERY_FIXTURE[key]
    client.post("/extract", files={"file": (filename, build(), "application/octet-stream")}, headers=auth_headers)
    assert ours(caplog) == ["canonical sections not used: columns unclear"]


def test_g9_references_side_by_side_are_read_canonically_and_log_nothing(auth_headers, caplog):
    """Stop 2b (was a fallback at Stop 2): rows mixing two text blocks under REFERENCES, no dates, no other heading."""
    caplog.set_level(logging.DEBUG)
    _, filename, build, _, _ = EVERY_FIXTURE["G9"]
    client.post("/extract", files={"file": (filename, build(), "application/octet-stream")}, headers=auth_headers)
    assert ours(caplog) == []
    raw, blocks, _ = reading_of("G9")
    assert read_sections(todays_sections(raw), raw, blocks)[1] == "canonical"


@pytest.mark.parametrize("step", ["section_lines", "nothing_lost"])
def test_an_error_gives_todays_reading_and_logs_the_class_name_only(step, monkeypatch, auth_headers, caplog):
    raw, _, _ = reading_of("J1")

    def broken(*_args, **_kwargs):
        raise RuntimeError("could not read MARA T. LOPEZ in resume.pdf")    # a message with personal text

    monkeypatch.setattr(cs, step, broken)
    caplog.set_level(logging.DEBUG)
    with fixed_today(FIXED_TODAY):
        response = client.post("/extract", files={"file": ("resume.pdf", EVERY_FIXTURE["J1"][2](), "application/pdf")},
                               headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["sections"] == todays_sections(raw)
    assert ours(caplog) == ["canonical sections skipped: RuntimeError"]
    assert "LOPEZ" not in caplog.text and "resume.pdf" not in caplog.text


@pytest.mark.parametrize("reader", ["pdf_blocks", "docx_section_blocks"])
def test_a_failing_blocks_reader_gives_todays_reading(reader, monkeypatch, auth_headers, caplog):
    key = "J1" if reader == "pdf_blocks" else "J12"
    raw, _, _ = reading_of(key)
    monkeypatch.setattr(extract_api, reader, lambda *_args: (_ for _ in ()).throw(RuntimeError("PEDRO")))
    caplog.set_level(logging.DEBUG)
    _, filename, build, _, _ = EVERY_FIXTURE[key]
    body = client.post("/extract", files={"file": (filename, build(), "application/octet-stream")},
                       headers=auth_headers).json()
    expected = move_internships(todays_sections(raw))
    assert body["sections"] == split_skill_lines(expected)
    assert ours(caplog) == ["canonical sections skipped: RuntimeError"] and "PEDRO" not in caplog.text


@pytest.mark.parametrize("key", [fixture_param(key) for key in J_FIXTURES])
def test_rule_9_the_j_fixtures_log_nothing_but_a_reason_class(key, auth_headers, caplog, capsys):
    caplog.set_level(logging.DEBUG)
    _, filename, build, _, _ = EVERY_FIXTURE[key]
    client.post("/extract", files={"file": (filename, build(), "application/octet-stream")}, headers=auth_headers)
    assert ours(caplog) in ([], ["canonical sections not used: columns unclear"])
    name = CHANGED_SECTIONS.get(key, {}).get("header", "").split("\n")[0]
    printed = capsys.readouterr()
    for text in filter(None, [name, "Kabayan Mart", "Bulacan State University"]):
        assert text not in caplog.text + printed.out + printed.err


# ------------------------------------------------------------------ 6. the rules
def test_a_block_without_a_heading_continues_the_section_of_its_own_column():
    """J13: page 2's sidebar continues SKILLS; page 2's main column continues the job (owner change 1)."""
    body = body_of("J13")
    assert body["sections"]["skills"].split("\n")[-3:] == ["Stock counting", "Packing", "Shelf arrangement"]
    assert body["workHistory"][1]["duties"].endswith("Kept the bagging area clean")
    assert "Carried groceries" not in body["sections"]["skills"]


def test_a_job_row_is_its_job_line_then_its_dates_whatever_the_stored_order():
    """J3: the second job's dates were stored before its title; the date line follows the job line either way."""
    experience = body_of("J3")["sections"]["experience"].split("\n")
    assert experience[experience.index("Sales Clerk") + 1] == "Jan 2020 to Mar 2021"
    assert experience[experience.index("Cashier") + 1] == "06/2021 - Present"


@pytest.mark.parametrize("key, heading, section", [
    ("G6", "Career history", "experience"), ("H4", "Career History", "experience"),
    ("J8", "Employment Record", "experience"), ("J8", "Areas of Expertise", "skills"),
])
def test_heading_synonyms_start_the_section_the_matching_reads(key, heading, section):
    raw, _, _ = reading_of(key)
    assert heading in raw.split("\n")
    assert section in body_of(key)["sections"]
    assert section not in todays_sections(raw)                # today the heading was not known


def test_an_unknown_heading_joins_the_section_above_and_is_never_guessed():
    assert body_of("J8")["sections"]["skills"].endswith("Where I Studied\nHoly Angel University")


@pytest.mark.parametrize("line, skills", [
    ("Stock counting · Customer service · Inventory", "Stock counting, Customer service, Inventory"),
    ("Stock counting | Customer service | Inventory", "Stock counting, Customer service, Inventory"),
    ("Cash handling • Packing", "Cash handling, Packing"),
    ("Computer Skills: MS Excel, MS Word", "MS Excel, MS Word"),                    # a generic label is dropped
    ("Technical: Forklift operation", "Forklift operation"),
    ("Languages: English, Filipino", "English, Filipino"),
    ("Key Skills: Packing", "Packing"),
    ("Microsoft Office: Excel, Word", "Microsoft Office, Excel, Word"),            # a skill label stays a skill
    ("Customer service: complaints, returns", "Customer service, complaints, returns"),
    ("Cash handling, POS system", "Cash handling, POS system"),                    # nothing to change
    ("Excel 2019: pivot tables", "Excel 2019: pivot tables"),                      # a label with a digit is no label
    # Stop 2b (owner): more generic labels, labels made only of generic words, and leads
    ("Software Tools: MS Excel, Canva", "MS Excel, Canva"),
    ("Computer Applications: MS Word", "MS Word"),
    ("Basic Computer Skills: Typing", "Typing"),
    ("Interpersonal Skills: Teamwork, Patience", "Teamwork, Patience"),
    ("Professional Skills: Cash handling", "Cash handling"),
    ("Special Skills: Driving", "Driving"),
    ("General: Filing", "Filing"),
    ("Programs: Excel", "Excel"),
    ("Tools & Software: POS", "POS"),
    ("Proficient in MS Excel, MS Word", "MS Excel, MS Word"),
    ("Proficient in: MS Excel", "MS Excel"),
    ("Knowledgeable in inventory systems", "inventory systems"),
    ("Familiar with POS systems", "POS systems"),
    ("• Familiar with POS systems", "POS systems"),                                # a bullet mark, then the lead
    ("• Cash handling", "Cash handling"),
    ("Forklift Tools: pallet jacks", "Forklift Tools, pallet jacks"),              # not only generic words: a skill
])
def test_skill_lines_become_one_skill_per_chip(line, skills):
    assert split_skill_lines({"skills": line}) == {"skills": skills}


def test_the_generic_skill_labels_are_the_owner_list():
    assert SKILL_LABELS == ("computer", "technical", "soft", "hard", "language", "languages", "personal", "other", "key",
                            "tools", "software", "applications", "programs", "professional", "interpersonal", "basic",
                            "special", "general")
    assert SKILL_LEADS == ("proficient in", "knowledgeable in", "familiar with")


def test_a_category_label_is_the_only_text_the_skill_step_drops():
    before = "Computer Skills: MS Excel, MS Word\nMicrosoft Office: Excel"
    after = split_skill_lines({"skills": before})["skills"]
    dropped = set(re.findall(r"\w+", before)) - set(re.findall(r"\w+", after))
    assert dropped == {"Computer", "Skills"}


# internship / OJT / practicum (owner rule) and work immersion (owner: not work experience)
@pytest.mark.parametrize("section", ["education", "other"])
@pytest.mark.parametrize("duty", ["Assisted the OJT coordinator", "Trained intern staff",
                                  "Handled the internship program"])
def test_an_internship_word_inside_a_duty_never_moves(section, duty):
    sections = {section: f"Bulacan State University\n{duty}", "experience": "Cashier - Kabayan Mart"}
    assert move_internships(sections) == sections


@pytest.mark.parametrize("entry, moved", [
    ("OJT: Kabayan Mart (486 hours)", ["OJT: Kabayan Mart (486 hours)"]),
    ("Internship at ClayGo\nJune 2023 - August 2023\n- Stocked shelves",
     ["Internship at ClayGo", "June 2023 - August 2023", "- Stocked shelves"]),
    ("Practicum - Northline Logistics\n300 hrs", ["Practicum - Northline Logistics", "300 hrs"]),
    ("On-the-job Training\nJanuary 2024 - March 2024", ["On-the-job Training", "January 2024 - March 2024"]),
])
@pytest.mark.parametrize("section", ["education", "other"])
def test_an_internship_entry_moves_to_experience(section, entry, moved):
    result = move_internships({section: f"Holy Angel University\n{entry}", "experience": "Cashier - Kabayan Mart"})
    assert result["experience"].split("\n") == ["Cashier - Kabayan Mart", *moved]
    assert result[section] == "Holy Angel University"


@pytest.mark.parametrize("section", ["education", "other"])
@pytest.mark.parametrize("entry", ["Work Immersion - ClayGo\nJanuary 2022 - March 2022",
                                   "Work Immersion / OJT - ClayGo\nJanuary 2022 - March 2022"])
def test_work_immersion_never_moves(section, entry):
    sections = {section: entry}
    assert move_internships(sections) == sections


def test_work_immersion_beside_a_real_ojt_keeps_both_apart():
    result = move_internships({"education": "OJT - Kabayan Mart\nJanuary 2024 - March 2024\n"
                                            "Work Immersion - ClayGo\nJanuary 2022 - March 2022"})
    assert result == {"education": "Work Immersion - ClayGo\nJanuary 2022 - March 2022",
                      "experience": "OJT - Kabayan Mart\nJanuary 2024 - March 2024"}


def test_work_immersion_under_its_own_heading_never_joins_the_experience_above():
    sections = split_sections("WORK EXPERIENCE\nCashier - Kabayan Mart\nJanuary 2022 - May 2024\nWORK IMMERSION\n"
                              "ClayGo\nJanuary 2020 - March 2020")
    assert sections["experience"] == "Cashier - Kabayan Mart\nJanuary 2022 - May 2024"
    assert sections["other"] == "ClayGo\nJanuary 2020 - March 2020"


def test_j9_internship_ojt_and_immersion_end_to_end():
    body = body_of("J9")
    assert body["sections"]["education"].endswith("Work Immersion - ClayGo")          # not moved, not a job
    assert body["sections"]["other"] == "Food Safety Seminar, 2023\nTrained intern staff on the POS"
    assert [job[:4] for job in jobs_of(body)] == [
        ("Sales Clerk", "Metro Hypermarket", "2023-12", "2024-02"), ("Store Operations Intern", "ClayGo", "", ""),
        ("Cashier Trainee", "Kabayan Mart", "2024-01", "2024-03")]
    assert body["yearsExperience"] == 0.3                       # Dec 2023 – Mar 2024: the overlap is counted once


# interleaving guard and DOCX rows
def item(text: str, x: float, y: float, block: int) -> dict:
    return {"text": text, "box": (x, y, x + 60, y + 10), "size": 10, "block": block}


def test_two_columns_of_text_read_across_are_unclear():
    rows = [[item(f"side {n}", 30, n * 12, 1), item(f"main {n}", 200, n * 12, 2)] for n in range(4)]
    assert interleaved([{"rows": rows, "page": 0}])


@pytest.mark.parametrize("left, right", [("Date of Birth", "May 1, 1998"), (":", "Single"), ("Cashier", "2019 - 2021")])
def test_label_value_colon_and_job_rows_are_not_unclear(left, right):
    rows = [[item(left, 30, n * 12, 1), item(right, 200, n * 12, 2)] for n in range(4)]
    assert not interleaved([{"rows": rows, "page": 0}])


def test_short_text_blocks_side_by_side_are_not_unclear():
    rows = [[item("Store Crew", 30, 0, 1), item("Mar 2021", 200, 0, 2)], [item("ClayGo", 30, 12, 3)]]
    assert not interleaved([{"rows": rows, "page": 0}])


def test_a_nested_docx_table_is_read_once_as_rows():
    data = docx(p("WORK EXPERIENCE") + "<w:tbl>" + cells(
        p("SKILLS") + p("Cash handling"),
        p("Jobs") + table([["March 2021 - June 2024", "Cashier - Kabayan Mart"]])) + "</w:tbl>")
    blocks = docx_section_blocks(data)
    rows = [[cell["text"] for cell in row] for block in blocks for row in block["rows"]]
    assert ["March 2021 - June 2024", "Cashier - Kabayan Mart"] in rows
    assert sum(row == ["March 2021 - June 2024", "Cashier - Kabayan Mart"] for row in rows) == 1


def test_a_text_pdf_without_columns_reads_exactly_as_before():
    data = text_pdf(["ANA CRUZ", "WORK EXPERIENCE", "Cashier - Kabayan Mart", "March 2021 - June 2024",
                     "- Handled cash", "SKILLS", "Cash handling, POS system"])
    raw, _, source, _, _, _, blocks = extract_api._read_text("resume.pdf", data)
    assert read_sections(todays_sections(raw), raw, blocks)[0] == todays_sections(raw)


def test_a_sidebar_pdf_built_here_reads_its_skills_apart():
    data = placed_pdf([(200, 60, "ANA CRUZ", 20), (30, 110, "SKILLS", 10), (200, 110, "WORK EXPERIENCE", 11),
                       (30, 126, "Cash handling\nInventory\nPOS system\nPacking", 8.5),
                       (200, 126, "Cashier - Kabayan Mart\nMarch 2021 - June 2024\n- Handled cash\n- Issued receipts",
                        9.5)])
    raw, _, _, _, _, _, blocks = extract_api._read_text("resume.pdf", data)
    sections, reading = read_sections(todays_sections(raw), raw, blocks)
    assert reading == "canonical"
    assert sections["skills"] == "Cash handling\nInventory\nPOS system\nPacking"
    assert sections["experience"] == "Cashier - Kabayan Mart\nMarch 2021 - June 2024\n- Handled cash\n- Issued receipts"
