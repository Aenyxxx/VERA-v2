"""OCR for images and scanned PDF pages (EXT-05, decision 43; English only, A29).

Tesseract 5 reads the image word by word and says how sure it is of each word (confidence 0–100). VERA keeps that
per-word confidence so the applicant's Capture check can highlight the words it is unsure of (conf < LOW_CONFIDENCE).
The Tesseract program itself is found by app.core.config.get_tesseract_cmd (TESSERACT_CMD, PATH or the Windows default).
"""
import io

import fitz
import pytesseract
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_tesseract_cmd

LOW_CONFIDENCE = 60        # a word read with confidence below this is shown as "low confidence" (ALGORITHM §5)
OCR_DPI = 300              # scanned PDF pages are rendered at this resolution before OCR (ALGORITHM §5)
OCR_LANGUAGE = "eng"       # English only (A29)
OCR_CONFIG = "--psm 3"     # Tesseract page segmentation mode 3: fully automatic page layout
MAX_LOW_WORDS = 200        # the Capture check lists at most this many low-confidence words

UNAVAILABLE = ("Images and scanned PDFs cannot be read right now (OCR is not set up on the server). "
               "Upload a text-based PDF or a Word (DOCX) file.")


class OcrUnavailable(Exception):
    """Tesseract is not installed or cannot be started."""


class UnreadableImage(Exception):
    """The bytes are not an image Pillow can open."""


def open_image(data: bytes) -> Image.Image:
    """A JPG / PNG upload as an RGB image, turned upright when a phone camera stored the rotation in EXIF."""
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except (UnidentifiedImageError, OSError) as error:
        raise UnreadableImage("Unable to read the image.") from error
    return ImageOps.exif_transpose(image).convert("RGB")


def render_pdf_page(page) -> Image.Image:
    """A PDF page without a text layer, rendered at OCR_DPI for Tesseract."""
    pixmap = page.get_pixmap(dpi=OCR_DPI, colorspace=fitz.csRGB, alpha=False)
    return Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)


# VERA-ALGO[EXT-05] BEGIN OCR with per-word confidence
# Rule: words = Tesseract image_to_data(lang eng, --psm 3) with conf ≥ 0 and non-blank text, grouped into lines by (block, paragraph, line); text = the lines in order; meanConfidence = mean(conf of those words); lowConfidenceWords = words with conf < LOW_CONFIDENCE (60); a scanned PDF page is first rendered at 300 dpi   Ref: docs/ALGORITHM.md §4 EXT-05
def ocr_image(image: Image.Image, page: int = 1, first_line: int = 1) -> tuple[str, list[dict]]:
    """Text and words [{ text, confidence, page, line }] of one image (one page). Lines are numbered from first_line."""
    command = get_tesseract_cmd()
    if command:
        pytesseract.pytesseract.tesseract_cmd = command
    try:
        data = pytesseract.image_to_data(image, lang=OCR_LANGUAGE, config=OCR_CONFIG, output_type=pytesseract.Output.DICT)
    except (pytesseract.TesseractNotFoundError, FileNotFoundError, PermissionError) as error:
        raise OcrUnavailable(UNAVAILABLE) from error

    lines: list[list[str]] = []
    words: list[dict] = []
    current = None
    for i, raw in enumerate(data["text"]):
        text = (raw or "").strip()
        confidence = float(data["conf"][i])
        if not text or confidence < 0:  # -1 = a layout box (block, line), not a word
            continue
        key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
        if key != current:  # a new line
            current = key
            lines.append([])
        lines[-1].append(text)
        words.append({"text": text, "confidence": round(confidence, 1), "page": page, "line": first_line + len(lines) - 1})
    return "\n".join(" ".join(line) for line in lines), words


def summarize_confidence(words: list[dict]) -> dict:
    """{ meanConfidence, lowConfidenceWords } of the OCR'd words (the Capture check and resume_extraction.ocr_confidence)."""
    real = [w for w in words if str(w["text"]).strip() and w["confidence"] >= 0]
    mean = round(sum(w["confidence"] for w in real) / len(real), 1) if real else 0.0
    low = [w for w in real if w["confidence"] < LOW_CONFIDENCE]
    return {"meanConfidence": mean, "lowConfidenceWords": low[:MAX_LOW_WORDS]}
# VERA-ALGO[EXT-05] END
