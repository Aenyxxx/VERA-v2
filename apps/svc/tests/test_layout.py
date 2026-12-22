"""Item 83 Part B: layout hints for the personal fields (app/extractors/layout.py). Fake values only."""
import logging
import re
from pathlib import Path

import fitz
import pytest
from fastapi.testclient import TestClient

import app.api.extract as extract_api
from app.cleaners.text import normalize_whitespace
from app.extractors import layout
from app.extractors.layout import (
    docx_hints,
    items_from_pieces,
    join_letter_spaced,
    page_hints,
    pdf_page_layout,
    profile_text,
    split_contact_items,
    strip_icons,
)
from app.extractors.canonical_sections import read_sections
from app.extractors.profile import build_profile
from app.extractors.sections import split_sections
from app.extractors.work_history import extract_work_history
from app.main import app
from app.standardizers.resume import standardize_text
from tests.resume_fixtures import ALL_FIXTURES, MATCH_INPUT, extract
from tests.test_ocr import needs_tesseract

client = TestClient(app)


# ------------------------------------------------------------------ text cleanup
@pytest.mark.parametrize(
    "line, cleaned",
    [
        ("\uf095 0917 555 0101", "0917 555 0101"),                                   # icon-font glyph (private use)
        ("\u260e0917 555 0101", "0917 555 0101"),                                    # ☎ glued to the number
        ("\x00 ana@example.com", "ana@example.com"),                                 # a glyph with no character
        ("\ufffd Quezon City", "Quezon City"),                                       # the replacement character
        ("★ SKILLS ★", "SKILLS"),
        ("\U0001f4de 0917 555 0101 \U0001f4e7 ana@example.com", "0917 555 0101 | ana@example.com"),  # emoji
        ("0917 555 0101 • ana@example.com · Pasig City", "0917 555 0101 | ana@example.com | Pasig City"),
        ("Juan Dela Cruz", "Juan Dela Cruz"),                                        # nothing to remove: as is
        ("- Handled cash – daily", "- Handled cash – daily"),                       # hyphen and dash bullets stay
    ],
)
def test_strip_icons(line, cleaned):
    assert strip_icons(line) == cleaned


@pytest.mark.parametrize(
    "line, joined",
    [
        ("J U A N  D E L A  C R U Z", "JUAN DELA CRUZ"),
        ("M A R I A  S .  P A S C U A L", "MARIA S. PASCUAL"),
        ("J U A N", "JUAN"),
        ("Juan P. Dela Cruz", "Juan P. Dela Cruz"),                                  # not letter-spaced
        ("A B", "A B"),                                                              # fewer than 3 letters
        ("Unit 4 B C", "Unit 4 B C"),
    ],
)
def test_join_letter_spaced(line, joined):
    assert join_letter_spaced(line) == joined


def test_split_contact_items_only_splits_a_contact_line():
    assert split_contact_items("0917 555 0101 | ana@example.com | Pasig City, Metro Manila") == [
        "0917 555 0101", "ana@example.com", "Pasig City, Metro Manila"]
    assert split_contact_items("Quezon City | Metro Manila") == ["Quezon City | Metro Manila"]   # no phone / email
    assert split_contact_items("Cash handling, POS") == ["Cash handling, POS"]


def test_profile_text_puts_the_hints_first_and_drops_punctuation_only_lines():
    text = "About Me\nBirthday\n:\nMay 1, 1998\n\u260e 0917 555 0101 \u2709 ana@example.com"
    hints = {"name": ["ANA REYES"], "pairs": ["Sex: Female"]}
    assert profile_text(text, hints).split("\n") == [
        "ANA REYES", "Sex: Female", "About Me", "Birthday", "May 1, 1998", "0917 555 0101", "ana@example.com"]
    assert profile_text("Juan Dela Cruz\n\nEXPERIENCE") == "Juan Dela Cruz\n\nEXPERIENCE"  # no hints: the lines as is


# ------------------------------------------------------------------ items from placed text
def piece(text, x0, y0, x1, y1, size):
    return {"text": text, "box": (x0, y0, x1, y1), "size": size}


def test_a_row_is_cut_into_items_at_wide_gaps_and_glyphs_join_into_words():
    glyphs = [piece(c, 40 + 6 * i, 100, 45 + 6 * i, 110, 10) for i, c in enumerate("Sex")]
    glyphs += [piece(c, 200 + 6 * i, 100, 205 + 6 * i, 110, 10) for i, c in enumerate("Male")]
    glyphs += [piece("A", 40, 130, 45, 140, 10), piece("n", 45, 130, 50, 140, 10), piece("a", 50, 130, 55, 140, 10),
               piece("R", 58, 130, 63, 140, 10)]                                 # 3-point gap: a space (> 0.15 × 10)
    assert [item["text"] for item in items_from_pieces(glyphs)] == ["Sex", "Male", "Ana R"]


