"""Item 83 Part C: NORMALIZE (app/extractors/normalize.py), the canonical text the personal fields read. Fake values only."""
import logging
import os

import pytest
from fastapi.testclient import TestClient

from app.extractors.normalize import (
    HEADINGS, _split, canonical_date, canonical_line, canonical_text, docx_blocks, heading_of, label_of, normalize_docx,
    pdf_blocks,
)
from app.extractors.sections import _heading_name
from app.main import app
from scripts.show_canonical import show
from tests.resume_fixtures import EVERY_FIXTURE, cells, docx, p, text_pdf

client = TestClient(app)


def item(x0, y0, x1, y1, text, size=10.0):
    return {"text": text, "box": (x0, y0, x1, y1), "size": size}


def page(items, width=595.0, height=842.0):
    return {"width": width, "height": height, "items": items}


def lines_of(*rows, lead=True) -> list[str]:
    """The canonical text of one block whose rows are given as lists of item texts (a str is a one-item row)."""
    block = {"rows": [[{"text": text} for text in ([row] if isinstance(row, str) else row)] for row in rows],
             "lead": lead}
    return canonical_text([block]).split("\n")


def under(lines: list[str], heading: str) -> list[str]:
    start = lines.index(heading) + 1
    names = {name for name, _ in HEADINGS}
    end = next((i for i in range(start, len(lines)) if lines[i] in names), len(lines))
    return lines[start:end]


# ------------------------------------------------------------------ the heading map
P, S, W, E, K = "PERSONAL INFORMATION", "SUMMARY", "WORK EXPERIENCE", "EDUCATION", "SKILLS"


@pytest.mark.parametrize(
    "text, heading",
    [
        ("PERSONAL INFORMATION", P), ("Personal Particulars", P), ("Personal Data:", P), ("BIO-DATA", P),
        ("Personal Profile", P), ("Basic Information", P), ("Contact", P), ("CONTACT ME", P), ("Get in touch", P),
        ("Contact Details", P),
        ("About me", S), ("Personal summary", S), ("Career Objective", S), ("PROFILE", S), ("Executive Summary", S),
        ("Career History", W), ("Employment Record", W), ("Work History", W), ("Professional Experience", W),
        ("Relevant Experience", W), ("Positions Held", W), ("EMPLOYMENT", W), ("Work Background", W),
        ("Educational Attainment", E), ("Academic Background", E), ("Schools Attended", E),
        ("Key Skills", K), ("Core Competencies", K), ("Skills & Abilities", K), ("Areas of Expertise", K),
        ("Technical Skills:", K), ("★ SKILLS ★", K), ("Strengths", K),
        ("Licenses & Certifications", "CERTIFICATIONS"), ("Civil Service Eligibility", "CERTIFICATIONS"),
        ("Trainings and Seminars", "TRAININGS"), ("Seminars Attended", "TRAININGS"), ("Workshops", "TRAININGS"),
        ("Awards", "AWARDS"), ("Honors", "AWARDS"), ("Organizations", "AFFILIATIONS"), ("Languages", "LANGUAGES"),
        ("Hobbies", "INTERESTS"), ("Declaration", "DECLARATION"), ("Projects", "PROJECTS"),
        ("Character References", "REFERENCES"), ("Emergency Contact", "REFERENCES"),
        ("In case of emergency", "REFERENCES"), ("Person to Contact", "REFERENCES"), ("Contact Persons", "REFERENCES"),
        # not headings
        ("Experience in sales and cashiering", None), ("Contact Person No.", None), ("Emergency Contact No.", None),
        ("Contact No.: 0917 000 0000", None), ("Juan Dela Cruz", None), ("OJT", None), ("Internship", None),
    ],
)
def test_heading_synonyms(text, heading):
    assert heading_of(text) == heading


def test_every_canonical_heading_is_one_the_section_reader_already_knows():
    for name, _ in HEADINGS:
        assert heading_of(name) == name
        assert _heading_name(name) is not None


# ------------------------------------------------------------------ the label map (whole label only)
B, PA, PMA, MN = "Birthday", "Present Address", "Permanent Address", "Mobile No."


