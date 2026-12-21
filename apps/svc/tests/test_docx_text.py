"""EXT-06 (decision 43): Word resume text with the standard library. The DOCX files are built here, part by part."""
import io
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.extractors.docx_text import MAX_ENTRIES, MAX_PART_BYTES, UnreadableDocx, docx_layout, docx_page_count, extract_docx_text
from app.main import app

client = TestClient(app)

NS = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"')


def p(text: str) -> str:
    return f"<w:p><w:r><w:t xml:space=\"preserve\">{text}</w:t></w:r></w:p>"


def cell(inner: str, extra: str = "") -> str:
    return f"<w:tc><w:tcPr>{extra}</w:tcPr>{inner}</w:tc>"


BODY = "".join([
    p("EXPERIENCE"),
    p("Cashier - Kabayan Mart"),
    "<w:p><w:r><w:t>March 2022</w:t><w:tab/><w:t>June 2025</w:t></w:r></w:p>",               # a tab = a space
    "<w:p><w:r><w:t>Processed payments</w:t><w:br/><w:t>Issued receipts</w:t></w:r></w:p>",  # a line break = a new line
    p(""),                                                                                     # blank: dropped
    "<w:tbl>",
    "<w:tr>", cell(p("EDUCATION"), '<w:gridSpan w:val="2"/>'), "</w:tr>",                     # spans 2 columns: once
    "<w:tr>", cell(p("Baliuag National High School"), '<w:vMerge w:val="restart"/>'), cell(p("2016 - 2020")), "</w:tr>",
    "<w:tr>", cell(p(""), "<w:vMerge/>"), cell(p("High School Graduate")), "</w:tr>",          # merged below: empty
    "</w:tbl>",
    "<w:sdt><w:sdtContent>", p("SKILLS"), p("Cash handling, POS system"), "</w:sdtContent></w:sdt>",
    '<w:sectPr><w:headerReference w:type="default" r:id="rIdHead"/></w:sectPr>',
])
HEADER = p("JUAN DELA CRUZ") + p("Email: juan@example.com")
RELS = ('<?xml version="1.0" encoding="UTF-8"?><Relationships '
        'xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rIdHead" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" '
        'Target="header7.xml"/></Relationships>')


def make_docx(body=BODY, header=HEADER, pages=2, extra_parts=None) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", f'<?xml version="1.0"?><w:document {NS}><w:body>{body}</w:body></w:document>')
        archive.writestr("word/_rels/document.xml.rels", RELS)
        archive.writestr("word/header7.xml", f"<w:hdr {NS}>{header}</w:hdr>")
        if pages is not None:
            archive.writestr("docProps/app.xml", f"<Properties><Pages>{pages}</Pages></Properties>")
        for name, content in (extra_parts or {}).items():
            archive.writestr(name, content)
    return buffer.getvalue()


EXPECTED = "\n".join([
    "JUAN DELA CRUZ",
    "Email: juan@example.com",
    "EXPERIENCE",
    "Cashier - Kabayan Mart",
    "March 2022 June 2025",
    "Processed payments",
    "Issued receipts",
    "EDUCATION",
    "Baliuag National High School",
    "2016 - 2020",
    "High School Graduate",
    "SKILLS",
    "Cash handling, POS system",
])


def test_header_then_paragraphs_and_tables_in_document_order():
    assert extract_docx_text(make_docx()) == EXPECTED


def test_page_count_from_app_xml_or_none():
    assert docx_page_count(make_docx(pages=2)) == 2
    assert docx_page_count(make_docx(pages=None)) is None


def test_no_header_reference_means_body_only():
    body = BODY.replace('<w:headerReference w:type="default" r:id="rIdHead"/>', "")
    assert extract_docx_text(make_docx(body=body)).startswith("EXPERIENCE\n")


# ------------------------------------------------------------------ item 83: text boxes (EXT-06)
MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
WPS = 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
V = 'xmlns:v="urn:schemas-microsoft-com:vml"'