def test_letter_spaced_glyphs_are_rebuilt_into_words_by_their_gaps():
    x, glyphs = 40.0, []
    for word in ("JUAN", "DELA", "CRUZ"):
        for character in word:
            glyphs.append(piece(character, x, 50, x + 14, 74, 24))
            x += 14 + 6                                                           # letters 6 points apart
        x += 20                                                                   # words 26 points apart
    assert [item["text"] for item in items_from_pieces(glyphs)] == ["JUAN DELA CRUZ"]


def test_ocr_words_of_a_letter_spaced_name_are_joined_too():
    # letters 15 px apart, the two words 55 px apart (still one item: under 2 × 30 px)
    words = [piece(c, 100 + 40 * i + (40 if i >= 4 else 0), 50, 125 + 40 * i + (40 if i >= 4 else 0), 80, 30)
             for i, c in enumerate("JUANCRUZ")]
    assert [item["text"] for item in items_from_pieces(words, words=True)] == ["JUAN CRUZ"]


# ------------------------------------------------------------------ hints
def page(items, width=600, height=800):
    return {"width": width, "height": height, "items": items}


BODY = [piece("Cashier - Kabayan Mart", 40, 400, 200, 410, 10), piece("March 2021 - June 2024", 40, 420, 200, 430, 10),
        piece("Handled cash and card payments every day", 40, 440, 300, 450, 10)]


def test_the_name_is_the_largest_name_line_in_the_top_part():
    items = [piece("About Me", 40, 40, 120, 52, 12), piece("ANGELICA TORRES", 250, 50, 500, 78, 24),
             piece("Customer Service Representative", 250, 82, 480, 96, 14), *BODY]
    assert page_hints([page(items)])["name"] == ["ANGELICA TORRES"]


@pytest.mark.parametrize("big", ["RESUME", "CURRICULUM VITAE", "Sales Associate", "Quezon City, Metro Manila",
                                 "0917 555 0101", "ana@example.com", "Birthday", "WORK EXPERIENCE"])
def test_a_title_job_address_contact_label_or_heading_is_never_the_layout_name(big):
    items = [piece(big, 40, 40, 300, 70, 26), piece("Ana Reyes", 40, 80, 200, 96, 12), *BODY]
    assert page_hints([page(items)])["name"] == []


def test_no_name_hint_when_the_name_is_not_clearly_larger_or_not_in_the_top_part():
    same = [piece("Ana Reyes", 40, 40, 200, 52, 11), *BODY]
    assert page_hints([page(same)])["name"] == []                                # 11 < 1.25 × 10
    low = [piece("Ana Reyes", 40, 500, 200, 530, 24), *BODY]
    assert page_hints([page(low)])["name"] == []                                 # below the top 35% of page 1


def test_a_name_on_two_stacked_lines_of_the_same_size_is_joined():
    items = [piece("JOSE MARI L.", 40, 40, 300, 66, 24), piece("AQUINO", 40, 70, 200, 96, 24), *BODY]
    assert page_hints([page(items)])["name"] == ["JOSE MARI L. AQUINO"]
    apart = [piece("JOSE MARI L.", 40, 40, 300, 66, 24), piece("AQUINO", 400, 70, 550, 96, 24), *BODY]
    assert page_hints([page(apart)])["name"] == ["JOSE MARI L."]                  # not below it: not joined


def test_a_label_is_paired_with_the_value_on_its_row_on_every_page():
    first = [piece("Birthday", 40, 200, 90, 210, 10), piece("May 1, 1998", 200, 200, 270, 210, 10),
             piece("Sex", 40, 220, 60, 230, 10), piece("Civil Status", 200, 220, 270, 230, 10), *BODY]  # a label: no pair
    second = [piece("Height:", 40, 100, 80, 110, 10), piece("158 cm", 150, 100, 190, 110, 10),
              piece("Mobile No.", 40, 120, 90, 130, 10), piece("0917 555 0101", 500, 120, 580, 130, 10)]  # too far
    assert page_hints([page(first), page(second, width=200)])["pairs"] == ["Birthday: May 1, 1998", "Height: 158 cm"]


