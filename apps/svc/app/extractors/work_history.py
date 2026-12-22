"""Work history entries from the resume's experience section (EXT-07, decision 45; item 90).

Informational only: the entries pre-fill the applicant's Employment history at Setup (rows with source 'resume'), where
the applicant corrects them and adds the reason for leaving. They are never part of any score (MAT-03 is unchanged).
Dates are read with the same pattern and month rules as the total years (app/matchers/rules.py), so a job counts the
same months here as in yearsExperience.

Item 90 (owner, Dec 22, 2026): never guess. A title or employer comes only from clear evidence; an unclear date stays
blank (""), and only "Present" / "Current" / ... is a current job (end None). An internship / OJT / practicum is a job
like any other; hours alone give no dates.
"""
from __future__ import annotations

import datetime as dt
import re

from app.extractors.regex import JOB_WORDS, _is_address_like
from app.extractors.work_words import (COMPANY_ENDINGS, INTERNSHIP_RE, TITLE_WORDS, looks_like_name, names_company,
                                       names_immersion, names_internship, starts_with_duty)
from app.matchers.rules import _M, _PRESENT, _PT, APOSTROPHE, DATE_RANGE_RE, parse_range

MAX_ENTRIES = 20            # a resume lists far fewer jobs; the cap keeps a strange file from flooding the profile
MAX_DUTIES = 2000           # characters of duties per entry
MAX_TITLE, MAX_EMPLOYER = 100, 150
SHORT_WORDS = 6             # a header line (title or employer) has at most 6 words and no final "."
ENTRY_WORDS = 10            # an internship entry line has at most 10 words

# "Present" never fails: parse_range needs a 'today' for it, and the end is returned as None anyway.
_FAR_FUTURE = dt.date(9999, 12, 1)
_PRESENT_END = re.compile(rf"(?:{_PRESENT})\W*$", re.I)
_BULLET = re.compile(r"^\s*[-•*·▪●◦]\s*")
_ENDING = r"(?:" + "|".join(COMPANY_ENDINGS) + r")\b\.?"
_NAME_END = re.compile(rf"\s{_ENDING}$|,\s*{_ENDING}$", re.I)   # "... Inc." / "..., Corp.": a name, no sentence
_HEADER_SPLIT = re.compile(rf"\s+[-–—|]\s+|\s+at\s+|,\s+(?!{_ENDING})", re.I)   # ", Inc." never splits a name
_SPLIT_NO_COMMA = re.compile(r"\s+[-–—|]\s+|\s+at\s+", re.I)
_EDGE = " |-–—,:;()"
_SEP = r"\s*(?:–|—|-|\bto\b|\buntil\b)\s*"
# Item 90: dates that cannot be read for sure ("Jan 20" may be a day, "06/21", "20", "'20" without a month)
_UNCLEAR = rf"(?:{_M}\s*{APOSTROPHE}?\d{{1,2}}|\d{{1,2}}\s*/\s*\d{{2}}|{APOSTROPHE}?\d{{2}})(?!\d)"
_PARTIAL_RE = re.compile(rf"(?<![\w'’])(?P<a>{_PT}|{_UNCLEAR}){_SEP}(?P<b>{_PT}|{_PRESENT}|{_UNCLEAR})?\s*$", re.I)
_PT_RE = re.compile(rf"^(?:{_PT})$", re.I)
_PRESENT_RE = re.compile(rf"^(?:{_PRESENT})$", re.I)
_HOURS_RE = re.compile(r"\(?\b\d{2,4}\s*(?:hours|hrs)\b\.?\)?", re.I)
_TITLE_WORDS = JOB_WORDS | set(TITLE_WORDS) | {"intern", "trainee", "ojt"}
_LABEL_RE = re.compile(r"^(?P<kind>[^:]{2,30}):\s*(?P<rest>.+)$")


def _year_month(index: int) -> str:
    """Month index (year * 12 + month - 1) -> 'YYYY-MM'."""
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def _is_bullet(line: str) -> bool:
    return bool(_BULLET.match(line))


def _has_letters(text: str) -> bool:
    return any(ch.isalpha() for ch in text)


