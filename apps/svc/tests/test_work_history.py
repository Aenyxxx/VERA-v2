"""EXT-07 (decision 45): work history entries from the experience section. Informational only, never scored."""
import fitz
import pytest
from fastapi.testclient import TestClient

from app.extractors.work_history import MAX_DUTIES, MAX_ENTRIES, extract_work_history
from app.main import app

client = TestClient(app)


def job(title, employer, start, end, duties=""):
    return {"title": title, "employer": employer, "start": start, "end": end, "duties": duties}


def test_title_line_then_dates_then_bullets():
    text = "Cashier - Kabayan Mart\nMarch 2022 - June 2025\n- Processed payments\n- Issued receipts"
    assert extract_work_history(text) == [job("Cashier", "Kabayan Mart", "2022-03", "2025-06", "Processed payments\nIssued receipts")]


@pytest.mark.parametrize("dates, start, end", [
    ("March 2022 - June 2025", "2022-03", "2025-06"),
    ("Mar. 2022 – Jun. 2025", "2022-03", "2025-06"),        # abbreviated months, en dash
    ("Sept 2022 — Jan 2023", "2022-09", "2023-01"),           # em dash
    ("06/2021 to 08/2021", "2021-06", "2021-08"),             # numeric, "to"
    ("Jan 2020 until Dec 2020", "2020-01", "2020-12"),       # "until"
    ("2019 - 2021", "2019-01", "2020-12"),                    # year only: the same months as yearsExperience (rules.py)
    ("2021 - 2021", "2021-01", "2021-12"),                    # one year
])
def test_date_formats(dates, start, end):
    [entry] = extract_work_history(f"Helper - Shop\n{dates}")
    assert (entry["start"], entry["end"]) == (start, end)


@pytest.mark.parametrize("word", ["Present", "present", "Current", "Now", "to date", "Ongoing"])
def test_present_end_is_none(word):
    [entry] = extract_work_history(f"Barista - Kape Co.\nMarch 2024 - {word}")
    assert entry["start"] == "2024-03" and entry["end"] is None


def test_dates_on_the_job_line():
    text = "Barista at Kape Co. | Mar 2020 to Present\n• Made drinks\nCook, Lutong Bahay (Jan 2018 - Feb 2020)\n* Cooked"
    assert extract_work_history(text) == [
        job("Barista", "Kape Co.", "2020-03", None, "Made drinks"),
        job("Cook", "Lutong Bahay", "2018-01", "2020-02", "Cooked"),
    ]


@pytest.mark.parametrize("header, title, employer", [
    ("Cashier - Kabayan Mart", "Cashier", "Kabayan Mart"),
    ("Cashier – Kabayan Mart", "Cashier", "Kabayan Mart"),
    ("Cashier | Kabayan Mart", "Cashier", "Kabayan Mart"),
    ("Cashier at Kabayan Mart", "Cashier", "Kabayan Mart"),
    ("Store Crew, ClayGo, Baliwag", "Store Crew", "ClayGo, Baliwag"),  # the first separator only
    ("Sales Associate", "Sales Associate", ""),                        # no separator: the employer is left empty
])
def test_title_and_employer(header, title, employer):
    [entry] = extract_work_history(f"{header}\nJan 2020 - Dec 2020")
    assert (entry["title"], entry["employer"]) == (title, employer)


def test_two_jobs_duties_stop_at_the_next_job_line():
    text = (
        "Store Crew - ClayGo\nJune 2023 - May 2025\n- Stocked shelves\n- Assisted customers\n"
        "Sales Clerk - Puregold\nJanuary 2021 - April 2023\n- Counted stock"
    )
    assert extract_work_history(text) == [
        job("Store Crew", "ClayGo", "2023-06", "2025-05", "Stocked shelves\nAssisted customers"),
        job("Sales Clerk", "Puregold", "2021-01", "2023-04", "Counted stock"),
    ]


def test_overlapping_jobs_are_both_listed():
    text = "Cashier - A\nJan 2020 - Dec 2021\nTutor - B\nJun 2021 - Present"
    entries = extract_work_history(text)
    assert [(e["title"], e["start"], e["end"]) for e in entries] == [("Cashier", "2020-01", "2021-12"), ("Tutor", "2021-06", None)]


def test_no_job_line_above_a_bullet():
    [entry] = extract_work_history("- a duty first\nJan 2020 - Dec 2020\n- Packed goods")
    assert (entry["title"], entry["employer"], entry["duties"]) == ("", "", "Packed goods")


def test_an_unreadable_range_is_skipped():
    # "13/2020" is not a month: the range does not parse, so no job starts there
    assert extract_work_history("Helper - Shop\n13/2020 - 14/2020\n- did things") == []


@pytest.mark.parametrize("text", ["", None, "   \n  ", "Hardworking and honest, no dates here"])
def test_no_section_or_no_dates_gives_an_empty_list(text):
    assert extract_work_history(text) == []


def test_limits():
    many = "\n".join(f"Job {i} - Shop {i}\nJan {2000 + i} - Dec {2000 + i}" for i in range(MAX_ENTRIES + 5))
    assert len(extract_work_history(many)) == MAX_ENTRIES
    [entry] = extract_work_history("Writer - Desk\nJan 2020 - Dec 2020\n" + "x" * (MAX_DUTIES + 50))
    assert len(entry["duties"]) == MAX_DUTIES


def test_extract_endpoint_returns_work_history(auth_headers):
    doc = fitz.open()
    page = doc.new_page()
    lines = ["JUAN DELA CRUZ", "Email: juan@example.com", "EXPERIENCE", "Cashier - Kabayan Mart", "March 2022 - Present",
             "- Processed cash and cashless payments", "EDUCATION", "Baliuag National High School", "SKILLS", "Cash handling"]
    for i, line in enumerate(lines):
        page.insert_text((72, 72 + 16 * i), line, fontsize=11)
    response = client.post("/extract", files={"file": ("r.pdf", doc.tobytes(), "application/pdf")}, headers=auth_headers)
    assert response.status_code == 200, response.text
    assert response.json()["workHistory"] == [
        job("Cashier", "Kabayan Mart", "2022-03", None, "Processed cash and cashless payments"),
    ]
