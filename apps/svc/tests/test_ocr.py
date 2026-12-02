"""EXT-05 (decision 43): OCR with per-word confidence for images and scanned PDF pages.

The pure parts (confidence summary, word / line grouping, routing of scanned and mixed PDFs) run everywhere. The real
OCR tests need the Tesseract 5 program and are skipped with the reason when it is not installed.
"""
import io
import math

import fitz
import pytesseract
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

import app.api.extract as extract_api
from app.core.config import get_tesseract_cmd
from app.extractors import ocr
from app.extractors.ocr import LOW_CONFIDENCE, MAX_LOW_WORDS, OCR_DPI, OcrUnavailable, ocr_image, render_pdf_page, summarize_confidence
from app.extractors.pdf_text import extract_page_text
from app.main import app

client = TestClient(app)


def tesseract_missing() -> str | None:
    command = get_tesseract_cmd()
    if not command:
        return "Tesseract not installed (set TESSERACT_CMD in apps/svc/.env)"
    pytesseract.pytesseract.tesseract_cmd = command
    try:
        pytesseract.get_tesseract_version()
    except Exception:
        return f"Tesseract not runnable at {command} (set TESSERACT_CMD in apps/svc/.env)"
    return None


SKIP_REASON = tesseract_missing()
needs_tesseract = pytest.mark.skipif(SKIP_REASON is not None, reason=SKIP_REASON or "")

KNOWN_LINES = ["CASHIER", "CUSTOMER SERVICE", "CASH HANDLING"]


def known_words_png() -> bytes:
    image = Image.new("RGB", (1400, 520), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=64)
    for i, line in enumerate(KNOWN_LINES):
        draw.text((60, 60 + i * 150), line, fill="black", font=font)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def pdf_with_pages(pages) -> bytes:
    """pages: "text" strings (a text layer) or b"png" bytes (an image-only, scanned page)."""
    pdf = fitz.open()
    for content in pages:
        page = pdf.new_page()
        if isinstance(content, bytes):
            page.insert_image(page.rect, stream=content)
        else:
            page.insert_text((72, 72), content, fontsize=11)
    data = pdf.tobytes()
    pdf.close()
    return data


def post(name: str, data: bytes, headers, content_type="application/octet-stream"):
    return client.post("/extract", files={"file": (name, data, content_type)}, headers=headers)


# ------------------------------------------------------------------ pure: the confidence summary


def test_summary_mean_and_low_words_ignore_layout_boxes_and_blanks():
    words = [
        {"text": "Cashier", "confidence": 95.0, "page": 1, "line": 1},
        {"text": "Kabayan", "confidence": 40.0, "page": 1, "line": 1},
        {"text": "Mart", "confidence": 59.9, "page": 1, "line": 1},
        {"text": "2022", "confidence": 60.0, "page": 1, "line": 2},   # exactly 60 is NOT low
        {"text": "", "confidence": 10.0, "page": 1, "line": 2},       # blank: ignored
        {"text": "box", "confidence": -1.0, "page": 1, "line": 2},    # a layout box: ignored
    ]
    assert LOW_CONFIDENCE == 60
    assert summarize_confidence(words) == {
        "meanConfidence": 63.7,                                        # (95 + 40 + 59.9 + 60) / 4 = 63.725
        "lowConfidenceWords": [words[1], words[2]],
    }


def test_summary_of_nothing_and_the_list_cap():
    assert summarize_confidence([]) == {"meanConfidence": 0.0, "lowConfidenceWords": []}
    many = [{"text": f"w{i}", "confidence": 10.0, "page": 1, "line": i} for i in range(MAX_LOW_WORDS + 50)]
    assert len(summarize_confidence(many)["lowConfidenceWords"]) == MAX_LOW_WORDS == 200


def test_ocr_image_groups_words_into_lines_with_page_and_line_numbers(monkeypatch):
    fake = {
        "text": ["", "JUAN", "DELA", "CRUZ", "", "Cashier", "Kabayan"],
        "conf": ["-1", "96.5", "88", "41.2", "-1", "90", "55"],
        "block_num": [1, 1, 1, 1, 2, 2, 2],
        "par_num": [1, 1, 1, 1, 1, 1, 1],
        "line_num": [1, 1, 1, 1, 1, 1, 2],
    }
    calls = []

    def image_to_data(image, lang, config, output_type):
        calls.append((lang, config))
        return fake

    monkeypatch.setattr(pytesseract, "image_to_data", image_to_data)
    text, words = ocr_image(Image.new("RGB", (10, 10)), page=3, first_line=5)
    assert calls == [("eng", "--psm 3")]                               # English only (A29), automatic layout
    assert text == "JUAN DELA CRUZ\nCashier\nKabayan"
    assert [(w["text"], w["confidence"], w["page"], w["line"]) for w in words] == [
        ("JUAN", 96.5, 3, 5), ("DELA", 88.0, 3, 5), ("CRUZ", 41.2, 3, 5), ("Cashier", 90.0, 3, 6), ("Kabayan", 55.0, 3, 7),
    ]


def test_missing_tesseract_gives_the_clear_400(monkeypatch, auth_headers):
    def missing(*_args, **_kwargs):
        raise pytesseract.TesseractNotFoundError()

    monkeypatch.setattr(pytesseract, "image_to_data", missing)
    with pytest.raises(OcrUnavailable):
        ocr_image(Image.new("RGB", (10, 10)))
    response = post("scan.png", known_words_png(), auth_headers, "image/png")
    assert response.status_code == 400
    assert response.json()["detail"] == (
        "Images and scanned PDFs cannot be read right now (OCR is not set up on the server). "
        "Upload a text-based PDF or a Word (DOCX) file."
    )


