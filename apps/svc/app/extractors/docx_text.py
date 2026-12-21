"""Word (DOCX) resume text (EXT-06, decision 43), read with the standard library (zipfile + xml.etree).

A DOCX is a zip of XML parts; the body is word/document.xml. python-docx is not used: its lxml dependency was blocked by
Windows Application Control on the development machine (owner, Dec 3, 2026). Safeguards against hostile files: at most
MAX_ENTRIES zip entries, at most MAX_PART_BYTES read from any XML part (whatever size the zip declares), and no DTD or
entity declarations in a part. Any of these → UnreadableDocx (the svc answers 400 "could not read").
"""
import io
import re
import zipfile
import xml.etree.ElementTree as ET

MAX_ENTRIES = 500                   # a real resume DOCX has a few dozen parts
MAX_PART_BYTES = 20 * 1024 * 1024   # 20 MB of XML per part, uncompressed

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"
R_ID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship"


class UnreadableDocx(Exception):
    """Not a Word file we can read safely."""


def _open(data: bytes) -> zipfile.ZipFile:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as error:
        raise UnreadableDocx("Unable to read the Word file.") from error
    if len(archive.infolist()) > MAX_ENTRIES:
        archive.close()
        raise UnreadableDocx("Unable to read the Word file (too many parts).")
    return archive


def _read_part(archive: zipfile.ZipFile, name: str) -> bytes | None:
    """One part, at most MAX_PART_BYTES (read with a limit, so a lying size header cannot inflate it), or None."""
    try:
        info = archive.getinfo(name)
    except KeyError:
        return None
    if info.file_size > MAX_PART_BYTES:
        raise UnreadableDocx("Unable to read the Word file (a part is too large).")
    with archive.open(info) as part:
        data = part.read(MAX_PART_BYTES + 1)
    if len(data) > MAX_PART_BYTES:
        raise UnreadableDocx("Unable to read the Word file (a part is too large).")
    return data


def _parse(data: bytes) -> ET.Element:
    if b"<!DOCTYPE" in data or b"<!ENTITY" in data:  # Word never writes these; refuse entity tricks outright
        raise UnreadableDocx("Unable to read the Word file.")
    try:
        return ET.fromstring(data)
    except ET.ParseError as error:
        raise UnreadableDocx("Unable to read the Word file.") from error


def _first_header_part(archive: zipfile.ZipFile, document: ET.Element) -> str | None:
    """The default header of the FIRST section (often the name and contact details), as a zip part name."""
    section = next(document.iter(f"{W}sectPr"), None)  # in document order: the first section's properties
    reference = None if section is None else next(
        (h for h in section.iter(f"{W}headerReference") if h.get(f"{W}type", "default") == "default"), None)
    rels = _read_part(archive, "word/_rels/document.xml.rels")
    if reference is None or rels is None:
        return None
    for rel in _parse(rels).iter(REL):
        if rel.get("Id") == reference.get(R_ID):
            target = rel.get("Target", "").lstrip("/")
            return target if target.startswith("word/") else f"word/{target}"
    return None


# VERA-ALGO[EXT-06] BEGIN DOCX text (paragraphs and tables in document order)
# Rule: text = the first section's header paragraphs, then every body paragraph and table cell in the order they appear in word/document.xml; one line per paragraph (w:t text, w:tab = space, w:br = new line); a table row by row, cell by cell; a text box's paragraphs follow the paragraph that anchors it, one line each, and of an mc:AlternateContent only the first alternative with text is read (Word's fallback copy is not read twice); blank lines dropped (a vertically merged cell repeats as an empty cell, so it counts once)   Ref: docs/ALGORITHM.md §4 EXT-06
def _paragraph_parts(paragraph: ET.Element) -> tuple[str, list[ET.Element]]:
    """(the paragraph's own text, the text boxes it anchors). Item 83: a text box's text is not glued to its anchor
    paragraph, and only one alternative of an mc:AlternateContent is read."""
    parts: list[str] = []
    boxes: list[ET.Element] = []

    def walk(node: ET.Element) -> None:
        for child in node:
            if child.tag == f"{MC}AlternateContent":
                for choice in child:  # mc:Choice first, mc:Fallback last: the first one that holds text or a box
                    before = (len(parts), len(boxes))
                    walk(choice)
                    if (len(parts), len(boxes)) != before:
                        break
            elif child.tag == f"{W}txbxContent":
                boxes.append(child)
            elif child.tag == f"{W}t":
                parts.append(child.text or "")
            elif child.tag == f"{W}tab":
                parts.append(" ")
            elif child.tag in (f"{W}br", f"{W}cr"):
                parts.append("\n")
            else:
                walk(child)

    walk(paragraph)
    return "".join(parts), boxes


