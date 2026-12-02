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
# Rule: text = the first section's header paragraphs, then every body paragraph and table cell in the order they appear in word/document.xml; one line per paragraph (w:t text, w:tab = space, w:br = new line); a table row by row, cell by cell; blank lines dropped (a vertically merged cell repeats as an empty cell, so it counts once)   Ref: docs/ALGORITHM.md §4 EXT-06
def _paragraph_text(paragraph: ET.Element) -> str:
    parts = []
    for node in paragraph.iter():
        if node.tag == f"{W}t":
            parts.append(node.text or "")
        elif node.tag == f"{W}tab":
            parts.append(" ")
        elif node.tag in (f"{W}br", f"{W}cr"):
            parts.append("\n")
    return "".join(parts)


def _block_lines(container: ET.Element) -> list[str]:
    """Paragraphs and tables directly inside a body, cell, header or content control, in order."""
    lines = []
    for child in container:
        if child.tag == f"{W}p":
            lines.extend(_paragraph_text(child).split("\n"))
        elif child.tag == f"{W}tbl":
            for row in child.iter(f"{W}tr"):
                for cell in row.findall(f"{W}tc"):
                    lines.extend(_block_lines(cell))
        elif child.tag == f"{W}sdt":  # a content control: its content holds paragraphs / tables
            content = child.find(f"{W}sdtContent")
            if content is not None:
                lines.extend(_block_lines(content))
    return lines


def extract_docx_text(data: bytes) -> str:
    with _open(data) as archive:
        body_xml = _read_part(archive, "word/document.xml")
        if body_xml is None:
            raise UnreadableDocx("Unable to read the Word file.")
        document = _parse(body_xml)
        lines: list[str] = []
        header_name = _first_header_part(archive, document)
        header_xml = _read_part(archive, header_name) if header_name else None
        if header_xml is not None:
            lines.extend(_block_lines(_parse(header_xml)))
        body = document.find(f"{W}body")
        if body is not None:
            lines.extend(_block_lines(body))
    return "\n".join(line.strip() for line in lines if line.strip())
# VERA-ALGO[EXT-06] END


def docx_page_count(data: bytes) -> int | None:
    """The page count Word saved in docProps/app.xml, or None (a DOCX has no fixed pages)."""
    try:
        with _open(data) as archive:
            app_xml = _read_part(archive, "docProps/app.xml")
    except UnreadableDocx:
        return None
    match = re.search(rb"<Pages>(\d+)</Pages>", app_xml or b"")
    return int(match.group(1)) if match else None