# ------------------------------------------------------------------ routing of scanned and mixed PDFs (OCR faked)


@pytest.fixture
def fake_ocr(monkeypatch):
    """Replace the Tesseract call: each OCR'd page reads as 'SCANNED PAGE <n>' with one low-confidence word."""
    calls = []

    def fake(image, page=1, first_line=1):
        calls.append({"page": page, "size": image.size})
        return f"SCANNED PAGE {page}", [
            {"text": "SCANNED", "confidence": 91.0, "page": page, "line": first_line},
            {"text": f"PAGE{page}", "confidence": 42.0, "page": page, "line": first_line},
        ]

    monkeypatch.setattr(extract_api, "ocr_image", fake)
    return calls


def test_a_scanned_pdf_page_is_rendered_at_300_dpi_and_read_by_ocr(fake_ocr, auth_headers):
    response = post("scan.pdf", pdf_with_pages([known_words_png()]), auth_headers, "application/pdf")
    assert response.status_code == 200
    body = response.json()
    assert body["source"] == "ocr"
    assert body["pageCount"] == 1
    assert body["rawText"] == "SCANNED PAGE 1"
    assert body["ocr"] == {"meanConfidence": 66.5, "lowConfidenceWords": [{"text": "PAGE1", "confidence": 42.0, "page": 1, "line": 1}]}
    # the default page is A4 (595 × 842 pt): rendered at 300 dpi = 2480 × 3509 px
    assert fake_ocr == [{"page": 1, "size": (math.ceil(595 * OCR_DPI / 72), math.ceil(842 * OCR_DPI / 72))}]


def test_a_mixed_pdf_is_source_ocr_with_the_text_pages_unchanged(fake_ocr, auth_headers):
    """Owner change: any OCR'd page makes the source 'ocr'; text pages read exactly as before; the confidence summary
    covers only the OCR'd page."""
    data = pdf_with_pages(["EXPERIENCE\nCashier - Kabayan Mart\nMarch 2022 - June 2025", known_words_png(), "SKILLS\nCash handling"])
    pdf = fitz.open(stream=data, filetype="pdf")
    text_pages = [extract_page_text(pdf[0]), extract_page_text(pdf[2])]
    pdf.close()

    body = post("mixed.pdf", data, auth_headers, "application/pdf").json()
    assert body["source"] == "ocr"
    assert body["pageCount"] == 3
    assert body["rawText"] == "\n".join([text_pages[0], "SCANNED PAGE 2", text_pages[1]])
    assert [c["page"] for c in fake_ocr] == [2]                       # only the image-only page went to OCR
    assert body["ocr"]["lowConfidenceWords"] == [{"text": "PAGE2", "confidence": 42.0, "page": 2, "line": 1}]
    assert {w["page"] for w in body["ocr"]["lowConfidenceWords"]} == {2}


def test_a_blank_page_without_an_image_never_calls_ocr(fake_ocr, auth_headers):
    data = pdf_with_pages(["SKILLS\nCash handling", ""])
    body = post("resume.pdf", data, auth_headers, "application/pdf").json()
    assert body["source"] == "pdf_text"
    assert body["ocr"] is None
    assert fake_ocr == []


def test_a_scan_with_no_readable_text_is_refused(monkeypatch, auth_headers):
    monkeypatch.setattr(extract_api, "ocr_image", lambda image, page=1, first_line=1: ("", []))
    response = post("scan.pdf", pdf_with_pages([known_words_png()]), auth_headers, "application/pdf")
    assert response.status_code == 400
    assert response.json()["detail"].startswith("We could not read text from this file.")


def test_render_uses_the_ocr_resolution():
    pdf = fitz.open(stream=pdf_with_pages([known_words_png()]), filetype="pdf")
    image = render_pdf_page(pdf[0])
    pdf.close()
    assert OCR_DPI == 300
    assert image.mode == "RGB"
    assert image.size == (2480, 3509)  # A4 at 300 dpi


def test_an_image_that_is_not_readable_is_refused(auth_headers):
    response = post("scan.png", b"\x89PNG\r\n\x1a\n" + b"broken", auth_headers, "image/png")
    assert response.status_code == 400
    assert response.json()["detail"] == "Unable to read the image. Upload a JPG or PNG photo of your resume."


# ------------------------------------------------------------------ real OCR (Tesseract 5)


@needs_tesseract
def test_real_ocr_reads_known_words_with_confidence():
    text, words = ocr_image(ocr.open_image(known_words_png()))
    assert text.split("\n") == KNOWN_LINES
    assert [w["text"] for w in words] == ["CASHIER", "CUSTOMER", "SERVICE", "CASH", "HANDLING"]
    assert all(0 <= w["confidence"] <= 100 for w in words)
    assert summarize_confidence(words)["meanConfidence"] > LOW_CONFIDENCE


@needs_tesseract
def test_real_ocr_through_extract_for_a_png_and_a_scanned_pdf(auth_headers):
    png = post("scan.png", known_words_png(), auth_headers, "image/png").json()
    assert png["source"] == "ocr"
    assert png["pageCount"] == 1
    assert "CUSTOMER SERVICE" in png["rawText"]
    assert png["ocr"]["meanConfidence"] > LOW_CONFIDENCE

    scanned = post("scan.pdf", pdf_with_pages([known_words_png()]), auth_headers, "application/pdf").json()
    assert scanned["source"] == "ocr"
    assert "CASH HANDLING" in scanned["rawText"]