def _block_entries(container: ET.Element) -> list[tuple[str, ET.Element]]:
    """(line, its paragraph) for the paragraphs and tables directly inside a body, cell, header, content control or
    text box, in order. (Item 83 Part B: the paragraph comes along for the layout hints; the lines are unchanged.)"""
    entries = []
    for child in container:
        if child.tag == f"{W}p":
            text, boxes = _paragraph_parts(child)
            entries.extend((line, child) for line in text.split("\n"))
            for box in boxes:
                entries.extend(_block_entries(box))
        elif child.tag == f"{W}tbl":
            for row in child.iter(f"{W}tr"):
                for cell in row.findall(f"{W}tc"):
                    entries.extend(_block_entries(cell))
        elif child.tag == f"{W}sdt":  # a content control: its content holds paragraphs / tables
            content = child.find(f"{W}sdtContent")
            if content is not None:
                entries.extend(_block_entries(content))
    return entries


def _document_entries(archive: zipfile.ZipFile) -> list[tuple[str, ET.Element]]:
    """The first section's header, then the body, as (line, paragraph) entries."""
    body_xml = _read_part(archive, "word/document.xml")
    if body_xml is None:
        raise UnreadableDocx("Unable to read the Word file.")
    document = _parse(body_xml)
    entries: list[tuple[str, ET.Element]] = []
    header_name = _first_header_part(archive, document)
    header_xml = _read_part(archive, header_name) if header_name else None
    if header_xml is not None:
        entries.extend(_block_entries(_parse(header_xml)))
    body = document.find(f"{W}body")
    if body is not None:
        entries.extend(_block_entries(body))
    return entries


def extract_docx_text(data: bytes) -> str:
    with _open(data) as archive:
        lines = [line for line, _ in _document_entries(archive)]
    return "\n".join(line.strip() for line in lines if line.strip())
# VERA-ALGO[EXT-06] END


# ------------------------------------------------------------------ item 83 Part B: font sizes for the layout hints
DEFAULT_SIZE = 10.0  # points: a run with no size anywhere in its style chain (the OOXML default)


def _size_of(properties: ET.Element | None) -> float | None:
    """The w:sz of a run-properties element, in points (w:sz is in half-points), or None."""
    size = None if properties is None else properties.find(f"{W}sz")
    try:
        return int(size.get(f"{W}val")) / 2 if size is not None else None
    except (TypeError, ValueError):
        return None


def _style_sizes(archive: zipfile.ZipFile) -> dict:
    """{style id: size in points} from word/styles.xml, following basedOn; None = the document default."""
    styles_xml = _read_part(archive, "word/styles.xml")
    if styles_xml is None:
        return {}
    root = _parse(styles_xml)
    default = _size_of(root.find(f"{W}docDefaults/{W}rPrDefault/{W}rPr"))
    own, parent = {}, {}
    for style in root.iter(f"{W}style"):
        style_id = style.get(f"{W}styleId")
        own[style_id] = _size_of(style.find(f"{W}rPr"))
        based = style.find(f"{W}basedOn")
        parent[style_id] = based.get(f"{W}val") if based is not None else None
    sizes = {None: default}
    for style_id in own:
        current, size = style_id, None
        for _ in range(10):  # a basedOn chain is short; a loop in a broken file stops here
            if current is None or size is not None:
                break
            size, current = own.get(current), parent.get(current)
        sizes[style_id] = size if size is not None else default
    return sizes


