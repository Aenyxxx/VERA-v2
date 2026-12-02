"""Work history entries from the resume's experience section (EXT-07, decision 45).

Informational only: the entries pre-fill the applicant's Employment history at Setup (rows with source 'resume'), where
the applicant corrects them and adds the reason for leaving. They are never part of any score (MAT-03 is unchanged).
Dates are read with the same pattern and month rules as the total years (app/matchers/rules.py), so a job counts the
same months here as in yearsExperience.
"""
from __future__ import annotations

import datetime as dt
import re

from app.matchers.rules import _PRESENT, DATE_RANGE_RE, parse_range

MAX_ENTRIES = 20            # a resume lists far fewer jobs; the cap keeps a strange file from flooding the profile
MAX_DUTIES = 2000           # characters of duties per entry
MAX_TITLE, MAX_EMPLOYER = 100, 150

# "Present" never fails: parse_range needs a 'today' for it, and the end is returned as None anyway.
_FAR_FUTURE = dt.date(9999, 12, 1)
_PRESENT_END = re.compile(rf"(?:{_PRESENT})\W*$", re.I)
_BULLET = re.compile(r"^\s*[-•*·▪●◦]\s*")
_HEADER_SPLIT = re.compile(r"\s+[-–—|]\s+|\s+at\s+|,\s+", re.I)
_EDGE = " |-–—,:;()"


def _year_month(index: int) -> str:
    """Month index (year * 12 + month - 1) -> 'YYYY-MM'."""
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def _is_bullet(line: str) -> bool:
    return bool(_BULLET.match(line))


def _has_letters(text: str) -> bool:
    return any(ch.isalpha() for ch in text)


# VERA-ALGO[EXT-07] BEGIN Work history entries from the experience section (informational)
# Rule: each line with a date range (DATE_RANGE_RE) starts a job; start / end months come from parse_range (end = last month worked; "Present" → None); the job line is the date line without the date, else the line before it (not a bullet); title / employer = that line split at the first " - ", " – ", " — ", " | ", " at " or ", "; duties = the lines after the date up to the next job's line, bullets stripped; at most 20 jobs; never scored   Ref: docs/ALGORITHM.md §4 EXT-07
def _months(range_text: str) -> tuple[str, str | None] | None:
    """'March 2022 - Present' -> ('2022-03', None); 'Mar 2022 - Jun 2025' -> ('2022-03', '2025-06'); unreadable -> None."""
    parsed = parse_range(range_text, _FAR_FUTURE)
    if not parsed:
        return None
    start, end_exclusive = parsed
    end = None if _PRESENT_END.search(range_text.strip()) else _year_month(end_exclusive - 1)
    return _year_month(start), end


def _split_header(line: str) -> tuple[str, str]:
    """'Cashier - Kabayan Mart' -> ('Cashier', 'Kabayan Mart'); no separator -> (line, '')."""
    parts = _HEADER_SPLIT.split(line.strip(_EDGE), maxsplit=1)
    title = parts[0].strip(_EDGE)
    employer = parts[1].strip(_EDGE) if len(parts) == 2 else ""
    return title[:MAX_TITLE], employer[:MAX_EMPLOYER]


def extract_work_history(experience_text: str) -> list[dict]:
    """The jobs of an experience section, in the order written: [{ title, employer, start, end, duties }]."""
    lines = [line.strip() for line in (experience_text or "").splitlines() if line.strip()]
    found = []                                         # (date line index, header line index | None, range text)
    for i, line in enumerate(lines):
        match = DATE_RANGE_RE.search(line)
        if match:
            found.append((i, line, match))

    date_lines = {i for i, _, _ in found}
    entries = []                                       # (header index | None, date index, header text, months)
    for i, line, match in found:
        months = _months(match.group(0))
        if not months:
            continue                                   # an unreadable range is skipped
        rest = (line[: match.start()] + " " + line[match.end():]).strip(_EDGE)
        if _has_letters(rest):
            header_index, header = i, rest             # "Cashier - Kabayan Mart | March 2022 - June 2025"
        elif i > 0 and (i - 1) not in date_lines and not _is_bullet(lines[i - 1]):
            header_index, header = i - 1, lines[i - 1]  # the job line above the dates
        else:
            header_index, header = None, ""
        entries.append((header_index, i, header, months))
        if len(entries) == MAX_ENTRIES:
            break

    jobs = []
    for n, (_, date_index, header, (start, end)) in enumerate(entries):
        if n + 1 < len(entries):
            next_header, next_date = entries[n + 1][0], entries[n + 1][1]
            stop = next_header if next_header is not None else next_date
        else:
            stop = len(lines)
        duties = [_BULLET.sub("", line) for line in lines[date_index + 1 : stop]]
        title, employer = _split_header(header)
        jobs.append({
            "title": title,
            "employer": employer,
            "start": start,
            "end": end,
            "duties": "\n".join(d for d in duties if d)[:MAX_DUTIES],
        })
    return jobs
# VERA-ALGO[EXT-07] END
