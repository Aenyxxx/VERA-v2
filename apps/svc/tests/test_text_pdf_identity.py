"""Decision 43: a text PDF is read exactly as before the new formats.

tests/fixtures/text_pdf_golden.json was written by tests/text_pdf_fixtures.py from the svc BEFORE decision 43 changed
it. The same PDFs must now give byte-identical text, sections, profile, years and warnings (source pdf_text, no OCR),
and therefore the same /match scores.
Item 83 (Dec 16, 2026) changed only the golden `profile`, on purpose and by hand (Title Case names; the barangay out of
addressLine; + barangay, zipCode); every other compared field is still the pre-decision-43 snapshot.
Item 90 (EXT-08, approved Dec 22, 2026): the golden file is NOT regenerated, but its two_column.pdf `sections` no longer
is what /extract returns: the sidebar's CONTACT heading now starts a `personal` section, so the contact lines leave
`header` (TWO_COLUMN_ITEM90 below). Skills, experience, education, references, certifications, work history, years,
warnings, profile, rawText and the scores are unchanged; one_column.pdf is identical in every field.
"""
import json

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.text_pdf_fixtures import COMPARED, GOLDEN, RESUMES, snapshot

client = TestClient(app)
GOLDEN_DATA = json.loads(GOLDEN.read_text(encoding="utf-8"))


def test_the_snapshot_covers_both_resumes():
    assert set(GOLDEN_DATA) == set(RESUMES) == {"one_column.pdf", "two_column.pdf"}
    assert GOLDEN_DATA["two_column.pdf"]["pageCount"] == 2


# Item 90: the two sections of two_column.pdf that move on purpose (old values: the golden file).
TWO_COLUMN_ITEM90 = {
    "header": "ANA REYES",
    "personal": "Email: ana.reyes@example.com\nMobile: 0918-765-4321\nMalolos, Bulacan",
}


def expected(name: str) -> dict:
    golden = GOLDEN_DATA[name]
    if name != "two_column.pdf":
        return golden
    return {**golden, "sections": {**golden["sections"], **TWO_COLUMN_ITEM90}}


def test_item_90_overrides_only_the_header_of_the_two_column_golden():
    golden = GOLDEN_DATA["two_column.pdf"]["sections"]
    assert golden["header"] == "ANA REYES\nCONTACT\nEmail: ana.reyes@example.com\nMobile: 0918-765-4321\nMalolos, Bulacan"
    assert "personal" not in golden
    assert set(expected("two_column.pdf")["sections"]) - set(golden) == {"personal"}


@pytest.mark.parametrize("name", sorted(RESUMES))
def test_text_pdf_extraction_is_byte_identical_to_before(name, auth_headers):
    now = snapshot(client, auth_headers)[name]
    for key in COMPARED:
        assert now[key] == expected(name)[key], f"{name}: {key} changed"
    assert now["rawText"].encode("utf-8") == GOLDEN_DATA[name]["rawText"].encode("utf-8")   # byte for byte


@pytest.mark.parametrize("name", sorted(RESUMES))
def test_text_pdf_source_is_pdf_text_without_ocr(name, auth_headers):
    response = client.post("/extract", files={"file": (name, RESUMES[name](), "application/pdf")}, headers=auth_headers)
    body = response.json()
    assert body["source"] == "pdf_text"
    assert body["ocr"] is None


@pytest.fixture
def word_overlap_similarity(monkeypatch):
    """A deterministic stand-in for SBERT + cosine (no model): word-set overlap, so the scores are non-trivial."""
    from app.matchers import algorithm

    def fake_embed(texts):
        return np.array(list(texts), dtype=object).reshape(-1, 1)

    def overlap(x, y):
        a, b = set(x.lower().split()), set(y.lower().split())
        return len(a & b) / len(a | b) if a | b else 0.0

    def fake_cosine(a, b):
        return np.array([[overlap(j[0], e[0]) for e in b] for j in a], dtype=float)

    monkeypatch.setattr(algorithm, "embed", fake_embed)
    monkeypatch.setattr(algorithm, "cosine_similarity_matrix", fake_cosine)


@pytest.mark.parametrize("name", sorted(RESUMES))
def test_text_pdf_scores_are_identical_to_before(name, auth_headers, word_overlap_similarity):
    job = {"skills": "Cash handling\nCustomer service\nStock counting", "experience": "Cashier\nStore crew\nAssist customers"}
    weights = {"skills": 0.5, "experience": 0.5}
    now_sections = snapshot(client, auth_headers)[name]["sections"]

    def match(sections):
        response = client.post("/match", json={"resume": {"sections": sections}, "job": job, "weights": weights}, headers=auth_headers)
        assert response.status_code == 200
        return response.json()

    before, after = match(GOLDEN_DATA[name]["sections"]), match(now_sections)
    assert after == before
    assert before["matchScore"] > 0  # a real comparison, not two zeros
