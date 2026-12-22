"""EXT-08: the matching sections from the canonical text (item 83 Part C, Phase 2 = item 90, Dec 22, 2026).

NORMALIZE (normalize.py) already cuts every page into blocks (a sidebar and the main column apart) and each block into
visual rows. Here those blocks give the sections the matching reads (skills, experience, ...), instead of the reader's
text, whose order mixes a sidebar into the main column. Every line stays exactly as read; a heading line only decides
the section ("Career history" -> WORK EXPERIENCE -> experience), and a job row ("Store Crew" ... "Mar 2021 - Feb 2024"
on one visual row) is written as its job line, then its dates on their own line.

Nothing may be lost: the canonical reading is used only when it holds every word and every other visible character of
the reader's text the same number of times (rawText; a DOCX table nested in a cell, which EXT-06 reads twice, is the
listed exception) and no row mixes two columns of text. Otherwise, or on any error, the sections come from the
reader's text as before.

Then, on both readings (owner rules, Dec 22, 2026): internship / OJT / practicum entries listed under Education or
another section move to the experience section (work immersion never does), and the Skills lines are split into one
skill each (" | ", "·", "•"; a generic category label dropped).

Stop 2b (owner review, Dec 22, 2026): NORMALIZE's items lose their bullet glyphs (strip_icons), so a line whose first
glyph was a bullet gets one "• " back here, which EXT-07 and the internship move read as a duty line; the personal text
(Phase 1) is unchanged. Rows of references or skills set side by side are no unclear columns, and a one-column page 2
continues the main column of page 1.
"""
from __future__ import annotations

import logging
import re
from collections import Counter

from app.cleaners.text import normalize_whitespace
from app.extractors import normalize as nz
from app.extractors.docx_text import (W, _block_entries, _first_header_part, _open, _paragraph_parts, _parse,
                                      _read_part)
from app.extractors.layout import ICON_PATTERN, join_letter_spaced, starts_with_icon, strip_icons
from app.extractors.sections import _heading_name, is_entry_title
from app.extractors.work_history import _HOURS_RE, _is_bullet, company_then_dates, find_date, internship_entry
from app.extractors.work_words import (IMMERSION_HEADINGS, INTERNSHIP_HEADINGS, SKILL_LABELS, SKILL_LEADS,
                                       names_immersion)
from app.standardizers.resume import standardize_text

logger = logging.getLogger(__name__)

# The canonical headings EXT-08 writes (Phase 1's list, + item 90's internship and work immersion headings).
_EXTRA = [("WORK EXPERIENCE", INTERNSHIP_HEADINGS), ("WORK IMMERSION", IMMERSION_HEADINGS)]
_HEADING_RES = [(name, re.compile(r"(?i)^(?:" + pattern + r")$")) for name, pattern in _EXTRA + nz.HEADINGS]
_SECTION_OF = {name: _heading_name(name) for name, _ in _EXTRA + nz.HEADINGS}   # WORK EXPERIENCE -> experience, ...
INTERNSHIP_FROM = ("education", "other")          # where an internship entry is moved out of (Trainings = other)
_NOT_CHECKED = re.compile(r"\s|\|")               # whitespace and "|" (an icon or a job row's joiner)
_SKILL_SPLIT = re.compile(r"\s*(?:\s\|\s|·|•)\s*")
_NO_BULLET_MARK = ("header", "personal")         # contact icons are no bullets
_SKILL_LABEL = re.compile(r"^(?P<label>[^:,;\d]{2,40}):\s*(?P<rest>\S.*)$")
# "• Proficient in: Excel" -> "Excel" (a bullet mark, then a lead; Stop 2b)
_SKILL_LEAD = re.compile(r"(?i)^(?:[•·]\s*)?(?:(?:" + "|".join(re.escape(lead) for lead in SKILL_LEADS)
                         + r")\b\s*:?\s*(?=\S))?")


