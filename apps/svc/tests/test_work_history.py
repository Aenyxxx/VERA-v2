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


# ------------------------------------------------------------------ item 90: never guess a title or an employer
def heads(text: str) -> list[tuple]:
    return [(e["title"], e["employer"], e["start"], e["end"]) for e in extract_work_history(text)]


@pytest.mark.parametrize("text, expected", [
    # a company line first, then the title (J5): the company word says which is which
    ("Kabayan Mart\nCashier\nJanuary 2021 - December 2023\n- Handled cash",
     [("Cashier", "Kabayan Mart", "2021-01", "2023-12")]),
    # the title, then the company (G6): the first lines under the heading, the job word says which is which
    ("Store Crew\nClayGo\nJan 2021 - Dec 2024\nArranged items.", [("Store Crew", "ClayGo", "2021-01", "2024-12")]),
    # a separator with the company first: the parts swap when only the second names a job
    ("Kabayan Mart - Cashier\nJan 2020 - Dec 2020", [("Cashier", "Kabayan Mart", "2020-01", "2020-12")]),
    # the employer on the line below a "Title | dates" row (J3, H8)
    ("Cashier\n06/2021 - Present\nKabayan Mart\n- Processed payments", [("Cashier", "Kabayan Mart", "2021-06", None)]),
    # "Title - Employer", then a location line, then the dates (H4): the location stays a duty
    ("Forklift Operator - Northline Logistics\nLocation: Makati City\nMarch 2019 - February 2024",
     [("Forklift Operator", "Northline Logistics", "2019-03", "2024-02")]),
])
def test_title_and_employer_come_only_from_evidence(text, expected):
    assert heads(text) == expected


def test_a_short_duty_without_a_bullet_is_never_the_employer():
    """J14: the jobs show the shape title / company / dates; the last job has no company line, and the short duty
    above its title ("Assisted customers") is not taken as one (owner change 2)."""
    text = ("Cashier\nKabayan Mart\nJanuary 2022 - December 2024\nAssisted customers\nCounted the cash drawer\n"
            "Bagger\nClayGo\nMarch 2020 - December 2021\nPacked groceries\nAssisted customers\n"
            "Utility Staff\nJune 2018 - February 2020\nCleaned the warehouse")
    entries = extract_work_history(text)
    assert [(e["title"], e["employer"]) for e in entries] == [("Cashier", "Kabayan Mart"), ("Bagger", "ClayGo"),
                                                              ("Utility Staff", "")]
    assert entries[1]["duties"] == "Packed groceries\nAssisted customers"     # the duty stays where it was


def test_a_second_role_under_one_company_keeps_a_blank_employer():
    """J6: the company line belongs to the first role; the second role's employer is never guessed."""
    assert heads("Kabayan Mart\nCashier\nJune 2022 - Present\n- Handled cash\nBagger\nJanuary 2020 - May 2022\n- Packed")\
        == [("Cashier", "Kabayan Mart", "2022-06", None), ("Bagger", "", "2020-01", "2022-05")]


def test_a_plain_short_line_below_the_dates_is_not_the_employer_without_evidence():
    assert heads("Cashier\nJanuary 2022 - December 2024\nCounted cash\nIssued receipts") == [
        ("Cashier", "", "2022-01", "2024-12")]


# ------------------------------------------------------------------ item 90: dates (owner Q1, Q2, rule 10)
@pytest.mark.parametrize("dates, start, end", [
    ("Jan. '20 - Dec. '21", "2020-01", "2021-12"),          # two-digit years: an apostrophe and a month name
    ("Jan ’20 – Present", "2020-01", None),                 # Word's apostrophe, en dash
    ("Jan. ‘20 - Dec. ′21", "2020-01", "2021-12"),          # OCR's apostrophes
    ("Jan '49 - Feb '49", "2049-01", "2049-02"),            # pivot: '49 is 2049 ...
    ("Jan '50 - Feb '50", "1950-01", "1950-02"),            # ... and '50 is 1950
    ("Jan. '20 - Dec 21", "2020-01", ""),                   # one side unclear: only that side is blank
    ("Jan 20 - March 2021", "", "2021-03"),
    ("Jan 2020 -", "2020-01", ""),                          # a missing end is never Present
    ("Jan 20 - Dec 21", "", ""),                            # "20" may be a day: both blank, the job kept
    ("06/21 - 08/22", "", ""),
    ("20-21", "", ""),
    ("'20 - '21", "", ""),                                  # no month name: never a year
    ("'19 - '21", "", ""),
])
def test_two_digit_and_unclear_dates(dates, start, end):
    [entry] = extract_work_history(f"Cashier - Kabayan Mart\n{dates}")
    assert (entry["title"], entry["start"], entry["end"]) == ("Cashier", start, end)


