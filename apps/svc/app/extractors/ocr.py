"""OCR for images and scanned PDF pages (EXT-05, decision 43; English only, A29).

Tesseract 5 reads the image word by word and says how sure it is of each word (confidence 0–100). VERA keeps that
per-word confidence so the applicant's Capture check can highlight the words it is unsure of (conf < LOW_CONFIDENCE).
The Tesseract program itself is found by app.core.config.get_tesseract_cmd (TESSERACT_CMD, PATH or the Windows default).

Item 83 Part B (Dec 16, 2026): phone photos and poor scans are cleaned first (grey, shadow flattened, contrast, upscaled
when small, straightened, light denoise), and a page read with low confidence is read a second way (turned upright by
Tesseract's orientation check, or as one block of text); the reading with the higher mean confidence is kept. Only the
first MAX_RETRY_PAGES OCR'd pages of a file get the second reading, so a long scan stays well inside the API's 60 s.
Word boxes are kept for the personal-field layout hints (layout.py); they are never returned or stored.
"""
import io

import fitz
import numpy as np
import pytesseract
from PIL import Image, ImageFilter, ImageOps, UnidentifiedImageError

from app.core.config import get_tesseract_cmd

LOW_CONFIDENCE = 60        # a word read with confidence below this is shown as "low confidence" (ALGORITHM §5)
OCR_DPI = 300              # scanned PDF pages are rendered at this resolution before OCR (ALGORITHM §5)
OCR_LANGUAGE = "eng"       # English only (A29)
OCR_CONFIG = "--psm 3"     # Tesseract page segmentation mode 3: fully automatic page layout
MAX_LOW_WORDS = 200        # the Capture check lists at most this many low-confidence words

# Item 83 Part B (ALGORITHM §5)
RETRY_BELOW = 70           # a page whose mean confidence is below this is read a second way
RETRY_CONFIG = "--psm 6"   # the second way: the page as one uniform block of text
OSD_CONFIG = "--psm 0"     # orientation and script detection only
MIN_OSD_CONFIDENCE = 2.0   # Tesseract's orientation confidence needed before a page is turned
MAX_RETRY_PAGES = 2        # only the first 2 OCR'd pages of a file get the second reading (time bound)
UPSCALE_BELOW = 1500       # an image narrower than this (px) is enlarged 2× (small photos and scans)
MAX_SIDE = 4000            # no image side is ever larger than this (px) after cleaning (time bound)
DESKEW_LIMIT = 5.0         # straightening tries -5° … +5°
DESKEW_STEP = 0.5          # in 0.5° steps; a tilt under 0.5° is left alone
DESKEW_THUMB = 800         # the tilt is measured on a copy at most 800 px on its longest side
SHADOW_SCALE = 4           # the shadow (paper brightness) is estimated on a 4× smaller copy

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
# Rule: clean the image (grey; divide by the paper brightness to flatten shadows; autocontrast; 2× when narrower than 1500 px; sides ≤ 4000 px; straighten by the -5°…+5° angle, 0.5° steps, with the sharpest row profile; 3×3 median); words = Tesseract image_to_data(lang eng, --psm 3) with conf ≥ 0 and non-blank text, grouped into lines by (block, paragraph, line); when mean(conf) < 70 (first 2 OCR'd pages of a file only), also read the page turned upright by Tesseract's orientation check (--psm 0) and as one block (--psm 6), and keep the reading with the highest mean(conf); text = its lines in order; meanConfidence = mean(conf of its words); lowConfidenceWords = words with conf < LOW_CONFIDENCE (60); a scanned PDF page is first rendered at 300 dpi; the layout words (not the text) keep their block number (item 90)   Ref: docs/ALGORITHM.md §4 EXT-05
def _flatten_shadows(gray: Image.Image) -> Image.Image:
    """Divide every pixel by the paper's brightness around it (a blurred maximum on a smaller copy), so a shadow or a
    dim corner becomes white paper again while the ink stays dark. A clean white page is unchanged."""
    small = gray.reduce(SHADOW_SCALE) if min(gray.size) >= 8 * SHADOW_SCALE else gray
    paper = small.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(4))
    paper = paper.resize(gray.size, Image.Resampling.BILINEAR)
    pixels, light = np.asarray(gray, dtype=np.float32), np.asarray(paper, dtype=np.float32)
    flat = np.clip(pixels * 255.0 / np.maximum(light, 1.0), 0, 255)
    return Image.fromarray(np.round(flat).astype(np.uint8))


def skew_angle(gray: Image.Image) -> float:
    """The angle (degrees, counter-clockwise) that makes the text rows horizontal: the one whose row sums of ink change
    the most from row to row (sharp lines and gaps). 0 wins a tie, so a straight page is never turned."""
    thumb = gray.copy()
    thumb.thumbnail((DESKEW_THUMB, DESKEW_THUMB))
    ink = thumb.point(lambda v: 255 if v < 128 else 0)
    best, best_score = 0.0, -1.0
    steps = int(DESKEW_LIMIT / DESKEW_STEP)
    for step in sorted(range(-steps, steps + 1), key=abs):
        angle = step * DESKEW_STEP
        rows = np.asarray(ink.rotate(angle, resample=Image.Resampling.BILINEAR), dtype=np.float64).sum(axis=1)
        score = float(np.sum(np.diff(rows) ** 2))
        if score > best_score * (1 + 1e-6):
            best, best_score = angle, score
    return best