# VERA-ALGO[EXT-07] BEGIN Work history entries from the experience section (informational)
# Rule: each line with a date range starts a job (a line that is only "Jan 2020 -" joins a next line that is only an end date; a full DATE_RANGE_RE range: months from parse_range, end = last month worked, "Present" → None; item 90: a range with an unclear or missing side, only as the whole date line, keeps the readable side and leaves the other "" (two unclear sides: "" / ""); an internship entry line without a date starts a job with "" / ""); the job's header = the date line without the date and at most two short lines (≤ 6 words, no final ".", no bullet, no past-tense duty verb first) beside it, each used only with evidence: a separator (" - ", " – ", " — ", " | ", " at ", ", ": title / employer, swapped when only the second part names a job; "Company, Town" is one employer line), a job word (title), a company word on a line that looks like a name (no duty verb first, main words capitalised: employer), the first lines of the section, or the same shape in another entry; a lone company line is the employer (the title only from a job-word line right below the dates, else blank); with nothing above the dates, the short lines right below them with the same evidence; without evidence the title is the line beside the date (as before, never a duty) and the employer stays blank; fix diff: "Inc." / "Corp." / "Co." / "Ltd." / "Company." end a name (no sentence, no split), a place line right above the dates (regex.py's address rules, or an unknown "Town, Something" below a job word or a company) is skipped and kept in the duties, EXT-07's own title words (work_words.TITLE_WORDS) make "Bank Teller" a title, a bulleted job line loses its bullet, a dated line starting with a past-tense duty verb or a bulleted sentence starts no job; duties = the lines after the header up to the next job, bullets stripped; at most 20 jobs; never scored   Ref: docs/ALGORITHM.md §4 EXT-07
def _months(range_text: str) -> tuple[str, str | None] | None:
    """'March 2022 - Present' -> ('2022-03', None); 'Mar 2022 - Jun 2025' -> ('2022-03', '2025-06'); unreadable -> None."""
    parsed = parse_range(range_text, _FAR_FUTURE)
    if not parsed:
        return None
    start, end_exclusive = parsed
    end = None if _PRESENT_END.search(range_text.strip()) else _year_month(end_exclusive - 1)
    return _year_month(start), end


def _side(text: str | None, is_end: bool) -> str | None:
    """One side of a partial range: 'YYYY-MM', None (Present, end only) or '' (unclear / missing)."""
    if not text:
        return ""
    if is_end and _PRESENT_RE.match(text.strip()):
        return None
    if not _PT_RE.match(text.strip()):
        return ""
    parsed = parse_range(f"{text} - {text}", _FAR_FUTURE)  # one point read with the range rules
    if not parsed:
        return ""
    start, end_exclusive = parsed
    if not is_end:
        return _year_month(start)
    year_only = re.fullmatch(r"\d{4}", text.strip()) is not None
    return _year_month(start - 1) if year_only else _year_month(end_exclusive - 1)  # '2021' as an end = Dec 2020


def find_date(line: str) -> tuple[int, int, str, str | None] | None:
    """The job dates on a line: (span start, span end, start, end), start / end 'YYYY-MM', '' (unclear) or end None
    (Present). A full range anywhere on the line (as before); else a partial range (one side unclear or missing) only
    when it is the whole line or the whole item after " | ": "Unit 20-21" or "Promoted in 2021 -" are no dates."""
    match = DATE_RANGE_RE.search(line)
    if match:
        months = _months(match.group(0))
        if months:
            return match.start(), match.end(), *months
        if match["same_end"]:                           # "November - February 2024": the start cannot be read
            return match.start(), match.end(), "", _side(match["same_end"], True)
        return None
    match = _PARTIAL_RE.search(line)
    if not match:
        return None
    before = line[: match.start()].strip()
    if before and not before.endswith("|"):
        return None
    return match.start(), match.end(), _side(match["a"], False), _side(match["b"], True)


def is_date_item(text: str) -> bool:
    """The whole text is job dates (a job row's date item, EXT-08)."""
    found = find_date(text.strip())
    return bool(found) and found[0] == 0 and found[1] == len(text.strip())


def _words(text: str) -> list[str]:
    return [token.lower().strip(".,:;()") for token in text.split()]


def _job_word(text: str) -> bool:
    return any(word in _TITLE_WORDS for word in _words(text)) or bool(INTERNSHIP_RE.search(text))


def _company_word(text: str) -> bool:
    """Company evidence: a company word on a line that looks like a name (Stop 2b: never a duty, never lower case)."""
    return names_company(text)


def _employer_only(line: str) -> bool:
    """A lone company line: a company name and no job word ("Kabayan Mart", "Kabayan Mart, Malolos")."""
    return _company_word(line) and not _job_word(line)


