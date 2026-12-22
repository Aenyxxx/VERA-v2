"""Total years worked, from the dates in the experience section (no SBERT).

Informational since decision 11 (Oct 13, 2026): the years are shown in the matching details and pre-fill the
profile card, but they are never part of any score, so this file has no VERA-ALGO block.
"""
from __future__ import annotations

import datetime as dt
import re

# ------------------------------------------------------------------ dates -> total years
# Item 90 (owner, Dec 22, 2026): a month is a whole month name or its usual abbreviation ("Jan", "Jan.", "January",
# "Sept"), so "Mart", "Mary", "Mayor", "Marketing", "Junior" or "Decor" never start a date; a month and its year are on
# the same line ("Kabayan Mart" / "2019 - 2021" is no "March 2019"). A range may still wrap at the dash.
# Stop 2b (owner): the misspellings the old pattern read ("Febuary", "Setember", ...) and Filipino "Marso" / "Mayo"
# are months too; every accepted spelling is listed here, nothing else.
MONTH_NAMES = {
    "jan": 0, "january": 0, "janaury": 0, "januray": 0,
    "feb": 1, "february": 1, "febuary": 1, "feburary": 1, "febrary": 1,
    "mar": 2, "march": 2, "marso": 2,
    "apr": 3, "april": 3,
    "may": 4, "mayo": 4,
    "jun": 5, "june": 5,
    "jul": 6, "july": 6,
    "aug": 7, "august": 7,
    "sep": 8, "sept": 8, "september": 8, "setember": 8, "septmber": 8,
    "oct": 9, "october": 9,
    "nov": 10, "november": 10, "novemeber": 10,
    "dec": 11, "december": 11, "decemeber": 11,
}
_PRESENT = r"presently|present|currently|current|now|to date|ongoing"   # "Presently" whole, so no "ly" is left
_M = r"\b(?:" + "|".join(sorted(MONTH_NAMES, key=len, reverse=True)) + r")\b\.?"
# Item 90 (owner): a two-digit year is read only with an apostrophe (as typed, or as Word / OCR writes it) AND a month
# name before it: "Jan. '20", "Jan ’20". "Jan 20", "06/21", "20" or a bare "'20" are never years.
APOSTROPHE = "['’‘′`´]"
TWO_DIGIT_PIVOT = 49        # '00–'49 -> 2000s, '50–'99 -> 1900s (fixed: never read from today's date)
# A month with its year: "Jan 2020", "Jan, 2020", "January 5, 2020", "5 January 2020" (Stop 2b: the day is ignored)
_MY = (rf"(?:{_M}[ \t]+\d{{1,2}},?[ \t]+\d{{4}}|\d{{1,2}}[ \t]+{_M},?[ \t]+\d{{4}}"
       rf"|{_M}(?:,[ \t]*|[ \t]+)\d{{4}})")
_PT = (rf"(?:{_M}[ \t]*{APOSTROPHE}\d{{2}}(?!\d)|{_MY}"
       rf"|\d{{1,2}}[ \t]*/[ \t]*\d{{1,2}}[ \t]*/[ \t]*\d{{4}}"         # 01/05/2020 (Stop 2b: the day is ignored)
       rf"|\d{{1,2}}[ \t]*/[ \t]*\d{{4}}|\d{{4}})")
_RANGE_SEP = r"(?:–|—|-|to|until)"
# Stop 2b: months of one year, the year written once: "January - March 2024" (month and end on one line)
SAME_YEAR = rf"{_M}[ \t]*{_RANGE_SEP}[ \t]*(?P<same_end>{_MY})"
DATE_RANGE_RE = re.compile(rf"{_PT}\s*{_RANGE_SEP}\s*(?:{_PT}|{_PRESENT})|{SAME_YEAR}", re.I)


def two_digit_year(yy: int) -> int:
    """'20 -> 2020, '49 -> 2049, '50 -> 1950."""
    return 2000 + yy if yy <= TWO_DIGIT_PIVOT else 1900 + yy


# Parse date ranges in the experience section; merge overlaps so no month is counted twice; years = months / 12.
def find_date_ranges(text: str) -> list[str]:
    return [m.group(0) for m in DATE_RANGE_RE.finditer(text)]