def test_docx_hints_read_the_name_from_sizes_and_line_order():
    entries = [("", 10.0), ("J O S E  M A R I  L .", 18.0), ("AQUINO", 18.0), ("Warehouse Staff", 12.0),
               ("\uf028 0920 444 5566", 10.0), ("CAREER OBJECTIVE", 10.0), ("To work in a warehouse.", 10.0),
               ("Birthday", 10.0), ("June 3, 1996", 10.0)]
    assert docx_hints(entries) == {"name": ["JOSE MARI L. AQUINO"], "pairs": []}
    assert docx_hints([("Ana Reyes", 10.0), ("Cashier", 10.0)])["name"] == []    # every line the same size


def test_pdf_page_layout_reads_sizes_and_positions_from_a_real_page():
    pdf = fitz.open()
    pdf_page = pdf.new_page()
    pdf_page.insert_text((40, 60), "Ana Reyes", fontsize=24)
    pdf_page.insert_text((40, 120), "Birthday", fontsize=10)
    pdf_page.insert_text((200, 120), "May 1, 1998", fontsize=10)
    layout = pdf_page_layout(pdf_page)
    pdf.close()
    assert (layout["width"], layout["height"]) == (595, 842)
    assert [(item["text"], item["size"]) for item in layout["items"]] == [
        ("Ana Reyes", 24.0), ("Birthday", 10.0), ("May 1, 1998", 10.0)]
    assert page_hints([layout])["pairs"] == ["Birthday: May 1, 1998"]


# ------------------------------------------------------------------ the profile card with hints
def test_build_profile_uses_the_layout_name_and_pairs_but_not_for_the_education_level():
    text = "About Me\nFriendly crew.\nBirthday\nSex\nMay 1, 1998\nFemale\nEDUCATION\nSenior High School"
    hints = {"name": ["ANGELICA MAE D. TORRES"], "pairs": ["Birthday: May 1, 1998", "Sex: Female"]}
    without = build_profile(text, split_sections(text))
    assert (without["firstName"], without["lastName"], without["birthdate"]) == ("Friendly", "crew.", "")  # twisted
    profile = build_profile(text, split_sections(text), hints)
    assert (profile["firstName"], profile["middleName"], profile["lastName"]) == ("Angelica Mae", "D.", "Torres")
    assert (profile["birthdate"], profile["gender"], profile["educationLevel"]) == ("1998-05-01", "female", "senior_high")


def test_labelled_name_fields_still_win_over_the_layout_name():
    text = "Last Name: Reyes\nFirst Name: Ana"
    assert build_profile(text, split_sections(text), {"name": ["BIG HEADLINE"], "pairs": []})["firstName"] == "Ana"


# ------------------------------------------------------------------ pairs only where the applicant's details are
def test_a_reference_table_on_page_2_never_replaces_the_applicants_contacts():
    first = [piece("Ana Reyes", 40, 40, 160, 60, 20), piece("0917 555 0101 | ana@example.com", 40, 70, 220, 80, 10),
             piece("WORK EXPERIENCE", 40, 100, 140, 110, 10), piece("Cashier - Kabayan Mart", 40, 115, 170, 125, 10)]
    second = [piece("CHARACTER REFERENCES", 40, 40, 170, 50, 10),
              piece("Contact No.", 40, 60, 100, 70, 10), piece("0918 999 0000", 200, 60, 270, 70, 10),
              piece("Email", 40, 80, 70, 90, 10), piece("ref@example.com", 200, 80, 290, 90, 10)]
    hints = page_hints([page(first), page(second)])
    assert hints["pairs"] == []
    text = ("Ana Reyes\n0917 555 0101 | ana@example.com\nWORK EXPERIENCE\nCashier - Kabayan Mart\nCHARACTER REFERENCES\n"
            "Contact No.\nEmail\n0918 999 0000\nref@example.com")
    profile = build_profile(text, split_sections(text), hints)
    assert (profile["contactNumber"], profile["email"]) == ("0917 555 0101", "ana@example.com")
    # what pairs taken from every page did (the first Part B diff): the reference's number and email won
    unscoped = build_profile(text, split_sections(text), {"name": [], "pairs": ["Contact No.: 0918 999 0000", "Email: ref@example.com"]})
    assert (unscoped["contactNumber"], unscoped["email"]) == ("0918 999 0000", "ref@example.com")


@pytest.mark.parametrize("heading", ["WORK EXPERIENCE", "EDUCATION", "SKILLS", "Trainings", "CAREER OBJECTIVE\nREFERENCES"])
def test_a_label_under_another_heading_is_never_paired(heading):
    items = [piece(line, 40, 40 + 20 * i, 160, 50 + 20 * i, 10) for i, line in enumerate(heading.split("\n"))]
    items += [piece("Address", 40, 100, 80, 110, 10), piece("12 Rizal St., Brgy. Uno, Tarlac City", 200, 100, 380, 110, 10)]
    assert page_hints([page(items)])["pairs"] == []