@pytest.mark.parametrize(
    "text, label",
    [
        ("D.O.B.:", B), ("DOB", B), ("Date of Birth (mm/dd/yyyy)", B), ("Birth Date", B), ("Birthdate:", B),
        ("Bday", B), ("B-day", B), ("Born", B), ("Born on", B), ("Date Born", B),
        ("Place of Birth", "Place of Birth"), ("Birthplace", "Place of Birth"),
        ("Gender", "Sex"), ("Marital Status", "Civil Status"), ("Status", "Civil Status"),
        ("Current Address", PA), ("Address (Present)", PA), ("Present Add.", PA), ("Residence", PA),
        ("Address (Permanent)", PMA), ("Provincial Address", PMA), ("Permanent Add.", PMA),
        ("Home Address", "Address"), ("Location", "Address"), ("Add.", "Address"),
        ("Cellphone No.", MN), ("Contact No.", MN), ("Contact", MN), ("CP No.", MN), ("Phone", MN),
        ("Tel. No.", "Telephone"), ("Landline", "Telephone"), ("E-mail Address", "Email"), ("Email Add.", "Email"),
        ("Given Name", "First Name"), ("Surname", "Last Name"), ("Name Extension", "Suffix"), ("Full Name", "Name"),
        ("Zip Code", "ZIP Code"), ("Postal Code", "ZIP Code"), ("Age", "Age"),
        # not a whole known label: never rewritten
        ("Contact Person", None), ("Contact Person No.", None), ("Emergency Contact No.", None), ("Mother's Name", None),
        ("Supervisor", None), ("Address of employer", None), ("Age range", None),
    ],
)
def test_label_synonyms_match_the_whole_label_only(text, label):
    assert label_of(text) == label


# ------------------------------------------------------------------ birthday formats
@pytest.mark.parametrize(
    "value, iso",
    [
        ("January 5, 1998", "1998-01-05"), ("Jan 5 1998", "1998-01-05"), ("Jan. 5, 1998", "1998-01-05"),
        ("JAN.5,1998", "1998-01-05"), ("January 5th, 1998", "1998-01-05"), ("January 05 1998", "1998-01-05"),
        ("Sept. 9, 1997", "1997-09-09"), ("5 January 1998", "1998-01-05"), ("5th of January 1998", "1998-01-05"),
        ("the 5th of January, 1998", "1998-01-05"), ("5th day of January 1998", "1998-01-05"),
        ("05-Jan-1998", "1998-01-05"), ("05/Jan/1998", "1998-01-05"), ("5 Jan. 1998", "1998-01-05"),
        ("05.Jan.1998", "1998-01-05"), ("Jan-05-1998", "1998-01-05"), ("January-05-1998", "1998-01-05"),
        ("Jan/05/1998", "1998-01-05"), ("1998-01-05", "1998-01-05"), ("1998/01/05", "1998-01-05"),
        ("1998.01.05", "1998-01-05"), ("1998 January 5", "1998-01-05"), ("1998-Jan-05", "1998-01-05"),
        ("01/05/1998", "1998-01-05"), ("01-05-1998", "1998-01-05"), ("01.05.1998", "1998-01-05"),
        ("1/5/1998", "1998-01-05"), ("01–05–1998", "1998-01-05"), ("25/01/1998", "1998-01-25"),
        ("January 5, 1998 (26 years old)", "1998-01-05"),
    ],
)
def test_birthday_formats(value, iso):
    assert canonical_date(value) == iso


@pytest.mark.parametrize("value", ["01/05/98", "January 1998", "January 5", "02/30/1998", "13/13/1998", "27"])
def test_dates_that_are_left_as_written(value):
    assert canonical_date(value) == ""
    assert canonical_line("Birthday", value) == f"Birthday: {value}"


def test_age_is_never_a_birthday():
    assert lines_of("JUAN B. CRUZ", "Age: 27", "DOB: Jan-05-1998") == ["JUAN B. CRUZ", "Age: 27", "Birthday: 1998-01-05"]
    assert lines_of("JUAN B. CRUZ", "Age", "27") == ["JUAN B. CRUZ", "Age: 27"]