def _own_runs(node: ET.Element):
    """The runs of a paragraph, without those of the text boxes it anchors (those are their own lines)."""
    for child in node:
        if child.tag == f"{W}txbxContent":
            continue
        if child.tag == f"{W}r":
            yield child
        else:
            yield from _own_runs(child)


def _paragraph_size(paragraph: ET.Element, styles: dict) -> float:
    """The largest font size of the paragraph's runs that hold text: the run's w:sz, else its character style, else
    the paragraph style, else the document default, else DEFAULT_SIZE."""
    style = paragraph.find(f"{W}pPr/{W}pStyle")
    base = styles.get(style.get(f"{W}val") if style is not None else None) or styles.get(None) or DEFAULT_SIZE
    sizes = []
    for run in _own_runs(paragraph):
        if not any((t.text or "").strip() for t in run.iter(f"{W}t")):
            continue
        run_style = run.find(f"{W}rPr/{W}rStyle")
        sizes.append(_size_of(run.find(f"{W}rPr"))
                     or (styles.get(run_style.get(f"{W}val")) if run_style is not None else None) or base)
    return max(sizes) if sizes else base


def docx_layout(data: bytes) -> list[tuple[str, float]]:
    """Every non-blank line EXT-06 reads, as written (inner spaces kept), with its font size in points. Used only for
    the personal-field layout hints (layout.docx_hints); the text of the resume is extract_docx_text."""
    with _open(data) as archive:
        styles = _style_sizes(archive)
        return [(line, _paragraph_size(paragraph, styles)) for line, paragraph in _document_entries(archive)
                if line.strip()]


# ------------------------------------------------------------------ item 83 Part C: table rows for NORMALIZE
def _block_rows(container: ET.Element) -> list[list[list[str]]]:
    """Rows of a body, cell, header, content control or text box, in the order _block_entries reads them: a paragraph
    line is a row of one cell; a table row is a row of its cells (each cell = its lines, nested tables included).
    Only the table's own rows (findall): a table nested in a cell is read once, inside its cell. (EXT-06's
    _block_entries walks every row with iter, so extract_docx_text reads a nested table twice; the matching text is
    left as it is, item 83 Part C.)"""
    rows: list[list[list[str]]] = []
    for child in container:
        if child.tag == f"{W}p":
            text, boxes = _paragraph_parts(child)
            rows.extend([[line]] for line in text.split("\n"))
            for box in boxes:
                rows.extend(_block_rows(box))
        elif child.tag == f"{W}tbl":
            for row in child.findall(f"{W}tr"):
                rows.append([[line for line, _ in _block_entries(cell)] for cell in row.findall(f"{W}tc")])
        elif child.tag == f"{W}sdt":
            content = child.find(f"{W}sdtContent")
            if content is not None:
                rows.extend(_block_rows(content))
    return rows


def docx_rows(data: bytes) -> list[list[list[str]]]:
    """The first section's header, then the body, as rows -> cells -> lines (the same lines EXT-06 reads). Used only by
    NORMALIZE (app/extractors/normalize.py) for the personal fields; the text of the resume is extract_docx_text."""
    with _open(data) as archive:
        body_xml = _read_part(archive, "word/document.xml")
        if body_xml is None:
            raise UnreadableDocx("Unable to read the Word file.")
        document = _parse(body_xml)
        rows: list[list[list[str]]] = []
        header_name = _first_header_part(archive, document)
        header_xml = _read_part(archive, header_name) if header_name else None
        if header_xml is not None:
            rows.extend(_block_rows(_parse(header_xml)))
        body = document.find(f"{W}body")
        if body is not None:
            rows.extend(_block_rows(body))
    return rows


def docx_page_count(data: bytes) -> int | None:
    """The page count Word saved in docProps/app.xml, or None (a DOCX has no fixed pages)."""
    try:
        with _open(data) as archive:
            app_xml = _read_part(archive, "docProps/app.xml")
    except UnreadableDocx:
        return None
    match = re.search(rb"<Pages>(\d+)</Pages>", app_xml or b"")
    return int(match.group(1)) if match else None