def _generic(label: str) -> bool:
    """A label made only of generic words ("Computer Skills", "Software Tools", "Basic Computer Applications")."""
    words = re.findall(r"[^\W\d_]+|&", label.lower())
    return bool(words) and all(word in SKILL_LABELS or word in ("skill", "skills", "and", "&") for word in words)


def section_heading(text: str) -> str | None:
    """The canonical heading of a line that stands alone, else None (the shape test of normalize.heading_of)."""
    stripped = text.strip()
    if not stripped or len(stripped) > 40:
        return None
    core = re.sub(r"\s+", " ", re.sub(r"^[^\w]+|[^\w]+$", "", stripped))
    return next((name for name, pattern in _HEADING_RES if pattern.match(core)), None)


def _heading_here(text: str, next_text: str | None) -> str | None:
    heading = section_heading(text)
    if heading and is_entry_title(text, next_text):
        return None                                   # "OJT" / "Jan 2024 - Mar 2024": a job line, not a heading
    return heading


def _item_lines(item: dict) -> list[str]:
    return [line for line in item["text"].split("\n") if line.strip()]


# VERA-ALGO[EXT-08] BEGIN Sections from the canonical text (nothing lost, else the reader's text)
# Rule: walk NORMALIZE's blocks in reading order, every line as read; a heading row starts its canonical section; a block without a heading continues the last section of the SAME column (main after main, sidebar after sidebar; page 1's blocks start in the header; a one-column page after two columns continues the main column, the one with more text); a row of one date item and other items is written as its first item, then the dates, then the rest; a line whose first glyph was a bullet (a Word bulleted list too) keeps one bullet mark "• " (not in the header or the contact details); used only when Counter(words + other visible characters, icons and bullets aside) of this text == that of rawText − the DOCX nested-table copy and no row mixes two multi-line PDF text blocks (except under REFERENCES / SKILLS when those blocks hold no date and no other heading), else the sections of rawText (as before); then (both readings) internship entries move to experience and Skills lines are split into one skill each (generic labels and leads dropped)   Ref: docs/ALGORITHM.md §4 EXT-08
def _main_column(blocks: list[dict], page) -> str | None:
    """The column of a page holding more text (the main column, not the sidebar), or None for a one-column page."""
    sizes: dict = {}
    for block in blocks:
        if block.get("page") == page and block.get("column") is not None:
            sizes[block["column"]] = sizes.get(block["column"], 0) + sum(
                len(item["text"]) for row in block["rows"] for item in row)
    return max(sizes, key=sizes.get) if sizes else None


def section_lines(blocks: list[dict], row_sections: dict | None = None) -> list[tuple[str, str, bool]]:
    """(section, line, is a heading line) for every line of the blocks, in reading order. A line whose first glyph
    was a bullet keeps one bullet mark ("• ", outside the header and the contact details). row_sections, when given,
    gets the section of every row (id(row) -> section)."""
    out: list[tuple[str, str, bool]] = []
    current, by_column, last_page = "header", {}, None
    for block in blocks:
        column, page = block.get("column"), block.get("page")
        if block["lead"]:
            current = "header"
        elif column is not None and column in by_column:
            current = by_column[column]               # page 2's sidebar continues page 1's sidebar, and so on
        elif column is None and page != last_page and last_page is not None:
            main = _main_column(blocks, last_page)    # a one-column page after two columns continues the main one
            current = by_column.get(main, current)
        last_page = page
        rows = block["rows"]
        for r, row in enumerate(rows):
            texts = [line for item in row for line in _item_lines(item)]
            if not texts:
                continue
            next_text = next((line for later in rows[r + 1:] for item in later for line in _item_lines(item)), None)
            heading = _heading_here(texts[0], next_text) if len(texts) == 1 else None
            if heading:
                current = _SECTION_OF[heading]
                out.append((current, texts[0], True))  # the heading as written (the check compares the text read)
                if row_sections is not None:
                    row_sections[id(row)] = current
                continue
            if row_sections is not None:
                row_sections[id(row)] = current
            dates = [k for k, item in enumerate(row) if is_date_row_item(item["text"])]
            words = [k for k, item in enumerate(row) if k not in dates and any(c.isalpha() for c in item["text"])]
            if len(row) > 1 and len(dates) == 1 and words:
                first, date = words[0], dates[0]
                head = _item_lines(row[first])
                # the job line, then its dates on their own line (a bare date line is no matching phrase, MAT-01),
                # then the row's other items: whatever order the file stored them in
                out.append((current, head[0], False))
                out.append((current, row[date]["text"].strip(), False))
                out.extend((current, line, False) for line in head[1:])
                for k, item in enumerate(row):
                    if k not in (first, date):
                        out.extend((current, line, False) for line in _item_lines(item))
                continue
            for item in row:
                for k, line in enumerate(_item_lines(item)):
                    mark = (k == 0 and item.get("bullet") and current not in _NO_BULLET_MARK
                            and not is_date_row_item(line))
                    out.append((current, f"• {line}" if mark else line, False))
        if column is not None:
            by_column[column] = current
    return out


