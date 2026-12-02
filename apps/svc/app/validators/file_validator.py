"""Upload validation (EXT-01). Decision 43: a resume may be a PDF, a Word file (DOCX), a JPG or a PNG.

The type comes from the file's first bytes (its signature), never from the name alone: a file whose extension does not
match its bytes is refused, so a renamed file cannot reach the wrong reader.
"""
import io
import zipfile

MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB

# extension → type
EXTENSIONS = {"pdf": "pdf", "docx": "docx", "jpg": "jpg", "jpeg": "jpg", "png": "png"}
NAMES = {"pdf": "PDF", "docx": "Word (DOCX)", "jpg": "JPG", "png": "PNG"}
ACCEPTED = "Upload your resume as a PDF, Word (DOCX), JPG or PNG file."


# VERA-ALGO[EXT-01] BEGIN File validation by signature (PDF, DOCX, JPG, PNG)
# Rule: type = %PDF- → pdf; PK\x03\x04 with word/document.xml inside → docx; FF D8 FF → jpg; 89 50 4E 47 0D 0A 1A 0A → png; accepted only when the extension names the same type and size ≤ 10 MB   Ref: docs/ALGORITHM.md §4 EXT-01
def detect_type(file_data: bytes) -> str | None:
    """The real type from the file's signature, or None for anything else."""
    if file_data.startswith(b"%PDF-"):
        return "pdf"
    if file_data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if file_data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if file_data.startswith(b"PK\x03\x04"):  # a zip: a Word file only if it holds the document part
        try:
            with zipfile.ZipFile(io.BytesIO(file_data)) as archive:
                return "docx" if "word/document.xml" in archive.namelist() else None
        except zipfile.BadZipFile:
            return None
    return None


def validate_file(filename: str, file_data: bytes) -> tuple[bool, str]:
    """(True, type) for an accepted file, else (False, a message the applicant can act on)."""
    if not filename:
        return False, "Filename is required."

    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if extension == "doc":
        return False, "Old Word files (.doc) cannot be read. Save your resume as .docx or PDF and try again."
    if extension not in EXTENSIONS:
        return False, ACCEPTED

    if len(file_data) == 0:
        return False, "The file is empty."
    if len(file_data) > MAX_FILE_SIZE:
        return False, "The file exceeds the 10 MB limit."

    expected = EXTENSIONS[extension]
    if detect_type(file_data) != expected:
        return False, f"This file is not a real {NAMES[expected]}. {ACCEPTED}"
    return True, expected
# VERA-ALGO[EXT-01] END
