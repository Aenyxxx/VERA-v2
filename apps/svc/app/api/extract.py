"""POST /extract — resume file -> text, sections, skills/experience, years, the auto-filled profile and the work history (TRD §8).

Decision 43: the file may be a PDF, a Word file (DOCX), a JPG or a PNG. Only the text step differs by type; the same
cleaning, sections, profile and years pipeline runs after it. A text PDF is read exactly as before (byte-identical
text, so identical sections and scores: tests/test_text_pdf_identity.py).
Item 83 Part B: each reader also gives layout hints (font sizes, positions, OCR word boxes) for the personal fields of
the profile only. They are never returned, stored or logged, and the matching never reads them. Building them can never
break an upload: any error gives no hints (the Part A profile) and a log line naming the error class only (rule 9).
Item 83 Part C: from the same layout, NORMALIZE (app/extractors/normalize.py) rebuilds the resume into a canonical text
that only the personal fields of the profile read. It runs only when the hints were built; any error gives the Part B
profile and a log line naming the error class only. Everything else this endpoint returns is computed apart from it.
Item 90 (Part C Phase 2): the sections, skills, experience, work history, years and warnings come from NORMALIZE's
blocks (EXT-08) when nothing of rawText is lost and no row mixes two columns; else from rawText as before. The blocks
are built from the same page layouts (or the DOCX rows), whether or not the personal-field hints were. rawText,
standardizedText and the profile are computed as before.
"""
import logging

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.api.deps import require_internal_key
from app.cleaners.text import normalize_whitespace
from app.extractors.canonical_sections import docx_section_blocks, read_sections
from app.extractors.docx_text import UnreadableDocx, docx_layout, docx_page_count, extract_docx_text
from app.extractors.layout import docx_hints, ocr_page_layout, page_hints, pdf_page_layout
from app.extractors.normalize import normalize_docx, normalize_pages, pdf_blocks
from app.extractors.ocr import (MAX_RETRY_PAGES, OcrUnavailable, UnreadableImage, ocr_page, open_image, render_pdf_page,
                                summarize_confidence)
from app.extractors.pdf_text import extract_page_text
from app.extractors.profile import build_profile
from app.extractors.sections import split_sections
from app.extractors.work_history import extract_work_history
from app.matchers.algorithm import prepare_resume
from app.standardizers.resume import standardize_text
from app.validators.file_validator import validate_file
from app.validators.pdf import validate_pdf

EXTRACTOR_VERSION = "1.6.0"  # 1.1.0: decision 43 (DOCX, JPG, PNG, OCR); 1.2.0: decision 45 workHistory (EXT-07); text PDFs unchanged
# 1.3.0: item 83: personal details (names, PH phones, dates, heights, addresses + barangay and ZIP) and DOCX text boxes
# 1.4.0: item 83 Part B: layout hints for the personal fields; OCR cleanup and a second reading (scans and photos only)
# 1.5.0: item 83 Part C: the canonical text (NORMALIZE) for the personal fields only; everything else byte-identical
# 1.6.0: item 90 (Part C Phase 2): sections and work history from the canonical text (EXT-08); internship rule

UNREADABLE = "We could not read text from this file. Upload a clearer scan, a text-based PDF or a Word (DOCX) file."
CANONICAL = "canonical text"  # the step name in the log line of a NORMALIZE error
SECTIONS = "canonical sections"  # item 90: the step name in the log line of an EXT-08 blocks error

router = APIRouter(dependencies=[Depends(require_internal_key)])
logger = logging.getLogger(__name__)


def _has_text(text: str) -> bool:
    return any(character.isalnum() for character in text)


def _guarded(build, *args, step: str = "layout hints"):
    """A step for the personal fields only (item 83 Part B: the layout hints; Part C: the canonical text) that can
    never break an upload: any error -> None (the profile is read without it). The log line names the step and the
    error class only: never its message, the text, a value or the file name (rule 9)."""
    try:
        return build(*args)
    except Exception as error:  # noqa: BLE001 (the step is optional; the upload goes on without it)
        logger.warning("%s skipped: %s", step, type(error).__name__)
        return None


def _ocr_layout(layout: dict) -> dict:
    return ocr_page_layout(layout["width"], layout["height"], layout["words"])


def _docx_hints(data: bytes) -> dict:
    return docx_hints(docx_layout(data))