def is_date_row_item(text: str) -> bool:
    found = find_date(text.strip())
    return bool(found) and found[0] == 0 and found[1] == len(text.strip())


def _visible(line: str) -> tuple[list[str], list[str]]:
    """(words, other visible characters) of a line: icons, whitespace and "|" are not compared (NORMALIZE turns an
    icon into " | " on purpose)."""
    line = join_letter_spaced(line.strip())
    words = re.findall(r"[^\W_]+", ICON_PATTERN.sub(" ", line))
    symbols = [c for c in ICON_PATTERN.sub("", line) if not c.isalnum() and not _NOT_CHECKED.match(c)]
    return words, symbols


def _count(lines: list[str]) -> tuple[Counter, Counter]:
    words, symbols = Counter(), Counter()
    for line in lines:
        w, s = _visible(line)
        words.update(w)
        symbols.update(s)
    return words, symbols


def _raw_lines(raw_text: str) -> list[str]:
    """The reader's lines (heading lines too: both sides are compared as read)."""
    return [line for line in raw_text.splitlines() if line.strip()]


def nothing_lost(raw_text: str, lines: list[tuple[str, str, bool]], blocks: list[dict], docx: bool) -> dict:
    """The check: every word and other visible character of rawText is in the section text the same number of times.
    A DOCX table nested in a cell is read twice by EXT-06: those extra lines (also in the blocks) are taken off first.
    Letter-spaced words rebuilt by NORMALIZE ("J U A N" -> "JUAN") are compared letter by letter.
    -> {"ok": bool, "nested": number of lines read twice, "reason": ...}"""
    raw = _raw_lines(raw_text)
    nested: list[str] = []
    if docx:
        cleaned = Counter(strip_icons(join_letter_spaced(line.strip())).strip() for line in raw)
        in_blocks = Counter(line.strip() for block in blocks for row in block["rows"] for item in row
                            for line in _item_lines(item))
        nested = [line for line, n in (cleaned - in_blocks).items() if in_blocks[line] for _ in range(n)]
    raw_words, raw_symbols = _count(raw)
    nested_words, nested_symbols = _count(nested)
    raw_words, raw_symbols = raw_words - nested_words, raw_symbols - nested_symbols
    new_words, new_symbols = _count([line for _, line, _ in lines])
    if raw_symbols != new_symbols:
        return {"ok": False, "nested": len(nested), "reason": "characters differ"}
    if raw_words != new_words:
        lost, added = raw_words - new_words, new_words - raw_words
        letters = sorted("".join(w * n for w, n in lost.items())) == sorted("".join(w * n for w, n in added.items()))
        if not (letters and all(len(w) == 1 for w in lost)):
            return {"ok": False, "nested": len(nested), "reason": "words differ"}
    return {"ok": True, "nested": len(nested), "reason": ""}


MULTI_LINE = 3   # a text block of at least 3 lines is a column of text (a sidebar, a main column)


