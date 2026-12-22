import pytest

from app.extractors.sections import split_sections


def test_split_sections_separates_references():
    text = (
        "MARIA CRUZ\nWORK EXPERIENCE\nHR Generalist — Megaworld\n"
        "EDUCATIONAL BACKGROUND\nBS in Psychology\n"
        "LICENSES & CERTIFICATIONS\nRegistered Psychometrician\n"
        "CHARACTER REFERENCES\nAtty. Roberto Mendoza\nHR Director, Megaworld"
    )
    sections = split_sections(text)
    assert sections["header"] == "MARIA CRUZ"
    assert sections["experience"] == "HR Generalist — Megaworld"
    assert sections["education"] == "BS in Psychology"
    assert "Mendoza" in sections["references"]
    assert "Mendoza" not in sections["experience"]


def test_headings_with_colons_and_symbols():
    text = "EXPERIENCE:\nDeveloper — ABC\n★ Skills\nPython, SQL"
    sections = split_sections(text)
    assert sections["experience"] == "Developer — ABC"
    assert sections["skills"] == "Python, SQL"


@pytest.mark.parametrize("heading", ["INTERNSHIP", "Internships", "Internship Experience", "OJT", "OJT Experience",
                                     "On-the-job Training", "ON THE JOB TRAINING", "Practicum"])
def test_an_internship_heading_is_work_experience(heading):
    """Item 90 (owner): an internship / OJT / practicum counts as work experience, wherever it is listed."""
    sections = split_sections(f"EDUCATION\nBulacan State University\n{heading}\nStore Intern - ClayGo\n486 hours")
    assert sections["education"] == "Bulacan State University"
    assert sections["experience"] == "Store Intern - ClayGo\n486 hours"


@pytest.mark.parametrize("heading", ["WORK IMMERSION", "Work Immersion Experience"])
def test_a_work_immersion_heading_is_never_work_experience(heading):
    sections = split_sections(f"WORK EXPERIENCE\nCashier - Kabayan Mart\n{heading}\nClayGo\nJanuary 2020 - March 2020")
    assert sections["experience"] == "Cashier - Kabayan Mart"
    assert sections["other"] == "ClayGo\nJanuary 2020 - March 2020"


@pytest.mark.parametrize("line", ["OJT", "Internship", "Work Immersion"])
def test_a_work_word_followed_by_dates_is_a_job_line_not_a_heading(line):
    sections = split_sections(f"WORK EXPERIENCE\nCashier - Kabayan Mart\n{line}\n\nJanuary 2020 - March 2020")
    assert sections["experience"] == f"Cashier - Kabayan Mart\n{line}\n\nJanuary 2020 - March 2020"


def test_long_sentences_are_not_headings():
    text = "SKILLS\nI have five years of experience in payroll administration and HR."
    sections = split_sections(text)
    assert "payroll" in sections["skills"]
    assert "experience" not in sections