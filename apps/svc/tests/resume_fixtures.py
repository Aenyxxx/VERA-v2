"""Item 83: FAKE resumes (fake people, numbers and addresses) for the personal-details accuracy check.

F1–F7 (Part A) and G1–G8 (Part B: real-world layouts: a Canva two-column PDF with icons, a letter-spaced name, labels
and values in two text boxes, a Word template with the name in a header table, a skewed phone photo with a shadow, a
JobStreet-style PDF, a header photo with a one-line contact strip, a scanned biodata in two columns).
Every file is built in memory from the code below; nothing is written to disk and no resume file is committed. The
expected profile of each fixture is written next to it. tests/test_extraction_accuracy.py asserts them.
Owner-reported patterns (made-up values, never a real resume) go in OWNER_FIXTURES as H1, H2, ... (Part C: H1–H10).
Item 90 (Part C Phase 2): J_FIXTURES J1–J16 are skills and work-history layouts (sidebars, tables, right-aligned dates,
company lines, categories, unusual headings, internship / OJT, page breaks, scans, nested DOCX tables, unclear columns);
EXPECTED holds what a careful reader would put in the skills and job fields of every fixture (F + G + H + J).
ALL_FIXTURES = F + G (what the Part A snapshot covers); EVERY_FIXTURE = F + G + H + J (the 42 of the approved score
table). Stop 2b: K_FIXTURES K1–K12 (bullets, duty lines, side-by-side references and skills, a plain page 2, an OJT in
three lines, date forms) with K_EXPECTED; WITH_K = all 54 (tests/test_bullets_duties_dates.py). Fix diff:
L_FIXTURES L1–L8 (company endings, place lines, titles holding a company word, bulleted job lines; PDF and DOCX) with
L_EXPECTED; WITH_L = all 62 (tests/test_work_history_headers.py).

Run this file (from apps/svc, with the venv) to print the per-field accuracy over the fixtures and the matching score of
each fixture against two fake vacancies (real SBERT when the model is cached; nothing is downloaded):
    python tests/resume_fixtures.py [F1 G3 H1 ...]
    python tests/resume_fixtures.py --time            # OCR time per OCR fixture, a 10-page scan, NORMALIZE alone
    python tests/resume_fixtures.py --snapshot        # writes tests/fixtures/extraction_before.json (F1–F7)
    python tests/resume_fixtures.py --snapshot-part-a # writes tests/fixtures/extraction_part_a.json (every fixture)
The report prints field names, counts, scores and times only, never an extracted value (rule 9).
"""
import contextlib
import datetime as dt
import io
import json
import re
import time
import types
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

import fitz
from PIL import Image, ImageChops, ImageDraw, ImageFont

BEFORE = Path(__file__).parent / "fixtures" / "extraction_before.json"
PART_A = Path(__file__).parent / "fixtures" / "extraction_part_a.json"  # what the matching read after Part A

# What the matching reads, snapshotted before item 83 changed the parsers (F1–F5 and F7 must stay identical).
MATCH_INPUT = ("rawText", "standardizedText", "sections", "workHistory", "warnings", "yearsExperience")

PROFILE_KEYS = ("firstName", "middleName", "lastName", "suffix", "email", "contactNumber", "birthdate", "gender",
                "heightCm", "addressLine", "barangay", "city", "province", "zipCode", "educationLevel")

# Two fake vacancies; weights as for an experienced applicant (0.5 / 0.5).
JOBS = {
    "Cashier": {"skills": "Cash handling\nPOS system operation\nCustomer service\nIssuing receipts",
                "experience": "Cashier\nProcess cash and cashless payments\nBalance the cash drawer"},
    "Store Crew": {"skills": "Stock counting\nShelf arrangement\nCustomer service\nInventory",
                   "experience": "Store crew\nArrange items on shelves\nAssist customers"},
}
WEIGHTS = {"skills": 0.5, "experience": 0.5}

# Item 83 Part C: one fixed "today" for every check that hashes or compares /extract output. The only place on the
# /extract path that reads today's date is rules.total_years (a "Present" range), reached through prepare_resume.
FIXED_TODAY = dt.date(2026, 12, 21)


@contextlib.contextmanager
def fixed_today(day: dt.date):
    """While inside, app.matchers.rules sees `day` as today (its `dt` swapped for a copy whose date.today() is `day`)."""
    from app.matchers import rules

    fake = types.SimpleNamespace(**{name: getattr(dt, name) for name in dir(dt) if not name.startswith("__")})
    fake.date = type("FixedDate", (dt.date,), {"today": classmethod(lambda cls: day)})
    original = rules.dt
    rules.dt = fake
    try:
        yield
    finally:
        rules.dt = original


# ------------------------------------------------------------------ builders
def text_pdf(lines: list[str]) -> bytes:
    pdf = fitz.open()
    pdf.new_page().insert_text((72, 72), "\n".join(lines), fontsize=10)
    data = pdf.tobytes()
    pdf.close()
    return data


def two_column_pdf(name_lines: list[str], left: list[str], right: list[str]) -> bytes:
    pdf = fitz.open()
    page = pdf.new_page()
    for i, line in enumerate(name_lines):
        page.insert_text((40, 60 + i * 24), line, fontsize=20)
    page.insert_text((40, 130), "\n".join(left), fontsize=9)
    page.insert_text((300, 130), "\n".join(right), fontsize=9)
    data = pdf.tobytes()
    pdf.close()
    return data


def png(lines: list[str], size: int = 34) -> bytes:
    """A clean 'photo' of a resume page (black text on white)."""
    image = Image.new("RGB", (1700, 2200), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=size)
    for i, line in enumerate(lines):
        draw.text((100, 100 + i * 57), line, fill="black", font=font)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def scanned_pdf(lines: list[str]) -> bytes:
    """An image-only PDF page (no text layer), as a scanner makes it."""
    return image_pdf([png(lines)])


def image_pdf(images: list[bytes]) -> bytes:
    """One image-only page (no text layer) per image."""
    pdf = fitz.open()
    for image in images:
        page = pdf.new_page()
        page.insert_image(page.rect, stream=image)
    data = pdf.tobytes(deflate=True)  # uncompressed, the page image alone is over the 10 MB limit
    pdf.close()
    return data


def photo_png() -> bytes:
    """A grey head-and-shoulders placeholder for a resume photo (no text)."""
    image = Image.new("RGB", (120, 150), (210, 210, 210))
    draw = ImageDraw.Draw(image)
    draw.ellipse((35, 20, 85, 75), fill=(150, 150, 150))
    draw.ellipse((15, 85, 105, 175), fill=(150, 150, 150))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def placed_pdf(*pages: list[tuple], photos: tuple = ()) -> bytes:
    """One PDF page per list of items; items = (x, y, text, size[, "icons"]). Each item is one text box (one block), as
    Canva stores it. "icons" = PyMuPDF's built-in CJK fallback font: it has U+260E (telephone) but no U+2709 (envelope,
    which extracts as a control character, like the icon fonts of online templates). photos = rectangles on page 1
    that get photo_png()."""
    pdf = fitz.open()
    for number, items in enumerate(pages):
        page = pdf.new_page()
        if any(len(item) > 4 for item in items):
            page.insert_font(fontname="icons", fontbuffer=fitz.Font("cjk").buffer)
        for rect in photos if number == 0 else ():
            page.insert_image(fitz.Rect(*rect), stream=photo_png())
        for x, y, text, size, *font in items:
            page.insert_text((x, y), text, fontsize=size, fontname=font[0] if font else "helv")
    pdf.subset_fonts()
    data = pdf.tobytes(garbage=3, deflate=True)
    pdf.close()
    return data


def spaced(x: float, y: float, text: str, size: float, tracking: float) -> list[tuple]:
    """A letter-spaced title: every glyph placed on its own, `tracking` points apart (a wider gap between words)."""
    items = []
    for character in text:
        if character != " ":
            items.append((x, y, character, size))
            x += fitz.get_text_length(character, fontsize=size) + tracking
        else:
            x += size * 0.8 + tracking
    return items


