"""Item 83: personal details over fifteen fake resumes (tests/resume_fixtures.py), and the matching input left alone.

1. Every fixture's profile is exactly its expected profile (the one known OCR miss is pinned at its value).
2. F1, F2, F4, F5 and F7: the text, sections, work history and warnings are the ones read BEFORE item 83
   (tests/fixtures/extraction_before.json), so their /match scores are identical.
3. F6 (DOCX with text boxes, EXT-06 changed on purpose in Part A): its new text and sections are pinned; experience and
   work history are unchanged.
4. Part B (layout hints, OCR cleanup): every fixture that is not OCR'd reads byte-identically to Part A
   (tests/fixtures/extraction_part_a.json). The OCR'd ones are pinned (flagged): F7 identical; F3 and G8 only a header /
   personal line; G5 (a phone photo Part A could not read) now has its experience section.
5. Rule 9: reading the resumes logs and prints nothing personal; the layout hints are never returned.
"""
import json
import logging

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.resume_fixtures import (
    ALL_FIXTURES, BEFORE, FIXTURES, G_FIXTURES, KNOWN_MISSES, MATCH_INPUT, PART_A, PROFILE_KEYS, extract, report, scores,
)
from tests.test_ocr import needs_tesseract
from tests.test_text_pdf_identity import word_overlap_similarity  # noqa: F401 (a pytest fixture)

client = TestClient(app)
BEFORE_DATA = json.loads(BEFORE.read_text(encoding="utf-8"))
PART_A_DATA = json.loads(PART_A.read_text(encoding="utf-8"))
UNCHANGED = ["F1", "F2", "F4", "F5", "F7"]  # Part B: F3 moved to its own flagged test (OCR cleanup)
NOT_OCR = [key for key in ALL_FIXTURES if not ALL_FIXTURES[key][3]]


def fixture_param(key: str):
    return pytest.param(key, marks=needs_tesseract) if ALL_FIXTURES[key][3] else key


def test_the_before_snapshot_covers_every_fixture():
    assert set(BEFORE_DATA) == set(FIXTURES) == {f"F{n}" for n in range(1, 8)}
    assert all(set(BEFORE_DATA[key]) == set(MATCH_INPUT) for key in BEFORE_DATA)


def test_the_part_a_snapshot_covers_every_fixture():
    assert set(G_FIXTURES) == {f"G{n}" for n in range(1, 10)}
    assert set(PART_A_DATA) == set(ALL_FIXTURES) == set(FIXTURES) | set(G_FIXTURES)
    assert all(set(PART_A_DATA[key]) == set(MATCH_INPUT) for key in PART_A_DATA)
    assert NOT_OCR == ["F1", "F2", "F4", "F5", "F6", "G1", "G2", "G3", "G4", "G6", "G7", "G9"]
    # Part A changed only F6's matching input (EXT-06 text boxes): the two snapshots agree on every other F fixture
    assert [key for key in FIXTURES if PART_A_DATA[key] != BEFORE_DATA[key]] == ["F6"]


@pytest.mark.parametrize("key", [fixture_param(key) for key in ALL_FIXTURES])
def test_every_personal_field_is_read(key, auth_headers):
    expected = {**ALL_FIXTURES[key][4], **KNOWN_MISSES.get(key, {})}
    profile = extract(client, auth_headers, key)["profile"]
    assert set(profile) == set(PROFILE_KEYS)
    assert profile == expected


def test_the_only_known_miss_is_the_ocr_email():
    assert KNOWN_MISSES == {"F3": {"email": "v@example.com"}}


@pytest.mark.parametrize("key", [fixture_param(key) for key in UNCHANGED])
def test_the_matching_input_is_unchanged(key, auth_headers):
    now = extract(client, auth_headers, key)
    for field in MATCH_INPUT:
        assert now[field] == BEFORE_DATA[key][field], f"{key}: {field} changed"


@pytest.mark.parametrize("key", [fixture_param(key) for key in UNCHANGED])
def test_the_scores_are_unchanged(key, auth_headers, word_overlap_similarity):  # noqa: F811
    now = scores(client, auth_headers, extract(client, auth_headers, key)["sections"])
    before = scores(client, auth_headers, BEFORE_DATA[key]["sections"])
    assert now == before
    assert all(row[0] > 0 for row in before.values())  # a real comparison, not zeros


def test_f6_text_boxes_are_read_once_on_their_own_lines(auth_headers):
    """Flagged (EXT-06): the name, contact and address box and the Skills sidebar box were glued into one line each and
    read twice (Word's fallback copy), so the Skills section was missing and the whole resume was used for skills."""
    before, now = BEFORE_DATA["F6"], extract(client, auth_headers, "F6")
    assert "skills" not in before["sections"]
    assert before["warnings"] == ["no skills section found: the whole resume was used for skills"]

    assert now["rawText"].split("\n")[:3] == [
        "Kristine Joy M. Mendoza-Ramos",
        "kristine.mr@example.com | 09171234567",
        "Lot 4, Phase 2, Brgy. Dolores, City of San Fernando, Pampanga",
    ]
    assert now["sections"]["skills"] == "POS system\nCash handling\nData entry"
    assert now["sections"]["education"] == "Systems Plus College Foundation\nBachelor of Science in Information Technology (3rd year)"
    assert now["warnings"] == []
    # what the experience score and the Setup jobs read is unchanged
    assert now["sections"]["experience"] == before["sections"]["experience"]
    assert now["workHistory"] == before["workHistory"]
    assert now["yearsExperience"] == before["yearsExperience"] == 3.2


