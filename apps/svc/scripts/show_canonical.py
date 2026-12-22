"""Owner tool (item 83 Part C): print the canonical text NORMALIZE builds for one resume file, then the profile it gives,
then (item 90) the matching sections EXT-08 returns and which reading made them (canonical, or today's and why).

    node ../../scripts/run-py.mjs scripts/show_canonical.py <path to a PDF, DOCX, JPG or PNG>      (from apps/svc)

It prints to this terminal only: it writes no file and logs nothing. The output holds personal details, so it is for
the owner's own checks on the owner's own machine: never paste it into an issue, a commit, a document or a chat.
"""
import json
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException  # noqa: E402

from app.api.extract import _read_text  # noqa: E402
from app.cleaners.text import normalize_whitespace  # noqa: E402
from app.extractors.canonical_sections import read_sections  # noqa: E402
from app.extractors.profile import build_profile  # noqa: E402
from app.extractors.sections import split_sections  # noqa: E402
from app.standardizers.resume import standardize_text  # noqa: E402


def show(filename: str, data: bytes) -> None:
    """Read the file as /extract does and print the canonical text and the profile (logging is off meanwhile)."""
    logging.disable(logging.CRITICAL)
    try:
        try:
            raw_text, _, source, _, hints, canonical, blocks = _read_text(filename, data)
        except HTTPException as error:
            print(f"Could not read the file: {error.detail}")
            return
        cleaned = normalize_whitespace(raw_text)
        sections = split_sections(standardize_text(cleaned))
        print(f"--- canonical text ({source}) ---")
        print(canonical or "(none: the layout step did not run, so the profile reads the reader's text)")
        print("--- profile ---")
        print(json.dumps(build_profile(cleaned, sections, hints, canonical), indent=2, ensure_ascii=False))
        matching, reading = read_sections(sections, raw_text, blocks, docx=source == "docx")
        print(f"--- matching sections ({reading}) ---")
        for name, body in matching.items():
            print(f"[{name}]\n{body}")
    finally:
        logging.disable(logging.NOTSET)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: show_canonical.py <path to a PDF, DOCX, JPG or PNG>")
        sys.exit(2)
    path = Path(sys.argv[1])
    show(path.name, path.read_bytes())