def phone_photo(lines: list[str]) -> bytes:
    """A phone photo of a printed page: low resolution, tilted 3.5°, a shadow across it, JPEG quality 70."""
    page = Image.open(io.BytesIO(png(lines))).convert("L").resize((1000, 1294), Image.Resampling.BILINEAR)
    page = page.point(lambda v: 40 + v * 200 // 255)                      # grey paper, dark grey ink
    page = page.rotate(3.5, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=90)
    ramp = Image.linear_gradient("L").point(lambda v: 165 + v * 90 // 255)  # 165 (shadow) -> 255 (lit)
    shade = ImageChops.multiply(ramp, ramp.rotate(90)).resize(page.size)  # darkest in the top-left corner
    page = ImageChops.multiply(page, shade)
    buffer = io.BytesIO()
    page.convert("RGB").save(buffer, format="JPEG", quality=70)
    return buffer.getvalue()


def biodata_png(name: str, rows: list[tuple[str, str]], after: list[str]) -> bytes:
    """A small scan (1000 × 1300 px) of a biodata: the name, then labels and values in two columns, then the rest."""
    image = Image.new("RGB", (1000, 1300), "white")
    draw = ImageDraw.Draw(image)
    big, small = ImageFont.load_default(size=30), ImageFont.load_default(size=20)
    draw.text((60, 50), name, fill="black", font=big)
    draw.text((60, 110), "PERSONAL DATA", fill="black", font=small)
    y = 150
    for label, value in rows:
        draw.text((60, y), label, fill="black", font=small)
        draw.text((330, y), value, fill="black", font=small)
        y += 34
    for line in after:
        y += 34
        draw.text((60, y), line, fill="black", font=small)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def dense_text_pdf(pages: int = 10) -> bytes:
    """A dense text PDF (timing only, made-up lines): on every page a narrow contact sidebar and a main column of about
    60 lines."""
    sidebar = "\n".join(["CONTACT", "0917 000 1111", "sample.person@example.com", "Address", "Blk 1 Lot 2, Brgy. Uno,",
                         "Angeles City, Pampanga", "Birthday", "Jan. 5, 1998", "Sex", "Female", "SKILLS", "Inventory",
                         "Cash handling", "Customer service"])
    main = "\n".join(["WORK EXPERIENCE"] + [line for job in range(1, 16) for line in (
        f"Store Crew - Branch {job}", f"January 20{10 + job % 10} - December 20{11 + job % 10}",
        "- Arranged items on shelves and counted stock every week", "- Assisted customers at the counter and the aisles")])
    return placed_pdf(*[[(30, 60, sidebar, 8), (200, 60, main, 9)] for _ in range(pages)])


def long_scan_pdf(pages: int = 10, photographed: bool = False) -> bytes:
    """A long scanned resume (timing only): page 1 = F3's lines, then pages of fake job entries. photographed = every
    page is a phone photo (low confidence, so the OCR retry runs on the first pages)."""
    images = []
    for number in range(1, pages + 1):
        lines = F3_LINES if number == 1 else [line for job in range(1, 6) for line in (
            f"Store Crew - Branch {number}{job}", f"January 20{10 + job} - December 20{11 + job}",
            "- Arranged items on shelves and counted stock", "- Assisted customers at the counter")]
        images.append(phone_photo(lines) if photographed else png(lines))
    return image_pdf(images)


_NS = " ".join(f'xmlns:{prefix}="{uri}"' for prefix, uri in {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
    "wps": "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
    "v": "urn:schemas-microsoft-com:vml",
}.items())


def p(text: str, size: float | None = None) -> str:
    """A paragraph; size = the run's font size in points (w:sz, in half-points), else Word's default."""
    props = f'<w:rPr><w:sz w:val="{round(size * 2)}"/></w:rPr>' if size else ""
    return f'<w:p><w:r>{props}<w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>'


def table(rows: list[list[str]]) -> str:
    return "<w:tbl>" + "".join("<w:tr>" + "".join(f"<w:tc>{p(c)}</w:tc>" for c in row) + "</w:tr>" for row in rows) + "</w:tbl>"


def text_box(lines: list[str]) -> str:
    """A floating text box as Word saves it: the shape (mc:Choice) and the same text again for old readers (mc:Fallback)."""
    inner = "".join(p(line) for line in lines)
    return ('<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:wsp><wps:txbx><w:txbxContent>'
            f"{inner}</w:txbxContent></wps:txbx></wps:wsp></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape>"
            f"<v:textbox><w:txbxContent>{inner}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback>"
            "</mc:AlternateContent></w:r></w:p>")


_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def docx(body: str, header: str | None = None, numbering: str | None = None) -> bytes:
    """header = the first section's default header (Word templates often put the name there, in a table);
    numbering = the content of word/numbering.xml (Word's bulleted and numbered lists)."""
    if header is not None:
        body += f'<w:sectPr xmlns:r="{_R}"><w:headerReference w:type="default" r:id="rIdH1"/></w:sectPr>'
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", f'<?xml version="1.0" encoding="UTF-8"?><w:document {_NS}><w:body>{body}</w:body></w:document>')
        if numbering is not None:
            archive.writestr("word/numbering.xml", f'<?xml version="1.0" encoding="UTF-8"?><w:numbering {_NS}>{numbering}</w:numbering>')
        if header is not None:
            archive.writestr("word/header1.xml", f'<?xml version="1.0" encoding="UTF-8"?><w:hdr {_NS}>{header}</w:hdr>')
            archive.writestr("word/_rels/document.xml.rels", (
                '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/'
                f'relationships"><Relationship Id="rIdH1" Type="{_R}/header" Target="header1.xml"/></Relationships>'))
    return buffer.getvalue()


def cells(*row: str) -> str:
    """One table row from already-built cell contents (paragraphs)."""
    return "<w:tr>" + "".join(f"<w:tc>{cell or p('')}</w:tc>" for cell in row) + "</w:tr>"


def profile(*values) -> dict:
    return dict(zip(PROFILE_KEYS, values, strict=True))


# ------------------------------------------------------------------ the seven fake resumes of Part A
F3_LINES = [
    "MA. CRISTINA R. VILLANUEVA",
    "Purok 3, Barangay Malabanias, Angeles City, Pampanga",
    "Mobile: 0927 123 4567",
    "Email: cristina.v@example.com",
    "Birthday: 5 Jan 1998",
    "Gender: Female",
    "WORK EXPERIENCE",
    "Cashier - Puregold",
    "January 2020 - December 2023",
    "- Handled cash and card payments",
    "- Assisted customers at the checkout",
    "EDUCATION",
    "Senior High School - ABM Strand",
    "SKILLS",
    "Cash handling, Customer service, POS system",
]

# key -> (title, file name, builder, needs OCR, expected profile)
FIXTURES = {
    "F1": ("text PDF, one column, header block without labels", "resume.pdf", lambda: text_pdf([
        "JUAN MIGUEL P. DELA CRUZ JR.",
        "Blk 12 Lot 7, Brgy. San Isidro, Angeles City, Pampanga 2009",
        "+63 917 555 0123 | juan.delacruz@example.com",
        "CAREER OBJECTIVE",
        "To work as a cashier in a busy store.",
        "WORK EXPERIENCE",
        "Cashier - Kabayan Mart",
        "March 2021 - June 2024",
        "- Processed cash and cashless payments and issued receipts",
        "- Balanced the cash drawer at the end of each shift",
        "EDUCATION",
        "Holy Angel University",
        "Bachelor of Science in Accountancy",
        "SKILLS",
        "Cash handling, POS system, Customer service",
        "PERSONAL INFORMATION",
        "Date of Birth: January 5, 1998",
        "Gender: Male",
        "Height: 5'7\"",
    ]), False, profile("Juan Miguel", "P.", "Dela Cruz", "Jr.", "juan.delacruz@example.com", "+63 917 555 0123",
                       "1998-01-05", "male", 170.2, "Blk 12 Lot 7", "San Isidro", "Angeles City", "Pampanga", "2009",
                       "college_graduate")),
    "F2": ("DOCX, personal data in a table, labels without colons", "resume.docx", lambda: docx(
        p("RESUME") + p("PERSONAL INFORMATION") + table([
            ["Last Name", "Reyes"], ["First Name", "Ana Marie"], ["Middle Name", "Lopez"],
            ["Date of Birth", "05/01/1998"], ["Sex", "Female"], ["Height", "160 cm"],
            ["Present Address", "45 Mabini St., Brgy. Poblacion, Malolos City, Bulacan 3000"],
            ["Mobile No.", "0918-765-4321"], ["Email", "ana.reyes@example.com"],
        ]) + "".join(p(line) for line in [
            "WORK EXPERIENCE", "Store Crew - ClayGo", "June 2022 - May 2025", "- Stocked and arranged items on shelves",
            "- Assisted customers during busy hours", "EDUCATION", "Bulacan State University",
            "Bachelor of Science in Business Administration", "SKILLS", "Stock counting, Customer service, Inventory",
        ])), False, profile("Ana Marie", "Lopez", "Reyes", "", "ana.reyes@example.com", "0918-765-4321", "1998-05-01",
                            "female", 160.0, "45 Mabini St", "Poblacion", "Malolos City", "Bulacan", "3000",
                            "college_graduate")),
    "F3": ("scanned PDF (image only, read by OCR)", "resume.pdf", lambda: scanned_pdf(F3_LINES), True, profile("Ma. Cristina", "R.", "Villanueva", "", "cristina.v@example.com", "0927 123 4567", "1998-01-05",
                      "female", None, "Purok 3", "Malabanias", "Angeles City", "Pampanga", "", "senior_high")),
    "F4": ("two-column PDF, name on two lines", "resume.pdf", lambda: two_column_pdf(["RAMON", "DE GUZMAN III"], [
        "CONTACT",
        "Tel: (02) 8123-4567",
        "Mobile: +63-918-222-3344",
        "ramon.dg@example.com",
        "Address:",
        "21 Kalayaan Ave., Brgy. Pinyahan,",
        "Quezon City, Metro Manila 1100",
        "PERSONAL DETAILS",
        "Birthdate: March 12, 1995",
        "Sex: M",
        "Height: 5'9''",
        "SKILLS",
        "Stock counting",
        "Inventory",
        "Customer service",
    ], [
        "WORK EXPERIENCE",
        "Store Crew - ClayGo",
        "June 2021 - May 2024",
        "- Arranged items on shelves",
        "- Counted stock every week",
        "Sales Clerk - Metro Hypermarket",
        "January 2018 - April 2021",
        "- Assisted customers on the sales floor",
        "EDUCATION",
        "Senior High School - TVL Strand",
    ]), False, profile("Ramon", "", "De Guzman", "III", "ramon.dg@example.com", "+63-918-222-3344", "1995-03-12", "male",
                       175.3, "21 Kalayaan Ave", "Pinyahan", "Quezon City", "Metro Manila", "1100", "senior_high")),
    "F5": ("text PDF, labelled, surname first", "resume.pdf", lambda: text_pdf([
        "CURRICULUM VITAE",
        "Name: SANTOS, Pedro Jose B.",
        "Present Address: 88 Rizal Ave., Brgy. Sabang, Baliuag, Bulacan",
        "Telephone: (044) 791-2345",
        "E-mail: pedro.santos@example.com",
        "Birth Date: January 5,1998",
        "Gender: Male",
        "Height: 168 cm",
        "EXPERIENCE",
        "Warehouse Helper at Northline Logistics",
        "February 2019 - March 2022",
        "- Loaded and unloaded parcels",
        "- Counted inventory and recorded stock",
        "EDUCATION",
        "Baliuag National High School",
        "High School Graduate",
        "SKILLS",
        "Inventory, Stock counting, Forklift operation",
    ]), False, profile("Pedro Jose", "B.", "Santos", "", "pedro.santos@example.com", "(044) 791-2345", "1998-01-05",
                       "male", 168.0, "88 Rizal Ave", "Sabang", "Baliuag", "Bulacan", "", "senior_high")),
    "F6": ("DOCX, name, contact and skills in text boxes", "resume.docx", lambda: docx(
        text_box(["Kristine Joy M. Mendoza-Ramos", "kristine.mr@example.com | 09171234567",
                  "Lot 4, Phase 2, Brgy. Dolores, City of San Fernando, Pampanga"])
        + "".join(p(line) for line in [
            "Birthday: November 23, 1999", "Gender: Female", "Height: 5’3”", "WORK EXPERIENCE",
            "Cashier - Northpoint Supermarket", "July 2022 - August 2025", "- Operated the POS terminal and issued receipts",
            "- Balanced the cash drawer daily", "EDUCATION", "Systems Plus College Foundation",
            "Bachelor of Science in Information Technology (3rd year)",
        ])
        + text_box(["SKILLS", "POS system", "Cash handling", "Data entry"])),
        False, profile("Kristine Joy", "M.", "Mendoza-Ramos", "", "kristine.mr@example.com", "09171234567", "1999-11-23",
                       "female", 160.0, "Lot 4, Phase 2", "Dolores", "City of San Fernando", "Pampanga", "",
                       "college_undergraduate")),
    "F7": ("PNG photo (OCR), no labels", "resume.png", lambda: png([
        "Carlo Reyes Bautista",
        "Quezon City",
        "carlo.bautista@example.com",
        "0905 111 2222",
        "SKILLS",
        "Customer service, Cash handling",
        "EXPERIENCE",
        "Service Crew - Burger Hub",
        "May 2023 - April 2025",
        "- Took orders and handled cash payments",
        "EDUCATION",
        "Senior High School",
    ]), True, profile("Carlo", "Reyes", "Bautista", "", "carlo.bautista@example.com", "0905 111 2222", "", "", None, "",
                      "", "Quezon City", "", "", "senior_high")),
}

# A value OCR cannot give back: Tesseract reads the dot in "cristina.v@" as a space, so the address before the @ is cut.
# The resume's email is never saved (the account email is, FR-PROF-05); it only ticks the Capture check.
KNOWN_MISSES = {"F3": {"email": "v@example.com"}}


# ------------------------------------------------------------------ eight real-world layouts (Part B)
G_FIXTURES = {
    "G1": ("Canva-style two-column PDF: sidebar first (About me, icon contact lines), big name on the right",
           "resume.pdf", lambda: placed_pdf([
               (40, 50, "ABOUT ME", 11),
               (40, 66, "Friendly and hardworking crew\nmember with three years in retail.", 8.5),
               (40, 120, "CONTACT", 11),
               # icons: telephone, envelope, black circle
               (40, 138, "\U0000260e", 9, "icons"), (54, 138, "0917 555 0142", 9),
               (40, 152, "\U00002709", 9, "icons"), (54, 152, "angelica.torres@example.com", 9),
               (40, 166, "\U000025cf", 9, "icons"), (54, 166, "Blk 5 Lot 9, Brgy. Sto. Rosario,\nMalolos City, Bulacan", 9),
               (40, 210, "SKILLS", 11),
               (40, 226, "Cash handling\nCustomer service\nInventory", 9),
               (230, 75, "ANGELICA MAE D. TORRES", 22),
               (230, 95, "Customer Service Representative", 12),
               (230, 135, "WORK EXPERIENCE", 11),
               (230, 151, "Sales Associate - Kabayan Mart\nMarch 2021 - June 2024\n- Assisted customers and handled cash\n"
                          "- Counted stock every week", 9),
               (230, 230, "EDUCATION", 11),
               (230, 246, "Malolos National High School\nSenior High School - ABM Strand", 9),
           ], photos=[(450, 110, 550, 200)]), False,
           profile("Angelica Mae", "D.", "Torres", "", "angelica.torres@example.com", "0917 555 0142", "", "", None,
                   "Blk 5 Lot 9", "Sto. Rosario", "Malolos City", "Bulacan", "", "senior_high")),
    "G2": ("letter-spaced name (every glyph placed on its own), one column", "resume.pdf", lambda: placed_pdf(
        spaced(60, 80, "MARIA LOURDES S. PASCUAL", 20, 6) + [
            (60, 105, "Sales Associate", 12),
            (60, 135, "\n".join([
                "Mobile: 0918 333 4455",
                "Email: lourdes.pascual@example.com",
                "Address: 7 Sampaguita St., Brgy. Malanday, Marikina City, Metro Manila 1805",
                "Birthday: 02/14/1997",
                "Sex: Female",
                "Height: 5'2\"",
                "WORK EXPERIENCE",
                "Sales Associate - Marikina Shoe Center",
                "May 2020 - April 2024",
                "- Assisted customers and handled cash payments",
                "EDUCATION",
                "Bachelor of Science in Office Administration",
                "SKILLS",
                "Customer service, Cash handling, Inventory",
            ]), 10),
        ]), False,
        profile("Maria Lourdes", "S.", "Pascual", "", "lourdes.pascual@example.com", "0918 333 4455", "1997-02-14",
                "female", 157.5, "7 Sampaguita St", "Malanday", "Marikina City", "Metro Manila", "1805",
                "college_graduate")),
    "G3": ("PDF biodata: labels and values in two text boxes side by side", "resume.pdf", lambda: placed_pdf([
        (40, 60, "ROSALIE B. GARCIA", 20),
        (40, 80, "Cashier", 11),
        (40, 115, "PERSONAL DATA", 11),
        (40, 133, "Date of Birth\nSex\nHeight\nCivil Status\nMobile No.\nEmail\nPresent Address", 9.5),
        (170, 133, "August 9, 1999\nFemale\n155 cm\nSingle\n0919 876 5432\nrosalie.garcia@example.com\n"
                   "Purok 2, Brgy. Lourdes, Angeles City, Pampanga", 9.5),
        (40, 250, "\n".join([
            "WORK EXPERIENCE",
            "Cashier - Kabayan Mart",
            "July 2021 - June 2024",
            "- Handled cash and card payments",
            "EDUCATION",
            "Angeles University Foundation",
            "Bachelor of Science in Hospitality Management",
            "SKILLS",
            "Cash handling, Customer service, POS system",
        ]), 9.5),
    ]), False, profile("Rosalie", "B.", "Garcia", "", "rosalie.garcia@example.com", "0919 876 5432", "1999-08-09",
                       "female", 155.0, "Purok 2", "Lourdes", "Angeles City", "Pampanga", "", "college_graduate")),
    "G4": ("Word template: name on two lines in a header table, icon-font contact line, 'Label | : | value' cells",
           "resume.docx", lambda: docx(
               p("CAREER OBJECTIVE") + p("To work in a warehouse where I can use my inventory skills.")
               + p("PERSONAL INFORMATION") + table([
                   ["Birthday", ":", "June 3, 1996"], ["Gender", ":", "Male"], ["Height", ":", "5'10\""],
                   ["Civil Status", ":", "Single"],
                   ["Address", ":", "123 Mabini St., Brgy. San Roque, Tarlac City, Tarlac 2300"],
               ]) + "".join(p(line) for line in [
                   "WORK EXPERIENCE", "Warehouse Staff - Northline Logistics", "January 2020 - February 2024",
                   "- Picked and packed orders", "- Counted inventory", "EDUCATION", "Tarlac State University",
                   "Bachelor of Science in Industrial Technology", "SKILLS", "Inventory, Forklift operation, Packing",
               ]),
               header="<w:tbl>" + cells("", p("JOSE MARI L.", 18) + p("AQUINO", 18) + p("Warehouse Staff", 12))
                      + cells("", p("\U0000f028 0920 444 5566\t\t\U0000f02a jose.aquino@example.com")) + "</w:tbl>"),
           False, profile("Jose Mari", "L.", "Aquino", "", "jose.aquino@example.com", "0920 444 5566", "1996-06-03",
                          "male", 177.8, "123 Mabini St", "San Roque", "Tarlac City", "Tarlac", "2300",
                          "college_graduate")),
    "G5": ("phone photo (JPG, OCR): low resolution, tilted 3.5°, a shadow", "resume.jpg", lambda: phone_photo([
        "PAOLO R. SANTIAGO",
        "Mobile: 0916 789 0123",
        "Email: paolo.santiago@example.com",
        "Address: 56 Rizal St., Brgy. Poblacion, Tarlac City, Tarlac",
        "Birthday: October 15, 1998",
        "Gender: Male",
        "Height: 170 cm",
        "WORK EXPERIENCE",
        "Bagger - Kabayan Mart",
        "April 2022 - March 2025",
        "- Packed items for customers",
        "- Assisted at the checkout",
        "EDUCATION",
        "Tarlac National High School",
        "Senior High School - TVL Strand",
        "SKILLS",
        "Customer service, Packing, Cash handling",
    ]), True, profile("Paolo", "R.", "Santiago", "", "paolo.santiago@example.com", "0916 789 0123", "1998-10-15",
                      "male", 170.0, "56 Rizal St", "Poblacion", "Tarlac City", "Tarlac", "", "senior_high")),
    "G6": ("JobStreet-style PDF: one '·' contact line with (+63), Personal summary, Career history", "resume.pdf",
           lambda: placed_pdf([
               (50, 70, "Kevin John C. Lim", 20),
               (50, 92, "(+63) 917 246 8101 · kevin.lim@example.com · Pasig City, Metro Manila", 9.5),
               (50, 125, "\n".join([
                   "Personal summary",
                   "Reliable store crew with four years in retail.",
                   "Career history",
                   "Store Crew",
                   "ClayGo",
                   "Jan 2021 - Dec 2024",
                   "Arranged items on shelves and counted stock.",
                   "Education",
                   "Rizal High School",
                   "Senior High School, finished 2018",
                   "Skills",
                   "Stock counting · Customer service · Inventory",
                   "Languages",
                   "English · Filipino",
               ]), 10),
           ]), False,
           profile("Kevin John", "C.", "Lim", "", "kevin.lim@example.com", "(+63) 917 246 8101", "", "", None, "", "",
                   "Pasig City", "Metro Manila", "", "senior_high")),
    "G7": ("PDF with a header photo, the name beside it, one contact line with | and • (address included)", "resume.pdf",
           lambda: placed_pdf([
               (140, 70, "Carmela Joy V. Dizon", 22),
               (140, 92, "Barista", 12),
               (140, 110, "0928 135 7913 | carmela.dizon@example.com • Brgy. Pio del Pilar, Makati City", 9),
               (40, 170, "\n".join([
                   "PROFILE",
                   "Friendly barista who keeps the counter clean and fast.",
                   "EXPERIENCE",
                   "Barista - Kape Tayo",
                   "February 2022 - January 2025",
                   "- Prepared drinks and handled cash payments",
                   "EDUCATION",
                   "Lyceum of the Philippines University",
                   "Bachelor of Science in Hotel and Restaurant Management",
                   "(undergraduate)",
                   "SKILLS",
                   "Cash handling, Customer service, Drink preparation",
               ]), 10),
           ], photos=[(40, 40, 120, 130)]), False,
           profile("Carmela Joy", "V.", "Dizon", "", "carmela.dizon@example.com", "0928 135 7913", "", "", None, "",
                   "Pio del Pilar", "Makati City", "", "", "college_undergraduate")),
    "G8": ("scanned PDF (OCR), small scan: biodata labels and values in two columns", "resume.pdf", lambda: image_pdf([
        biodata_png("RICARDO P. MANALO", [
            ("Date of Birth", "11/30/1994"), ("Sex", "Male"), ("Height", "5 ft 6 in"), ("Civil Status", "Married"),
            ("Mobile No.", "0995 246 1357"), ("Email", "ricardo.manalo@example.com"),
            ("Address", "Lot 3, Brgy. Sta. Cruz, Lubao, Pampanga"),
        ], [
            "WORK EXPERIENCE", "Warehouse Helper - Northline Logistics", "June 2019 - May 2023",
            "- Loaded and unloaded deliveries", "EDUCATION", "Lubao Vocational School", "TESDA NC II - Warehousing",
            "SKILLS", "Inventory, Forklift operation",
        ])]), True,
        profile("Ricardo", "P.", "Manalo", "", "ricardo.manalo@example.com", "0995 246 1357", "1994-11-30", "male",
                167.6, "Lot 3", "Sta. Cruz", "Lubao", "Pampanga", "", "vocational")),
    "G9": ("two-page text PDF: the applicant's contacts in the header, a Character References label | value table on "
           "page 2 (a reference's name, number and email are never the applicant's)", "resume.pdf", lambda: placed_pdf([
               (50, 70, "Liza Mae P. Domingo", 20),
               (50, 92, "0917 555 0101 | liza.domingo@example.com", 10),
               (50, 106, "Purok 5, Brgy. Bulaon, City of San Fernando, Pampanga", 10),
               (50, 140, "\n".join([
                   "CAREER OBJECTIVE",
                   "To work as a cashier in a busy supermarket.",
                   "WORK EXPERIENCE",
                   "Cashier - Kabayan Mart",
                   "August 2020 - July 2024",
                   "- Handled cash and card payments",
                   "EDUCATION",
                   "Don Honorio Ventura State University",
                   "Bachelor of Science in Business Administration",
                   "SKILLS",
                   "Cash handling, Customer service, POS system",
               ]), 10),
           ], [
               (50, 70, "CHARACTER REFERENCES", 11),
               (50, 95, "Name\nPosition\nCompany\nContact No.\nEmail", 10),
               (180, 95, "Engr. Pedro Santos\nStore Manager\nKabayan Mart\n0918 999 0000\npedro.santos@example.com", 10),
           ]), False,
           profile("Liza Mae", "P.", "Domingo", "", "liza.domingo@example.com", "0917 555 0101", "", "", None, "Purok 5",
                   "Bulaon", "City of San Fernando", "Pampanga", "", "college_graduate")),
}

def sidebar_scan_png() -> bytes:
    """A small scan (1000 × 1300 px) of a two-column resume: a narrow contact sidebar on the left, the name and the
    work history on the right (H10)."""
    image = Image.new("RGB", (1000, 1300), "white")
    draw = ImageDraw.Draw(image)
    big, small, side = (ImageFont.load_default(size=30), ImageFont.load_default(size=20),
                        ImageFont.load_default(size=24))
    draw.text((420, 60), "DANICA M. FLORES", fill="black", font=big)
    draw.text((420, 100), "Barista", fill="black", font=small)
    for y, line in ((150, "CONTACT"), (185, "0918 765 1100"), (215, "danica.flores@example.com"), (265, "ADDRESS"),
                    (295, "21 Luna Street, Brgy. Tabun,"), (325, "Angeles City, Pampanga"), (375, "BIRTHDAY"),
                    (405, "March 3, 1996"), (455, "SEX"), (485, "Female")):
        draw.text((40, y), line, fill="black", font=side)
    for y, line in ((150, "WORK EXPERIENCE"), (185, "Barista - Kape Tayo"), (215, "June 2020 - May 2024"),
                    (245, "- Prepared drinks and kept the counter clean"), (275, "- Handled cash payments"),
                    (330, "EDUCATION"), (365, "Holy Angel University"), (395, "Bachelor of Science in Tourism"),
                    (450, "SKILLS"), (485, "Drink preparation, Cash handling")):
        draw.text((420, y), line, fill="black", font=small)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


_H1_SUMMARY = ("Reliable warehouse associate with six years of experience in\nreceiving, storing and dispatching goods. "
               "Known for careful\nstock counts, safe forklift handling and a clean, orderly work\narea. Ready to work "
               "on rotating shifts and to train new\nteam members on the warehouse system and safety rules.")
_H2_SUMMARY = ("Friendly cashier with five years at busy supermarket counters.\nCounts the cash drawer to the "
               "centavo, keeps the line moving\nand treats every customer with patience and respect. Can\nopen and "
               "close the store and train new cashiers on the POS.")

# Owner-reported patterns (H1, H2, ...): the layout described by the owner, rebuilt with made-up values (Part C).
OWNER_FIXTURES: dict = {
    "H1": ("text PDF, narrow left sidebar (under 20% of the text, so EXT-01 reads the stored order): contacts, a "
           "wrapped address, stacked labels", "resume.pdf", lambda: placed_pdf([
               (200, 60, "NATHANIEL B. ORTEGA", 22),
               (30, 110, "CONTACT", 10),
               (200, 82, "Warehouse Associate", 12),
               (30, 126, "0917 222 3141", 8.5),
               (200, 115, "PROFESSIONAL SUMMARY", 11),
               (30, 139, "nathaniel.ortega@example.com", 8.5),
               (200, 131, _H1_SUMMARY, 9.5),
               (30, 158, "Address", 8.5),
               (200, 205, "WORK EXPERIENCE", 11),
               (30, 171, "Blk 2 Lot 14, Brgy. Bancal,\nMeycauayan City, Bulacan 3020", 8.5),
               (200, 221, "Warehouse Associate - Kabayan Mart Distribution\nApril 2020 - March 2024\n"
                          "- Received deliveries and checked them against the orders\n"
                          "- Stored pallets with the forklift and kept the bin cards\n"
                          "- Counted stock every week and reported the variances", 9.5),
               (30, 210, "Date of Birth", 8.5),
               (200, 300, "Warehouse Helper - Northline Logistics\nJune 2017 - March 2020\n"
                          "- Loaded and unloaded trucks and sorted parcels by route\n"
                          "- Kept the loading bay clean and the aisles clear", 9.5),
               (30, 223, "Jan. 5, 1998", 8.5),
               (30, 242, "Sex", 8.5),
               (200, 370, "EDUCATION", 11),
               (30, 255, "Male", 8.5),
               (30, 274, "Height", 8.5),
               (200, 386, "Bulacan State University\nBachelor of Science in Industrial Engineering", 9.5),
               (30, 287, "5'8\"", 8.5),
               (30, 320, "SKILLS", 10),
               (30, 336, "Inventory\nForklift\nPacking", 8.5),
           ]), False,
           profile("Nathaniel", "B.", "Ortega", "", "nathaniel.ortega@example.com", "0917 222 3141", "1998-01-05",
                   "male", 172.7, "Blk 2 Lot 14", "Bancal", "Meycauayan City", "Bulacan", "3020", "college_graduate")),
    "H2": ("text PDF, narrow right sidebar under a CONTACT heading (stacked labels, 05-Mar-1999)", "resume.pdf",
           lambda: placed_pdf([
               (40, 60, "PATRICIA ANNE L. CRUZ", 22),
               (410, 110, "CONTACT", 10),
               (40, 82, "Cashier", 12),
               (410, 126, "Mobile", 8.5),
               (40, 115, "SUMMARY", 11),
               (410, 139, "0918 404 5566", 8.5),
               (40, 131, _H2_SUMMARY, 9.5),
               (410, 158, "Email", 8.5),
               (40, 200, "WORK EXPERIENCE", 11),
               (410, 171, "patricia.cruz@example.com", 8.5),
               (40, 216, "Cashier - Kabayan Mart\nMay 2019 - April 2024\n"
                         "- Processed cash and card payments and issued receipts\n"
                         "- Balanced the cash drawer at the end of every shift\n"
                         "- Helped customers find items and answered questions", 9.5),
               (410, 190, "Address", 8.5),
               (40, 290, "Bagger - Kabayan Mart\nJune 2017 - April 2019\n"
                         "- Packed groceries and carried them to the parking area", 9.5),
               (410, 203, "88 Rizal St., Brgy. Wawa,\nTaguig City, Metro Manila 1630", 8.5),
               (410, 240, "Birthday", 8.5),
               (40, 345, "EDUCATION", 11),
               (410, 253, "05-Mar-1999", 8.5),
               (410, 272, "Sex", 8.5),
               (40, 361, "Taguig National High School\nSenior High School - ABM Strand", 9.5),
               (410, 285, "Female", 8.5),
               (40, 400, "SKILLS", 11),
               (40, 416, "Cash handling, POS system, Customer service", 9.5),
           ]), False,
           profile("Patricia Anne", "L.", "Cruz", "", "patricia.cruz@example.com", "0918 404 5566", "1999-03-05",
                   "female", None, "88 Rizal St", "Wawa", "Taguig City", "Metro Manila", "1630", "senior_high")),
    "H3": ("PDF personal-data table: labels, a ':' column and values in three text boxes; a contact person and an "
           "emergency contact number; a Present Address wrapped over two rows", "resume.pdf", lambda: placed_pdf([
               (40, 60, "JOANNA MARIE C. VILLAR", 20),
               (40, 80, "Sales Associate", 11),
               (40, 112, "PERSONAL DATA", 11),
               (40, 130, "Date of Birth\nSex\nHeight\nCivil Status\nMobile No.\nContact Person\nContact Person No.\n"
                         "Emergency Contact No.\nEmail\nPresent Address", 9.5),
               (165, 130, "\n".join([":"] * 10), 9.5),
               (205, 130, "5th of January 1998\nFemale\n5'4\"\nSingle\n0919 555 7788\nMaria Santos\n0918 111 2222\n"
                          "0918 333 4444\njoanna.villar@example.com\nPurok 4, Brgy. Sindalan, City of San\n"
                          "Fernando, Pampanga 2000", 9.5),
               (40, 300, "\n".join([
                   "WORK EXPERIENCE",
                   "Sales Associate - Robinsons Department Store",
                   "August 2020 - July 2024",
                   "- Assisted customers on the sales floor and handled cash",
                   "EDUCATION",
                   "Holy Angel University",
                   "Bachelor of Science in Business Administration",
                   "SKILLS",
                   "Customer service, Cash handling, Inventory",
               ]), 9.5),
           ]), False,
           profile("Joanna Marie", "C.", "Villar", "", "joanna.villar@example.com", "0919 555 7788", "1998-01-05",
                   "female", 162.6, "Purok 4", "Sindalan", "City of San Fernando", "Pampanga", "2000",
                   "college_graduate")),
    "H4": ("text PDF: Career History and Key Skills headings, the personal data under Personal Particulars at the end; a "
           "job entry with Location, a supervisor's Contact No. and Status lines", "resume.pdf", lambda: text_pdf([
               "ROMEO S. VALDEZ",
               "Forklift Operator",
               "PROFILE",
               "Hardworking forklift operator with five years in warehouses.",
               "Career History",
               "Forklift Operator - Northline Logistics",
               "Location: Makati City",
               "March 2019 - February 2024",
               "- Moved pallets and loaded trucks",
               "Supervisor: Engr. Paolo Reyes",
               "Contact No.: 0917 000 0000",
               "Status: Contractual",
               "Key Skills",
               "Forklift operation, Inventory, Loading",
               "Education",
               "Don Bosco Technical Institute",
               "TESDA NC II - Forklift Operation",
               "Personal Particulars",
               "Mobile No.: 0920 777 1234",
               "Email: romeo.valdez@example.com",
               "Address: 9 Kalayaan St., Brgy. Pinagsama, Taguig City, Metro Manila 1630",
               "Birthday: April 2, 1994",
               "Sex: Male",
               "Height: 170 cm",
           ]), False,
           profile("Romeo", "S.", "Valdez", "", "romeo.valdez@example.com", "0920 777 1234", "1994-04-02", "male",
                   170.0, "9 Kalayaan St", "Pinagsama", "Taguig City", "Metro Manila", "1630", "vocational")),
    "H5": ("text PDF: an address wrapped in the middle of the barangay with no comma at the break; a wrapped birthday",
           "resume.pdf", lambda: text_pdf([
               "CHRISTIAN P. NAVARRO",
               "Mobile: 0915 246 8100",
               "Email: christian.navarro@example.com",
               "Address: Unit 4B Sampaguita Residences, 12 Mabini St., Brgy. San",
               "Antonio, Pasig City, Metro Manila 1600",
               "Date of Birth: September 21,",
               "1996",
               "Sex: Male",
               "WORK EXPERIENCE",
               "Service Crew - Burger Hub",
               "July 2019 - June 2023",
               "- Took orders and handled cash payments",
               "EDUCATION",
               "Rizal High School",
               "Senior High School - STEM Strand",
               "SKILLS",
               "Customer service, Cash handling",
           ]), False,
           profile("Christian", "P.", "Navarro", "", "christian.navarro@example.com", "0915 246 8100", "1996-09-21",
                   "male", None, "Unit 4B Sampaguita Residences, 12 Mabini St", "San Antonio", "Pasig City",
                   "Metro Manila", "1600", "senior_high")),
    "H6": ("text PDF: 'Age: 27' before 'DOB: Jan-05-1998' (month-day-year with hyphens)", "resume.pdf",
           lambda: text_pdf([
               "ELAINE R. MENDOZA",
               "0927 555 1212 | elaine.mendoza@example.com",
               "Malolos City, Bulacan",
               "Age: 27",
               "DOB: Jan-05-1998",
               "Gender: Female",
               "WORK EXPERIENCE",
               "Promodiser - Kabayan Mart",
               "January 2021 - December 2024",
               "- Promoted products and kept the display stocked",
               "EDUCATION",
               "Malolos National High School",
               "Senior High School - HUMSS Strand",
               "SKILLS",
               "Product promotion, Customer service",
           ]), False,
           profile("Elaine", "R.", "Mendoza", "", "elaine.mendoza@example.com", "0927 555 1212", "1998-01-05",
                   "female", None, "", "", "Malolos City", "Bulacan", "", "senior_high")),
    "H7": ("text PDF: 'Address (Permanent):' first, then 'Present Add.:' (the present address wins)", "resume.pdf",
           lambda: text_pdf([
               "MARK ANTHONY G. SORIANO",
               "Mobile: 0939 812 3456",
               "Email: mark.soriano@example.com",
               "Address (Permanent): Purok 1, Brgy. Poblacion, Tagbilaran City, Bohol 6300",
               "Present Add.: 15 Maginhawa St., Brgy. Teachers Village East, Quezon City, Metro Manila 1101",
               "Birthday: 07/14/1995",
               "Sex: Male",
               "WORK EXPERIENCE",
               "Messenger - Quickline Couriers",
               "March 2018 - February 2023",
               "- Delivered documents and parcels around Metro Manila",
               "EDUCATION",
               "Bohol Island State University",
               "Bachelor of Science in Office Administration",
               "SKILLS",
               "Driving, Customer service, Record keeping",
           ]), False,
           profile("Mark Anthony", "G.", "Soriano", "", "mark.soriano@example.com", "0939 812 3456", "1995-07-14",
                   "male", None, "15 Maginhawa St", "Teachers Village East", "Quezon City", "Metro Manila", "1101",
                   "college_graduate")),
    "H8": ("JobStreet-style 2-page PDF: a '·' contact line, Career history with right-aligned dates, Personal details "
           "on page 2 as two-item rows", "resume.pdf", lambda: placed_pdf([
               (50, 70, "Janine S. Velasco", 20),
               (50, 92, "0917 864 2201 · janine.velasco@example.com · Mandaluyong City, Metro Manila", 9.5),
               (50, 125, "Personal summary", 12),
               (50, 141, "Friendly store crew member with five years in retail.", 10),
               (50, 170, "Career history", 12),
               (50, 188, "Store Crew", 10.5), (430, 188, "Mar 2021 - Feb 2024", 9.5),
               (50, 202, "ClayGo", 10),
               (50, 216, "Arranged items on shelves and counted stock.", 10),
               (50, 240, "Sales Clerk", 10.5), (430, 240, "Jun 2018 - Feb 2021", 9.5),
               (50, 254, "Metro Hypermarket", 10),
               (50, 268, "Assisted customers and kept the shelves full.", 10),
               (50, 300, "Education", 12),
               (50, 316, "Mandaluyong High School", 10),
               (50, 330, "Senior High School, finished 2018", 10),
               (50, 360, "Skills", 12),
               (50, 376, "Stock counting · Customer service · Inventory", 10),
           ], [
               (50, 70, "Languages", 12),
               (50, 86, "English · Filipino", 10),
               (50, 120, "Personal details", 12),
               (50, 138, "Date of birth", 10), (200, 138, "12 March 1997", 10),
               (50, 154, "Gender", 10), (200, 154, "Female", 10),
               (50, 170, "Height", 10), (200, 170, "158 cm", 10),
           ]), False,
           profile("Janine", "S.", "Velasco", "", "janine.velasco@example.com", "0917 864 2201", "1997-03-12", "female",
                   158.0, "", "", "Mandaluyong City", "Metro Manila", "", "senior_high")),
    "H9": ("DOCX personal-information table: two label | value pairs in one row, a Present Address cell of two "
           "paragraphs", "resume.docx", lambda: docx(
               p("BEATRIZ L. RAMOS", 20) + p("0921 456 7890 | bea.ramos@example.com") + p("PERSONAL INFORMATION")
               + "<w:tbl>"
               + cells(p("Date of Birth"), p("Feb. 14, 1999"), p("Sex"), p("Female"))
               + cells(p("Height"), p("157 cm"), p("Civil Status"), p("Single"))
               + cells(p("Present Address"), p("Lot 8 Blk 3, Brgy. Malanday") + p("Valenzuela City, Metro Manila 1444"))
               + "</w:tbl>"
               + "".join(p(line) for line in [
                   "WORK EXPERIENCE", "Office Clerk - Valenzuela Hardware", "June 2020 - May 2024",
                   "- Encoded orders and filed delivery receipts", "EDUCATION", "Pamantasan ng Lungsod ng Valenzuela",
                   "Bachelor of Science in Office Administration", "SKILLS", "Data entry, Filing, MS Excel",
               ])), False,
           profile("Beatriz", "L.", "Ramos", "", "bea.ramos@example.com", "0921 456 7890", "1999-02-14", "female", 157.0,
                   "Lot 8 Blk 3", "Malanday", "Valenzuela City", "Metro Manila", "1444", "college_graduate")),
    "H10": ("scanned PDF (OCR), two columns: a narrow contact sidebar on the left, stacked labels", "resume.pdf",
            lambda: image_pdf([sidebar_scan_png()]), True,
            profile("Danica", "M.", "Flores", "", "danica.flores@example.com", "0918 765 1100", "1996-03-03", "female",
                    None, "21 Luna Street", "Tabun", "Angeles City", "Pampanga", "", "college_graduate")),
}

# What each H fixture's profile was BEFORE Part C (Part B, extractorVersion 1.4.0, captured at 9353775 + b0a5d03 on
# Dec 21, 2026). A NORMALIZE error must give exactly this profile (tests/test_extraction_accuracy.py).
H_PART_B = {
    "H1": profile("Nathaniel", "B.", "Ortega", "", "nathaniel.ortega@example.com", "0917 222 3141", "", "", None, "", "",
                  "", "", "", "college_graduate"),
    "H2": profile("Patricia Anne", "L.", "Cruz", "", "patricia.cruz@example.com", "0918 404 5566", "1999-03-05",
                  "female", None, "", "", "", "", "", "senior_high"),
    "H3": profile("Joanna Marie", "C.", "Villar", "", "joanna.villar@example.com", "0919 555 7788", "", "", None,
                  "Purok 4", "Sindalan", "City of San", "", "", "college_graduate"),
    "H4": profile("Romeo", "S.", "Valdez", "", "romeo.valdez@example.com", "0917 000 0000", "1994-04-02", "male", 170.0,
                  "", "", "Makati City", "", "", "vocational"),
    "H5": profile("Christian", "P.", "Navarro", "", "christian.navarro@example.com", "0915 246 8100", "1996-09-21",
                  "male", None, "Antonio", "", "Pasig City", "Metro Manila", "1600", "senior_high"),
    "H6": profile("Elaine", "R.", "Mendoza", "", "elaine.mendoza@example.com", "0927 555 1212", "", "female", None, "",
                  "", "Malolos City", "Bulacan", "", "senior_high"),
    "H7": profile("Mark Anthony", "G.", "Soriano", "", "mark.soriano@example.com", "0939 812 3456", "1995-07-14", "male",
                  None, "", "", "", "", "", "college_graduate"),
    "H8": profile("Janine", "S.", "Velasco", "", "janine.velasco@example.com", "0917 864 2201", "1997-03-12", "female",
                  158.0, "", "", "Mandaluyong City", "Metro Manila", "", "senior_high"),
    "H9": profile("Beatriz", "L.", "Ramos", "", "bea.ramos@example.com", "0921 456 7890", "1999-02-14", "female", 157.0,
                  "", "", "Valenzuela City", "Metro Manila", "1444", "college_graduate"),
    "H10": profile("", "", "", "", "danica.flores@example.com", "0918 765 1100", "1996-03-03", "female", None,
                   "21 Luna Street", "Tabun", "Angeles City", "Pampanga", "", "college_graduate"),
}

def two_column_scan_png() -> bytes:
    """J11: a scan (1000 × 1300 px) of a two-column resume: skills in a left sidebar, the work history on the right."""
    image = Image.new("RGB", (1000, 1300), "white")
    draw = ImageDraw.Draw(image)
    big, small, side = (ImageFont.load_default(size=30), ImageFont.load_default(size=20),
                        ImageFont.load_default(size=22))
    draw.text((420, 60), "ARNEL B. QUIZON", fill="black", font=big)
    for y, line in ((150, "SKILLS"), (185, "Cash handling"), (215, "Inventory"), (245, "Customer service"),
                    (300, "LANGUAGES"), (335, "English, Filipino")):
        draw.text((40, y), line, fill="black", font=side)
    for y, line in ((150, "WORK EXPERIENCE"), (185, "Cashier - Kabayan Mart"), (215, "May 2021 - April 2024"),
                    (245, "- Handled cash payments at the counter"), (275, "- Balanced the cash drawer"),
                    (330, "EDUCATION"), (365, "Holy Angel University"), (395, "Bachelor of Science in Accountancy")):
        draw.text((420, y), line, fill="black", font=small)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def scanned_dense_pdf() -> bytes:
    """J16: J15's page as a scan (rendered at 200 dpi, then an image-only PDF page read by OCR)."""
    page_pdf = fitz.open(stream=dense_text_pdf(1), filetype="pdf")
    image = page_pdf[0].get_pixmap(dpi=200).tobytes("png")
    page_pdf.close()
    return image_pdf([image])


def nested_table_docx() -> bytes:
    """J12: a Word layout table: skills in the left cell; the work history in the right cell as a nested table
    (dates | title - company), which EXT-06 reads twice."""
    left = "".join(p(line) for line in ["SKILLS", "Cash handling", "Customer service", "POS system"])
    right = (p("WORK EXPERIENCE")
             + table([["March 2021 - June 2024", "Cashier - Kabayan Mart"],
                      ["July 2019 - February 2021", "Bagger - ClayGo"]])
             + p("EDUCATION") + p("Bulacan State University"))
    return docx(p("JOANA B. CRUZ", 20) + p("0917 300 4040 | joana.cruz@example.com")
                + "<w:tbl>" + cells(left, right) + "</w:tbl>")


# Item 90 (Part C Phase 2): skills and work history layouts, made-up values (key -> title, file, builder, OCR, profile)
J_FIXTURES = {
    "J1": ("left sidebar with skills (narrow, stored order interleaved), experience on the right", "resume.pdf",
           lambda: placed_pdf([
               (200, 60, "MARA T. LOPEZ", 22), (30, 110, "CONTACT", 10), (200, 82, "Cashier", 12),
               (30, 126, "0917 111 2020", 8.5), (200, 115, "WORK EXPERIENCE", 11),
               (30, 139, "mara.lopez@example.com", 8.5),
               (200, 131, "Cashier - Kabayan Mart\nJune 2021 - May 2024\n- Handled cash and card payments\n"
                          "- Balanced the cash drawer every shift", 9.5),
               (30, 165, "SKILLS", 10),
               (200, 200, "Bagger - ClayGo\nJanuary 2019 - May 2021\n- Packed groceries for customers", 9.5),
               (30, 181, "Cash handling\nCustomer service\nPOS system\nInventory", 8.5),
               (200, 260, "EDUCATION", 11),
               (200, 276, "Bulacan State University\nBachelor of Science in Business Administration", 9.5),
           ]), False, None),
    "J2": ("right sidebar with skills and languages (stored order interleaved)", "resume.pdf", lambda: placed_pdf([
        (40, 60, "DANTE R. MORALES", 22), (410, 110, "SKILLS", 10), (40, 82, "Store Crew", 12),
        (410, 126, "Stock counting\nShelf arrangement\nCustomer service", 8.5), (40, 115, "WORK EXPERIENCE", 11),
        (410, 175, "LANGUAGES", 10),
        (40, 131, "Store Crew - ClayGo\nMarch 2022 - Present\n- Stocked and arranged items on shelves\n"
                  "- Kept the store clean", 9.5),
        (410, 191, "English, Filipino", 8.5),
        (40, 200, "Utility Staff - Kabayan Mart\nJuly 2020 - February 2022\n- Cleaned the aisles and the stockroom",
         9.5),
        (40, 260, "EDUCATION", 11), (40, 276, "Bocaue National High School\nSenior High School - TVL Strand", 9.5),
    ]), False, None),
    "J3": ("job title left, dates right-aligned on the same line, employer below ('06/2021 - Present', 'Jan 2020 to "
           "Mar 2021'; the second job's dates stored first)", "resume.pdf", lambda: placed_pdf([
               (50, 60, "IRENE D. CASTRO", 20), (50, 100, "WORK EXPERIENCE", 12),
               (50, 120, "Cashier", 10.5), (430, 120, "06/2021 - Present", 9.5), (50, 134, "Kabayan Mart", 10),
               (50, 148, "- Processed cash and card payments", 10),
               (430, 175, "Jan 2020 to Mar 2021", 9.5), (50, 175, "Sales Clerk", 10.5),
               (50, 189, "Metro Hypermarket", 10), (50, 203, "- Assisted customers on the sales floor", 10),
               (50, 235, "SKILLS", 12), (50, 251, "Cash handling, Customer service, POS system", 10),
               (50, 280, "EDUCATION", 12), (50, 296, "Malolos National High School", 10),
           ]), False, None),
    "J4": ("experience in a table: dates | title, company | duties ('2019-2021' year-only dates)", "resume.pdf",
           lambda: placed_pdf([
               (40, 60, "LEA C. SANTOS", 20), (40, 100, "WORK EXPERIENCE", 12),
               (40, 120, "2019-2021", 9.5), (150, 120, "Cashier, Kabayan Mart", 9.5),
               (330, 120, "Handled cash and gave correct change", 9.5),
               (40, 140, "2017-2019", 9.5), (150, 140, "Bagger, ClayGo", 9.5),
               (330, 140, "Packed groceries for customers", 9.5),
               (40, 160, "2016-2017", 9.5), (150, 160, "Utility Staff, Kabayan Mart", 9.5),
               (330, 160, "Cleaned the store every morning", 9.5),
               (40, 195, "SKILLS", 12), (40, 211, "Cash handling, Customer service, Packing", 10),
               (40, 240, "EDUCATION", 12), (40, 256, "Baliuag National High School", 10),
           ]), False, None),
    "J5": ("company line first, then the title, then the dates", "resume.pdf", lambda: text_pdf([
        "PAULO M. REYES", "WORK EXPERIENCE", "Kabayan Mart", "Cashier", "January 2021 - December 2023",
        "- Handled cash payments", "- Issued receipts", "ClayGo", "Store Crew", "March 2019 - December 2020",
        "- Stocked the shelves", "EDUCATION", "Bocaue National High School", "SKILLS", "Cash handling, Stock counting",
    ]), False, None),
    "J6": ("two roles under one company", "resume.pdf", lambda: text_pdf([
        "RICA V. SORIANO", "WORK EXPERIENCE", "Kabayan Mart", "Cashier", "June 2022 - Present",
        "- Handled cash and card payments", "Bagger", "January 2020 - May 2022", "- Packed groceries for customers",
        "EDUCATION", "Malolos National High School", "SKILLS", "Cash handling, Customer service, Packing",
    ]), False, None),
    "J7": ("skills grouped by category (a generic label and two skill labels) and in a 3-column grid", "resume.pdf",
           lambda: placed_pdf([
               (50, 60, "GINO P. TAN", 20), (50, 95, "SKILLS", 12),
               (50, 111, "Computer Skills: MS Excel, MS Word\nMicrosoft Office: PowerPoint, Outlook\n"
                         "Customer service: complaints, returns", 10),
               (50, 160, "Cash handling", 10), (220, 160, "Inventory", 10), (390, 160, "Shelf arrangement", 10),
               (50, 175, "Stock counting", 10), (220, 175, "Packing", 10), (390, 175, "Product display", 10),
               (50, 205, "WORK EXPERIENCE", 12),
               (50, 221, "Store Crew - ClayGo\nApril 2021 - March 2024\n- Arranged items on shelves", 10),
               (50, 275, "EDUCATION", 12), (50, 291, "Bocaue National High School", 10),
           ]), False, None),
    "J8": ("unusual headings: Employment Record, Areas of Expertise, and an unknown 'Where I Studied'", "resume.pdf",
           lambda: text_pdf([
               "PAOLO S. RIVERA", "Employment Record", "Cashier - Kabayan Mart", "April 2021 - March 2024",
               "- Handled cash payments", "Areas of Expertise", "Cash handling, Customer service", "Where I Studied",
               "Holy Angel University",
           ]), False, None),
    "J9": ("internship under its own heading (hours only), OJT under Education, work immersion, internship words "
           "inside duties", "resume.pdf", lambda: text_pdf([
               "NICOLE A. GARCIA", "Fresh graduate looking for a cashier job.", "WORK EXPERIENCE",
               "Sales Clerk - Metro Hypermarket", "December 2023 - February 2024",
               "- Assisted the OJT coordinator with the schedules", "EDUCATION", "Bulacan State University",
               "Bachelor of Science in Business Administration", "OJT: Kabayan Mart - Cashier Trainee",
               "January 2024 - March 2024", "- Handled cash at the counter", "Work Immersion - ClayGo", "INTERNSHIP",
               "Store Operations Intern - ClayGo", "486 hours", "TRAININGS AND SEMINARS", "Food Safety Seminar, 2023",
               "Trained intern staff on the POS", "SKILLS", "Cash handling, Customer service",
           ]), False, None),
    "J10": ("a job continuing on page 2; two-digit years with an apostrophe (\"Jan. '22 - Present\")", "resume.pdf",
            lambda: placed_pdf([(72, 72, "\n".join([
                "BEA L. MANALO", "WORK EXPERIENCE", "Cashier - Kabayan Mart", "Jan. '22 - Present",
                "- Handled cash payments", "- Issued receipts", "Bagger - ClayGo", "Jan. '20 - Dec. '21",
                "- Packed groceries"]), 10)], [(72, 72, "\n".join([
                    "- Carried groceries to the parking area", "- Kept the bagging area clean", "EDUCATION",
                    "Bocaue National High School", "SKILLS", "Cash handling, Packing"]), 10)]), False, None),
    "J11": ("scanned two-column resume (OCR): skills sidebar on the left", "resume.pdf",
            lambda: image_pdf([two_column_scan_png()]), True, None),
    "J12": ("DOCX: a layout table, the work history in a nested table (read twice by EXT-06)", "resume.docx",
            nested_table_docx, False, None),
    "J13": ("two columns over two pages: a skills sidebar continued on page 2, a job continued on page 2",
            "resume.pdf", lambda: placed_pdf([
                (200, 60, "LEO M. BAUTISTA", 22), (30, 110, "CONTACT", 10), (30, 126, "0918 202 3030", 8.5),
                (30, 139, "leo.bautista@example.com", 8.5), (30, 170, "SKILLS", 10),
                (30, 186, "Cash handling\nInventory\nCustomer service", 8.5),
                (200, 110, "WORK EXPERIENCE", 11),
                (200, 126, "Cashier - Kabayan Mart\nApril 2022 - Present\n- Handled cash and card payments\n"
                           "- Balanced the cash drawer", 9.5),
                (200, 195, "Bagger - ClayGo\nJune 2019 - March 2022\n- Packed groceries for customers", 9.5),
            ], [
                (30, 60, "Stock counting", 8.5), (30, 90, "Packing", 8.5), (30, 120, "Shelf arrangement", 8.5),
                (200, 60, "- Carried groceries to the parking area\n- Kept the bagging area clean", 9.5),
                (200, 100, "EDUCATION", 11),
                (200, 116, "Bulacan State University\nBachelor of Science in Business Administration", 9.5),
            ]), False, None),
    "J14": ("short duties without bullets or final periods; title and company on their own lines; one job without "
            "a company line", "resume.pdf", lambda: text_pdf([
                "ROWENA S. DIAZ", "WORK EXPERIENCE", "Cashier", "Kabayan Mart", "January 2022 - December 2024",
                "Assisted customers", "Counted the cash drawer", "Bagger", "ClayGo", "March 2020 - December 2021",
                "Packed groceries", "Assisted customers", "Utility Staff", "June 2018 - February 2020",
                "Cleaned the warehouse", "EDUCATION", "Malolos National High School", "SKILLS",
                "Customer service, Packing",
            ]), False, None),
    "J15": ("a short contact sidebar NORMALIZE cannot separate from the main column (each in one text block): the "
            "reader's text is used", "resume.pdf", lambda: dense_text_pdf(1), False, None),
    "J16": ("J15 as a scanned page (OCR): the same unseparated columns", "resume.pdf", scanned_dense_pdf, True, None),
}

# Item 90: what a careful reader would put in each field (skills as chips; jobs as title, employer, start, end).
# J values that the rules leave blank on purpose (never guess) are still the TRUE values here, so a blank counts as
# a miss in the accuracy table.
KM, CG = "Kabayan Mart", "ClayGo"
EXPECTED = {
    "F1": (["Cash handling", "POS system", "Customer service"], [("Cashier", KM, "2021-03", "2024-06")]),
    "F2": (["Stock counting", "Customer service", "Inventory"], [("Store Crew", CG, "2022-06", "2025-05")]),
    "F3": (["Cash handling", "Customer service", "POS system"], [("Cashier", "Puregold", "2020-01", "2023-12")]),
    "F4": (["Stock counting", "Inventory", "Customer service"],
           [("Store Crew", CG, "2021-06", "2024-05"), ("Sales Clerk", "Metro Hypermarket", "2018-01", "2021-04")]),
    "F5": (["Inventory", "Stock counting", "Forklift operation"],
           [("Warehouse Helper", "Northline Logistics", "2019-02", "2022-03")]),
    "F6": (["POS system", "Cash handling", "Data entry"], [("Cashier", "Northpoint Supermarket", "2022-07", "2025-08")]),
    "F7": (["Customer service", "Cash handling"], [("Service Crew", "Burger Hub", "2023-05", "2025-04")]),
    "G1": (["Cash handling", "Customer service", "Inventory"], [("Sales Associate", KM, "2021-03", "2024-06")]),
    "G2": (["Customer service", "Cash handling", "Inventory"],
           [("Sales Associate", "Marikina Shoe Center", "2020-05", "2024-04")]),
    "G3": (["Cash handling", "Customer service", "POS system"], [("Cashier", KM, "2021-07", "2024-06")]),
    "G4": (["Inventory", "Forklift operation", "Packing"],
           [("Warehouse Staff", "Northline Logistics", "2020-01", "2024-02")]),
    "G5": (["Customer service", "Packing", "Cash handling"], [("Bagger", KM, "2022-04", "2025-03")]),
    "G6": (["Stock counting", "Customer service", "Inventory"], [("Store Crew", CG, "2021-01", "2024-12")]),
    "G7": (["Cash handling", "Customer service", "Drink preparation"], [("Barista", "Kape Tayo", "2022-02", "2025-01")]),
    "G8": (["Inventory", "Forklift operation"], [("Warehouse Helper", "Northline Logistics", "2019-06", "2023-05")]),
    "G9": (["Cash handling", "Customer service", "POS system"], [("Cashier", KM, "2020-08", "2024-07")]),
    "H1": (["Inventory", "Forklift", "Packing"],
           [("Warehouse Associate", "Kabayan Mart Distribution", "2020-04", "2024-03"),
            ("Warehouse Helper", "Northline Logistics", "2017-06", "2020-03")]),
    "H2": (["Cash handling", "POS system", "Customer service"],
           [("Cashier", KM, "2019-05", "2024-04"), ("Bagger", KM, "2017-06", "2019-04")]),
    "H3": (["Customer service", "Cash handling", "Inventory"],
           [("Sales Associate", "Robinsons Department Store", "2020-08", "2024-07")]),
    "H4": (["Forklift operation", "Inventory", "Loading"],
           [("Forklift Operator", "Northline Logistics", "2019-03", "2024-02")]),
    "H5": (["Customer service", "Cash handling"], [("Service Crew", "Burger Hub", "2019-07", "2023-06")]),
    "H6": (["Product promotion", "Customer service"], [("Promodiser", KM, "2021-01", "2024-12")]),
    "H7": (["Driving", "Customer service", "Record keeping"], [("Messenger", "Quickline Couriers", "2018-03", "2023-02")]),
    "H8": (["Stock counting", "Customer service", "Inventory"],
           [("Store Crew", CG, "2021-03", "2024-02"), ("Sales Clerk", "Metro Hypermarket", "2018-06", "2021-02")]),
    "H9": (["Data entry", "Filing", "MS Excel"], [("Office Clerk", "Valenzuela Hardware", "2020-06", "2024-05")]),
    "H10": (["Drink preparation", "Cash handling"], [("Barista", "Kape Tayo", "2020-06", "2024-05")]),
    "J1": (["Cash handling", "Customer service", "POS system", "Inventory"],
           [("Cashier", KM, "2021-06", "2024-05"), ("Bagger", CG, "2019-01", "2021-05")]),
    "J2": (["Stock counting", "Shelf arrangement", "Customer service"],
           [("Store Crew", CG, "2022-03", None), ("Utility Staff", KM, "2020-07", "2022-02")]),
    "J3": (["Cash handling", "Customer service", "POS system"],
           [("Cashier", KM, "2021-06", None), ("Sales Clerk", "Metro Hypermarket", "2020-01", "2021-03")]),
    "J4": (["Cash handling", "Customer service", "Packing"],
           [("Cashier", KM, "2019-01", "2020-12"), ("Bagger", CG, "2017-01", "2018-12"),
            ("Utility Staff", KM, "2016-01", "2016-12")]),
    "J5": (["Cash handling", "Stock counting"],
           [("Cashier", KM, "2021-01", "2023-12"), ("Store Crew", CG, "2019-03", "2020-12")]),
    "J6": (["Cash handling", "Customer service", "Packing"],
           [("Cashier", KM, "2022-06", None), ("Bagger", KM, "2020-01", "2022-05")]),
    "J7": (["MS Excel", "MS Word", "Microsoft Office", "PowerPoint", "Outlook", "Customer service", "complaints",
            "returns", "Cash handling", "Inventory", "Shelf arrangement", "Stock counting", "Packing", "Product display"],
           [("Store Crew", CG, "2021-04", "2024-03")]),
    "J8": (["Cash handling", "Customer service"], [("Cashier", KM, "2021-04", "2024-03")]),
    "J9": (["Cash handling", "Customer service"],
           [("Sales Clerk", "Metro Hypermarket", "2023-12", "2024-02"), ("Cashier Trainee", KM, "2024-01", "2024-03"),
            ("Store Operations Intern", CG, "", "")]),
    "J10": (["Cash handling", "Packing"], [("Cashier", KM, "2022-01", None), ("Bagger", CG, "2020-01", "2021-12")]),
    "J11": (["Cash handling", "Inventory", "Customer service"], [("Cashier", KM, "2021-05", "2024-04")]),
    "J12": (["Cash handling", "Customer service", "POS system"],
            [("Cashier", KM, "2021-03", "2024-06"), ("Bagger", CG, "2019-07", "2021-02")]),
    "J13": (["Cash handling", "Inventory", "Customer service", "Stock counting", "Packing", "Shelf arrangement"],
            [("Cashier", KM, "2022-04", None), ("Bagger", CG, "2019-06", "2022-03")]),
    "J14": (["Customer service", "Packing"],
            [("Cashier", KM, "2022-01", "2024-12"), ("Bagger", CG, "2020-03", "2021-12"),
             ("Utility Staff", "", "2018-06", "2020-02")]),
    "J15": (["Inventory", "Cash handling", "Customer service"],
            [("Store Crew", f"Branch {job}", f"20{10 + job % 10}-01", f"20{11 + job % 10}-12") for job in range(1, 16)]),
}
EXPECTED["J16"] = EXPECTED["J15"]

ALL_FIXTURES = {**FIXTURES, **G_FIXTURES}                # what the Part A snapshot covers (F + G)
EVERY_FIXTURE = {**ALL_FIXTURES, **OWNER_FIXTURES, **J_FIXTURES}   # F + G + H (Part C) + J (item 90)


# ------------------------------------------------------------------ Stop 2b (item 90): K fixtures
# Bullets ("•" and others, Word lists, private-use bullets), duty lines that must never be a title or an employer,
# references and skills side by side, a plain page 2 after two columns, an OJT entry in three lines, date forms.
# Made-up values. Kept apart from EVERY_FIXTURE (the 42 fixtures of the approved score table); WITH_K = both.
BULLET = "•"


def _bullet_to_private_use(pdf) -> None:
    """Map the "•" glyph to U+F0B7 in every ToUnicode map, as Word's Symbol-font bullets and Canva's icon bullets
    extract (a private-use character)."""
    for xref in range(1, pdf.xref_length()):
        if not pdf.xref_is_stream(xref):
            continue
        cmap = pdf.xref_stream(xref)
        if b"beginbfrange" not in cmap and b"beginbfchar" not in cmap:
            continue
        codes = []

        def split(match):
            low, high, first = (int(part, 16) for part in match.groups())
            if not first <= 0x2022 <= first + high - low:
                return match.group(0)
            code = low + 0x2022 - first
            codes.append(code)
            parts = [f"<{low:04x}> <{code - 1:04x}> <{first:04x}>"] if code > low else []
            parts += [f"<{code + 1:04x}> <{high:04x}> <{0x2023:04x}>"] if code < high else []
            return "\n".join(parts) or f"<{code:04x}> <{code:04x}> <f0b7>"

        text = re.sub(r"<([0-9a-f]{4})> <([0-9a-f]{4})> <([0-9a-f]{4})>", split, cmap.decode("latin-1"))
        text = re.sub(r"(<[0-9a-f]{4}>) <2022>\n", r"\1 <f0b7>\n", text)
        if codes:
            text = text.replace("endcmap", "".join(f"1 beginbfchar\n<{c:04x}> <f0b7>\nendbfchar\n" for c in codes)
                                + "endcmap")
        pdf.update_stream(xref, text.encode("latin-1"))


def glyph_pdf(*pages: list[tuple], private_use: bool = False) -> bytes:
    """One PDF page per list of (x, y, lines, size) items, each line placed on its own (14 points apart for size 10).
    The font is PyMuPDF's built-in CJK fallback font, which keeps bullet glyphs ("•", "●", "▪", "◦", "✓"; Helvetica
    writes every bullet as "·"). A line starting with "\t•" has its bullet placed apart, as a tab or a Word list
    places it (two items on one row). private_use: "•" extracts as U+F0B7."""
    pdf = fitz.open()
    for items in pages:
        page = pdf.new_page()
        page.insert_font(fontname="glyphs", fontbuffer=fitz.Font("cjk").buffer)
        for x, y, lines, size in items:
            for n, line in enumerate(lines.split("\n")):
                top = y + n * size * 1.4
                if line.startswith("\t"):
                    page.insert_text((x, top), line[1], fontsize=size, fontname="glyphs")
                    page.insert_text((x + 3 * size, top), line[2:].strip(), fontsize=size, fontname="glyphs")
                else:
                    page.insert_text((x, top), line, fontsize=size, fontname="glyphs")
    pdf.subset_fonts()
    if private_use:
        _bullet_to_private_use(pdf)
    data = pdf.tobytes(garbage=3, deflate=True)
    pdf.close()
    return data


# Word's lists: numId 1 = a bulleted list (numFmt "bullet"), numId 2 = a numbered list (numFmt "decimal")
LIST_NUMBERING = ('<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/>'
                  '<w:lvlText w:val=""/></w:lvl></w:abstractNum>'
                  '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/>'
                  '<w:lvlText w:val="%1."/></w:lvl></w:abstractNum>'
                  '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
                  '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>')


def listed(text: str, num_id: int = 1) -> str:
    """A paragraph of a Word list (numPr): the bullet or number is drawn by Word and is not in the text."""
    return (f'<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="{num_id}"/></w:numPr></w:pPr>'
            f'<w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r></w:p>')


def paragraphs(*lines: str) -> str:
    return "".join(p(line) for line in lines)


# The duty lines the owner named (Stop 2b): never a title, an employer, a job or a moved internship entry.
OWNER_DUTIES = ("Maintained store cleanliness", "Restocked store shelves", "Cleaned food area", "Managed bank deposits",
                "Assisted intern training, scheduling and payroll", "Managed OJT students, staff and stocks")
US, NL = "United Supermarket", "Northline Logistics"
K_FIXTURES = {
    "K1": ("'•' bullets; title, company, dates; the second job's bullets placed apart (a tab)", "resume.pdf",
           lambda: glyph_pdf([
               (72, 60, "ALMA R. DIZON", 18), (72, 84, "0917 555 0101 | alma.dizon@example.com", 9),
               (72, 115, "WORK EXPERIENCE", 12),
               (72, 135, f"Cashier\nKabayan Mart\nJune 2021 - May 2024\n{BULLET} Maintained store cleanliness\n"
                         f"{BULLET} Restocked store shelves\n{BULLET} Handled cash and card payments", 10),
               (72, 225, f"Bagger\nUnited Supermarket\nJanuary 2019 - May 2021\n\t{BULLET} Packed groceries for "
                         f"customers\n\t{BULLET} Carried bags to the parking area", 10),
               (72, 305, "SKILLS", 12), (72, 321, "Cash handling, Customer service, POS system", 10),
               (72, 350, "EDUCATION", 12), (72, 366, "Malolos National High School", 10),
           ]), False, None),
    "K2": ("DOCX: '•' typed before each duty; company, title, dates", "resume.docx", lambda: docx(paragraphs(
        "BENJIE C. ORTEGA", "0918 555 0202 | benjie.ortega@example.com", "WORK EXPERIENCE",
        "Kabayan Mart", "Kitchen Helper", "March 2022 - Present", f"{BULLET}\tCleaned food area",
        f"{BULLET}\tPrepared the ingredients for the cooks", US, "Cashier", "June 2019 - February 2022",
        f"{BULLET}\tManaged bank deposits", f"{BULLET}\tBalanced the cash drawer", "SKILLS",
        "Food preparation, Cash handling, Customer service", "EDUCATION", "Bulacan State University")),
        False, None),
    "K3": ("'•' bullets; dates first, then title, then company", "resume.pdf", lambda: glyph_pdf([
        (72, 60, "CARLA M. VILLANUEVA", 18), (72, 84, "0919 555 0303 | carla.villanueva@example.com", 9),
        (72, 115, "WORK EXPERIENCE", 12),
        (72, 135, f"April 2022 - Present\nStore Crew\nClayGo Store\n{BULLET} Restocked store shelves\n"
                  f"{BULLET} Assisted customers on the floor\nMay 2019 - March 2022\nMerchandiser\nPuregold Price Club\n"
                  f"{BULLET} Arranged products on the display racks", 10),
        (72, 290, "SKILLS", 12), (72, 306, "Stock counting, Shelf arrangement, Inventory", 10),
        (72, 335, "EDUCATION", 12), (72, 351, "Bocaue National High School", 10),
    ]), False, None),
    "K4": ("DOCX: a real Word bulleted list (numPr) for duties and skills, a numbered list for trainings",
           "resume.docx", lambda: docx(
               paragraphs("DIEGO L. PASCUAL", "0920 555 0404 | diego.pascual@example.com", "WORK EXPERIENCE",
                          f"Warehouse Helper - {NL}", "August 2020 - July 2024")
               + listed("Loaded and unloaded delivery trucks") + listed("Counted stocks every week")
               + paragraphs("Utility Staff", "Kabayan Mart", "January 2018 - June 2020")
               + listed("Cleaned the stockroom and the aisles")
               + p("TRAININGS") + listed("Forklift Safety Seminar, 2021", num_id=2)
               + p("SKILLS") + listed("Inventory") + listed("Forklift operation") + listed("Loading")
               + paragraphs("EDUCATION", "Baliuag National High School"), numbering=LIST_NUMBERING), False, None),
    "K5": ("Canva-style private-use bullets (U+F0B7) for duties and skills; contact icons in the header",
           "resume.pdf", lambda: glyph_pdf([
               (72, 60, "ELENA P. RAMOS", 18), (72, 84, "☎ 0921 555 0505", 9),
               (72, 98, "✉ elena.ramos@example.com", 9), (72, 125, "WORK EXPERIENCE", 12),
               (72, 145, f"Sales Associate\nRobinsons Department Store\nJuly 2021 - June 2024\n{BULLET} Assisted "
                         f"customers in choosing products\n{BULLET} Maintained store cleanliness\nCashier\nKabayan Mart\n"
                         f"March 2019 - June 2021\n{BULLET} Handled cash and card payments", 10),
               (72, 290, "SKILLS", 12),
               (72, 306, f"{BULLET} Customer service\n{BULLET} Cash handling\n{BULLET} Product knowledge", 10),
               (72, 360, "EDUCATION", 12), (72, 376, "Malolos National High School", 10),
           ], private_use=True), False, None),
    "K6": ("character references side by side (two people, four lines each)", "resume.pdf", lambda: placed_pdf([
        (72, 60, "FELIPE G. SANTOS", 18), (72, 84, "0922 555 0606 | felipe.santos@example.com", 9),
        (72, 115, "WORK EXPERIENCE", 12),
        (72, 135, "Cashier - Kabayan Mart\nMay 2021 - April 2024\n- Handled cash and card payments\n"
                  "- Issued receipts", 10),
        (72, 205, "SKILLS", 12), (72, 221, "Cash handling, POS system, Customer service", 10),
        (72, 250, "EDUCATION", 12), (72, 266, "Malolos National High School", 10),
        (72, 300, "CHARACTER REFERENCES", 12),
        (72, 320, "Ma. Teresa Cruz\nStore Manager\nKabayan Mart\n0917 555 1111", 9),
        (320, 320, "Jose P. Lim\nHR Officer\nClayGo\n0918 555 2222", 9),
    ]), False, None),
    "K7": ("skills in three columns of four lines", "resume.pdf", lambda: placed_pdf([
        (72, 60, "GEMMA L. TORRES", 18), (72, 84, "0923 555 0707 | gemma.torres@example.com", 9),
        (72, 115, "SKILLS", 12),
        (72, 135, "Cash handling\nCustomer service\nPOS system\nInventory", 10),
        (240, 135, "Stock counting\nShelf arrangement\nPacking\nProduct display", 10),
        (408, 135, "MS Excel\nMS Word\nData entry\nFiling", 10),
        (72, 210, "WORK EXPERIENCE", 12),
        (72, 230, "Store Crew - ClayGo\nJune 2021 - May 2024\n- Arranged items on shelves", 10),
        (72, 285, "EDUCATION", 12), (72, 301, "Bocaue National High School", 10),
    ]), False, None),
    "K8": ("two columns on page 1 (the sidebar read last), a plain page 2 continuing the job", "resume.pdf",
           lambda: glyph_pdf([
               (200, 60, "HECTOR V. LUNA", 20),
               (200, 110, "WORK EXPERIENCE", 11),
               (200, 126, f"Cashier - Kabayan Mart\nApril 2022 - Present\n{BULLET} Handled cash and card payments\n"
                          f"{BULLET} Balanced the cash drawer", 9.5),
               (200, 196, f"Bagger - ClayGo\nJune 2019 - March 2022\n{BULLET} Packed groceries for customers", 9.5),
               (30, 120, "SKILLS", 10), (30, 136, "Cash handling\nInventory\nCustomer service", 8.5),
               (30, 190, "LANGUAGES", 10), (30, 206, "English, Filipino", 8.5),
           ], [
               (72, 72, f"{BULLET} Carried groceries to the parking area\n{BULLET} Kept the bagging area clean\n"
                        "EDUCATION\nBulacan State University", 10),
           ]), False, None),
    "K9": ("'•' bullets; an OJT under Education in three lines (Intern / company, town / dates)", "resume.pdf",
           lambda: glyph_pdf([
               (72, 60, "IRIS D. AQUINO", 18), (72, 84, "0924 555 0909 | iris.aquino@example.com", 9),
               (72, 115, "WORK EXPERIENCE", 12),
               (72, 135, f"Store Crew - ClayGo\nSeptember 2023 - Present\n{BULLET} Restocked store shelves", 10),
               (72, 185, "EDUCATION", 12),
               (72, 205, f"Bulacan State University\nBachelor of Science in Business Administration\nIntern\n"
                         f"Kabayan Mart, Malolos\nJune 2023 - August 2023\n{BULLET} Assisted the cashiers during "
                         f"peak hours\n{BULLET} Counted the stocks every week", 10),
               (72, 320, "SKILLS", 12), (72, 336, "Cash handling, Stock counting, Customer service", 10),
           ]), False, None),
    "K10": ("DOCX: plain duty lines (no bullets) incl. the owner's six duties; a lone company line above year-only "
            "dates", "resume.docx", lambda: docx(paragraphs(
                "JUDY A. NAVARRO", "0925 555 1010 | judy.navarro@example.com", "WORK EXPERIENCE",
                "Cashier", "Kabayan Mart", "February 2021 - January 2024", *OWNER_DUTIES[:4],
                "Bagger", US, "March 2019 - January 2021", *OWNER_DUTIES[4:],
                "Kabayan Mart", "2016 - 2018", "Sorted the deliveries",
                "SKILLS", "Cash handling, Customer service, Packing", "EDUCATION", "Malolos National High School")),
            False, None),
    "K11": ("'•' bullets; misspelled and Filipino months, months of one year, 'Presently'", "resume.pdf",
            lambda: glyph_pdf([
                (72, 60, "KEVIN S. REYES", 18), (72, 84, "0926 555 1111 | kevin.reyes@example.com", 9),
                (72, 115, "WORK EXPERIENCE", 12),
                (72, 135, f"Cashier\nKabayan Mart\nFebuary 2016 - Septmber 2016\n{BULLET} Handled cash payments\n"
                          f"Bagger\nClayGo\nMarso 2017 - Mayo 2017\n{BULLET} Packed groceries\n"
                          f"Store Crew\n{US}\nJanuary - March 2018\n{BULLET} Arranged items on shelves\n"
                          f"Stock Clerk\n{NL}\nNovember - February 2019\n{BULLET} Counted the stocks\n"
                          f"Sales Associate\nRobinsons Department Store\nJul 2023 - Presently\n"
                          f"{BULLET} Assisted customers", 10),
                (72, 440, "SKILLS", 12), (72, 456, "Cash handling, Customer service, Stock counting", 10),
                (72, 485, "EDUCATION", 12), (72, 501, "Malolos National High School", 10),
            ]), False, None),
    "K12": ("DOCX: '•' bullets; full dates with days, 'Jan, 2020', numeric dates, 'Currently', 'Jan 20 - Dec 21'",
            "resume.docx", lambda: docx(paragraphs(
                "LORNA B. FLORES", "0927 555 1212 | lorna.flores@example.com", "WORK EXPERIENCE",
                "Cashier - Kabayan Mart", "January 5, 2020 - March 3, 2021", f"{BULLET} Handled cash payments",
                "Bagger - ClayGo", "5 April 2021 - 30 June 2021", f"{BULLET} Packed groceries",
                f"Store Crew - {US}", "Aug, 2021 - Dec, 2021", f"{BULLET} Arranged items on shelves",
                f"Stock Clerk - {NL}", "01/05/2022 - 03/03/2022", f"{BULLET} Counted the stocks",
                "Utility Staff - Kabayan Mart", "25/04/2022 - 30/06/2022", f"{BULLET} Cleaned the aisles",
                "Merchandiser - Puregold Price Club", "Jan 2023 - Currently", f"{BULLET} Arranged the displays",
                "Helper - ClayGo", "Jan 20 - Dec 21", f"{BULLET} Carried boxes to the stockroom",
                "SKILLS", "Cash handling, Shelf arrangement, Stock counting", "EDUCATION", "Bulacan State University")),
            False, None),
}

# What a careful reader would put in the fields (as EXPECTED: a blank the rules leave on purpose still counts as a miss)
K_EXPECTED = {
    "K1": (["Cash handling", "Customer service", "POS system"],
           [("Cashier", KM, "2021-06", "2024-05"), ("Bagger", US, "2019-01", "2021-05")]),
    "K2": (["Food preparation", "Cash handling", "Customer service"],
           [("Kitchen Helper", KM, "2022-03", None), ("Cashier", US, "2019-06", "2022-02")]),
    "K3": (["Stock counting", "Shelf arrangement", "Inventory"],
           [("Store Crew", "ClayGo Store", "2022-04", None), ("Merchandiser", "Puregold Price Club", "2019-05", "2022-03")]),
    "K4": (["Inventory", "Forklift operation", "Loading"],
           [("Warehouse Helper", NL, "2020-08", "2024-07"), ("Utility Staff", KM, "2018-01", "2020-06")]),
    "K5": (["Customer service", "Cash handling", "Product knowledge"],
           [("Sales Associate", "Robinsons Department Store", "2021-07", "2024-06"), ("Cashier", KM, "2019-03", "2021-06")]),
    "K6": (["Cash handling", "POS system", "Customer service"], [("Cashier", KM, "2021-05", "2024-04")]),
    "K7": (["Cash handling", "Customer service", "POS system", "Inventory", "Stock counting", "Shelf arrangement",
            "Packing", "Product display", "MS Excel", "MS Word", "Data entry", "Filing"],
           [("Store Crew", CG, "2021-06", "2024-05")]),
    "K8": (["Cash handling", "Inventory", "Customer service"],                 # languages are no skill chips (J2)
           [("Cashier", KM, "2022-04", None), ("Bagger", CG, "2019-06", "2022-03")]),
    "K9": (["Cash handling", "Stock counting", "Customer service"],
           [("Store Crew", CG, "2023-09", None), ("Intern", "Kabayan Mart, Malolos", "2023-06", "2023-08")]),
    "K10": (["Cash handling", "Customer service", "Packing"],
            [("Cashier", KM, "2021-02", "2024-01"), ("Bagger", US, "2019-03", "2021-01"), ("", KM, "2016-01", "2017-12")]),
    "K11": (["Cash handling", "Customer service", "Stock counting"],
            [("Cashier", KM, "2016-02", "2016-09"), ("Bagger", CG, "2017-03", "2017-05"),
             ("Store Crew", US, "2018-01", "2018-03"), ("Stock Clerk", NL, "2018-11", "2019-02"),
             ("Sales Associate", "Robinsons Department Store", "2023-07", None)]),
    "K12": (["Cash handling", "Shelf arrangement", "Stock counting"],
            [("Cashier", KM, "2020-01", "2021-03"), ("Bagger", CG, "2021-04", "2021-06"),
             ("Store Crew", US, "2021-08", "2021-12"), ("Stock Clerk", NL, "2022-01", "2022-03"),
             ("Utility Staff", KM, "2022-04", "2022-06"), ("Merchandiser", "Puregold Price Club", "2023-01", None),
             ("Helper", CG, "2020-01", "2021-12")]),
}
WITH_K = {**EVERY_FIXTURE, **K_FIXTURES}


# ------------------------------------------------------------------ item 90 fix diff: L fixtures (EXT-07 headers)
# Company endings, place lines above the dates, titles that hold a company word, bulleted job lines and dated duty
# lines; each list of lines as a PDF (L odd: the bullet-keeping font) and as a DOCX (L even: "•" typed). Made up.
_L_TITLES = [("Food Attendant", "Jollytime Foods"), ("Bank Teller", "Bayan Savings Bank"),
             ("Hotel Receptionist", "Manila Bay Hotel"), ("Store Keeper", "Kabayan Mart"),
             ("School Teacher", "Malolos Learning Center"), ("Market Vendor", "Bocaue Public Market"),
             ("Pharmacy Aide", "Botika ng Bayan Pharmacy"), ("Logistics Coordinator", NL),
             ("Shop Attendant", "ClayGo Shop"), ("Food Handler", "Kape Tayo Cafe"),
             ("Department Head", "Robinsons Department Store")]
L_LINES = {
    "endings": ["MILA R. CORPUZ", "0928 555 1313 | mila.corpuz@example.com", "WORK EXPERIENCE",
                "Cashier", "Puregold Price Club, Inc.", "June 2021 - May 2024", f"{BULLET} Handled cash and card payments",
                "Kabayan Mart Inc.", "Cashier", "March 2019 - May 2021", f"{BULLET} Balanced the cash drawer",
                "Data Encoder", "ABC Trading Corp.", "January 2017 - February 2019", f"{BULLET} Encoded the daily sales",
                "SKILLS", "Cash handling, Data entry, Customer service", "EDUCATION", "Malolos National High School"],
    "places": ["NOEL P. SANTIAGO", "0929 555 1414 | noel.santiago@example.com", "WORK EXPERIENCE",
               "Cashier", "Kabayan Mart", "Quezon City", "June 2021 - May 2024", f"{BULLET} Handled cash and card payments",
               f"{BULLET} Issued receipts",
               "Cashier - Kabayan Mart", "Malolos, Bulacan", "March 2019 - May 2021", f"{BULLET} Balanced the cash drawer",
               "Bagger", "ClayGo", "Makati City, Metro Manila", "January 2017 - February 2019",
               f"{BULLET} Packed groceries for customers",
               f"Store Crew - {US}", "San Rafael, Talavera", "June 2015 - December 2016",
               f"{BULLET} Arranged items on shelves",
               "Utility Staff - Kabayan Mart", "Brgy. San Jose, Malolos", "January 2014 - May 2015",
               f"{BULLET} Cleaned the aisles",
               "SKILLS", "Cash handling, Customer service, Packing", "EDUCATION", "Bulacan State University"],
    "titles": ["OSCAR M. DELA PAZ", "0930 555 1515 | oscar.delapaz@example.com", "SKILLS",
               "Customer service, Cash handling, Inventory", "EDUCATION", "Bulacan State University", "WORK EXPERIENCE",
               *[line for n, (title, company) in enumerate(_L_TITLES)
                 for line in ((title, company) if n % 2 == 0 else (company, title))
                 + (f"January {2009 + n} - June {2009 + n}", f"{BULLET} Served the customers")]],
    "bulleted": ["PAULA S. ROXAS", "0931 555 1616 | paula.roxas@example.com", "WORK EXPERIENCE",
                 f"{BULLET} Cashier - SM (Jan 2020 - Dec 2021)", f"{BULLET} Handled cash and card payments",
                 f"{BULLET} Promoted in March 2021 - June 2021 as team leader",
                 f"{BULLET} Bagger - ClayGo (Jan 2018 - Dec 2019)", f"{BULLET} Packed groceries for customers",
                 "Transferred in May 2019 - June 2019 to the Malolos branch",
                 "SKILLS", "Cash handling, Packing, Customer service", "EDUCATION", "Malolos National High School"],
}


def _l_pdf(kind: str) -> bytes:
    return glyph_pdf([(72, 60, "\n".join(L_LINES[kind]), 9)])


def _l_docx(kind: str) -> bytes:
    return docx(paragraphs(*L_LINES[kind]))


L_FIXTURES = {}
for _n, (_kind, _title) in enumerate([("endings", "company endings (Inc., Corp.)"),
                                      ("places", "place lines above the dates (known and unknown)"),
                                      ("titles", "11 job titles that hold a company word"),
                                      ("bulleted", "bulleted job lines with dates; dated duty lines")]):
    L_FIXTURES[f"L{2 * _n + 1}"] = (f"{_title}, PDF", "resume.pdf", lambda kind=_kind: _l_pdf(kind), False, None)
    L_FIXTURES[f"L{2 * _n + 2}"] = (f"{_title}, DOCX", "resume.docx", lambda kind=_kind: _l_docx(kind), False, None)

_L_EXPECTED = {
    "endings": (["Cash handling", "Data entry", "Customer service"],
                [("Cashier", "Puregold Price Club, Inc.", "2021-06", "2024-05"),
                 ("Cashier", "Kabayan Mart Inc.", "2019-03", "2021-05"),
                 ("Data Encoder", "ABC Trading Corp.", "2017-01", "2019-02")]),
    "places": (["Cash handling", "Customer service", "Packing"],
               [("Cashier", KM, "2021-06", "2024-05"), ("Cashier", KM, "2019-03", "2021-05"),
                ("Bagger", CG, "2017-01", "2019-02"), ("Store Crew", US, "2015-06", "2016-12"),
                ("Utility Staff", KM, "2014-01", "2015-05")]),
    "titles": (["Customer service", "Cash handling", "Inventory"],
               [(title, company, f"{2009 + n}-01", f"{2009 + n}-06") for n, (title, company) in enumerate(_L_TITLES)]),
    "bulleted": (["Cash handling", "Packing", "Customer service"],
                 [("Cashier", "SM", "2020-01", "2021-12"), ("Bagger", CG, "2018-01", "2019-12")]),
}
L_EXPECTED = {key: _L_EXPECTED[kind] for key, kind in zip(L_FIXTURES, [k for k in _L_EXPECTED for _ in (0, 1)])}
L_PLACES = ("Quezon City", "Malolos, Bulacan", "Makati City, Metro Manila", "San Rafael, Talavera",
            "Brgy. San Jose, Malolos")   # kept in the duties of their job
WITH_L = {**WITH_K, **L_FIXTURES}


def extract(client, headers, key: str) -> dict:
    _, filename, build, _, _ = EVERY_FIXTURE[key]
    response = client.post("/extract", files={"file": (filename, build(), "application/octet-stream")}, headers=headers)
    assert response.status_code == 200, response.status_code
    return response.json()


def scores(client, headers, sections: dict) -> dict:
    """Matching score (0–100) of these sections against each fake vacancy."""
    result = {}
    for name, job in JOBS.items():
        body = {"resume": {"sections": sections}, "job": job, "weights": WEIGHTS}
        response = client.post("/match", json=body, headers=headers)
        assert response.status_code == 200, response.status_code
        data = response.json()
        result[name] = (data["matchScore"], data["scores"]["skills"], data["scores"]["experience"])
    return result


def pair_jobs(expected: list[tuple], got: list[tuple]) -> tuple[list, int]:
    """Item 90: each expected job paired with the produced job sharing the most of (title, employer, start, end), each
    produced job used once -> ([(expected, produced or None)], number of produced jobs left over)."""
    pairs, used = [], set()
    for want in expected:
        best, best_n = None, 0
        for k, job in enumerate(got):
            n = sum(a == b for a, b in zip(want, job))
            if k not in used and n > best_n:
                best, best_n = k, n
        if best is not None:
            used.add(best)
        pairs.append((want, got[best] if best is not None else None))
    return pairs, len(got) - len(used)


def work_accuracy(bodies: dict) -> dict:
    """Item 90: skills and job fields right over the fixtures that have EXPECTED values (counts only)."""
    totals = {"skills": [0, 0], "extra skills": [0, 0], "title": [0, 0], "employer": [0, 0], "start": [0, 0],
              "end": [0, 0], "extra jobs": [0, 0]}
    for key, body in bodies.items():
        if key not in EXPECTED:
            continue
        want_chips, want_jobs = EXPECTED[key]
        chips = set(_skill_chips(body["sections"].get("skills", "")))
        totals["skills"][0] += len(set(want_chips) & chips)
        totals["skills"][1] += len(want_chips)
        totals["extra skills"][0] += len(chips - set(want_chips))
        got = [(j["title"], j["employer"], j["start"], j["end"]) for j in body["workHistory"]]
        pairs, extra = pair_jobs(want_jobs, got)
        totals["extra jobs"][0] += extra
        for want, job in pairs:
            for i, field in enumerate(("title", "employer", "start", "end")):
                totals[field][0] += job is not None and job[i] == want[i]
                totals[field][1] += 1
    return totals


def _skill_chips(skills_text: str) -> list[str]:
    from app.matchers.algorithm import _lines
    return _lines(skills_text, split_commas=True) if skills_text else []


def report(client, headers, keys, with_scores: bool = True) -> None:
    """Per-field accuracy over the fixtures, then each fixture's matching scores. Names, counts and scores only."""
    right = dict.fromkeys(PROFILE_KEYS, 0)
    bodies = {key: extract(client, headers, key) for key in keys}
    with_profile = [key for key in keys if EVERY_FIXTURE[key][4] is not None]   # J fixtures: skills and jobs only
    for key in with_profile:
        expected = EVERY_FIXTURE[key][4]
        missed = [field for field in PROFILE_KEYS if bodies[key]["profile"].get(field, "") != expected[field]]
        for field in PROFILE_KEYS:
            right[field] += field not in missed
        print(f"{key}  {len(PROFILE_KEYS) - len(missed):2d}/{len(PROFILE_KEYS)}  missed: {', '.join(missed) or '-'}")
    print("\nfield            right")
    for field in PROFILE_KEYS:
        print(f"{field:16s} {right[field]}/{len(with_profile)}")
    total = sum(right.values())
    print(f"{'TOTAL':16s} {total}/{len(with_profile) * len(PROFILE_KEYS)}")
    print("\nskills and work history (item 90)")
    for field, (n, of) in work_accuracy(bodies).items():
        print(f"{field:16s} {n}/{of}" if of else f"{field:16s} {n}")
    if with_scores:
        print("\nfixture  " + "  ".join(f"{name} (match / skills / experience)" for name in JOBS))
        for key, body in bodies.items():
            row = scores(client, headers, body["sections"])
            print(f"{key}       " + "  ".join(f"{m:.2f} / {s:.2f} / {e:.2f}" for m, s, e in row.values()))


def snapshot_json(data: dict) -> str:
    """The snapshot as JSON: readable text as written, but every private-use, replacement or variation-selector character
    (G4's Wingdings icons, for example) as a \\uXXXX escape, so the file holds no invisible character."""
    text = json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n"
    return re.sub("[\U0000e000-\U0000f8ff\U0000fffd\U0000fe0f]", lambda m: f"\\u{ord(m.group(0)):04x}", text)


def timed(client, headers, filename: str, data: bytes) -> tuple[float, int]:
    """(seconds, HTTP status) of one full /extract of `data` (the whole svc pipeline, as the API calls it)."""
    start = time.perf_counter()
    response = client.post("/extract", files={"file": (filename, data, "application/octet-stream")}, headers=headers)
    return time.perf_counter() - start, response.status_code


def time_report(client, headers) -> None:
    """Full /extract time of every OCR fixture and of a 10-page scan (clean, photographed, and photographed with the
    second reading forced on the pages that may get it: the worst case). Times and statuses only."""
    from app.extractors import ocr

    for key, (_, filename, build, needs_ocr, _) in EVERY_FIXTURE.items():
        if needs_ocr:
            data = build()
            seconds, status = min(timed(client, headers, filename, data) for _ in range(2))
            print(f"{key:28s} {seconds:6.2f} s   HTTP {status}")
    for label, photographed, forced in (("10-page scan", False, False), ("10-page phone photos", True, False),
                                        ("10-page photos, retry forced", True, True)):
        data = long_scan_pdf(10, photographed)
        threshold = getattr(ocr, "RETRY_BELOW", None)
        if forced:
            ocr.RETRY_BELOW = 101  # every page is "low confidence": the slowest path
        try:
            seconds, status = timed(client, headers, "resume.pdf", data)
        finally:
            if threshold is not None:
                ocr.RETRY_BELOW = threshold
            elif forced:
                del ocr.RETRY_BELOW  # code without a second reading (before Part B)
        print(f"{label:28s} {seconds:6.2f} s   HTTP {status}   ({len(data) / 1e6:.1f} MB)")
    normalize_report()


def normalize_seconds(pages: list[dict]) -> float:
    """Best of 3: the time NORMALIZE alone takes on layout pages that are already built (no reading, no OCR)."""
    from app.extractors.normalize import normalize_pages

    best = float("inf")
    for _ in range(3):
        start = time.perf_counter()
        normalize_pages(pages)
        best = min(best, time.perf_counter() - start)
    return best


def normalize_report() -> None:
    """Item 83 Part C: NORMALIZE's own time on the 10-page scan (its OCR layouts, built first and not timed) and on a
    dense 10-page text PDF. The two together must stay under 1 s."""
    from app.extractors.layout import ocr_page_layout, pdf_page_layout
    from app.extractors.ocr import ocr_page, render_pdf_page

    scan = fitz.open(stream=long_scan_pdf(10), filetype="pdf")
    scan_pages = []
    for number, page in enumerate(scan, start=1):
        _, _, layout = ocr_page(render_pdf_page(page), page=number, retry=False)
        scan_pages.append(ocr_page_layout(layout["width"], layout["height"], layout["words"]))
    scan.close()
    dense = fitz.open(stream=dense_text_pdf(10), filetype="pdf")
    dense_pages = [pdf_page_layout(page) for page in dense]
    dense.close()
    scan_s, dense_s = normalize_seconds(scan_pages), normalize_seconds(dense_pages)
    print(f"{'NORMALIZE alone, 10-page scan':34s} {scan_s:6.3f} s")
    print(f"{'NORMALIZE alone, dense 10-page PDF':34s} {dense_s:6.3f} s")
    total = scan_s + dense_s
    print(f"{'NORMALIZE alone, total':34s} {total:6.3f} s   {'OK (< 1 s)' if total < 1 else 'OVER 1 s'}")


if __name__ == "__main__":
    import os
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    os.environ["SVC_INTERNAL_KEY"] = "report"
    os.environ.setdefault("HF_HUB_OFFLINE", "1")  # use the cached model; never download from here
    from fastapi.testclient import TestClient

    from app.main import app

    client, headers = TestClient(app), {"X-Internal-Key": "report"}
    if "--snapshot" in sys.argv:
        data = {key: {field: extract(client, headers, key)[field] for field in MATCH_INPUT} for key in FIXTURES}
        BEFORE.write_text(json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
        print(f"wrote {BEFORE.name} ({', '.join(data)})")
    elif "--snapshot-part-a" in sys.argv:
        data = {key: {field: extract(client, headers, key)[field] for field in MATCH_INPUT} for key in ALL_FIXTURES}
        PART_A.write_text(snapshot_json(data), encoding="utf-8", newline="\n")
        print(f"wrote {PART_A.name} ({', '.join(data)})")
    elif "--time" in sys.argv:
        time_report(client, headers)
    else:
        report(client, headers, [key for key in sys.argv[1:] if key in EVERY_FIXTURE] or list(EVERY_FIXTURE))