def preprocess(image: Image.Image) -> Image.Image:
    """The cleaned greyscale page Tesseract reads."""
    gray = ImageOps.autocontrast(_flatten_shadows(ImageOps.grayscale(image)), cutoff=(0.1, 0))
    scale = 2.0 if gray.width < UPSCALE_BELOW else 1.0
    scale = min(scale, MAX_SIDE / max(gray.size))
    if scale != 1.0:
        gray = gray.resize((max(1, round(gray.width * scale)), max(1, round(gray.height * scale))), Image.Resampling.LANCZOS)
    angle = skew_angle(gray)
    if abs(angle) >= DESKEW_STEP:
        gray = gray.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=255)
        if max(gray.size) > MAX_SIDE:  # turning a page makes it a little larger
            gray.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    return gray.filter(ImageFilter.MedianFilter(3))


def _tesseract():
    command = get_tesseract_cmd()
    if command:
        pytesseract.pytesseract.tesseract_cmd = command


def _read(image: Image.Image, config: str) -> dict:
    """One Tesseract reading: its words (with boxes when Tesseract gives them) and their mean confidence."""
    try:
        data = pytesseract.image_to_data(image, lang=OCR_LANGUAGE, config=config, output_type=pytesseract.Output.DICT)
    except (pytesseract.TesseractNotFoundError, FileNotFoundError, PermissionError) as error:
        raise OcrUnavailable(UNAVAILABLE) from error
    words = []
    boxes = all(key in data for key in ("left", "top", "width", "height"))
    for i, raw in enumerate(data["text"]):
        text = (raw or "").strip()
        confidence = float(data["conf"][i])
        if not text or confidence < 0:  # -1 = a layout box (block, line), not a word
            continue
        word = {"text": text, "confidence": confidence,
                "key": (data["block_num"][i], data["par_num"][i], data["line_num"][i])}
        if boxes:
            left, top = int(data["left"][i]), int(data["top"][i])
            word["box"] = (left, top, left + int(data["width"][i]), top + int(data["height"][i]))
            word["size"] = max(1, int(data["height"][i]))
        words.append(word)
    mean = sum(w["confidence"] for w in words) / len(words) if words else 0.0
    return {"words": words, "mean": mean, "size": image.size}


def _upright(image: Image.Image) -> Image.Image | None:
    """The page turned upright when Tesseract's orientation check is sure it is sideways or upside down, else None."""
    try:
        osd = pytesseract.image_to_osd(image, config=OSD_CONFIG, output_type=pytesseract.Output.DICT)
    except (pytesseract.TesseractNotFoundError, FileNotFoundError, PermissionError) as error:
        raise OcrUnavailable(UNAVAILABLE) from error
    except pytesseract.TesseractError:  # too little text to tell
        return None
    rotate = int(osd.get("rotate", 0)) % 360
    if rotate == 0 or float(osd.get("orientation_conf", 0)) < MIN_OSD_CONFIDENCE:
        return None
    return image.rotate(-rotate, expand=True, fillcolor=255)


def ocr_page(image: Image.Image, page: int = 1, first_line: int = 1, retry: bool = True) -> tuple[str, list[dict], dict]:
    """Text, words [{ text, confidence, page, line }] and the layout (word boxes, for the personal-field hints) of one
    image (one page). Lines are numbered from first_line. retry = False skips the second reading (pages after the
    first MAX_RETRY_PAGES)."""
    _tesseract()
    clean = preprocess(image)
    best = _read(clean, OCR_CONFIG)
    if retry and best["mean"] < RETRY_BELOW:
        upright = _upright(clean)
        others = ([_read(upright, OCR_CONFIG)] if upright is not None else []) + [_read(clean, RETRY_CONFIG)]
        for other in others:
            if other["mean"] > best["mean"]:
                best = other

    lines: list[list[str]] = []
    words: list[dict] = []
    current = None
    for word in best["words"]:
        if word["key"] != current:  # a new line
            current = word["key"]
            lines.append([])
        lines[-1].append(word["text"])
        words.append({"text": word["text"], "confidence": round(word["confidence"], 1), "page": page,
                      "line": first_line + len(lines) - 1})
    width, height = best["size"]
    # item 90: each layout word also carries Tesseract's block number, for EXT-08's interleaving check (text unchanged)
    layout = {"width": width, "height": height,
              "words": [{"text": w["text"], "box": w["box"], "size": w["size"], "block": w["key"][0]}
                        for w in best["words"] if "box" in w]}
    return "\n".join(" ".join(line) for line in lines), words, layout


def ocr_image(image: Image.Image, page: int = 1, first_line: int = 1) -> tuple[str, list[dict]]:
    """Text and words [{ text, confidence, page, line }] of one image (one page). Lines are numbered from first_line."""
    text, words, _ = ocr_page(image, page, first_line)
    return text, words


def summarize_confidence(words: list[dict]) -> dict:
    """{ meanConfidence, lowConfidenceWords } of the OCR'd words (the Capture check and resume_extraction.ocr_confidence)."""
    real = [w for w in words if str(w["text"]).strip() and w["confidence"] >= 0]
    mean = round(sum(w["confidence"] for w in real) / len(real), 1) if real else 0.0
    low = [w for w in real if w["confidence"] < LOW_CONFIDENCE]
    return {"meanConfidence": mean, "lowConfidenceWords": low[:MAX_LOW_WORDS]}
# VERA-ALGO[EXT-05] END
