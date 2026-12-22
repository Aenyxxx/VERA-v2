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
from PIL import Image, ImageChops, ImageDraw, ImageFont

import app.api.extract as extract_api
from app.core.config import get_tesseract_cmd
from app.extractors import ocr
from app.extractors.ocr import LOW_CONFIDENCE, MAX_LOW_WORDS, OCR_DPI, OcrUnavailable, ocr_image, render_pdf_page, summarize_confidence
from app.extractors.ocr import (DESKEW_THUMB, MAX_RETRY_PAGES, MAX_SIDE, RETRY_BELOW, UPSCALE_BELOW, ocr_page, preprocess,
                                skew_angle)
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

    def fake(image, page=1, first_line=1, retry=True):
        calls.append({"page": page, "size": image.size})
        return f"SCANNED PAGE {page}", [
            {"text": "SCANNED", "confidence": 91.0, "page": page, "line": first_line},
            {"text": f"PAGE{page}", "confidence": 42.0, "page": page, "line": first_line},
        ], {"width": image.width, "height": image.height, "words": []}

    monkeypatch.setattr(extract_api, "ocr_page", fake)  # item 83 Part B: /extract calls ocr_page (+ the layout)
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
    monkeypatch.setattr(extract_api, "ocr_page", lambda image, page=1, first_line=1, retry=True: ("", [], {
        "width": 1, "height": 1, "words": []}))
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


# ------------------------------------------------------------------ item 83 Part B: cleanup and the second reading


def lines_image(width=1600, height=1200, angle=0.0) -> Image.Image:
    """Black text rows on white paper, turned `angle` degrees counter-clockwise."""
    image = Image.new("L", (width, height), 255)
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=40)
    for i in range(12):
        draw.text((80, 80 + i * 80), "CASHIER KABAYAN MART CASH HANDLING", fill=0, font=font)
    return image.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=255) if angle else image


def test_preprocess_greys_enlarges_only_small_images_and_caps_the_size():
    assert preprocess(Image.new("RGB", (1000, 1300), "white")).mode == "L"
    assert preprocess(Image.new("RGB", (1000, 1300), "white")).size == (2000, 2600)        # narrower than 1500: 2×
    assert preprocess(Image.new("RGB", (UPSCALE_BELOW, 2000), "white")).size == (1500, 2000)
    assert preprocess(Image.new("RGB", (5000, 3000), "white")).size == (4000, 2400)        # no side over MAX_SIDE
    assert (UPSCALE_BELOW, MAX_SIDE) == (1500, 4000)


def test_a_tilted_page_is_straightened_and_a_straight_one_is_left_alone():
    assert skew_angle(lines_image()) == 0.0
    assert preprocess(lines_image()).size == (1600, 1200)                                   # not turned
    assert abs(skew_angle(lines_image(angle=3.0)) + 3.0) <= 0.5                             # turned back by about -3°
    assert abs(skew_angle(lines_image(angle=-2.0)) - 2.0) <= 0.5


def test_the_tilt_is_measured_on_a_small_copy(monkeypatch):
    sizes, rotate = [], Image.Image.rotate

    def spy(self, *args, **kwargs):
        sizes.append(self.size)
        return rotate(self, *args, **kwargs)

    monkeypatch.setattr(Image.Image, "rotate", spy)
    skew_angle(Image.new("L", (2480, 3509), 255))
    assert len(sizes) == 21                                                                  # -5° … +5° in 0.5° steps
    assert all(max(size) <= DESKEW_THUMB == 800 for size in sizes)