def test_a_blank_end_is_never_a_current_job():
    """Rule 10: None means Present / Current only; an unknown end is "" (the API keeps it blank, the form asks)."""
    for text in ("Cashier - Kabayan Mart\nJan 2020 -", "Cashier - Kabayan Mart\nJan 20 - Dec 21",
                 "Store Operations Intern - ClayGo\n486 hours"):
        [entry] = extract_work_history(text)
        assert entry["end"] == "" and entry["end"] is not None
    [current] = extract_work_history("Cashier - Kabayan Mart\nJan 2020 - Present")
    assert current["end"] is None


def test_unclear_numbers_inside_a_line_are_no_dates():
    assert extract_work_history("Unit 20-21, Phase 2\nCashier at the counter") == []


@pytest.mark.parametrize("dates, months", [("2019 - 2021", 24), ("2020 - 2020", 12), ("2016-2017", 12)])
def test_year_only_months_agree_with_the_total_years(dates, months):
    """Owner Q2: decision 45 kept exactly; the work history months = the total years × 12."""
    from app.matchers.rules import total_years
    [entry] = extract_work_history(f"Cashier - Kabayan Mart\n{dates}")
    first, last = (int(entry[k][:4]) * 12 + int(entry[k][5:]) - 1 for k in ("start", "end"))
    assert last - first + 1 == months == round(total_years([dates]) * 12)


def test_a_lone_year_is_no_job_and_never_current():
    assert extract_work_history("Cashier - Kabayan Mart\n2020\n- Handled cash") == []


def test_kabayan_mart_on_the_date_line_is_no_march():
    """Owner §13.1: "Mart" is no month; the year range on the same line reads as the years only. Stop 2b (owner, point
    7; CHANGED from ("Kabayan Mart", "", ...)): a lone company line with no job word is the employer, the title blank."""
    assert heads("Kabayan Mart 2019 - 2021") == [("", "Kabayan Mart", "2019-01", "2020-12")]
    assert heads("Kabayan Mart\n2019 - 2021") == [("", "Kabayan Mart", "2019-01", "2020-12")]
    assert heads("Cashier - Kabayan Mart\n2019 - 2021") == [("Cashier", "Kabayan Mart", "2019-01", "2020-12")]


def test_a_range_that_wraps_at_the_dash_is_one_job():
    """Owner §13.1 (flagged): "Jan 2020 -" / "Dec 2021" is one job, 2020-01 ... 2021-12, as the total years read it."""
    entries = extract_work_history("Cashier - Kabayan Mart\nJan 2020 -\nDec 2021\n- Handled cash")
    assert [(e["title"], e["start"], e["end"], e["duties"]) for e in entries] == [
        ("Cashier", "2020-01", "2021-12", "Handled cash")]
    assert heads("Cashier - Kabayan Mart\nJan 2020 to\nPresent") == [("Cashier", "Kabayan Mart", "2020-01", None)]


@pytest.mark.parametrize("text", [
    "Cashier - Kabayan Mart\nJan 2020 - Dec 2021\nPromoted to head cashier in 2021 -\n2022",
    "Cashier - Kabayan Mart\nJan 2020 - Dec 2021\nWorked the night shift -\nDec 2021",
])
def test_a_line_ending_with_a_dash_that_is_not_a_date_never_joins_the_next_line(text):
    entries = extract_work_history(text)
    assert len(entries) == 1 and entries[0]["start"] == "2020-01" and entries[0]["end"] == "2021-12"
    assert entries[0]["duties"].split("\n")[-1] in ("2022", "Dec 2021")       # the next line stays a duty, alone


# ------------------------------------------------------------------ item 90: internship / OJT / practicum (owner)
@pytest.mark.parametrize("text, expected", [
    ("Store Operations Intern - ClayGo\n486 hours", [("Store Operations Intern", "ClayGo", "", "")]),
    ("OJT: Kabayan Mart (486 hours)", [("OJT", "Kabayan Mart", "", "")]),
    ("OJT: Kabayan Mart - Cashier Trainee\nJanuary 2024 - March 2024",
     [("Cashier Trainee", "Kabayan Mart", "2024-01", "2024-03")]),
])
def test_an_internship_entry_is_a_job_and_hours_give_no_dates(text, expected):
    assert heads(text) == expected


def test_hours_stay_in_the_duties():
    [entry] = extract_work_history("OJT: Kabayan Mart (486 hours)\n- Handled cash")
    assert entry["duties"] == "486 hours\nHandled cash"


@pytest.mark.parametrize("duty", ["Assisted the OJT coordinator", "Trained intern staff", "Handled the internship program"])
def test_an_internship_word_inside_a_duty_starts_no_job(duty):
    entries = extract_work_history(f"Cashier - Kabayan Mart\nJan 2020 - Dec 2021\n{duty}\n- Issued receipts")
    assert [(e["title"], e["duties"]) for e in entries] == [("Cashier", f"{duty}\nIssued receipts")]


def test_work_immersion_listed_under_work_experience_stays_a_job_as_before():
    assert heads("Work Immersion\nJanuary 2020 - March 2020\nCashier - Kabayan Mart\nJanuary 2022 - May 2024") == [
        ("Work Immersion", "", "2020-01", "2020-03"), ("Cashier", "Kabayan Mart", "2022-01", "2024-05")]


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