def _short(line: str) -> bool:
    """A possible title or employer line: ≤ 6 words, no final "." (a company ending like "Inc." or "Corp." is no
    sentence), not a bullet, no dates, no work immersion, and not a duty (Stop 2b: no past-tense duty verb first:
    "Restocked store shelves")."""
    sentence = line.rstrip().endswith(".") and not _NAME_END.search(line.rstrip())
    return (_has_letters(line) and len(line.split()) <= SHORT_WORDS and not sentence
            and not _is_bullet(line) and find_date(line) is None and not names_immersion(line)
            and not starts_with_duty(line, past_only=True))


def _location(line: str) -> bool:
    """A place, never a title or an employer: an address part (Brgy., Purok, ...), a "... City" part or a known
    province last (regex.py's address rules: "Quezon City", "Malolos, Bulacan", "Makati City, Metro Manila"), with no
    job word and no company word."""
    return _is_address_like(line) and not _job_word(line) and not _company_word(line)


_TOWN_RE = re.compile(r"^[^\W\d_][^,\d]*,\s*[^\W\d_][^,\d]*$")


def _town(line: str) -> bool:
    """The shape of an unknown place: "Town, Something", capitalised, no job word, no company word."""
    stripped = line.strip()
    return (bool(_TOWN_RE.match(stripped)) and looks_like_name(stripped) and not _job_word(stripped)
            and not _company_word(stripped))


def _duty_dates(line: str, found) -> bool:
    """A dated line that is a duty, not a job: its text starts with a past-tense duty verb ("Promoted in March 2021 -
    June 2021 as team leader"; "Receiving Clerk", "Lead Cashier" stay jobs), or it is a bullet whose text is a sentence
    (more than 6 words or a final ".")."""
    rest = _BULLET.sub("", (line[: found[0]] + " " + line[found[1]:]).strip()).strip(_EDGE)
    if starts_with_duty(rest, past_only=True):
        return True
    return _is_bullet(line) and (len(rest.split()) > SHORT_WORDS or rest.endswith("."))


def internship_entry(lines: list[str], i: int) -> bool:
    """Owner rule: an internship line that is an entry, not a duty: short, no bullet, not a sentence, no duty verb
    first, and with a date, a company (a separator other than a comma, a "Label:" value, or a company name) or hours
    beside it or on the next line, or a company line then the dates on the next two lines ("Intern" / "Kabayan Mart,
    Malolos" / "June 2023 - August 2023"). "Assisted the OJT coordinator", "Trained intern staff", "Assisted intern
    training, scheduling and payroll" and "Managed OJT students, staff and stocks" are duties."""
    line = lines[i]
    if not names_internship(line) or _is_bullet(line) or len(line.split()) > ENTRY_WORDS or starts_with_duty(line):
        return False
    if line.rstrip().endswith(".") or ". " in line:
        return False
    next_line = lines[i + 1].strip() if i + 1 < len(lines) else ""
    plain = _HOURS_RE.sub("", line)
    company = bool(_SPLIT_NO_COMMA.search(plain) or _LABEL_RE.match(line)
                   or any(_company_word(part) for part in plain.split(",")))   # a comma alone is no company
    hours = bool(_HOURS_RE.search(line) or _HOURS_RE.fullmatch(next_line))
    dated = find_date(line) is not None or (bool(next_line) and is_date_item(next_line))
    return company or hours or dated or company_then_dates(lines, i)


def company_then_dates(lines: list[str], i: int) -> bool:
    """The two lines after line i are a lone company line and the dates ("Kabayan Mart, Malolos" / "June 2023 - ...")."""
    if i + 2 >= len(lines):
        return False
    company, dates = lines[i + 1].strip(), lines[i + 2].strip()
    return _short(company) and _employer_only(company) and is_date_item(dates)


