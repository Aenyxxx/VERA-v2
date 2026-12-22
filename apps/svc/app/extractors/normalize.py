"""NORMALIZE: the canonical text of a resume, for the personal fields only (item 83 Part C, Dec 21, 2026).

A clean one-column resume with clear labels ("Birthday: ...", "Present Address: ...") is read right; real resumes put
the contacts in a sidebar, the details in a table, an address over two lines, a heading as "Career History" or the
birthday as "DOB: Jan-05-1998". So every resume is rebuilt here, in memory, into that clean shape before the profile
card is read (EXT-04). The applicant's file is never changed, and nothing here is returned, stored or logged.

Two stages:
  A. Layout (every line): the page is cut into blocks (the main column and a sidebar are separate blocks, never
     interleaved), and each block into visual rows. No text is changed here.
  B. Scope: the rows are walked heading by heading. Only in the applicant's own details (the lines before the first
     heading and the lines under PERSONAL INFORMATION) are labels paired with their values, wrapped values joined, label
     synonyms rewritten and the birthday written as YYYY-MM-DD. Under every other heading each line stays exactly as
     the reader read it. The sections are then written in one fixed order, References last.

Phase 1 (EXTRACTOR_VERSION 1.5.0): only the personal fields read this text (profile.build_profile). The text, sections,
work history, years and scores of the matching are computed before and apart from it.
Phase 2 (item 90, 1.6.0): EXT-08 (canonical_sections.py) reads the same blocks of rows (pdf_blocks), every line as
read, for the matching sections; the personal text above is unchanged.
"""
from __future__ import annotations

import datetime as dt
import re

from app.cleaners.text import normalize_whitespace
from app.extractors.docx_text import docx_rows
from app.extractors.layout import _column_split, _same_row, join_letter_spaced, strip_icons
from app.extractors.profile import normalize_birthdate
from app.extractors.regex import EMAIL_PATTERN, _has_phone, _parse_address_line
from app.matchers.rules import DATE_RANGE_RE

WIDE_ITEM = 0.60          # an item wider than 60% of the page is full-width (a header line), never part of a column
SIDEBAR_GAP = 0.02        # a sidebar is set apart by an empty vertical strip at least 2% of the page width
SIDEBAR_ITEMS = 3         # ... with at least 3 items on each side
SIDEBAR_HEIGHT = 0.25     # ... each side reaching over at least 25% of the height the page's text spans
DATE_COLUMN = 0.50        # a side made of date ranges at least this often is a column of job dates, not a sidebar
LABEL_TABLE = 0.50        # half or more of the right side's items beside a label: a label | value table, read across
MAX_WRAPS = 3             # an address continues over at most 3 more rows

# ------------------------------------------------------------------ the maps (docs/ALGORITHM.md §4 EXT-04, Part C)
# Canonical headings, in the order the canonical text writes them (References last). Each is a heading that
# sections._heading_name and the header-stop / references patterns of regex.py already know.
HEADINGS = [
    ("PERSONAL INFORMATION", r"personal\s+(?:information|details|data|profile|particulars|background)"
                             r"|personal\s+data\s+sheet|bio-?\s?data|basic\s+information"
                             r"|contact(?:\s+(?:information|info|details|me))?|get\s+in\s+touch"),
    ("SUMMARY", r"summary|profile|objective|career\s+objective"
                r"|(?:professional|career|personal|profile|executive)\s+summary|professional\s+profile"
                r"|about(?:\s+me)?|introduction|overview"),
    ("WORK EXPERIENCE", r"experience|(?:work|professional|relevant|employment|job|working)\s+experience"
                        r"|(?:work|employment|career|job)\s+history|employment\s+record|career|employment"
                        r"|(?:professional|work)\s+background|positions\s+held"),
    ("EDUCATION", r"education|educational\s+(?:background|attainment|qualifications?)"
                  r"|academic\s+(?:background|qualifications|history)|schools\s+attended"),
    ("SKILLS", r"skills|(?:key|technical|core|professional|relevant|soft|hard|computer|special)\s+skills"
               r"|skills\s*(?:&|and)\s*(?:abilities|competencies|qualifications|expertise)|(?:core\s+)?competencies"
               r"|areas\s+of\s+expertise|expertise|strengths|abilities"),
    ("CERTIFICATIONS", r"certifications?|certificates|licenses?|licensure"
                       r"|licenses?\s*(?:&|and)\s*certifications?|certifications?\s*(?:&|and)\s*licenses?"
                       r"|(?:civil\s+service\s+)?eligibility"),
    ("TRAININGS", r"trainings?|seminars?|trainings?\s*(?:&|and)\s*seminars?|(?:seminars?|trainings?)\s+attended"
                  r"|workshops?"),
    ("PROJECTS", r"projects?"),
    ("AWARDS", r"awards?|achievements?|honors?"),
    ("AFFILIATIONS", r"affiliations?|organizations?|memberships?"),
    ("LANGUAGES", r"languages?"),
    ("INTERESTS", r"interests?|hobbies"),
    ("DECLARATION", r"declaration|certification\s+statement"),
    # Someone else's name, phone and address: never the applicant's, so it goes last with the references.
    ("REFERENCES", r"(?:character\s+)?references?|emergency\s+contact|in\s+case\s+of\s+emergency"
                   r"|persons?\s+to\s+contact|contact\s+persons?"),
]
PERSONAL_SCOPE = ("", "PERSONAL INFORMATION")  # "" = the lines before the first heading (the header)

