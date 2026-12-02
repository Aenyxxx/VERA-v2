"""EXT-06 (decision 43): Word resume text with the standard library. The DOCX files are built here, part by part."""
import io
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.extractors.docx_text import MAX_ENTRIES, MAX_PART_BYTES, UnreadableDocx, docx_page_count, extract_docx_text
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