def _split_header(line: str) -> tuple[str, str]:
    """'Cashier - Kabayan Mart' -> ('Cashier', 'Kabayan Mart'); 'Kabayan Mart - Cashier' -> the same (only the second
    part names a job); 'OJT: Kabayan Mart' -> ('OJT', 'Kabayan Mart'); no separator -> (line, '')."""
    line = line.strip(_EDGE)
    label = _LABEL_RE.match(line)
    if label and names_internship(label["kind"]):
        kind, rest = label["kind"].strip(_EDGE), label["rest"].strip(_EDGE)
        if _HEADER_SPLIT.search(rest):
            return _split_header(rest)
        return kind[:MAX_TITLE], rest[:MAX_EMPLOYER]
    if not _splits(line):
        return ("", line[:MAX_EMPLOYER]) if _employer_only(line) else (line[:MAX_TITLE], "")
    parts = _HEADER_SPLIT.split(line, maxsplit=1)
    title = parts[0].strip(_EDGE)
    employer = parts[1].strip(_EDGE) if len(parts) == 2 else ""
    if employer and not _job_word(title) and (_job_word(employer) or (_company_word(title) and not _company_word(employer))):
        title, employer = employer, title
    return title[:MAX_TITLE], employer[:MAX_EMPLOYER]


def _splits(line: str) -> bool:
    """A separator between a title and an employer; a company and its town ("Kabayan Mart, Malolos": only a comma, a
    company name first, no job word) is one employer line."""
    if not _HEADER_SPLIT.search(line):
        return False
    first = line.split(",")[0]
    return bool(_SPLIT_NO_COMMA.search(line)) or not (_employer_only(line) and _company_word(first))


def _roles(upper: str, lower: str) -> tuple[str, str] | None:
    """Two header lines without a separator: (title, employer) when the evidence says which is which, else None."""
    jobs, companies = (_job_word(upper), _job_word(lower)), (_company_word(upper), _company_word(lower))
    if jobs == (True, False):
        return upper, lower
    if jobs == (False, True):
        return lower, upper
    if companies == (True, False):
        return lower, upper
    if companies == (False, True):
        return upper, lower
    return None


_WRAPPED_START = re.compile(rf"^(?:{_PT}){_SEP}$", re.I)       # the whole line is "Jan 2020 -"
_LONE_END = re.compile(rf"^(?:{_PT}|{_PRESENT})$", re.I)       # the whole line is "Dec 2021" / "Present"


def _join_wrapped(lines: list[str]) -> list[str]:
    """Item 90: a range that wraps at the dash ("Jan 2020 -" / "Dec 2021") is one date line, as the total years read it.
    Only a line that is nothing but a date and a dash joins; a sentence ending with a dash never does."""
    out: list[str] = []
    for line in lines:
        if out and _WRAPPED_START.match(out[-1]) and _LONE_END.match(line):
            out[-1] = f"{out[-1]} {line}"
        else:
            out.append(line)
    return out