# Canonical labels: a label is rewritten only when its WHOLE text is one of these ("Contact Person No." is not "Contact").
LABELS = [
    ("Name", r"(?:full\s+|complete\s+)?name|applicant'?s\s+name|name\s+of\s+applicant"),
    ("First Name", r"first\s+name|given\s+names?"),
    ("Middle Name", r"middle\s+name"),
    ("Last Name", r"last\s+name|surname|family\s+name"),
    ("Suffix", r"suffix|name\s+extension|extension\s+name"),
    ("Birthday", r"birth\s*day|birth\s*date|date\s+of\s+birth(?:\s*\(\s*mm\s*/\s*dd\s*/\s*yyyy\s*\))?"
                 r"|d\.?\s?o\.?\s?b\.?|date\s+born|born(?:\s+on)?|b['-]?day"),
    ("Place of Birth", r"place\s+of\s+birth|birth\s*place|p\.?\s?o\.?\s?b\.?"),
    ("Age", r"age"),
    ("Sex", r"sex|gender"),
    ("Civil Status", r"civil\s+status|marital\s+status|status"),
    ("Height", r"height"),
    ("Weight", r"weight"),
    ("Religion", r"religion"),
    ("Nationality", r"nationality"),
    ("Citizenship", r"citizenship"),
    ("Present Address", r"(?:present|current|residential|mailing|temporary)\s+(?:address|add\.?)"
                        r"|address\s*\(\s*(?:present|current)\s*\)|current\s+residence|residence"),
    ("Permanent Address", r"(?:permanent|provincial|home-?\s?town)\s+(?:address|add\.?)"
                          r"|address\s*\(\s*(?:permanent|provincial)\s*\)"),
    ("Address", r"address|add\.?|home\s+address|complete\s+address|location"),
    ("City", r"city|town|municipality|city\s*/\s*municipality"),
    ("Province", r"province|state\s*/\s*province"),
    ("ZIP Code", r"zip(?:\s*code)?|zipcode|postal\s+code"),
    ("Mobile No.", r"mobile(?:\s+(?:no\.?|number|#))?|cell\s*phone(?:\s+no\.?)?|cell\s+no\.?|cp\s+no\.?"
                   r"|contact(?:\s+(?:no\.?|number|#))?|phone(?:\s+no\.?)?"),
    ("Telephone", r"tel\.?(?:\s+no\.?)?|telephone(?:\s+no\.?)?|landline"),
    ("Email", r"e-?\s?mail(?:\s+(?:address|add\.?))?"),
]
ADDRESS_LABELS = ("Present Address", "Permanent Address", "Address")

_HEADING_RES = [(name, re.compile(r"(?i)^(?:" + pattern + r")$")) for name, pattern in HEADINGS]
_LABEL_RES = [(name, re.compile(r"(?i)^(?:" + pattern + r")$")) for name, pattern in LABELS]
_MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
                "november", "december"]


def _has_alnum(text: str) -> bool:
    return any(character.isalnum() for character in text)


def heading_of(text: str) -> str | None:
    """The canonical heading of a line that stands alone ("Career History" -> WORK EXPERIENCE), else None. Same shape
    test as sections._heading_name: at most 40 characters, decorations and a trailing ":" ignored."""
    stripped = text.strip()
    if not stripped or len(stripped) > 40:
        return None
    core = re.sub(r"\s+", " ", re.sub(r"^[^\w]+|[^\w]+$", "", stripped))
    return next((name for name, pattern in _HEADING_RES if pattern.match(core)), None)


