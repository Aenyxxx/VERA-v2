"""Item 83: FAKE resumes (fake people, numbers and addresses) for the personal-details accuracy check.

F1–F7 (Part A) and G1–G8 (Part B: real-world layouts: a Canva two-column PDF with icons, a letter-spaced name, labels
and values in two text boxes, a Word template with the name in a header table, a skewed phone photo with a shadow, a
JobStreet-style PDF, a header photo with a one-line contact strip, a scanned biodata in two columns).
Every file is built in memory from the code below; nothing is written to disk and no resume file is committed. The
expected profile of each fixture is written next to it. tests/test_extraction_accuracy.py asserts them.
Owner-reported patterns (made-up values, never a real resume) go in OWNER_FIXTURES as H1, H2, ...

Run this file (from apps/svc, with the venv) to print the per-field accuracy over the fixtures and the matching score of
each fixture against two fake vacancies (real SBERT when the model is cached; nothing is downloaded):
    python tests/resume_fixtures.py [F1 G3 ...]
    python tests/resume_fixtures.py --time            # OCR time per OCR fixture and for a 10-page scan
    python tests/resume_fixtures.py --snapshot        # writes tests/fixtures/extraction_before.json (F1–F7)
    python tests/resume_fixtures.py --snapshot-part-a # writes tests/fixtures/extraction_part_a.json (every fixture)
The report prints field names, counts, scores and times only, never an extracted value (rule 9).
"""
import io
import json
import re
import time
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


def docx(body: str, header: str | None = None) -> bytes:
    """header = the first section's default header (Word templates often put the name there, in a table)."""
    if header is not None:
        body += f'<w:sectPr xmlns:r="{_R}"><w:headerReference w:type="default" r:id="rIdH1"/></w:sectPr>'
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", f'<?xml version="1.0" encoding="UTF-8"?><w:document {_NS}><w:body>{body}</w:body></w:document>')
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

# Owner-reported patterns (H1, H2, ...): the layout described by the owner, rebuilt with made-up values.
OWNER_FIXTURES: dict = {}

ALL_FIXTURES = {**FIXTURES, **G_FIXTURES, **OWNER_FIXTURES}


def extract(client, headers, key: str) -> dict:
    _, filename, build, _, _ = ALL_FIXTURES[key]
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


def report(client, headers, keys, with_scores: bool = True) -> None:
    """Per-field accuracy over the fixtures, then each fixture's matching scores. Names, counts and scores only."""
    right = dict.fromkeys(PROFILE_KEYS, 0)
    bodies = {key: extract(client, headers, key) for key in keys}
    for key, body in bodies.items():
        expected = ALL_FIXTURES[key][4]
        missed = [field for field in PROFILE_KEYS if body["profile"].get(field, "") != expected[field]]
        for field in PROFILE_KEYS:
            right[field] += field not in missed
        print(f"{key}  {len(PROFILE_KEYS) - len(missed):2d}/{len(PROFILE_KEYS)}  missed: {', '.join(missed) or '-'}")
    print("\nfield            right")
    for field in PROFILE_KEYS:
        print(f"{field:16s} {right[field]}/{len(keys)}")
    total = sum(right.values())
    print(f"{'TOTAL':16s} {total}/{len(keys) * len(PROFILE_KEYS)}")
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

    for key, (_, filename, build, needs_ocr, _) in ALL_FIXTURES.items():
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
        report(client, headers, [key for key in sys.argv[1:] if key in ALL_FIXTURES] or list(ALL_FIXTURES))