# ------------------------------------------------------------------ the scope: rewritten only in the applicant's details
def test_labels_are_rewritten_only_in_the_header_and_under_personal_information():
    lines = lines_of("JUAN B. CRUZ", "DOB: Jan-05-1998", "Location: Pasig City",
                     "Career History", "Location: Makati City", "Contact No.: 0917 000 0000", "Status: Contractual",
                     "Personal Particulars", "Gender: Male", "Contact No.: 0920 777 1234")
    assert lines[:3] == ["JUAN B. CRUZ", "Birthday: 1998-01-05", "Address: Pasig City"]
    assert under(lines, "PERSONAL INFORMATION") == ["Sex: Male", "Mobile No.: 0920 777 1234"]
    assert under(lines, "WORK EXPERIENCE") == ["Location: Makati City", "Contact No.: 0917 000 0000", "Status: Contractual"]


def test_h4_job_lines_written_as_two_items_are_never_paired_outside_the_personal_details():
    lines = lines_of("ROMEO S. VALDEZ", "WORK EXPERIENCE", ["Location", "Makati City"], ["Contact No.", "0917 000 0000"],
                     ["Status", ":", "Contractual"])
    assert under(lines, "WORK EXPERIENCE") == ["Location", "Makati City", "Contact No.", "0917 000 0000", "Status", ":",
                                               "Contractual"]


@pytest.mark.parametrize("rows", [
    ["Contact Person: Maria Santos", "Contact Person No.: 0918 111 2222", "Emergency Contact No.: 0918 333 4444"],
    [["Contact Person", ":", "Maria Santos"], ["Contact Person No.", ":", "0918 111 2222"],
     ["Emergency Contact No.", ":", "0918 333 4444"]],
    [["Contact Person:", "Maria Santos"], ["Contact Person No.:", "0918 111 2222"], ["Emergency Contact No.:", "0918 333 4444"]],
])
def test_h3_contact_person_lines_are_kept_as_written_and_never_become_mobile_no(rows):
    lines = lines_of("PERSONAL DATA", ["Mobile No.", ":", "0919 555 7788"], *rows)
    assert under(lines, "PERSONAL INFORMATION") == [
        "Mobile No.: 0919 555 7788", "Contact Person: Maria Santos", "Contact Person No.: 0918 111 2222",
        "Emergency Contact No.: 0918 333 4444"]


def test_a_value_is_never_a_label_or_a_heading():
    # two labels side by side are two labels; "CONTACT" beside a heading is neither paired nor rewritten (it is also a
    # heading name), and a heading that shares its row is kept as a plain line
    assert lines_of(["Birthday", "Sex"], ["CONTACT", "SKILLS"]) == ["Birthday:", "Sex:", "CONTACT", "SKILLS"]


# ------------------------------------------------------------------ wraps and stacked labels (personal scope)
def test_a_wrapped_address_is_joined_while_it_names_more_parts():
    assert lines_of("Address: Unit 4B, 12 Mabini St., Brgy. San", "Antonio, Pasig City, Metro Manila 1600",
                    "Sex: Male") == ["Address: Unit 4B, 12 Mabini St., Brgy. San Antonio, Pasig City, Metro Manila 1600",
                                     "Sex: Male"]


def test_a_complete_address_is_not_joined_to_the_next_line():
    assert lines_of("Address: 12 Mabini St., Brgy. Uno, Angeles City, Pampanga", "Friendly and hardworking") == [
        "Address: 12 Mabini St., Brgy. Uno, Angeles City, Pampanga", "Friendly and hardworking"]


def test_a_phone_or_an_email_is_never_joined_to_an_address():
    assert lines_of("Address: Purok 2, Brgy. Lourdes,", "0917 555 0101", "ana@example.com") == [
        "Address: Purok 2, Brgy. Lourdes,", "0917 555 0101", "ana@example.com"]


def test_a_wrapped_birthday_is_joined():
    assert lines_of("Date of Birth: September 21,", "1996") == ["Birthday: 1996-09-21"]