def label_of(text: str) -> str | None:
    """The canonical label when the WHOLE text is a known label ("D.O.B.:" -> Birthday), else None."""
    core = re.sub(r"\s+", " ", re.sub(r"\s*[:\-–]\s*$", "", text.strip()))
    if not core or len(core) > 40:
        return None
    return next((name for name, pattern in _LABEL_RES if pattern.match(core)), None)


def _month(token: str) -> int | None:
    if token == "sept":
        return 9
    if len(token) < 3:
        return None
    return next((i + 1 for i, name in enumerate(_MONTH_NAMES) if name.startswith(token)), None)


def canonical_date(value: str) -> str:
    """The date at the start of a Birthday value as YYYY-MM-DD, else "". Reads "Jan. 5, 1998", "5th of January 1998",
    "05-Jan-1998", "Jan-05-1998", "1998/01/05", "1998 January 5" and every numeric form; a numeric date with the month
    unsaid is MM/DD (profile.normalize_birthdate: day first only when the first number is over 12). Two-digit years, a
    month and year only, and impossible dates give "". It never reads today's date."""
    s = re.sub(r"(\d)(?:st|nd|rd|th)\b", r"\1", value.lower())
    tokens = re.findall(r"[a-z]+|\d+", re.sub(r"\b(?:the|of|day)\b", " ", s))[:3]
    if len(tokens) < 3:
        return ""
    a, b, c = tokens
    year = month = day = None
    if _month(a) and b.isdigit() and len(b) <= 2 and len(c) == 4 and c.isdigit():          # January 5 1998
        year, month, day = int(c), _month(a), int(b)
    elif a.isdigit() and len(a) <= 2 and _month(b) and len(c) == 4 and c.isdigit():        # 5 January 1998
        year, month, day = int(c), _month(b), int(a)
    elif len(a) == 4 and a.isdigit() and _month(b) and c.isdigit() and len(c) <= 2:        # 1998 January 5
        year, month, day = int(a), _month(b), int(c)
    elif len(a) == 4 and a.isdigit() and b.isdigit() and c.isdigit() and len(b) <= 2 and len(c) <= 2:  # 1998-01-05
        year, month, day = int(a), int(b), int(c)
    elif a.isdigit() and b.isdigit() and len(a) <= 2 and len(b) <= 2 and len(c) == 4 and c.isdigit():  # 01/05/1998
        return normalize_birthdate(f"{a}/{b}/{c}")
    try:
        return dt.date(year, month, day).isoformat() if year and month and day else ""
    except ValueError:
        return ""


def canonical_line(label: str, value: str) -> str:
    """"Label: value"; a Birthday value is written as YYYY-MM-DD when canonical_date reads it."""
    value = value.strip()
    if label == "Birthday" and canonical_date(value):
        value = canonical_date(value)
    return f"{label}: {value}" if value else f"{label}:"


# ------------------------------------------------------------------ stage A: blocks of rows
def _rows(items: list[dict]) -> list[list[dict]]:
    """Items that overlap vertically by half (layout._same_row) are one visual row, read left to right."""
    rows: list[list[dict]] = []
    for item in sorted(items, key=lambda i: ((i["box"][1] + i["box"][3]) / 2, i["box"][0])):
        if rows and _same_row(rows[-1][0], item):  # item 90: the row's first item (no chaining through a tall item)
            rows[-1].append(item)
        else:
            rows.append([item])
    return [sorted(row, key=lambda i: i["box"][0]) for row in rows]


def _sides(items: list[dict], split: float) -> tuple[list[dict], list[dict]]:
    left = [item for item in items if (item["box"][0] + item["box"][2]) / 2 < split]
    return left, [item for item in items if (item["box"][0] + item["box"][2]) / 2 >= split]


def _shares_row(item: dict, others: list[dict]) -> bool:
    return any(_same_row(item, other) for other in others)