SIDE_BY_SIDE = ("references", "skills")   # sections whose entries are often set side by side (Stop 2b)


def _side_by_side(items: list[dict], section: str | None) -> bool:
    """Stop 2b (owner): rows mixing two text blocks under REFERENCES or SKILLS are fine (references side by side, skills
    in 2–3 columns) when those blocks hold no date range and no other section heading."""
    if section not in SIDE_BY_SIDE:
        return False
    for item in items:
        for line in _item_lines(item):
            heading = section_heading(line)
            if find_date(line) is not None or (heading and _SECTION_OF[heading] != section):
                return False
    return True


def interleaved(blocks: list[dict], row_sections: dict | None = None) -> bool:
    """Columns NORMALIZE could not separate: a row whose neighbouring items come from two different text blocks (a
    PDF's text blocks, or Tesseract's blocks on a scan) of at least 3 lines each (a sidebar and the main column read
    across), unless the left one is a label (a label | value table), either is a date item (a job row), either has no
    letters (a ":" column), or the row is under REFERENCES / SKILLS with no dates or other heading in either block
    (_side_by_side). The word check cannot see this (no word is lost), so the reader's text, which keeps each text
    block together, is used instead. A DOCX carries no text blocks."""
    items_of: dict = {}
    for block in blocks:
        for row in block["rows"]:
            for item in row:
                if "block" in item:
                    items_of.setdefault((block.get("page"), item["block"]), []).append(item)
    row_sections = row_sections or {}
    for block in blocks:
        page = block.get("page")
        for row in block["rows"]:
            for left, right in zip(row, row[1:]):
                if "block" not in left or "block" not in right or left["block"] == right["block"]:
                    continue
                pair = items_of[(page, left["block"])], items_of[(page, right["block"])]
                if min(len(pair[0]), len(pair[1])) < MULTI_LINE:
                    continue
                if nz.label_of(left["text"]) or is_date_row_item(left["text"]) or is_date_row_item(right["text"]):
                    continue
                if not any(c.isalpha() for c in left["text"]) or not any(c.isalpha() for c in right["text"]):
                    continue                          # a ":" column between labels and values
                if _side_by_side(pair[0] + pair[1], row_sections.get(id(row))):
                    continue
                return True
    return False


def _sections_of(lines: list[tuple[str, str, bool]]) -> dict[str, str]:
    grouped: dict[str, list[str]] = {"header": []}
    for section, line, is_heading in lines:
        grouped.setdefault(section, [])
        if not is_heading:
            grouped[section].append(line)
    joined = {name: standardize_text(normalize_whitespace("\n".join(body))).strip() for name, body in grouped.items()}
    return {name: body for name, body in joined.items() if body}


def move_internships(sections: dict[str, str]) -> dict[str, str]:
    """Owner rule: an internship / OJT / practicum entry listed under Education or Other (Trainings, ...) is work
    experience: its entry line (internship_entry: short, no bullet, not a sentence, with a date, company or hours), the
    date / hours line right after it and its bullets move, in order, to the end of the experience section. A line
    naming work immersion never moves and ends a moved entry."""
    moved: list[str] = []
    result = dict(sections)
    for name in INTERNSHIP_FROM:
        lines = result.get(name, "").split("\n") if result.get(name) else []
        keep, i = [], 0
        while i < len(lines):
            if internship_entry(lines, i):
                moved.append(lines[i])
                i += 1
                if company_then_dates(lines, i - 1):  # "Intern" / "Kabayan Mart, Malolos" / its dates (Stop 2b)
                    moved.append(lines[i])
                    i += 1
                while i < len(lines) and not names_immersion(lines[i]) and (
                        _is_bullet(lines[i]) or _HOURS_RE.fullmatch(lines[i].strip())
                        or is_date_row_item(lines[i])):
                    moved.append(lines[i])
                    i += 1
                continue
            keep.append(lines[i])
            i += 1
        if name in result:
            result[name] = "\n".join(keep).strip()
            if not result[name]:
                del result[name]
    if moved:
        result["experience"] = "\n".join(part for part in (result.get("experience", ""), *moved) if part)
    return result