def _read_pdf(data: bytes) -> tuple[str, int, str, dict | None, dict, str | None]:
    """EXT-01, per page: the text layer as before; a page with no text layer but an image is OCR'd (EXT-05).
    Any OCR'd page makes the source 'ocr' (a mixed PDF), and the confidence summary covers only the OCR'd pages.
    Only the first MAX_RETRY_PAGES OCR'd pages may get OCR's second reading (time bound).
    Part C: the canonical text is built from the same page layouts (no page is OCR'd twice), only when the hints were."""
    try:
        pdf = validate_pdf(data)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    pages, ocr_words, ocr_pages = [], [], 0
    layouts: list | None = []  # None once a page's layout failed: no hints for this file
    try:
        for number, page in enumerate(pdf, start=1):
            text = extract_page_text(page)
            if not _has_text(text) and page.get_images():  # a scanned page
                text, words, layout = ocr_page(render_pdf_page(page), page=number, first_line=len(ocr_words) + 1,
                                               retry=ocr_pages < MAX_RETRY_PAGES)
                ocr_words.extend(words)
                ocr_pages += 1
                page_layout = _guarded(_ocr_layout, layout) if layouts is not None else None
            else:
                page_layout = _guarded(pdf_page_layout, page) if layouts is not None else None
            layouts = None if page_layout is None else [*layouts, page_layout]
            pages.append(text)
    finally:
        pdf.close()

    raw_text = "\n".join(pages)
    if not _has_text(raw_text):
        detail = UNREADABLE if ocr_pages else "This PDF has no selectable text. Upload a text-based PDF, a DOCX, or a clear scan."
        raise HTTPException(status_code=400, detail=detail)
    hints = _guarded(page_hints, layouts) if layouts is not None else None
    canonical = _guarded(normalize_pages, layouts, step=CANONICAL) if hints is not None else None
    blocks = _guarded(pdf_blocks, layouts, step=SECTIONS) if layouts is not None else None  # EXT-08 (not the hints)
    if ocr_pages:
        return raw_text, len(pages), "ocr", summarize_confidence(ocr_words), hints or {}, canonical, blocks
    return raw_text, len(pages), "pdf_text", None, hints or {}, canonical, blocks


def _read_docx(data: bytes) -> tuple[str, int | None, str, None, dict, str | None]:
    """EXT-06."""
    try:
        text = extract_docx_text(data)
    except UnreadableDocx as error:
        raise HTTPException(status_code=400, detail=f"{error} Save it again as .docx or PDF and try again.")
    if not _has_text(text):
        raise HTTPException(status_code=400, detail="This Word file has no text we can read.")
    hints = _guarded(_docx_hints, data)
    canonical = _guarded(normalize_docx, data, step=CANONICAL) if hints is not None else None
    blocks = _guarded(docx_section_blocks, data, step=SECTIONS)  # EXT-08 (not the hints)
    return text, docx_page_count(data), "docx", None, hints or {}, canonical, blocks


def _read_image(data: bytes) -> tuple[str, int, str, dict, dict, str | None]:
    """EXT-05 on a JPG / PNG (one page)."""
    try:
        image = open_image(data)
    except UnreadableImage as error:
        raise HTTPException(status_code=400, detail=f"{error} Upload a JPG or PNG photo of your resume.")
    text, words, layout = ocr_page(image, page=1)
    if not _has_text(text):
        raise HTTPException(status_code=400, detail=UNREADABLE)
    page_layout = _guarded(_ocr_layout, layout)
    hints = _guarded(page_hints, [page_layout]) if page_layout is not None else None
    canonical = _guarded(normalize_pages, [page_layout], step=CANONICAL) if hints is not None else None
    blocks = _guarded(pdf_blocks, [page_layout], step=SECTIONS) if page_layout is not None else None  # EXT-08
    return text, 1, "ocr", summarize_confidence(words), hints or {}, canonical, blocks


def _read_text(filename: str, data: bytes) -> tuple[str, int | None, str, dict | None, dict, str | None]:
    """Validate the upload (EXT-01), then read its text by type: (raw text, page count, source, OCR summary, layout
    hints for the personal fields, the canonical text for the personal fields or None, EXT-08's blocks or None)."""
    is_valid, result = validate_file(filename, data)
    if not is_valid:
        raise HTTPException(status_code=400, detail=result)
    try:
        if result == "pdf":
            return _read_pdf(data)
        if result == "docx":
            return _read_docx(data)
        return _read_image(data)
    except OcrUnavailable as error:
        raise HTTPException(status_code=400, detail=str(error))


@router.post("/extract")
async def extract(file: UploadFile = File(...)):
    raw_text, page_count, source, ocr, hints, canonical, blocks = _read_text(file.filename, await file.read())

    cleaned = normalize_whitespace(raw_text)                         # EXT-02
    standardized = standardize_text(cleaned)                         # EXT-02
    raw_sections = split_sections(standardized)                      # EXT-03 (the profile keeps reading these)
    sections, _ = read_sections(raw_sections, raw_text, blocks, docx=source == "docx")  # EXT-08
    prep = prepare_resume(sections)                                  # MAT-01 (no model): years + warnings

    return {
        "pageCount": page_count,
        "source": source,                                            # decision 43: pdf_text | docx | ocr
        "ocr": ocr,                                                  # { meanConfidence, lowConfidenceWords } or None
        "rawText": raw_text,
        "standardizedText": standardized,
        "sections": sections,
        "skillsText": sections.get("skills", ""),
        "experienceText": sections.get("experience", ""),
        "yearsExperience": prep["years"],
        "profile": build_profile(cleaned, raw_sections, hints, canonical),  # EXT-04 (+ hints and canonical text: personal fields only)
        "workHistory": extract_work_history(sections.get("experience", "")),  # EXT-07 (decision 45; never scored)
        "warnings": prep["warnings"],
        "extractorVersion": EXTRACTOR_VERSION,
    }