def _sidebar_split(items: list[dict], width: float) -> float | None:
    """The x position of a sidebar's edge: the widest empty vertical strip (≥ 2% of the width) with ≥ 3 items on each
    side, each side reaching over ≥ 25% of the height the page's text spans (a half-filled page counts the same as a full
    one). Unlike EXT-01's column test there is no 20% text minimum, so a
    narrow contact sidebar counts. A side made mostly of date ranges (right-aligned job dates, the same DATE_RANGE_RE
    as the years and EXT-07) is not a sidebar."""
    narrow = [item for item in items if item["box"][2] - item["box"][0] < WIDE_ITEM * width]
    spans = sorted((item["box"][0], item["box"][2]) for item in narrow)
    if not spans:
        return None
    merged = [list(spans[0])]
    for start, end in spans[1:]:
        if start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    height = max(item["box"][3] for item in items) - min(item["box"][1] for item in items)
    best = None
    for (_, left_end), (right_start, _) in zip(merged, merged[1:]):
        gap, split = right_start - left_end, (left_end + right_start) / 2
        left, right = _sides(narrow, split)
        if gap < SIDEBAR_GAP * width or min(len(left), len(right)) < SIDEBAR_ITEMS:
            continue
        if any(max(i["box"][3] for i in side) - min(i["box"][1] for i in side) < SIDEBAR_HEIGHT * height
               for side in (left, right)):
            continue
        if any(sum(bool(DATE_RANGE_RE.search(item["text"])) for item in side) >= DATE_COLUMN * len(side)
               for side in (left, right)):
            continue
        if best is None or gap > best[0]:
            best = (gap, split)
    return best[1] if best else None


def _has_date_column(items: list[dict], width: float) -> bool:
    """Item 90: some empty vertical strip (≥ 2% of the width) has, on one side, at least 2 items that are mostly date
    ranges: a table's date column or right-aligned job dates, which belong to the rows beside them."""
    narrow = [item for item in items if item["box"][2] - item["box"][0] < WIDE_ITEM * width]
    spans = sorted((item["box"][0], item["box"][2]) for item in narrow)
    if not spans:
        return False
    merged = [list(spans[0])]
    for start, end in spans[1:]:
        if start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    for (_, left_end), (right_start, _) in zip(merged, merged[1:]):
        if right_start - left_end < SIDEBAR_GAP * width:
            continue
        for side in _sides(narrow, (left_end + right_start) / 2):
            dates = sum(bool(DATE_RANGE_RE.search(item["text"])) for item in side)
            if dates >= 2 and dates >= DATE_COLUMN * len(side):
                return True
    return False


def _is_job_table(items: list[dict], split: float) -> bool:
    """Item 90: at least 2 visual rows that each hold a date range and 2 more items with letters, on both sides of the
    split: a job table (dates | title and company | duties). A sidebar line beside a date never makes 3 items."""
    rows = 0
    for row in _rows(items):
        dates = [item for item in row if DATE_RANGE_RE.search(item["text"])]
        others = [item for item in row if item not in dates and any(c.isalpha() for c in item["text"])]
        left, right = _sides(row, split)
        if dates and len(others) >= 2 and left and right:
            rows += 1
    return rows >= 2


def _is_label_label(text: str) -> bool:
    return label_of(text) is not None and heading_of(text) is None


def _is_label_table(items: list[dict], split: float) -> bool:
    """Half or more of the right side's items sit on a row beside a label of the left side: a label | value table."""
    left, right = _sides(items, split)
    labels = [item for item in left if _is_label_label(item["text"])]
    return bool(right) and sum(_shares_row(item, labels) for item in right) >= LABEL_TABLE * len(right)


def _split(page: dict) -> float | None:
    """The column edge of a page: EXT-01's two columns (pdf_text.find_column_split), else a sidebar; none when the two
    sides are a label | value table (its rows are read across)."""
    items = [item for item in page["items"] if item["text"].strip()]
    if not items:
        return None
    split = _column_split(page)
    if split is not None and (_has_date_column(items, page["width"]) or _is_job_table(items, split)):
        split = None  # item 90: a column of job dates or a job table (dates | title | duties) is read across
    if split is None:
        split = _sidebar_split(items, page["width"])
        if split is not None and _is_job_table(items, split):
            split = None  # item 90: a job table is never a sidebar either
    if split is not None and _is_label_table(items, split):
        return None
    return split


def _page_blocks(page: dict, split: float | None) -> list[tuple[str, list[dict]]]:
    """A page's blocks in EXT-01's reading order (as layout._reading_order): the full-width head, each column (the one
    holding the top-most text first), the full-width tail. Main column and sidebar are never interleaved."""
    items = [item for item in page["items"] if item["text"].strip()]
    if split is None:
        return [("body", items)]
    full = [item for item in items if item["box"][0] < split < item["box"][2]]
    rest = [item for item in items if not item["box"][0] < split < item["box"][2]]
    if not rest:
        return [("body", items)]
    middle = (min(item["box"][1] for item in rest) + max(item["box"][3] for item in rest)) / 2
    head = [item for item in full if (item["box"][1] + item["box"][3]) / 2 < middle]
    tail = [item for item in full if (item["box"][1] + item["box"][3]) / 2 >= middle]
    left, right = _sides(rest, split)
    columns = sorted((("left", left), ("right", right)), key=lambda c: min((i["box"][1] for i in c[1]), default=1e9))
    return [("head", head), *((side, column) for side, column in columns if column), ("tail", tail)]