def split_skill_lines(sections: dict[str, str]) -> dict[str, str]:
    """One skill per chip: " | ", "·" and "•" between skills become ", "; a generic category label (made only of
    SKILL_LABELS words, with or without "skills": "Computer Skills: MS Excel, MS Word", "Software Tools: ...") is
    dropped, and so is a lead like "Proficient in" (SKILL_LEADS); any other label is a skill itself
    ("Microsoft Office: Excel, Word" -> "Microsoft Office, Excel, Word")."""
    if not sections.get("skills"):
        return sections
    out = []
    for line in sections["skills"].split("\n"):
        line = _SKILL_LEAD.sub("", line.strip())
        match = _SKILL_LABEL.match(line)
        if match and len(match["label"].split()) <= 3:
            label = match["label"].strip()
            line = match["rest"] if _generic(label) else f"{label}, {match['rest']}"
        out.append(_SKILL_SPLIT.sub(", ", line).strip(" ,•"))
    return {**sections, "skills": "\n".join(line for line in out if line)}


def read_sections(raw_sections: dict, raw_text: str, blocks: list[dict] | None, docx: bool = False) -> tuple[dict, str]:
    """The sections /extract returns, and how they were read: "canonical", or "today: <reason>" (the reader's text).
    Never fails: any error -> the reader's sections and one log line with the error class name only (rule 9)."""
    sections, reading = raw_sections, "today: no layout"
    if blocks is not None:
        try:
            row_sections: dict = {}
            lines = section_lines(blocks, row_sections)
            check = nothing_lost(raw_text, lines, blocks, docx)
            if check["ok"] and interleaved(blocks, row_sections):
                check = {"ok": False, "reason": "columns unclear"}
            if check["ok"]:
                sections, reading = _sections_of(lines), "canonical"
            else:
                reading = f"today: {check['reason']}"
                logger.warning("canonical sections not used: %s", check["reason"])
        except Exception as error:  # noqa: BLE001 (the reader's sections are always there)
            reading = f"today: {type(error).__name__}"
            logger.warning("canonical sections skipped: %s", type(error).__name__)
    return split_skill_lines(move_internships(sections)), reading
# VERA-ALGO[EXT-08] END


# ------------------------------------------------------------------ DOCX: blocks with nested tables read as rows
def _bullet_lists(archive) -> set:
    """Stop 2b: the (numId, level) pairs word/numbering.xml draws as bullets (numFmt "bullet"); a numbered list is not
    one. No numbering part: no bullets (never guessed)."""
    data = _read_part(archive, "word/numbering.xml")
    if data is None:
        return set()
    numbering = _parse(data)
    bullet_levels = {}
    for abstract in numbering.findall(f"{W}abstractNum"):
        levels = {level.get(f"{W}ilvl", "0") for level in abstract.findall(f"{W}lvl")
                  if (fmt := level.find(f"{W}numFmt")) is not None and fmt.get(f"{W}val") == "bullet"}
        bullet_levels[abstract.get(f"{W}abstractNumId")] = levels
    out = set()
    for num in numbering.findall(f"{W}num"):
        abstract = num.find(f"{W}abstractNumId")
        if abstract is not None:
            out |= {(num.get(f"{W}numId"), level) for level in bullet_levels.get(abstract.get(f"{W}val"), ())}
    return out


def _is_bulleted(paragraph, bullets: set) -> bool:
    """A paragraph of a Word bulleted list (its own numPr, or Word's "List Bullet" styles)."""
    props = paragraph.find(f"{W}pPr")
    if props is None:
        return False
    style = props.find(f"{W}pStyle")
    if style is not None and (style.get(f"{W}val") or "").lower().startswith("listbullet"):
        return True
    num = props.find(f"{W}numPr")
    if num is None:
        return False
    num_id, level = num.find(f"{W}numId"), num.find(f"{W}ilvl")
    key = (num_id.get(f"{W}val") if num_id is not None else None, level.get(f"{W}val", "0") if level is not None else "0")
    return key in bullets