def box_content(inner: str) -> str:
    return f"<w:txbxContent>{inner}</w:txbxContent>"


def alternate(choice: str, fallback: str) -> str:
    """Word's floating shape: mc:Choice (the shape) and mc:Fallback (a VML copy for old readers)."""
    return (f'<mc:AlternateContent {MC}><mc:Choice Requires="wps"><w:drawing><wps:wsp {WPS}><wps:txbx>{choice}'
            f"</wps:txbx></wps:wsp></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape {V}><v:textbox>{fallback}"
            "</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent>")


def text_box(*lines: str, anchor_text: str = "") -> str:
    inner = box_content("".join(p(line) for line in lines))
    own = f"<w:r><w:t>{anchor_text}</w:t></w:r>" if anchor_text else ""
    return f"<w:p>{own}<w:r>{alternate(inner, inner)}</w:r></w:p>"


def test_a_text_box_is_read_once_with_its_own_lines_after_its_anchor():
    body = p("TOP") + text_box("Kristine Joy M. Mendoza-Ramos", "kristine@example.com") + p("EXPERIENCE")
    assert extract_docx_text(make_docx(body=body, header="")) == (
        "TOP\nKristine Joy M. Mendoza-Ramos\nkristine@example.com\nEXPERIENCE")   # was one glued line, twice


def test_the_anchor_paragraphs_own_text_comes_first():
    body = text_box("SKILLS", "POS system", anchor_text="Cashier")
    assert extract_docx_text(make_docx(body=body, header="")) == "Cashier\nSKILLS\nPOS system"


def test_a_vml_only_text_box_is_read_the_same_way():
    vml = f'<w:p><w:r><w:pict><v:shape {V}><v:textbox>{box_content(p("Ana Reyes") + p("Malolos City, Bulacan"))}</v:textbox></v:shape></w:pict></w:r></w:p>'
    assert extract_docx_text(make_docx(body=vml + p("SKILLS"), header="")) == "Ana Reyes\nMalolos City, Bulacan\nSKILLS"


def test_the_fallback_is_read_when_the_choice_has_no_text():
    body = f'<w:p><w:r>{alternate("", box_content(p("Only in the fallback")))}</w:r></w:p>'
    assert extract_docx_text(make_docx(body=body, header="")) == "Only in the fallback"


def test_a_table_inside_a_text_box_is_read_cell_by_cell():
    table = "<w:tbl><w:tr>" + cell(p("Mobile")) + cell(p("0917 123 4567")) + "</w:tr></w:tbl>"
    body = f"<w:p><w:r>{alternate(box_content(table), box_content(table))}</w:r></w:p>"
    assert extract_docx_text(make_docx(body=body, header="")) == "Mobile\n0917 123 4567"


# ------------------------------------------------------------------ item 83 Part B: font sizes (layout hints only)
def sized(text: str, half_points: int | None = None, style: str | None = None, run_style: str | None = None) -> str:
    paragraph = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    props = (f'<w:sz w:val="{half_points}"/>' if half_points else "") + (f'<w:rStyle w:val="{run_style}"/>' if run_style else "")
    return f'<w:p>{paragraph}<w:r><w:rPr>{props}</w:rPr><w:t xml:space="preserve">{text}</w:t></w:r></w:p>'


STYLES = ('<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
          '<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>'
          '<w:style w:styleId="Title"><w:rPr><w:sz w:val="56"/></w:rPr></w:style>'
          '<w:style w:styleId="NameBig"><w:basedOn w:val="Title"/></w:style>'
          '<w:style w:styleId="Loop1"><w:basedOn w:val="Loop2"/></w:style><w:style w:styleId="Loop2"><w:basedOn w:val="Loop1"/></w:style>'
          '<w:style w:styleId="Strong"><w:rPr><w:sz w:val="30"/></w:rPr></w:style></w:styles>')


