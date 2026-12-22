"""Split resume text into named sections using heading lines."""
from __future__ import annotations

import re

from app.extractors.work_words import IMMERSION_HEADINGS, INTERNSHIP_HEADINGS
from app.matchers.rules import DATE_RANGE_RE

_HEADINGS = {
    "summary": r"(?:professional\s+|career\s+)?(?:summary|profile|objective)",
    "personal": r"personal\s+(?:details|information|data)|bio-?data",
    "experience": (
        r"(?:(?:work|professional|employment|relevant)\s+)?experience"
        r"|(?:work|employment)\s+history|employment"
        r"|" + INTERNSHIP_HEADINGS                     # item 90 (owner): an internship is work experience
    ),
    "education": r"education(?:al)?(?:\s+(?:background|attainment))?",
    "skills": (
        r"(?:(?:technical|key|core|professional)\s+)?skills(?:\s*(?:&|and)\s*\w+)?"
        r"|(?:core\s+)?competencies"
    ),
    "certifications": (
        r"(?:licenses?\s*(?:&|and)\s*)?certifications?(?:\s*(?:&|and)\s*licenses?)?"
        r"|licenses?|licensure"
    ),
    "references": r"(?:character\s+)?references?",
    "other": (
        r"projects?|trainings?(?:\s*(?:&|and)\s*seminars?)?|seminars?|awards?"
        r"|achievements?|interests?|hobbies|languages?|affiliations?|declaration"
        r"|" + IMMERSION_HEADINGS                      # item 90 (owner): work immersion is not work experience
    ),
}

_COMPILED = {
    name: re.compile(r"(?i)^(?:" + pattern + r")$") for name, pattern in _HEADINGS.items()
}
_WORK_WORD_HEADING = re.compile(r"(?i)^(?:" + INTERNSHIP_HEADINGS + "|" + IMMERSION_HEADINGS + r")$")


# VERA-ALGO[EXT-03] BEGIN Section segmentation by heading
# Lines are assigned to the last recognized heading (skills, experience, education, ...); item 90: an internship / OJT / practicum heading is experience, work immersion is other, unless the next line is a date range (then it is a job line).   Ref: docs/ALGORITHM.md §4 EXT-03
def _heading_name(line: str) -> str | None:
    """Return the section name if the line is a heading, else None."""
    stripped = line.strip()
    if not stripped or len(stripped) > 40:
        return None
    # Ignore decorations and colons around the heading ("EXPERIENCE:", "★ Skills").
    core = re.sub(r"^[^\w]+|[^\w]+$", "", stripped)
    for name, pattern in _COMPILED.items():
        if pattern.match(core):
            return name
    return None


def is_entry_title(line: str, next_line: str | None) -> bool:
    """Item 90: "Internship", "OJT" or "Work Immersion" alone on a line is a heading, except when the next line is a
    date range: then it is a job line ("OJT" / "Jan 2024 - Mar 2024"), read as before."""
    core = re.sub(r"^[^\w]+|[^\w]+$", "", line.strip())
    return bool(_WORK_WORD_HEADING.match(core)) and bool(next_line and DATE_RANGE_RE.search(next_line))


def split_sections(text: str) -> dict[str, str]:
    """Map section name -> section text. Text before the first heading is 'header'."""
    sections: dict[str, list[str]] = {"header": []}
    current = "header"
    lines = text.splitlines()
    next_lines, upcoming = [None] * len(lines), None   # the next non-blank line after each line
    for i in range(len(lines) - 1, -1, -1):
        next_lines[i] = upcoming
        if lines[i].strip():
            upcoming = lines[i]
    for line, next_line in zip(lines, next_lines):
        name = _heading_name(line)
        if name and is_entry_title(line, next_line):
            name = None
        if name:
            current = name
            sections.setdefault(current, [])
            continue
        sections[current].append(line)

    joined = {name: "\n".join(lines).strip() for name, lines in sections.items()}
    return {name: body for name, body in joined.items() if body}
# VERA-ALGO[EXT-03] END