def test_a_label_above_its_value_is_one_line():
    assert lines_of("Sex", "Male", "Address", "Blk 2 Lot 14, Brgy. Bancal,", "Meycauayan City, Bulacan 3020") == [
        "Sex: Male", "Address: Blk 2 Lot 14, Brgy. Bancal, Meycauayan City, Bulacan 3020"]


# ------------------------------------------------------------------ the canonical order
def test_sections_are_written_in_one_order_with_references_last():
    lines = lines_of("ANA CRUZ", "CHARACTER REFERENCES", "Name: Pedro Santos", "Skills", "Cash handling",
                     "PERSONAL DETAILS", "Sex: Female", "Career History", "Cashier - Kabayan Mart")
    assert lines == ["ANA CRUZ", "PERSONAL INFORMATION", "Sex: Female", "WORK EXPERIENCE", "Cashier - Kabayan Mart",
                     "SKILLS", "Cash handling", "REFERENCES", "Name: Pedro Santos"]


def test_an_empty_resume_gives_an_empty_text():
    assert canonical_text([]) == ""


# ------------------------------------------------------------------ stage A: sidebars, tables, dates, pages
def sidebar_page():
    """A narrow contact sidebar (left, little text) beside a long main column, rows interleaved by height."""
    side = [item(30, 100 + 30 * i, 120, 112 + 30 * i, text, 8) for i, text in enumerate(
        ["CONTACT", "0917 222 3141", "Address", "Blk 2, Brgy. Uno,", "Angeles City, Pampanga", "Sex", "Male"])]
    main = [item(200, 95 + 18 * i, 500, 108 + 18 * i, f"Main column line {i} about the warehouse work done there", 9.5)
            for i in range(30)]
    return page(side + main)


def test_a_narrow_sidebar_is_its_own_block_never_interleaved_with_the_main_column():
    pg = sidebar_page()
    assert _split(pg) is not None
    lines = canonical_text(pdf_blocks([pg])).split("\n")
    assert under(lines, "PERSONAL INFORMATION") == ["0917 222 3141", "Address: Blk 2, Brgy. Uno, Angeles City, Pampanga",
                                                    "Sex: Male"]
    assert lines[:30] == [f"Main column line {i} about the warehouse work done there" for i in range(30)]


def test_a_label_value_table_is_read_across_not_split():
    labels = ["Birthday", "Sex", "Height", "Email", "Mobile No."]
    values = ["May 1, 1998", "Female", "155 cm", "ana@example.com", "0917 555 0101"]
    pg = page([item(40, 100 + 20 * i, 110, 112 + 20 * i, text) for i, text in enumerate(labels)]
              + [item(200, 100 + 20 * i, 330, 112 + 20 * i, text) for i, text in enumerate(values)])
    assert _split(pg) is None
    assert canonical_text(pdf_blocks([pg])).split("\n") == [
        "Birthday: 1998-05-01", "Sex: Female", "Height: 155 cm", "Email: ana@example.com", "Mobile No.: 0917 555 0101"]


def test_a_column_of_job_dates_is_not_a_sidebar():
    titles = [item(50, 100 + 60 * i, 300, 112 + 60 * i, "Store Crew at a big supermarket branch in the city " * 2)
              for i in range(8)]
    dates = [item(430, 100 + 60 * i, 520, 112 + 60 * i, f"Jan 20{10 + i} - Dec 20{11 + i}") for i in range(8)]
    assert _split(page(titles + dates)) is None


def test_page_one_columns_start_in_the_header_and_page_two_continues_the_section():
    page_one = page([item(50, 60, 300, 80, "JUAN CRUZ", 20), item(50, 100, 200, 112, "WORK EXPERIENCE"),
                     item(50, 120, 250, 132, "Cashier - Kabayan Mart")])
    page_two = page([item(50, 60, 250, 72, "Packer - Northline"), item(50, 90, 250, 102, "PERSONAL INFORMATION"),
                     item(50, 110, 250, 122, "Sex: Male")])
    assert canonical_text(pdf_blocks([page_one, page_two])).split("\n") == [
        "JUAN CRUZ", "PERSONAL INFORMATION", "Sex: Male", "WORK EXPERIENCE", "Cashier - Kabayan Mart",
        "Packer - Northline"]