# ------------------------------------------------------------------ Part B: the matching input against Part A
@pytest.mark.parametrize("key", NOT_OCR)
def test_part_b_leaves_the_matching_input_of_text_pdfs_and_docx_byte_identical(key, auth_headers):
    now = extract(client, auth_headers, key)
    for field in MATCH_INPUT:
        assert now[field] == PART_A_DATA[key][field], f"{key}: {field} changed"


@needs_tesseract
def test_part_b_ocr_f7_reads_the_same_text(auth_headers):
    now = extract(client, auth_headers, "F7")
    for field in MATCH_INPUT:
        assert now[field] == PART_A_DATA["F7"][field] == BEFORE_DATA["F7"][field], f"F7: {field} changed"


def changed_lines(before: str, now: str) -> list[tuple[str, str]]:
    before_lines, now_lines = before.split("\n"), now.split("\n")
    assert len(before_lines) == len(now_lines)
    return [(b, n) for b, n in zip(before_lines, now_lines) if b != n]


@needs_tesseract
@pytest.mark.parametrize(
    "key, before_line, now_line, section",
    [
        ("F3", "Email: cristina v@example.com", "Email: cristina. v@example.com", "header"),
        ("G8", "Height 5 ft Gin", "Height 5 ft 6in", "personal"),
    ],
)
def test_part_b_ocr_changes_one_personal_line_and_nothing_the_matching_reads(key, before_line, now_line, section,
                                                                             auth_headers, word_overlap_similarity):  # noqa: F811
    """Flagged (EXT-05): the cleaned image reads one more character on one personal line; the skills, experience and
    education sections, the work history, the warnings, the years and the scores are unchanged."""
    before, now = PART_A_DATA[key], extract(client, auth_headers, key)
    assert changed_lines(before["rawText"], now["rawText"]) == [(before_line, now_line)]
    assert changed_lines(before["standardizedText"], now["standardizedText"]) == [(before_line, now_line)]
    assert set(now["sections"]) == set(before["sections"])
    assert [name for name in now["sections"] if now["sections"][name] != before["sections"][name]] == [section]
    for field in ("workHistory", "warnings", "yearsExperience"):
        assert now[field] == before[field]
    assert scores(client, auth_headers, now["sections"]) == scores(client, auth_headers, before["sections"])


@needs_tesseract
def test_part_b_ocr_g5_phone_photo_is_read_with_its_experience(auth_headers):
    """Flagged (EXT-05): Part A read only the bottom of this tilted, shadowed phone photo (no name, contacts or
    experience: the whole resume was used for experience). The cleaned photo is read in full."""
    before, now = PART_A_DATA["G5"], extract(client, auth_headers, "G5")
    assert "experience" not in before["sections"]
    assert before["warnings"] == ["no experience section found: the whole resume was used for experience"]
    assert before["workHistory"] == [] and before["yearsExperience"] == 0.0

    assert now["rawText"].split("\n")[:2] == ["PAOLO R. SANTIAGO", "Mobile: 0916 789 0123"]
    assert now["sections"]["experience"] == ("Bagger - Kabayan Mart\nApril 2022 - March 2025\n- Packed items for customers\n"
                                             "- Assisted at the checkout")
    assert now["sections"]["skills"] == before["sections"]["skills"] == "Customer service, Packing, Cash handling"
    assert now["sections"]["education"] == "Tarlac National High School\nSenior High School - TVL Strand"
    assert [(job["title"], job["employer"], job["start"], job["end"]) for job in now["workHistory"]] == [
        ("Bagger", "Kabayan Mart", "2022-04", "2025-03")]
    assert now["warnings"] == [] and now["yearsExperience"] == 3.0
    assert now["ocr"]["meanConfidence"] > 90


def test_the_layout_hints_are_never_returned(auth_headers):
    body = extract(client, auth_headers, "G3")
    assert set(body) == {"pageCount", "source", "ocr", "rawText", "standardizedText", "sections", "skillsText",
                         "experienceText", "yearsExperience", "profile", "workHistory", "warnings", "extractorVersion"}
    assert body["extractorVersion"] == "1.4.0"
    assert "Date of Birth: August 9, 1999" not in json.dumps(body)  # a paired hint line is not in the response


# ------------------------------------------------------------------ rule 9
def personal_values(key: str) -> list[str]:
    """The fixture's personal values that must never reach a log line (generic words like 'male' are left out)."""
    expected = ALL_FIXTURES[key][4]
    fields = ("firstName", "middleName", "lastName", "email", "contactNumber", "birthdate", "addressLine", "barangay", "zipCode")
    return [str(expected[field]) for field in fields if len(str(expected[field])) > 2]


@pytest.mark.parametrize("key", [fixture_param(key) for key in ALL_FIXTURES])
def test_rule_9_reading_a_resume_logs_nothing_personal(key, auth_headers, caplog, capsys):
    caplog.set_level(logging.DEBUG)
    extract(client, auth_headers, key)
    captured = capsys.readouterr()
    logged = caplog.text + captured.out + captured.err
    for value in personal_values(key):
        assert value not in logged


def test_rule_9_the_accuracy_report_prints_no_extracted_value(auth_headers, capsys):
    keys = NOT_OCR  # no Tesseract needed
    report(client, auth_headers, keys, with_scores=False)
    printed = capsys.readouterr().out
    assert "TOTAL" in printed
    for key in keys:
        for value in personal_values(key):
            assert value not in printed