def _section_rows(container, bullets: set = frozenset()) -> list:
    """Like docx_text._block_rows, but a table row holding a nested table is ("cells", [rows of each cell]), so each
    cell becomes its own block and the nested table's rows stay rows (dates | title in one row). Stop 2b: the first
    line of a bulleted list paragraph starts with "•" (Word draws the bullet; its text has none)."""
    rows: list = []
    for child in container:
        if child.tag == f"{W}p":
            text, boxes = _paragraph_parts(child)
            lines = text.split("\n")
            if _is_bulleted(child, bullets) and lines[0].strip():
                lines[0] = "• " + lines[0]
            rows.extend([[line]] for line in lines)
            for box in boxes:
                rows.extend(_section_rows(box, bullets))
        elif child.tag == f"{W}tbl":
            for row in child.findall(f"{W}tr"):
                cells = row.findall(f"{W}tc")
                if any(cell.find(f".//{W}tbl") is not None for cell in cells):
                    rows.append(("cells", [_section_rows(cell, bullets) for cell in cells]))
                else:
                    rows.append([[line for line, _ in _block_entries(cell)] for cell in cells])
        elif child.tag == f"{W}sdt":
            content = child.find(f"{W}sdtContent")
            if content is not None:
                rows.extend(_section_rows(content, bullets))
    return rows


def _docx_blocks(rows: list, state: dict) -> list[dict]:
    """normalize.docx_blocks for EXT-08's rows; a ("cells", ...) row gives one block run per cell."""
    blocks: list[dict] = []
    run: list = []
    run_lead = True

    def flush():
        nonlocal run
        if run:
            blocks.append({"rows": run, "lead": run_lead, "column": None})
            run = []

    for cells in rows:
        if isinstance(cells, tuple):
            flush()
            for cell_rows in cells[1]:
                blocks.extend(_docx_blocks(cell_rows, state))
            continue
        raw_lines = [line for line in cells[0] if nz._clean(line)] if len(cells) == 1 else []
        cells = [[nz._clean(line) for line in cell if nz._clean(line)] for cell in cells]
        texts = ["\n".join(cell) for cell in cells]
        if len(cells) == 1:
            for raw, line in zip(raw_lines, cells[0]):
                if not run:
                    run_lead = not state["seen"]
                run.append([{"text": line, "bullet": True} if starts_with_icon(raw) else {"text": line}])
                state["seen"] = state["seen"] or section_heading(line) is not None
            continue
        if nz._is_label_row(texts) or all(len(cell) <= 1 for cell in cells):
            row = [{"text": text} for text in texts if text]
            if not row:
                continue
            if not run:
                run_lead = not state["seen"]
            run.append(row)
            state["seen"] = state["seen"] or (len(row) == 1 and section_heading(row[0]["text"]) is not None)
            continue
        flush()
        lead = not state["seen"]
        for cell in cells:
            if cell:
                blocks.append({"rows": [[{"text": line}] for line in cell], "lead": lead, "column": None})
                state["seen"] = state["seen"] or any(section_heading(line) for line in cell)
    flush()
    return blocks


def docx_section_blocks(data: bytes) -> list[dict]:
    """EXT-08's blocks of a Word file: the first section's header, then the body (nested tables read once, as rows)."""
    with _open(data) as archive:
        body_xml = _read_part(archive, "word/document.xml")
        document = _parse(body_xml)
        rows: list = []
        bullets = _bullet_lists(archive)
        header_name = _first_header_part(archive, document)
        header_xml = _read_part(archive, header_name) if header_name else None
        if header_xml is not None:
            rows.extend(_section_rows(_parse(header_xml), bullets))
        body = document.find(f"{W}body")
        if body is not None:
            rows.extend(_section_rows(body, bullets))
    return _docx_blocks(rows, {"seen": False})