def pdf_blocks(pages: list[dict]) -> list[dict]:
    """Blocks of rows for a PDF or an image (the layout pages of layout.pdf_page_layout / ocr_page_layout). On page 1
    the head and each column are lead blocks (their lines before their first heading are the header); the tail and the
    blocks of later pages continue the section before them, as a page break does. Item 90: each block also says its
    page and its column ("left" / "right", or None for a one-column page, a head or a tail), so EXT-08 can continue a
    section in the same column."""
    blocks = []
    for number, page in enumerate(pages):
        for kind, items in _page_blocks(page, _split(page)):
            if items:
                blocks.append({"rows": _rows(items), "lead": number == 0 and kind != "tail", "page": number,
                               "column": kind if kind in ("left", "right") else None})
    return blocks


def _clean(line: str) -> str:
    return strip_icons(join_letter_spaced(line.strip())).strip()


def _is_label_row(texts: list[str]) -> bool:
    words = [text for text in texts if _has_alnum(text)]
    return bool(words) and (_is_label_label(words[0]) or words[0].endswith(":")
                            or any(text.strip() == ":" for text in texts))


def docx_blocks(rows: list[list[list[str]]]) -> list[dict]:
    """Blocks of rows for a Word file (docx_text.docx_rows). A paragraph is a row of one item, and so is each line of a
    table row with ONE cell (a 1 x 1 box around a section: its heading is found and its labels read like any line); a
    table row of labels and values, or of one-line cells, is one row of items (a value cell of several paragraphs stays
    one item); any other table row is a layout table: each cell is its own block. A block is a lead block while no
    heading has been seen."""
    blocks: list[dict] = []
    run: list[list[dict]] = []
    run_lead, seen = True, False
    for cells in rows:
        cells = [[_clean(line) for line in cell if _clean(line)] for cell in cells]
        texts = ["\n".join(cell) for cell in cells]
        if len(cells) == 1:
            for line in cells[0]:
                if not run:
                    run_lead = not seen
                run.append([{"text": line}])
                seen = seen or heading_of(line) is not None
            continue
        if _is_label_row(texts) or all(len(cell) <= 1 for cell in cells):
            row = [{"text": text} for text in texts if text]
            if not row:
                continue
            if not run:
                run_lead = not seen
            run.append(row)
            seen = seen or (len(row) == 1 and heading_of(row[0]["text"]) is not None)
            continue
        if run:
            blocks.append({"rows": run, "lead": run_lead})
            run = []
        lead = not seen
        for cell in cells:
            if cell:
                blocks.append({"rows": [[{"text": line}] for line in cell], "lead": lead})
                seen = seen or any(heading_of(line) for line in cell)
    if run:
        blocks.append({"rows": run, "lead": run_lead})
    return blocks


# ------------------------------------------------------------------ stage B: the scope, then the canonical text
def _paragraphs(value: str) -> str:
    """A value cell of several paragraphs on one line: "Lot 8, Brgy. Malanday" + "Valenzuela City" -> "..., ..."."""
    parts = [part.strip() for part in value.split("\n") if part.strip()]
    return "".join(part if i == 0 else (" " if parts[i - 1].endswith(",") else ", ") + part
                   for i, part in enumerate(parts))


def _plain_entry(text: str) -> dict:
    """One line of the applicant's details: "Label: value" (the label rewritten only when it is a whole known label),
    a label alone, or a plain line."""
    if match := re.match(r"^([^:]{1,40}?)\s*:\s*(.*)$", text):
        label = label_of(match[1])
        if label:
            return {"label": label, "value": _paragraphs(match[2])}
    label = label_of(text)
    if label and heading_of(text) is None:
        return {"label": label, "value": ""}
    return {"label": None, "value": text}


