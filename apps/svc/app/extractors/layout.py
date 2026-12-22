"""Layout hints for the personal fields only (item 83 Part B, Dec 16, 2026).

Real-world resumes (Canva / online templates, Word templates, JobStreet exports, phone photos) often put the name in a
big font beside a sidebar, write every letter of it apart, place a label and its value in two separate text boxes, or
put icons in front of the contact details. The plain text read for the matching (EXT-01 / EXT-05 / EXT-06) loses that
layout, so the auto-fill twisted the name and lost the birthday, phone or address.

This module reads the layout once more, only for the profile card (EXT-04):
  * the name = the largest-font line(s) in the top part of page 1 that pass the name rules (not a title, heading,
    label, address, contact line or job title), and only when that font is clearly larger than the body text;
  * a label and the value on the same visual row ("Birthday" | "May 1, 1998") are paired as "Birthday: May 1, 1998",
    only where the applicant's own details are (before the first section heading, or under a Personal Information
    heading): never under References, Experience, Education or any other heading;
  * icon glyphs and decorative bullets are removed, letter-spaced words are joined ("J U A N" -> "JUAN"), and a contact
    line of several items ("0917 ... · a@b.com · Pasig City") is read one item per line.
The hints are never returned by /extract, never stored and never logged. The text, sections, work history and scores
of the matching never read them (they are computed before and apart from this module).
"""
from __future__ import annotations

import re
from statistics import median

from app.extractors.pdf_text import find_column_split
from app.extractors.regex import (
    EMAIL_PATTERN, HEADER_STOP_PATTERN, JOB_WORDS, REFERENCES_PATTERN, _has_phone, _is_label, _is_name_candidate,
    _name_tokens,
)
from app.extractors.sections import _heading_name

TOP_SHARE = 0.35          # the name is looked for in the top 35% of page 1
DOCX_TOP_LINES = 12       # ... or in the first 12 lines of a Word file (it has no fixed pages)
NAME_SIZE_RATIO = 1.25    # the name's font is at least 1.25 × the body text's
SAME_SIZE = 0.10          # two lines within 10% of the name's size are both name lines (a name on two lines)
ITEM_GAP = 2.0            # a horizontal gap wider than 2 × the font size separates two items on one row
PAIR_GAP = 0.45           # a label's value starts within 45% of the page width to its right
SPACE_GAP = 0.15          # a gap wider than 0.15 × the font size between two glyphs is a space
WORD_GAP = (1.8, 0.25)    # letter-spaced text: a word ends where the gap > max(1.8 × median gap, median + 0.25 × size)

# Private-use icons (icon fonts, both private-use areas), the replacement character, control characters (not tab or new
# line), the middle dot and the bullet, arrows, technical symbols, box drawing / block / geometric shapes / misc symbols
# / dingbats, more arrows and symbols, emoji, and the emoji variation selector. Every character is written as an escape.
ICON_PATTERN = re.compile(
    "["
    "\U0000e000-\U0000f8ff\U000f0000-\U0010ffff"   # private use
    "\U0000fffd"                                    # replacement character
    "\x00-\x08\x0b-\x1f\x7f"                        # control characters
    "\xb7\U00002022"                                # middle dot, bullet
    "\U00002190-\U000021ff\U00002300-\U000023ff"    # arrows, technical symbols
    "\U00002500-\U000027bf\U00002b00-\U00002bff"    # box drawing ... dingbats, more arrows and symbols
    "\U0001f000-\U0001faff"                         # emoji
    "\U0000fe0f"                                    # emoji variation selector
    "]"
)
_LETTER = re.compile(r"[^\W\d_]\.?|\.")


# ------------------------------------------------------------------ text cleanup (every source)
def strip_icons(line: str) -> str:
    """Icons and bullets removed at the start and end of a line; between two items they become " | "."""
    if not ICON_PATTERN.search(line):
        return line
    line = ICON_PATTERN.sub(" | ", line)
    return re.sub(r"(?:\s*\|\s*)+", " | ", line).strip(" |")


def _is_letter_spaced(words: list[str]) -> bool:
    return len(words) >= 3 and all(_LETTER.fullmatch(word) for word in words)


def join_letter_spaced(line: str) -> str:
    """"J U A N  D E L A  C R U Z" -> "JUAN DELA CRUZ" (two or more spaces end a word); "J U A N" -> "JUAN"."""
    if not _is_letter_spaced(line.split()):
        return line
    return " ".join(part.replace(" ", "") for part in re.split(r"\s{2,}", line.strip()))