def test_docx_layout_gives_each_line_its_font_size():
    body = (sized("J U A N  D E L A  C R U Z", 48) + sized("Ana Reyes", style="Title") + sized("Maria", style="NameBig")
            + sized("Loop", style="Loop1") + sized("Bold words", run_style="Strong") + sized("Body text")
            + text_box("In a box", anchor_text="") + '<w:sectPr><w:headerReference w:type="default" r:id="rIdHead"/></w:sectPr>')
    data = make_docx(body=body, header=sized("HEADER NAME", 40), extra_parts={"word/styles.xml": STYLES})
    assert docx_layout(data) == [
        ("HEADER NAME", 20.0),                       # header first, as EXT-06 reads it
        ("J U A N  D E L A  C R U Z", 24.0),         # the run's w:sz (half-points); inner spaces kept
        ("Ana Reyes", 28.0),                         # the paragraph style
        ("Maria", 28.0),                             # basedOn Title
        ("Loop", 11.0),                              # a basedOn loop stops; the document default
        ("Bold words", 15.0),                        # the run's character style
        ("Body text", 11.0),                         # the document default (docDefaults)
        ("In a box", 11.0),                          # a text box line has its own size, not its anchor's
    ]


def test_docx_layout_without_styles_uses_ten_points_and_the_text_is_unchanged():
    data = make_docx(body=sized("Name", 36) + sized("Body"), header="")
    assert docx_layout(data) == [("Name", 18.0), ("Body", 10.0)]
    assert extract_docx_text(data) == "Name\nBody"
    assert extract_docx_text(make_docx()) == EXPECTED  # the text EXT-06 reads is unchanged by the layout reader


@pytest.mark.parametrize(
    ("label", "build"),
    [
        ("not a zip", lambda: b"PK\x03\x04 broken"),
        ("no document part", lambda: _zip({"[Content_Types].xml": "<Types/>"})),
        ("broken XML", lambda: _zip({"word/document.xml": "<w:document><w:body>"})),
        ("a DTD / entity declaration", lambda: _zip({"word/document.xml": '<!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>'})),
        ("too many entries", lambda: _zip({f"word/media/{i}.xml": "<x/>" for i in range(MAX_ENTRIES + 1)})),
        ("a zip-bomb part over 20 MB uncompressed", lambda: _zip({"word/document.xml": "<a>" + " " * (MAX_PART_BYTES + 10) + "</a>"})),
    ],
)
def test_unsafe_or_damaged_files_are_refused(label, build):
    with pytest.raises(UnreadableDocx):
        extract_docx_text(build())


def _zip(parts: dict) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in parts.items():
            archive.writestr(name, content)
    return buffer.getvalue()


def test_the_zip_bomb_part_is_small_on_disk():
    bomb = _zip({"word/document.xml": "<a>" + " " * (MAX_PART_BYTES + 10) + "</a>"})
    assert len(bomb) < 100_000  # compresses to almost nothing, yet is refused before being expanded in full