def _row_entries(row: list[dict]) -> list[dict]:
    """A row of the applicant's details as entries. A label item and the next item to its right (":" cells skipped)
    are one "Label: value"; the label is rewritten only when it is a whole known label, else kept as written (a ":" cell
    or a trailing ":" still marks it a label: "Contact Person | : | Maria Santos" -> "Contact Person: Maria Santos")."""
    entries, k = [], 0
    while k < len(row):
        text = row[k]["text"].strip()
        nxt, colon = k + 1, text.endswith(":")
        while nxt < len(row) and not _has_alnum(row[nxt]["text"]):
            colon = colon or ":" in row[nxt]["text"]
            nxt += 1
        label = label_of(text)
        value = row[nxt]["text"] if nxt < len(row) else ""
        if (_has_alnum(text) and value and (label or colon) and ":" not in text.rstrip(" :")
                and label_of(value) is None and heading_of(value) is None):
            entries.append({"label": label or text.rstrip(" :"), "value": _paragraphs(row[nxt]["text"])})
            k = nxt + 1
            continue
        if _has_alnum(text):
            entries.append(_plain_entry(text))
        k += 1
    return entries


def _address_parts(text: str) -> int:
    parsed = _parse_address_line(text, labeled=True)
    return 0 if parsed is None else sum(bool(parsed[key]) for key in ("barangay", "city", "province", "zip_code"))


def _continues(label: str, value: str, joined: str) -> bool:
    """A wrapped value: an address continues while the joined line names more parts (barangay, city, province, ZIP)
    than the line alone; a birthday continues when only the joined text is a date."""
    if label in ADDRESS_LABELS:
        return _address_parts(joined) > _address_parts(value)
    if label == "Birthday":
        return not canonical_date(value) and bool(canonical_date(joined))
    return False


def _lone_value(entries: list[dict]) -> bool:
    """A row holding one plain line that is not a phone or an email: a value written under its label, or a wrap."""
    if len(entries) != 1 or entries[0]["label"] is not None:
        return False
    value = entries[0]["value"]
    return not (re.search(EMAIL_PATTERN, value) or _has_phone(value))


def _line(entry: dict) -> str:
    if entry["label"] is None:
        return entry["value"]
    if entry["label"] in {name for name, _ in LABELS}:
        return canonical_line(entry["label"], entry["value"])
    return f"{entry['label']}: {entry['value']}" if entry["value"] else f"{entry['label']}:"


def _personal_lines(rows: list[list[dict]]) -> list[str]:
    """The applicant's details as clean lines: pairs, a label with its value on the next row, wrapped values joined."""
    by_row = [_row_entries(row) for row in rows]
    lines, i = [], 0
    while i < len(by_row):
        entries = by_row[i]
        i += 1
        if not entries:
            continue
        *done, last = entries
        lines.extend(_line(entry) for entry in done)
        if last["label"] and not last["value"] and i < len(by_row) and _lone_value(by_row[i]):
            last = {**last, "value": by_row[i][0]["value"]}                       # stacked: "Sex" / "Male"
            i += 1
        wraps = 0
        while last["label"] and last["value"] and wraps < MAX_WRAPS and i < len(by_row) and _lone_value(by_row[i]):
            joined = f"{last['value']} {by_row[i][0]['value']}"
            if not _continues(last["label"], last["value"], joined):
                break
            last, i, wraps = {**last, "value": joined}, i + 1, wraps + 1
        lines.append(_line(last))
    return lines


def _as_written(rows: list[list[dict]]) -> list[str]:
    return [line for row in rows for item in row for line in item["text"].split("\n") if line.strip()]


def canonical_text(blocks: list[dict]) -> str:
    """The canonical text: the header, then every canonical heading in a fixed order with its lines, References last.
    A row of one item that is a heading starts a section; a lead block starts in the header."""
    groups: dict[str, list[str]] = {"": [], **{name: [] for name, _ in HEADINGS}}
    section = ""
    for block in blocks:
        if block["lead"]:
            section = ""
        run: list[list[dict]] = []
        for row in block["rows"]:
            heading = heading_of(row[0]["text"]) if len(row) == 1 else None
            if heading:
                groups[section].extend(_personal_lines(run) if section in PERSONAL_SCOPE else _as_written(run))
                run, section = [], heading
                continue
            run.append(row)
        groups[section].extend(_personal_lines(run) if section in PERSONAL_SCOPE else _as_written(run))
    lines = list(groups[""])
    for name, _ in HEADINGS:
        if groups[name]:
            lines += [name, *groups[name]]
    return normalize_whitespace("\n".join(lines))


def normalize_pages(pages: list[dict]) -> str:
    """The canonical text of a PDF or an image, from the layout pages Part B already built (no second OCR)."""
    return canonical_text(pdf_blocks(pages))


def normalize_docx(data: bytes) -> str:
    """The canonical text of a Word file."""
    return canonical_text(docx_blocks(docx_rows(data)))
