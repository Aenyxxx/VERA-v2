import os
import shutil
from pathlib import Path

from dotenv import load_dotenv

# Load apps/svc/.env once (values already in the environment win).
load_dotenv(Path(__file__).resolve().parents[2] / ".env")


def get_internal_key() -> str:
    """Shared secret the API sends in X-Internal-Key. Read on every call so tests can change it."""
    return os.environ.get("SVC_INTERNAL_KEY", "").strip()


# Decision 43 (EXT-05): the Tesseract 5 program. TESSERACT_CMD in apps/svc/.env wins (write it with forward slashes,
# e.g. C:/Program Files/Tesseract-OCR/tesseract.exe: backslashes inside quotes break the path); else `tesseract` on
# PATH; else the standard Windows install folder. None = OCR is not available on this machine.
WINDOWS_TESSERACT = Path("C:/Program Files/Tesseract-OCR/tesseract.exe")


def get_tesseract_cmd() -> str | None:
    value = os.environ.get("TESSERACT_CMD", "").strip().strip('"').strip("'")
    if value:
        return value
    found = shutil.which("tesseract")
    if found:
        return found
    return str(WINDOWS_TESSERACT) if WINDOWS_TESSERACT.exists() else None
