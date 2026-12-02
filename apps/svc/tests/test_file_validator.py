"""EXT-01 (decision 43): the upload's type comes from its first bytes; the extension must name the same type."""
import io
import zipfile

import fitz
import pytest
from PIL import Image

from app.validators.file_validator import MAX_FILE_SIZE, detect_type, validate_file


def pdf_bytes() -> bytes:
    pdf = fitz.open()
    pdf.new_page().insert_text((72, 72), "Juan Dela Cruz")
    data = pdf.tobytes()
    pdf.close()
    return data


def image_bytes(fmt: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (20, 20), "white").save(buffer, format=fmt)
    return buffer.getvalue()


def zip_bytes(names) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name in names:
            archive.writestr(name, "<x/>")
    return buffer.getvalue()


PDF, PNG, JPG = pdf_bytes(), image_bytes("PNG"), image_bytes("JPEG")
DOCX = zip_bytes(["[Content_Types].xml", "word/document.xml"])


@pytest.mark.parametrize(
    ("filename", "data", "expected"),
    [
        ("resume.pdf", PDF, "pdf"),
        ("resume.PDF", PDF, "pdf"),
        ("resume.docx", DOCX, "docx"),
        ("photo.jpg", JPG, "jpg"),
        ("photo.jpeg", JPG, "jpg"),
        ("scan.png", PNG, "png"),
    ],
)
def test_each_type_is_accepted_by_its_signature(filename, data, expected):
    assert validate_file(filename, data) == (True, expected)


@pytest.mark.parametrize(
    ("filename", "data", "message"),
    [
        ("resume.pdf", PNG, "This file is not a real PDF."),           # a renamed image
        ("resume.docx", PDF, "This file is not a real Word (DOCX)."),  # a renamed PDF
        ("photo.jpg", PNG, "This file is not a real JPG."),
        ("scan.png", JPG, "This file is not a real PNG."),
        ("resume.docx", zip_bytes(["notes.txt"]), "This file is not a real Word (DOCX)."),  # a zip, but not Word
        ("resume.pdf", b"just text", "This file is not a real PDF."),
    ],
)
def test_a_fake_extension_is_refused(filename, data, message):
    ok, result = validate_file(filename, data)
    assert ok is False
    assert result.startswith(message)
    assert result.endswith("Upload your resume as a PDF, Word (DOCX), JPG or PNG file.")


def test_other_files_are_refused_with_a_readable_message():
    assert validate_file("resume.doc", b"\xd0\xcf\x11\xe0") == (
        False, "Old Word files (.doc) cannot be read. Save your resume as .docx or PDF and try again.")
    assert validate_file("resume.txt", b"hello") == (False, "Upload your resume as a PDF, Word (DOCX), JPG or PNG file.")
    assert validate_file("resume", PDF) == (False, "Upload your resume as a PDF, Word (DOCX), JPG or PNG file.")
    assert validate_file("", PDF) == (False, "Filename is required.")
    assert validate_file("resume.pdf", b"") == (False, "The file is empty.")
    assert validate_file("resume.pdf", b"%PDF-" + b"0" * MAX_FILE_SIZE) == (False, "The file exceeds the 10 MB limit.")


def test_detect_type_reads_only_the_signature():
    assert detect_type(PDF) == "pdf"
    assert detect_type(PNG) == "png"
    assert detect_type(JPG) == "jpg"
    assert detect_type(DOCX) == "docx"
    assert detect_type(b"PK\x03\x04 not really a zip") is None
    assert detect_type(b"GIF89a") is None