def test_a_label_before_any_heading_or_after_a_summary_heading_is_paired():
    items = [piece("CAREER OBJECTIVE", 40, 40, 160, 50, 10),                    # not a header stop (as in Part A)
             piece("Address", 40, 100, 80, 110, 10), piece("12 Rizal St., Brgy. Uno, Tarlac City", 200, 100, 380, 110, 10)]
    assert page_hints([page(items)])["pairs"] == ["Address: 12 Rizal St., Brgy. Uno, Tarlac City"]


def test_a_personal_section_on_page_2_still_counts_and_its_heading_carries_over_a_page_break():
    # Page 2 is also read as two columns (labels | values, EXT-01's split): a column of values has no heading of its
    # own, so its values still pair, while the label under REFERENCES does not.
    first = [piece("Ana Reyes", 40, 40, 160, 60, 20), piece("WORK EXPERIENCE", 40, 100, 140, 110, 10),
             piece("Cashier - Kabayan Mart", 40, 115, 170, 125, 10), piece("PERSONAL DATA", 40, 700, 140, 710, 10)]
    second = [piece("Sex", 40, 40, 60, 50, 10), piece("Female", 200, 40, 240, 50, 10),            # carried over
              piece("PERSONAL INFORMATION", 40, 80, 170, 90, 10),
              piece("Birthday", 40, 100, 90, 110, 10), piece("May 1, 1998", 200, 100, 270, 110, 10),
              piece("REFERENCES", 40, 140, 110, 150, 10),
              piece("Email", 40, 160, 70, 170, 10), piece("ref@example.com", 200, 160, 290, 170, 10)]
    assert page_hints([page(first), page(second)])["pairs"] == ["Sex: Female", "Birthday: May 1, 1998"]


def test_a_two_column_page_is_walked_column_by_column():
    """Personal details in the left column, references in the right one, on the same rows: read row by row, the
    References heading (same height as Personal Details) would have closed the personal section."""
    items = [piece("PERSONAL DETAILS", 40, 40, 140, 50, 10), piece("Birthday", 40, 60, 90, 70, 10),
             piece("May 1, 1998", 130, 60, 200, 70, 10),
             piece("CHARACTER REFERENCES", 320, 40, 450, 50, 10), piece("Email", 320, 60, 350, 70, 10),
             piece("ref@example.com", 400, 60, 490, 70, 10)]
    assert page_hints([page(items)])["pairs"] == ["Birthday: May 1, 1998"]


def test_a_sidebar_label_is_never_paired_with_the_column_beside_it():
    """F4: "CONTACT" and "Address:" (left column, header) sit on the rows of "WORK EXPERIENCE" and "- Counted stock
    every week" (right column). The first Part B diff paired them; the value must also be in the applicant's details."""
    pdf = fitz.open(stream=ALL_FIXTURES["F4"][2](), filetype="pdf")
    pages = [pdf_page_layout(pdf_page) for pdf_page in pdf]
    pdf.close()
    assert page_hints(pages) == {"name": ["RAMON DE GUZMAN III"], "pairs": []}


def test_g3_still_pairs_every_label_of_its_personal_data():
    pdf = fitz.open(stream=ALL_FIXTURES["G3"][2](), filetype="pdf")
    pages = [pdf_page_layout(pdf_page) for pdf_page in pdf]
    pdf.close()
    assert page_hints(pages)["pairs"] == [
        "Date of Birth: August 9, 1999", "Sex: Female", "Height: 155 cm", "Civil Status: Single",
        "Mobile No.: 0919 876 5432", "Email: rosalie.garcia@example.com",
        "Present Address: Purok 2, Brgy. Lourdes, Angeles City, Pampanga",
    ]


# ------------------------------------------------------------------ hints can never break an upload
PERSONAL = ("firstName", "middleName", "lastName", "email", "contactNumber", "birthdate", "addressLine", "barangay")
LAYOUT_READERS = {"pdf_page_layout", "ocr_page_layout"}   # item 90: EXT-08's blocks are built from these layouts