# ------------------------------------------------------------------ item 90: rows, job dates and the blocks' columns
def test_a_row_is_anchored_on_its_first_item_so_two_lines_of_one_column_never_chain():
    """A tall item of the other column overlaps two lines of one column: they stay two rows (H1's follow-up)."""
    items = [item(30, 100, 120, 110, "alpha"), item(300, 100, 400, 122, "beta"), item(30, 111, 120, 121, "gamma")]
    rows = pdf_blocks([page(items)])[0]["rows"]
    assert [[i["text"] for i in row] for row in rows] == [["alpha", "beta"], ["gamma"]]


def test_a_date_column_beside_a_two_column_page_is_read_across():
    """Right-aligned job dates on a page EXT-01 would cut into columns: the dates stay on the rows of their jobs."""
    left = [item(40, 100 + 40 * i, 280, 112 + 40 * i, f"Store Crew - Branch {i} of the big supermarket chain") for i in range(6)]
    duties = [item(40, 115 + 40 * i, 280, 127 + 40 * i, "Arranged items on shelves and counted stock") for i in range(6)]
    dates = [item(460, 100 + 40 * i, 560, 112 + 40 * i, f"Jan 20{10 + i} - Dec 20{11 + i}") for i in range(6)]
    assert _split(page(left + duties + dates)) is None


def test_a_job_table_is_read_across():
    """Rows of dates | title, company | duties (J4) are never cut into columns."""
    rows = [(f"20{10 + i}-20{12 + i}", f"Cashier, Shop {i}", f"Handled cash and gave correct change {i}") for i in range(4)]
    items = [it for i, (d, t, w) in enumerate(rows) for it in (
        item(40, 120 + 20 * i, 90, 132 + 20 * i, d), item(150, 120 + 20 * i, 260, 132 + 20 * i, t),
        item(330, 120 + 20 * i, 520, 132 + 20 * i, w))]
    items.append(item(40, 60, 200, 80, "LEA C. SANTOS", 20))
    assert _split(page(items)) is None
    texts = [[i["text"] for i in row] for row in pdf_blocks([page(items)])[0]["rows"]]
    assert texts[1] == ["2010-2012", "Cashier, Shop 0", "Handled cash and gave correct change 0"]


def test_each_block_says_its_page_and_its_column():
    blocks = pdf_blocks([sidebar_page(), page([item(50, 60, 250, 72, "Packer - Northline")])])
    # the main column (right) starts higher than the sidebar (left), so it is read first, as EXT-01 does
    assert [(b["page"], b["column"], b["lead"]) for b in blocks] == [(0, "right", True), (0, "left", True),
                                                                     (1, None, False)]


# ------------------------------------------------------------------ Word files
def test_docx_label_rows_pair_across_cells_and_join_a_value_of_several_paragraphs():
    rows = [[["BEA RAMOS"]], [["PERSONAL INFORMATION"]],
            [["Birthday"], [":"], ["June 3, 1996"]],
            [["Date of Birth"], ["Feb. 14, 1999"], ["Sex"], ["Female"]],
            [["Present Address"], ["Lot 8 Blk 3, Brgy. Malanday", "Valenzuela City, Metro Manila 1444"]],
            [["WORK EXPERIENCE"]], [["Clerk"], ["2020 - 2024"]]]
    assert canonical_text(docx_blocks(rows)).split("\n") == [
        "BEA RAMOS", "PERSONAL INFORMATION", "Birthday: 1996-06-03", "Birthday: 1999-02-14", "Sex: Female",
        "Present Address: Lot 8 Blk 3, Brgy. Malanday, Valenzuela City, Metro Manila 1444",
        "WORK EXPERIENCE", "Clerk", "2020 - 2024"]