def extract_work_history(experience_text: str) -> list[dict]:
    """The jobs of an experience section, in the order written: [{ title, employer, start, end, duties }]."""
    lines = _join_wrapped([line.strip() for line in (experience_text or "").splitlines() if line.strip()])
    dates = [find_date(line) for line in lines]
    dates = [None if found and _duty_dates(line, found) else found for line, found in zip(lines, dates)]
    starts = []                                        # (line index, dates or None for an internship without dates)
    for i, line in enumerate(lines):
        if dates[i]:
            starts.append((i, dates[i]))
        elif (internship_entry(lines, i) and not (i + 1 < len(lines) and dates[i + 1])
              and not (company_then_dates(lines, i) and dates[i + 2])):   # its dates start the job two lines down
            starts.append((i, None))
    starts = starts[:MAX_ENTRIES]
    start_lines = {i for i, _ in starts}

    def own_text(i: int, found) -> str:
        if found is None:
            return lines[i]
        rest = (lines[i][: found[0]] + " " + lines[i][found[1]:]).strip(_EDGE)
        rest = _BULLET.sub("", rest).strip(_EDGE)          # "• Cashier - SM (Jan 2020 - Dec 2021)": no bullet in it
        return rest if _has_letters(rest) else ""

    def place_above(j: int, floor: int) -> bool:
        """A place line right above the dates: a known location, or an unknown "Town, Something" with a job word or a
        company in the two lines above it (fix diff, owner)."""
        if _location(lines[j]):
            return True
        evidence = [m for m in (j - 1, j - 2) if m > floor and m not in start_lines]
        return _town(lines[j]) and any(_job_word(lines[m]) or _company_word(lines[m]) for m in evidence)

    def place_line(n: int) -> int | None:
        """The index of the place line right above job n's dates, if there is one (kept in the job's duties)."""
        i = starts[n][0]
        floor = starts[n - 1][0] if n else -1
        j = i - 1
        return j if j > floor and j not in start_lines and place_above(j, floor) else None

    def above(n: int, k: int) -> int | None:
        """The index of the short line k lines above job n's date line, inside the job's own space; a place line right
        above the dates is skipped; an unknown place without evidence ends the search (the title stays blank)."""
        i = starts[n][0]
        if place_line(n) is not None:
            i -= 1
        floor = starts[n - 1][0] if n else -1
        for step in range(1, k + 1):
            j = i - step
            if j <= floor or j in start_lines or not _short(lines[j]) or _town(lines[j]) or _location(lines[j]):
                return None
        return i - k

    # first pass: the shapes the evidence alone gives (no pattern), so a second pass can follow them
    def header(n: int, shapes: set) -> tuple[list[int], str, str, list[int]]:
        """(the header's line indexes, title, employer, lines inside the header span left for the duties); a place line
        skipped above the dates stays in the duties."""
        used, title, employer, left = _header(n, shapes)
        place = place_line(n)
        if place is not None and used and min(used) < place:
            left = [*left, place]
        return used, title, employer, left

    def _header(n: int, shapes: set) -> tuple[list[int], str, str, list[int]]:
        i, found = starts[n]
        own = own_text(i, found)
        u1, u2 = above(n, 1), above(n, 2)
        first = u2 == 0 or (u1 == 0 and u2 is None)    # the lines right under the heading

        # an employer line beside a title with no employer: a company word (and no job word), the first line under
        # the heading, or the shape another entry showed with such evidence; never a plain short line
        def employer_line(j: int, title: str, shape: str) -> bool:
            text = lines[j]
            if _splits(text) or _job_word(text) or not _job_word(title) or not looks_like_name(text):
                return False                           # Stop 2b: an employer line always looks like a name
            if _location(text) or _town(text):
                return False                           # fix diff: a place is never the employer
            return (_company_word(text) and not _company_word(title)) or j == 0 or shape in shapes

        def below(k: int, own_only: bool = False) -> int | None:
            """The index of the short line k lines below job n's date line, inside the job's own space; own_only: not
            a line right above another job's dates (that job's header)."""
            for step in range(1, k + 1):
                j = i + step
                if j >= len(lines) or j in start_lines or not _short(lines[j]) or (own_only and j + 1 in start_lines):
                    return None
            return i + k

        def with_below(used: list[int], title: str) -> tuple[list[int], str, str, list[int]]:
            """The title alone, or with the employer on the line right below the dates (J3, H8)."""
            b1 = below(1)
            if b1 is not None and employer_line(b1, title, "employer_below"):
                after = lines[b1 + 1] if b1 + 1 < len(lines) else ""
                if _company_word(lines[b1]):
                    shapes.add("employer_below")
                    return [*used, b1], title[:MAX_TITLE], lines[b1], []
                if not _short(after) or b1 + 1 in start_lines or b1 + 1 == len(lines):
                    return [*used, b1], title[:MAX_TITLE], lines[b1], []   # the shape of another entry
            return used, title[:MAX_TITLE], "", []

        def title_line(j: int | None) -> bool:
            """A job-word line beside a company line; a company word in it too is fine ("Bank Teller", fix diff)."""
            return j is not None and _job_word(lines[j]) and not _splits(lines[j])

        def employer_first(used: list[int], employer: str) -> tuple[list[int], str, str, list[int]]:
            """Stop 2b (owner): a lone company line is the employer; the title only from a job-word line right below
            the dates (not the next job's header line), else blank."""
            b1 = below(1, own_only=True)
            if title_line(b1) and b1 not in used:
                return [*used, b1], lines[b1][:MAX_TITLE], employer[:MAX_EMPLOYER], []
            return used, "", employer[:MAX_EMPLOYER], []

        def dates_first() -> tuple[list[int], str, str, list[int]]:
            """Nothing above the dates (the dates come first): the title and the employer from the short lines right
            below them, each only with evidence (a separator beside a job or company word, a job word, a company)."""
            b1, b2 = below(1, own_only=True), below(2, own_only=True)
            if b1 is None:
                return [], "", "", []
            if _splits(lines[b1]) and (_job_word(lines[b1]) or _company_word(lines[b1])):
                title, employer = _split_header(lines[b1])
                return [b1], title, employer, []
            pair = _roles(lines[b1], lines[b2]) if b2 is not None and not _splits(lines[b2]) else None
            if (pair and _job_word(pair[0]) and not _job_word(pair[1]) and looks_like_name(pair[1])
                    and not _location(pair[1]) and not _town(pair[1])):
                return [b1, b2], pair[0][:MAX_TITLE], pair[1][:MAX_EMPLOYER], []
            if title_line(b1):
                return [b1], lines[b1][:MAX_TITLE], "", []
            if _employer_only(lines[b1]):
                return [b1], "", lines[b1][:MAX_EMPLOYER], []
            return [], "", "", []

        def from_line(used: list[int], line: str) -> tuple[list[int], str, str, list[int]]:
            title, employer = _split_header(line)
            if employer and not title:
                return employer_first(used, employer)
            return (used, title, employer, []) if employer else with_below(used, title)

        if own:
            if found is None or _splits(own):
                title, employer = _split_header(own)
                return [i], title, employer, []
            if _employer_only(own):                    # "Kabayan Mart  2019 - 2021": the employer (Stop 2b)
                if title_line(u1):
                    return [u1, i], lines[u1][:MAX_TITLE], own[:MAX_EMPLOYER], []
                return employer_first([i], own)
            if u1 is not None and employer_line(u1, own, "employer_above_own"):
                if _company_word(lines[u1]) or u1 == 0:
                    shapes.add("employer_above_own")
                return [u1, i], own[:MAX_TITLE], lines[u1], []
            return with_below([i], own)
        if u1 is None:
            j = i - 1                                  # as before: the line above, if it is not a bullet or a date
            if (j >= 0 and j not in start_lines and not _is_bullet(lines[j])
                    and not starts_with_duty(lines[j], past_only=True) and not _location(lines[j])
                    and not _town(lines[j]) and (n == 0 or j > starts[n - 1][0])):   # a place: the title stays blank
                title, employer = _split_header(lines[j])
                return ([j], title, employer, []) if title else employer_first([j], employer)
            return dates_first()
        if _splits(lines[u1]) or u2 is None:
            if u2 is not None and _splits(lines[u2]) and not _splits(lines[u1]) and first:
                title, employer = _split_header(lines[u2])
                return [u2, u1], title, employer, [u1]   # "Title - Employer" / "Location: ..." / dates
            return from_line([u1], lines[u1])
        if _splits(lines[u2]) and first:
            title, employer = _split_header(lines[u2])
            return [u2, u1], title, employer, [u1]
        pair = _roles(lines[u2], lines[u1])
        upper_is_title = pair == (lines[u2], lines[u1])
        shape = "title_above_employer" if upper_is_title else "employer_above_title"
        if pair and _job_word(pair[0]) and not _job_word(pair[1]):
            strong = first or _company_word(pair[1])
            if strong or shape in shapes:
                if strong:
                    shapes.add(shape)
                return [u2, u1], pair[0], pair[1], []
        if first and not pair and not _employer_only(lines[u1]):
            return [u1], lines[u1][:MAX_TITLE], "", []  # two lines, no evidence which is which: the nearest is the title
        return from_line([u1], lines[u1])

    shapes: set = set()
    for n in range(len(starts)):                       # pass 1: learn the shapes from clear evidence
        header(n, shapes)
    decided = [header(n, shapes) for n in range(len(starts))]   # pass 2: the same, now following those shapes

    jobs = []
    for n, (i, found) in enumerate(starts):
        used, title, employer, left = decided[n]
        stop = len(lines)
        if n + 1 < len(starts):
            next_used = decided[n + 1][0]
            stop = min([starts[n + 1][0], *next_used])  # the next job's header lines may sit below its dates
        first_duty = max([i, *used]) + 1
        hours = []
        if found is None:
            hours = [m.group(0).strip("() ") for m in _HOURS_RE.finditer(lines[i])]
            title, employer = (_HOURS_RE.sub("", part).strip(_EDGE) for part in (title, employer))
        duty_lines = [lines[k] for k in left] + hours + lines[first_duty:stop]
        duties = [_BULLET.sub("", line) for line in duty_lines]
        start, end = (found[2], found[3]) if found else ("", "")
        jobs.append({
            "title": title[:MAX_TITLE],
            "employer": employer[:MAX_EMPLOYER],
            "start": start,
            "end": end,
            "duties": "\n".join(d for d in duties if d)[:MAX_DUTIES],
        })
    return jobs
# VERA-ALGO[EXT-07] END