def split_contact_items(line: str) -> list[str]:
    """A contact line holding a phone or an email, read one item per line at " | " (icons and bullets became " | ")."""
    if " | " not in line and "|" not in line:
        return [line]
    if not (re.search(EMAIL_PATTERN, line) or _has_phone(line)):
        return [line]
    return [part.strip() for part in line.split("|") if part.strip()]


def profile_text(text: str, hints: dict | None = None) -> str:
    """The text the profile card reads (EXT-04): the layout name, the paired labels, then every line cleaned
    (icons removed, letter-spacing joined, contact items one per line; a line of punctuation only, like a ":" table
    cell, dropped). The matching never reads this text."""
    lines: list[str] = []
    for raw in text.splitlines():
        line = join_letter_spaced(strip_icons(raw).strip())
        if raw.strip() and not any(character.isalnum() for character in line):
            continue
        lines.extend(split_contact_items(line))
    hints = hints or {}
    return "\n".join([*hints.get("name", []), *hints.get("pairs", []), *lines])


# ------------------------------------------------------------------ items: text placed on the page
def _text_of(pieces: list[dict], words: bool) -> str:
    """The text of one item from its pieces (glyphs of a PDF, or words of OCR), left to right. Letter-spaced pieces
    are rebuilt into words by their gaps."""
    gaps = [b["box"][0] - a["box"][2] for a, b in zip(pieces, pieces[1:])]
    size = median(piece["size"] for piece in pieces)
    parts = [pieces[0]["text"]]
    for gap, piece in zip(gaps, pieces[1:]):
        parts.append((" " if words or gap > SPACE_GAP * size else "") + piece["text"])
    text = "".join(parts)
    if not _is_letter_spaced(text.split()) or not gaps:
        return text
    typical = median(gaps)
    limit = max(WORD_GAP[0] * typical, typical + WORD_GAP[1] * size)
    rebuilt = [pieces[0]["text"]]
    for gap, piece in zip(gaps, pieces[1:]):
        rebuilt.append((" " if gap > limit else "") + piece["text"])
    return "".join(rebuilt)


def items_from_pieces(pieces: list[dict], words: bool = False) -> list[dict]:
    """Pieces {text, box (x0, y0, x1, y1), size} -> items {text, box, size}: pieces whose boxes overlap vertically by
    half are one visual row; a row is cut where the horizontal gap is wider than ITEM_GAP × the font size.
    Item 90: a piece joins a row only when it overlaps the row's FIRST piece, so a taller line of another column can no
    longer chain two lines of one column into one row."""
    rows: list[list[dict]] = []
    for piece in sorted(pieces, key=lambda p: ((p["box"][1] + p["box"][3]) / 2, p["box"][0])):
        if rows and _same_row(rows[-1][0], piece):
            rows[-1].append(piece)
        else:
            rows.append([piece])
    items = []
    for row in rows:
        row.sort(key=lambda p: p["box"][0])
        group = [row[0]]
        row_items = []
        for piece in row[1:]:
            if piece["box"][0] - group[-1]["box"][2] > ITEM_GAP * max(piece["size"], group[-1]["size"]):
                row_items.append(_item(group, words))
                group = []
            group.append(piece)
        row_items.append(_item(group, words))
        for icon, item in zip(row_items, row_items[1:]):
            if icon.get("bullet") and not icon["text"].strip():
                item["bullet"] = True                  # a bullet glyph placed apart (a tab) marks the text after it
        items.extend(row_items)
    return [item for item in items if item["text"].strip()]


def starts_with_icon(text: str) -> bool:
    """Stop 2b: the first visible character is a bullet or an icon glyph (ICON_PATTERN: "•", "●", "▪", "◦", "➢",
    "✓", "·", a private-use Word / Canva bullet, ...). strip_icons removes it from the text; the item keeps the fact."""
    stripped = text.lstrip()
    return bool(stripped) and bool(ICON_PATTERN.match(stripped))


def _item(pieces: list[dict], words: bool) -> dict:
    box = (min(p["box"][0] for p in pieces), min(p["box"][1] for p in pieces),
           max(p["box"][2] for p in pieces), max(p["box"][3] for p in pieces))
    raw = _text_of(pieces, words)
    text = strip_icons(raw).strip()
    sizes = [p["size"] for p in pieces]
    item = {"text": text, "box": box, "size": median(sizes) if words else max(sizes)}  # OCR: word heights vary
    if "block" in pieces[0]:
        item["block"] = pieces[0]["block"]
    if starts_with_icon(raw):
        item["bullet"] = True                          # EXT-08 writes one bullet mark (outside the header)
    return item