def _point(s: str, today: dt.date):
    """One end of a range -> (month_index, 'm' | 'y'). Year-only dates are 'y'."""
    s = s.strip().lower().strip(".,;()")
    if re.fullmatch(_PRESENT, s):
        return today.year * 12 + today.month - 1, "m"
    m = re.fullmatch(r"(\d{1,2})\s*/\s*(\d{1,2})\s*/\s*(\d{4})", s)  # 01/05/2020 (Stop 2b)
    if m:
        first, second = int(m[1]), int(m[2])
        # month first; day first only when the first number cannot be a month (over 12); the day is ignored
        month = first if 1 <= first <= 12 and 1 <= second <= 31 else second if 12 < first <= 31 and 1 <= second <= 12 else 0
        return (int(m[3]) * 12 + month - 1, "m") if month else None
    m = re.fullmatch(r"(\d{1,2})\s*/\s*(\d{4})", s)                 # 06/2021
    if m and 1 <= int(m[1]) <= 12:
        return int(m[2]) * 12 + int(m[1]) - 1, "m"
    m = re.fullmatch(rf"([a-z]+)\.?,?\s*{APOSTROPHE}(\d{{2}})", s)   # Jan. '20 (item 90)
    if m and m[1] in MONTH_NAMES:
        index = two_digit_year(int(m[2])) * 12 + MONTH_NAMES[m[1]]
        # a two-digit year after this month ('45) adds nothing to the total years (owner); the work history keeps it
        return (index, "m") if index <= today.year * 12 + today.month - 1 else None
    m = (re.fullmatch(r"(?P<name>[a-z]+)\.?\s+(?P<day>\d{1,2}),?\s*(?P<year>\d{4})", s)      # January 5, 2020
         or re.fullmatch(r"(?P<day>\d{1,2})\s+(?P<name>[a-z]+)\.?,?\s*(?P<year>\d{4})", s))  # 5 January 2020
    if m and m["name"] in MONTH_NAMES and 1 <= int(m["day"]) <= 31:
        return int(m["year"]) * 12 + MONTH_NAMES[m["name"]], "m"
    m = re.fullmatch(r"([a-z]+)\.?,?\s*(\d{4})", s)                 # March 2022 / Mar 2022 / Sept 2022 / Jan, 2020
    if m and m[1] in MONTH_NAMES:
        return int(m[2]) * 12 + MONTH_NAMES[m[1]], "m"
    m = re.fullmatch(r"(\d{4})", s)                                  # 2019
    if m:
        return int(m[1]) * 12, "y"
    return None


def parse_range(s: str, today: dt.date):
    """'March 2022 - Present' -> (start_month, end_month_exclusive), or None."""
    parts = re.split(r"\s*(?:–|—|-|\bto\b|\buntil\b)\s*", s.strip(), maxsplit=1, flags=re.I)
    if len(parts) != 2:
        return None
    a, b = _point(parts[0], today), _point(parts[1], today)
    bare = MONTH_NAMES.get(parts[0].strip().lower().rstrip("."))
    if a is None and bare is not None and b and b[1] == "m" and not re.fullmatch(_PRESENT, parts[1].strip().lower()):
        # "January - March 2024": the start month takes the end's year (Stop 2b); "November - February 2024" -> None
        a = (b[0] // 12 * 12 + bare, "m")
    if not a or not b:
        return None
    start = a[0]
    end = b[0] + 1 if b[1] == "m" else b[0]       # 'Mar 2022 - Jun 2022' counts both months
    if a[1] == "y" and b[1] == "y":
        end = max(end, start + 12)                # '2021 - 2021' counts as one year
    return (start, end) if end > start else None


def total_years(date_strings: list[str], today: dt.date | None = None) -> float:
    """Total years worked. Overlapping or duplicate ranges are merged, never counted twice."""
    today = today or dt.date.today()
    ranges = sorted(r for r in (parse_range(s, today) for s in date_strings) if r)
    merged: list[list[int]] = []
    for s, e in ranges:
        if merged and s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    return round(sum(e - s for s, e in merged) / 12, 1)
