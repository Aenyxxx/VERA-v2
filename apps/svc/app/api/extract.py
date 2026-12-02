"""POST /extract — resume file -> text, sections, skills/experience, years, the auto-filled profile and the work history (TRD §8).

Decision 43: the file may be a PDF, a Word file (DOCX), a JPG or a PNG. Only the text step differs by type; the same
cleaning, sections, profile and years pipeline runs after it. A text PDF is read exactly as before (byte-identical
text, so identical sections and scores: tests/test_text_pdf_identity.py).
"""
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.api.deps import require_internal_key
from app.cleaners.text import normalize_whitespace
from app.extractors.docx_text import UnreadableDocx, docx_page_count, extract_docx_text
from app.extractors.ocr import OcrUnavailable, UnreadableImage, ocr_image, open_image, render_pdf_page, summarize_confidence
from app.extractors.pdf_text import extract_page_text
from app.extractors.profile import build_profile
from app.extractors.sections import split_sections
from app.extractors.work_history import extract_work_history
from app.matchers.algorithm import prepare_resume
from app.standardizers.resume import standardize_text
from app.validators.file_validator import validate_file
from app.validators.pdf import validate_pdf

EXTRACTOR_VERSION = "1.2.0"  # 1.1.0: decision 43 (DOCX, JPG, PNG, OCR); 1.2.0: decision 45 workHistory (EXT-07); text PDFs unchanged

UNREADABLE = "We could not read text from this file. Upload a clearer scan, a text-based PDF or a Word (DOCX) file."

router = APIRouter(dependencies=[Depends(require_internal_key)])


def _has_text(text: str) -> bool:
    return any(character.isalnum() for character in text)


def _read_pdf(data: bytes) -> tuple[str, int, str, dict | None]:
    """EXT-01, per page: the text layer as before; a page with no text layer but an image is OCR'd (EXT-05).
    Any OCR'd page makes the source 'ocr' (a mixed PDF), and the confidence summary covers only the OCR'd pages."""
    try:
        pdf = validate_pdf(data)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    pages, ocr_words, ocr_used = [], [], False
    try:
        for number, page in enumerate(pdf, start=1):
            text = extract_page_text(page)
            if not _has_text(text) and page.get_images():  # a scanned page
                text, words = ocr_image(render_pdf_page(page), page=number, first_line=len(ocr_words) + 1)
                ocr_words.extend(words)
                ocr_used = True
            pages.append(text)
    finally:
        pdf.close()

    raw_text = "\n".join(pages)
    if not _has_text(raw_text):
        detail = UNREADABLE if ocr_used else "This PDF has no selectable text. Upload a text-based PDF, a DOCX, or a clear scan."
        raise HTTPException(status_code=400, detail=detail)
    if ocr_used:
        return raw_text, len(pages), "ocr", summarize_confidence(ocr_words)
    return raw_text, len(pages), "pdf_text", None


def _read_docx(data: bytes) -> tuple[str, int | None, str, None]:
    """EXT-06."""
    try:
        text = extract_docx_text(data)
    except UnreadableDocx as error:
        raise HTTPException(status_code=400, detail=f"{error} Save it again as .docx or PDF and try again.")
    if not _has_text(text):
        raise HTTPException(status_code=400, detail="This Word file has no text we can read.")
    return text, docx_page_count(data), "docx", None


def _read_image(data: bytes) -> tuple[str, int, str, dict]:
    """EXT-05 on a JPG / PNG (one page)."""
    try:
        image = open_image(data)
    except UnreadableImage as error:
        raise HTTPException(status_code=400, detail=f"{error} Upload a JPG or PNG photo of your resume.")
    text, words = ocr_image(image, page=1)
    if not _has_text(text):
        raise HTTPException(status_code=400, detail=UNREADABLE)
    return text, 1, "ocr", summarize_confidence(words)


def _read_text(filename: str, data: bytes) -> tuple[str, int | None, str, dict | None]:
    """Validate the upload (EXT-01), then read its text by type: (raw text, page count, source, OCR summary)."""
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
    raw_text, page_count, source, ocr = _read_text(file.filename, await file.read())

    cleaned = normalize_whitespace(raw_text)                         # EXT-02
    standardized = standardize_text(cleaned)                         # EXT-02
    sections = split_sections(standardized)                          # EXT-03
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
        "profile": build_profile(cleaned, sections),                # EXT-04
        "workHistory": extract_work_history(sections.get("experience", "")),  # EXT-07 (decision 45; never scored)
        "warnings": prep["warnings"],
        "extractorVersion": EXTRACTOR_VERSION,
    }