@pytest.mark.parametrize(
    "key, reader",
    [
        ("G3", "pdf_page_layout"), ("G3", "page_hints"), ("G9", "pdf_page_layout"),
        ("G4", "docx_layout"), ("G4", "docx_hints"),
        pytest.param("G8", "ocr_page_layout", marks=needs_tesseract),                 # scanned PDF
        pytest.param("G5", "ocr_page_layout", marks=needs_tesseract),                 # photo
        pytest.param("G5", "page_hints", marks=needs_tesseract),
    ],
)
def test_a_failing_hint_reader_gives_the_profile_without_hints(key, reader, monkeypatch, auth_headers, caplog):
    normal = extract(client, auth_headers, key)
    secret = ALL_FIXTURES[key][4]["lastName"]

    def broken(*_args, **_kwargs):
        raise RuntimeError(f"could not read {secret} in resume.pdf")                   # a message with personal text

    monkeypatch.setattr(extract_api, reader, broken)
    caplog.set_level(logging.DEBUG)
    body = extract(client, auth_headers, key)                                          # still 200 (extract asserts it)
    cleaned = normalize_whitespace(body["rawText"])
    reader_sections = split_sections(standardize_text(cleaned))
    if reader in LAYOUT_READERS:
        # item 90: no page layout, so no EXT-08 blocks: the sections are today's reading (the reader's text)
        todays = read_sections(reader_sections, body["rawText"], None)[0]
        assert body["sections"] == todays
        assert body["workHistory"] == extract_work_history(todays.get("experience", ""))
        for field in ("rawText", "standardizedText", "ocr", "pageCount", "source"):
            assert body[field] == normal[field]
    else:
        for field in (*MATCH_INPUT, "ocr", "pageCount", "source"):                     # EXT-08 never needs the hints
            assert body[field] == normal[field]
    assert body["profile"] == build_profile(cleaned, reader_sections)                  # no hints
    ours = [record.getMessage() for record in caplog.records if record.name == "app.api.extract"]
    assert ours == ["layout hints skipped: RuntimeError"]                              # once, the class name only
    values = [str(ALL_FIXTURES[key][4][field]) for field in PERSONAL if len(str(ALL_FIXTURES[key][4][field])) > 2]
    for value in [*values, "resume.pdf", "resume.docx", "resume.jpg"]:
        assert value not in caplog.text


def test_without_a_failure_nothing_is_logged(auth_headers, caplog):
    caplog.set_level(logging.DEBUG)
    extract(client, auth_headers, "G3")
    assert [record for record in caplog.records if record.name == "app.api.extract"] == []


# ------------------------------------------------------------------ item 90: rows and text blocks
def row_piece(text: str, x: float, top: float, bottom: float, block: int | None = None) -> dict:
    found = {"text": text, "box": (x, top, x + 40, bottom), "size": bottom - top}
    return found if block is None else {**found, "block": block}


def test_a_tall_piece_of_another_column_no_longer_chains_two_lines_of_one_column():
    """H1's follow-up: "alpha" and "gamma" are two lines of the left column; "beta", a taller line of the right column,
    overlaps both. A piece joins a row only when it overlaps the row's FIRST piece, so the two lines stay apart."""
    pieces = [row_piece("alpha", 0, 100, 110), row_piece("beta", 300, 100, 122), row_piece("gamma", 0, 111, 121)]
    assert [item["text"] for item in items_from_pieces(pieces, words=True)] == ["alpha", "beta", "gamma"]


def test_one_line_of_mixed_sizes_stays_one_row():
    pieces = [row_piece("Cash", 0, 100, 112), row_piece("handling", 45, 102, 110)]
    assert [item["text"] for item in items_from_pieces(pieces, words=True)] == ["Cash handling"]


def test_an_item_keeps_the_text_block_of_its_first_piece():
    pieces = [row_piece("Store", 0, 100, 110, block=3), row_piece("Crew", 45, 100, 110, block=3),
              row_piece("2021", 300, 100, 110, 7)]
    assert [(item["text"], item.get("block")) for item in items_from_pieces(pieces, words=True)] == [
        ("Store Crew", 3), ("2021", 7)]
    assert "block" not in items_from_pieces([row_piece("Cash", 0, 100, 110)], words=True)[0]


def test_a_pdf_page_layout_numbers_its_text_blocks():
    pdf = fitz.open(stream=ALL_FIXTURES["G3"][2](), filetype="pdf")
    items = pdf_page_layout(pdf[0])["items"]
    pdf.close()
    labels = next(item for item in items if item["text"] == "Date of Birth")
    value = next(item for item in items if item["text"] == "August 9, 1999")
    assert isinstance(labels["block"], int) and labels["block"] != value["block"]   # two text boxes, two blocks


# ------------------------------------------------------------------ the icon pattern's source
def test_the_icon_pattern_is_written_with_escapes_only():
    source = Path(layout.__file__).read_text(encoding="utf-8")
    block = source[source.index("ICON_PATTERN = re.compile("):source.index("_LETTER = ")]
    assert block.isascii()                                                             # every character an escape
    assert not re.search("[\U0000e000-\U0000f8ff\U0000fffd\U0000fe0f\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", source)