def test_docx_layout_table_cells_are_separate_blocks_starting_in_the_header():
    rows = [[["CONTACT", "0917 555 0101", "Sex", "Female"], ["ANA CRUZ", "WORK EXPERIENCE", "Cashier"]]]
    assert canonical_text(docx_blocks(rows)).split("\n") == [
        "ANA CRUZ", "PERSONAL INFORMATION", "0917 555 0101", "Sex: Female", "WORK EXPERIENCE", "Cashier"]


BOX = ["PERSONAL INFORMATION", "Date of Birth: Jan. 5, 1998", "Present Address: Lot 8 Blk 3, Brgy. Malanday,",
       "Valenzuela City, Metro Manila 1444"]


def test_docx_a_one_cell_box_gives_one_row_per_line_so_its_heading_and_labels_are_read():
    assert canonical_text(docx_blocks([[["CARMINA D. LOPEZ"]], [BOX]])).split("\n") == [
        "CARMINA D. LOPEZ", "PERSONAL INFORMATION", "Birthday: 1998-01-05",
        "Present Address: Lot 8 Blk 3, Brgy. Malanday, Valenzuela City, Metro Manila 1444"]


def test_docx_a_one_cell_box_reaches_the_profile(auth_headers):
    data = docx(p("CARMINA D. LOPEZ", 20) + "<w:tbl>" + cells("".join(p(line) for line in BOX)) + "</w:tbl>"
                + "".join(p(line) for line in ["WORK EXPERIENCE", "Cashier - Kabayan Mart", "March 2021 - June 2024",
                                               "SKILLS", "Cash handling"]))
    response = client.post("/extract", files={"file": ("resume.docx", data, "application/octet-stream")},
                           headers=auth_headers)
    profile = response.json()["profile"]
    assert (profile["birthdate"], profile["barangay"], profile["city"], profile["province"], profile["zipCode"]) == (
        "1998-01-05", "Malanday", "Valenzuela City", "Metro Manila", "1444")


def test_normalize_docx_reads_the_h9_table():
    data = EVERY_FIXTURE["H9"][2]()
    assert "Present Address: Lot 8 Blk 3, Brgy. Malanday, Valenzuela City, Metro Manila 1444" in normalize_docx(data)


# ------------------------------------------------------------------ the new birthday formats through /extract
@pytest.mark.parametrize("value", ["Jan-05-1998", "1998/01/05", "05.Jan.1998", "the 5th of January, 1998", "01.05.1998",
                                   "January-05-1998"])
def test_new_birthday_formats_reach_the_profile(value, auth_headers):
    data = text_pdf(["ANA B. CRUZ", f"Date of Birth: {value}", "WORK EXPERIENCE", "Cashier - Kabayan Mart",
                     "March 2021 - June 2024", "SKILLS", "Cash handling"])
    response = client.post("/extract", files={"file": ("resume.pdf", data, "application/pdf")}, headers=auth_headers)
    assert response.json()["profile"]["birthdate"] == "1998-01-05"


# ------------------------------------------------------------------ the owner tool
def test_show_canonical_prints_the_canonical_text_and_profile_and_logs_or_writes_nothing(tmp_path, monkeypatch, capsys,
                                                                                          caplog):
    monkeypatch.chdir(tmp_path)
    caplog.set_level(logging.DEBUG)
    show("resume.pdf", EVERY_FIXTURE["G3"][2]())
    printed = capsys.readouterr().out
    assert "--- canonical text (pdf_text) ---" in printed and "--- profile ---" in printed
    assert "Present Address: Purok 2, Brgy. Lourdes, Angeles City, Pampanga" in printed
    assert '"lastName": "Garcia"' in printed
    assert "--- matching sections (canonical) ---" in printed                  # item 90: EXT-08's sections
    assert "[skills]\nCash handling, Customer service, POS system" in printed
    assert caplog.records == []
    assert os.listdir(tmp_path) == []
    assert logging.root.manager.disable == logging.NOTSET                     # logging is back on afterwards


def test_show_canonical_reports_an_unreadable_file(capsys):
    show("resume.pdf", b"%PDF-1.4 not really a pdf")
    assert capsys.readouterr().out.startswith("Could not read the file:")