def _same_row(a: dict, b: dict) -> bool:
    top, bottom = max(a["box"][1], b["box"][1]), min(a["box"][3], b["box"][3])
    smaller = min(a["box"][3] - a["box"][1], b["box"][3] - b["box"][1])
    return smaller > 0 and bottom - top >= 0.5 * smaller


def pdf_page_layout(page) -> dict:
    """A text PDF page as items, from PyMuPDF's glyph boxes (get_text "rawdict"); horizontal text only."""
    pieces = []
    for number, block in enumerate(page.get_text("rawdict")["blocks"]):
        for line in block.get("lines", []):
            if abs(line["dir"][1]) > 0.01:  # vertical or rotated text
                continue
            for span in line["spans"]:
                for glyph in span["chars"]:
                    if glyph["c"].strip():
                        pieces.append({"text": glyph["c"], "box": tuple(glyph["bbox"]), "size": span["size"],
                                       "block": number})  # item 90: the PDF text block (EXT-08's interleaving check)
    return {"width": page.rect.width, "height": page.rect.height, "items": items_from_pieces(pieces)}


def ocr_page_layout(width: int, height: int, words: list[dict]) -> dict:
    """An OCR'd page as items, from Tesseract's word boxes (size = the word's height in pixels)."""
    return {"width": width, "height": height, "items": items_from_pieces(words, words=True)}


# ------------------------------------------------------------------ hints
def _is_name_line(text: str) -> bool:
    tokens, _ = _name_tokens(text)
    return (_is_name_candidate(text) and not _is_label(text)
            and not any(token.lower().rstrip(".") in JOB_WORDS for token in tokens))


def _body_size(items: list[dict]) -> float:
    """The font size most of the text is written in (median over characters)."""
    sizes = sorted((item["size"], len(item["text"])) for item in items)
    half, seen = sum(count for _, count in sizes) / 2, 0
    for size, count in sizes:
        seen += count
        if seen >= half:
            return size
    return 0.0


def _name(candidates: list[dict], body: float, stacked) -> list[str]:
    """The largest-font name line in reading order, with the line right below it when that one is the same size (a
    name on two lines: "JOSE MARI L." / "AQUINO"); [] when no name line is clearly larger than the body text."""
    good = [item for item in candidates if _is_name_line(item["text"])]
    if not good or not body:
        return []
    biggest = max(item["size"] for item in good)
    if biggest < NAME_SIZE_RATIO * body:
        return []
    top = [item for item in good if item["size"] >= biggest * (1 - SAME_SIZE)]
    name = top[0]["text"]
    if len(top) > 1 and stacked(top[0], top[1]):
        joined = name + " " + top[1]["text"]
        if len(_name_tokens(joined)[0]) <= 6:
            name = joined
    return [name]


def _by_position(item: dict) -> tuple:
    return item["box"][1], item["box"][0]


def _column_split(page: dict) -> float | None:
    """The x position between two reading columns (pdf_text.find_column_split, EXT-01's own test), or None."""
    return find_column_split([(*item["box"], item["text"]) for item in page["items"]], page["width"])


def _left_of(item: dict, split: float) -> bool:
    return (item["box"][0] + item["box"][2]) / 2 < split


def _stops_header(text: str) -> bool:
    return bool(re.match(HEADER_STOP_PATTERN, text) or re.match(REFERENCES_PATTERN, text))


def _is_heading(text: str) -> bool:
    return bool(_heading_name(text)) or _stops_header(text)


def _ends_own_details(text: str) -> bool:
    """A heading after which the lines are not the applicant's details (Experience, Education, Skills, References, ...);
    a Personal Information heading and a summary / objective heading (still the header, as in Part A) are not."""
    return _stops_header(text) or _heading_name(text) not in (None, "personal", "summary")


def _reading_order(items: list[dict], split: float | None) -> list[dict]:
    """A page's items in the order EXT-01 reads its text: a two-column page column by column (the same split as
    pdf_text.find_column_split, so a heading stays with its own column), else top to bottom."""
    if split is None:
        return sorted(items, key=_by_position)
    full = [item for item in items if item["box"][0] < split < item["box"][2]]  # across both columns
    rest = [item for item in items if not item["box"][0] < split < item["box"][2]]
    middle = (min(item["box"][1] for item in rest) + max(item["box"][3] for item in rest)) / 2
    head = [item for item in full if (item["box"][1] + item["box"][3]) / 2 < middle]
    tail = [item for item in full if (item["box"][1] + item["box"][3]) / 2 >= middle]
    left = sorted((item for item in rest if _left_of(item, split)), key=_by_position)
    right = sorted((item for item in rest if not _left_of(item, split)), key=_by_position)
    columns = sorted((column for column in (left, right) if column), key=lambda column: column[0]["box"][1])
    body = [item for column in columns for item in column]
    return sorted(head, key=_by_position) + body + sorted(tail, key=_by_position)