def test_a_shadow_is_flattened_and_the_ink_stays_dark():
    page = lines_image()
    shade = Image.linear_gradient("L").resize(page.size).point(lambda v: 110 + v * 145 // 255)  # dark at the top
    shaded = ImageChops.multiply(page, shade)
    assert shaded.getpixel((1500, 5)) < 120                                                   # dim paper before
    clean = preprocess(shaded)
    assert clean.getpixel((1500, 5)) > 230                                                    # white paper after
    assert clean.crop((80, 80, 900, 130)).getextrema()[0] < 80                                # the first text row is still ink


def tesseract_data(confidence: float, text: str) -> dict:
    return {"text": ["", text], "conf": ["-1", str(confidence)], "block_num": [1, 1], "par_num": [1, 1],
            "line_num": [1, 1], "left": [0, 10], "top": [0, 20], "width": [0, 120], "height": [0, 30]}


@pytest.fixture
def fake_tesseract(monkeypatch):
    """Tesseract replaced: psm 3 reads "AUTO" (confidence set per test), psm 6 reads "BLOCK"; the orientation check
    answers what the test sets. Records every call."""
    state = {"auto": 50.0, "block": 88.0, "upright_auto": 95.0, "osd": {"rotate": 0, "orientation_conf": 9.0},
             "calls": [], "osd_calls": 0}

    def image_to_data(image, lang, config, output_type):
        state["calls"].append((config, image.size))
        if config == "--psm 6":
            return tesseract_data(state["block"], "BLOCK")
        upright = image.size[0] > image.size[1] and state["osd"]["rotate"] in (90, 270)
        return tesseract_data(state["upright_auto"], "UPRIGHT") if upright else tesseract_data(state["auto"], "AUTO")

    def image_to_osd(image, config, output_type):
        state["osd_calls"] += 1
        if state["osd"] is None:
            raise pytesseract.TesseractError(1, "Too few characters")
        return state["osd"]

    monkeypatch.setattr(pytesseract, "image_to_data", image_to_data)
    monkeypatch.setattr(pytesseract, "image_to_osd", image_to_osd)
    return state


def portrait() -> Image.Image:
    return Image.new("RGB", (1600, 2000), "white")


def test_a_sure_first_reading_is_kept_alone(fake_tesseract):
    fake_tesseract["auto"] = RETRY_BELOW
    text, words, layout = ocr_page(portrait())
    assert text == "AUTO"
    assert [config for config, _ in fake_tesseract["calls"]] == ["--psm 3"] and fake_tesseract["osd_calls"] == 0
    # item 90: each layout word also carries Tesseract's block number (EXT-08's interleaving check); the text is unchanged
    assert layout == {"width": 1600, "height": 2000,
                      "words": [{"text": "AUTO", "box": (10, 20, 130, 50), "size": 30, "block": 1}]}


def test_each_layout_word_keeps_its_tesseract_block_and_the_text_is_unchanged(monkeypatch):
    """Item 90 (EXT-05, flagged): the block number goes to the layout words only (EXT-08's interleaving check)."""
    data = {"text": ["", "SKILLS", "Cash", "", "Cashier"], "conf": ["-1", "95", "94", "-1", "93"],
            "block_num": [1, 1, 1, 2, 2], "par_num": [1, 1, 1, 1, 1], "line_num": [1, 1, 2, 1, 1],
            "left": [0, 10, 10, 0, 400], "top": [0, 20, 60, 0, 20], "width": [0, 90, 60, 0, 100],
            "height": [0, 30, 30, 0, 30]}
    monkeypatch.setattr(pytesseract, "image_to_data", lambda image, lang, config, output_type: data)
    text, words, layout = ocr_page(portrait())
    assert text == "SKILLS\nCash\nCashier"
    assert [(w["text"], w["line"]) for w in words] == [("SKILLS", 1), ("Cash", 2), ("Cashier", 3)]
    assert [(w["text"], w["block"]) for w in layout["words"]] == [("SKILLS", 1), ("Cash", 1), ("Cashier", 2)]


def test_a_low_confidence_page_is_read_as_one_block_and_the_surer_reading_wins(fake_tesseract):
    text, words, _ = ocr_page(portrait(), page=2, first_line=4)
    assert [config for config, _ in fake_tesseract["calls"]] == ["--psm 3", "--psm 6"]
    assert fake_tesseract["osd_calls"] == 1                                                   # upright already (rotate 0)
    assert text == "BLOCK" and words == [{"text": "BLOCK", "confidence": 88.0, "page": 2, "line": 4}]

    fake_tesseract.update(calls=[], block=50.0)                                               # a tie keeps the first reading
    assert ocr_page(portrait())[0] == "AUTO"


def test_a_sideways_page_is_turned_upright_when_the_orientation_check_is_sure(fake_tesseract):
    fake_tesseract["osd"] = {"rotate": 90, "orientation_conf": 6.5}
    text, _, layout = ocr_page(portrait())
    assert [(config, size) for config, size in fake_tesseract["calls"]] == [
        ("--psm 3", (1600, 2000)), ("--psm 3", (2000, 1600)), ("--psm 6", (1600, 2000))]
    assert text == "UPRIGHT" and (layout["width"], layout["height"]) == (2000, 1600)


@pytest.mark.parametrize("osd", [{"rotate": 90, "orientation_conf": 1.5}, None])            # unsure, or too little text
def test_an_unsure_orientation_check_never_turns_the_page(fake_tesseract, osd):
    fake_tesseract["osd"] = osd
    assert ocr_page(portrait())[0] == "BLOCK"
    assert [config for config, _ in fake_tesseract["calls"]] == ["--psm 3", "--psm 6"]


def test_retry_false_skips_the_second_reading(fake_tesseract):
    assert ocr_page(portrait(), retry=False)[0] == "AUTO"
    assert len(fake_tesseract["calls"]) == 1 and fake_tesseract["osd_calls"] == 0


def test_a_long_scan_is_bounded_by_its_page_count(fake_tesseract, auth_headers):
    """Owner addition 1: a 10-page scan where every page reads with low confidence and sideways. Tesseract runs once
    per page, plus the orientation check and 2 more readings on the first MAX_RETRY_PAGES pages only; no image Tesseract
    sees is larger than MAX_SIDE. (The measured time is in the item 83 Part B diff header.)"""
    fake_tesseract["osd"] = {"rotate": 90, "orientation_conf": 9.0}
    pages = 10
    response = post("long.pdf", pdf_with_pages([known_words_png()] * pages), auth_headers, "application/pdf")
    assert response.status_code == 200
    assert MAX_RETRY_PAGES == 2
    assert fake_tesseract["osd_calls"] == MAX_RETRY_PAGES
    assert len(fake_tesseract["calls"]) == pages + 2 * MAX_RETRY_PAGES                      # 14 readings, not 30
    assert all(max(size) <= MAX_SIDE for _, size in fake_tesseract["calls"])
    assert response.json()["ocr"]["meanConfidence"] == round((2 * 95.0 + 8 * 50.0) / 10, 1)  # pages 1-2 turned upright