def test_extract_endpoint_reads_a_docx(auth_headers):
    response = client.post(
        "/extract",
        files={"file": ("resume.docx", make_docx(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        headers=auth_headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "docx"
    assert body["ocr"] is None
    assert body["pageCount"] == 2
    assert body["rawText"] == EXPECTED
    assert {"experience", "education", "skills"} <= set(body["sections"])
    assert "Cash handling" in body["skillsText"]
    assert body["profile"]["email"] == "juan@example.com"


def test_extract_endpoint_refuses_a_damaged_or_empty_docx(auth_headers):
    damaged = _zip({"word/document.xml": "<w:document><w:body>"})
    response = client.post("/extract", files={"file": ("resume.docx", damaged, "application/octet-stream")}, headers=auth_headers)
    assert response.status_code == 400
    assert response.json()["detail"] == "Unable to read the Word file. Save it again as .docx or PDF and try again."

    empty = make_docx(body="<w:sectPr/>", header="")
    response = client.post("/extract", files={"file": ("resume.docx", empty, "application/octet-stream")}, headers=auth_headers)
    assert response.status_code == 400
    assert response.json()["detail"] == "This Word file has no text we can read."


# ------------------------------------------------------------------ item 83 Part C: rows for NORMALIZE (personal fields)
from app.extractors.docx_text import docx_rows  # noqa: E402


def test_docx_rows_keep_each_table_row_with_its_cells_and_the_header_first():
    rows = [row for row in docx_rows(make_docx()) if any(line.strip() for cell in row for line in cell)]
    assert rows == [
        [["JUAN DELA CRUZ"]], [["Email: juan@example.com"]],
        [["EXPERIENCE"]], [["Cashier - Kabayan Mart"]], [["March 2022 June 2025"]],
        [["Processed payments"]], [["Issued receipts"]],
        [["EDUCATION"]],
        [["Baliuag National High School"], ["2016 - 2020"]],
        [[""], ["High School Graduate"]],
        [["SKILLS"]], [["Cash handling, POS system"]],
    ]


def test_docx_rows_keep_a_colon_cell_and_a_value_cell_of_several_paragraphs():
    table = ("<w:tbl><w:tr>" + cell(p("Birthday")) + cell(p(":")) + cell(p("June 3, 1996")) + "</w:tr><w:tr>"
             + cell(p("Present Address")) + cell(p("Lot 8, Brgy. Malanday") + p("Valenzuela City")) + "</w:tr></w:tbl>")
    assert docx_rows(make_docx(body=table, header="")) == [
        [["Birthday"], [":"], ["June 3, 1996"]],
        [["Present Address"], ["Lot 8, Brgy. Malanday", "Valenzuela City"]],
    ]


def test_docx_rows_read_a_text_box_once_after_its_anchor():
    body = p("TOP") + text_box("Kristine Joy M. Mendoza-Ramos", "kristine@example.com") + p("EXPERIENCE")
    rows = [row for row in docx_rows(make_docx(body=body, header="")) if row != [[""]]]
    assert rows == [[["TOP"]], [["Kristine Joy M. Mendoza-Ramos"]], [["kristine@example.com"]], [["EXPERIENCE"]]]


def test_docx_rows_hold_the_same_lines_as_the_text_and_leave_it_unchanged():
    data = make_docx()
    lines = [line.strip() for row in docx_rows(data) for cell in row for line in cell if line.strip()]
    assert "\n".join(lines) == extract_docx_text(data) == EXPECTED


NESTED = ("<w:tbl><w:tr>" + cell(p("Outer 1") + "<w:tbl><w:tr>" + cell(p("Inner A")) + cell(p("Inner B"))
                                  + "</w:tr></w:tbl>") + cell(p("Outer 2")) + "</w:tr></w:tbl>" + p("AFTER"))


def test_docx_rows_read_a_table_nested_in_a_cell_once_inside_its_cell():
    rows = docx_rows(make_docx(body=NESTED, header=""))
    assert rows == [[["Outer 1", "Inner A", "Inner B"], ["Outer 2"]], [["AFTER"]]]
    lines = [line for row in rows for cell in row for line in cell]
    assert lines.count("Inner A") == lines.count("Inner B") == 1


def test_docx_rows_lines_equal_the_text_lines_except_ext_06s_second_copy_of_a_nested_table():
    """EXT-06 (extract_docx_text, the matching text) reads a nested table twice: inside its cell and again as rows of
    the outer table. That text is left as it is in Part C (matching byte-identical); docx_rows reads it once. Without a
    nested table the two hold the same lines (test above)."""
    data = make_docx(body=NESTED, header="")
    text_lines = extract_docx_text(data).split("\n")
    assert text_lines == ["Outer 1", "Inner A", "Inner B", "Outer 2", "Inner A", "Inner B", "AFTER"]
    lines = [line for row in docx_rows(data) for cell in row for line in cell if line.strip()]
    assert lines == text_lines[:4] + text_lines[6:]                       # all of the text, minus the second copy