def _personal_scope(pages: list[dict]) -> list[list[dict]]:
    """For each page, its items that hold the applicant's own details: the scope Part A reads the personal fields in
    (regex._personal_lines). That is every item before the first section heading (HEADER_STOP_PATTERN: Experience,
    Education, Skills, Trainings, References, ...), plus the items under a Personal Information / Details / Data /
    Bio-data heading on any page. Never the items under References / Character References or any other heading. The
    pages are walked in reading order; a heading carries over to the next page."""
    in_header, section, scoped = True, None, []
    for page in pages:
        own = []
        for item in _reading_order(page["items"], _column_split(page)):
            text = item["text"].strip()
            if _is_heading(text):
                in_header = in_header and not _stops_header(text)
                section = _heading_name(text)
                continue
            if in_header or section == "personal":
                own.append(item)
        scoped.append(own)
    return scoped


def _value_column_is_own(value: dict, items: list[dict], split: float) -> bool:
    """A value in the other reading column belongs to the applicant only when the nearest heading above it in its own
    column (if any) does not end the applicant's details: a column of values has no heading of its own, while the Work
    Experience column beside a sidebar has one."""
    above = [item for item in items if item is not value and _left_of(item, split) == _left_of(value, split)
             and item["box"][3] <= value["box"][1] + 0.5 and _is_heading(item["text"].strip())]
    if not above:
        return True
    return not _ends_own_details(max(above, key=lambda item: item["box"][3])["text"].strip())


def _pairs(own: list[dict], items: list[dict], width: float, split: float | None) -> list[str]:
    """"Label: value" for every known label among the applicant's own items whose value is the next item to its right
    on the same visual row. The value is never a label or a heading, and never a line of another column under its own
    Experience / Education / References heading (a sidebar label beside the Work Experience column)."""
    pairs = []
    for item in own:
        if not _is_label(item["text"]):
            continue
        right = [other for other in items if other is not item and _same_row(item, other)
                 and 0 <= other["box"][0] - item["box"][2] < PAIR_GAP * width]
        if not right:
            continue
        value = min(right, key=lambda other: other["box"][0])
        text = value["text"]
        if _is_label(text) or _is_heading(text.strip()) or not any(character.isalnum() for character in text):
            continue
        across = split is not None and _left_of(item, split) != _left_of(value, split)
        if across and not _value_column_is_own(value, items, split):
            continue
        pairs.append(f"{item['text'].rstrip(' :')}: {text}")
    return pairs


def _stacked_on_page(upper: dict, lower: dict) -> bool:
    gap = lower["box"][1] - upper["box"][3]
    overlap = min(upper["box"][2], lower["box"][2]) - max(upper["box"][0], lower["box"][0])
    return -0.5 * upper["size"] < gap < upper["size"] and overlap > 0


def page_hints(pages: list[dict]) -> dict:
    """Hints from the pages of a PDF or an image, page 1 first: the name from page 1; label pairs only where the
    applicant's own details are (_personal_scope), on any page."""
    if not pages:
        return {}
    first = pages[0]
    reading = sorted(first["items"], key=_by_position)
    top = [item for item in reading if item["box"][1] < TOP_SHARE * first["height"]]
    return {
        "name": _name(top, _body_size(first["items"]), _stacked_on_page),
        "pairs": [pair for page, own in zip(pages, _personal_scope(pages))
                  for pair in _pairs(own, page["items"], page["width"], _column_split(page))],
    }


def docx_hints(entries: list[tuple[str, float]]) -> dict:
    """Hints from a Word file's lines (text as written, font size in points): the name only (no positions)."""
    items = [{"text": strip_icons(join_letter_spaced(text.strip())).strip(), "size": size, "index": i}
             for i, (text, size) in enumerate(entries)]
    items = [item for item in items if item["text"]]
    return {
        "name": _name(items[:DOCX_TOP_LINES], _body_size(items), lambda a, b: b["index"] == a["index"] + 1),
        "pairs": [],
    }
