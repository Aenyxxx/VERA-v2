"""
Regex-based extraction module for personal and profile information.

Responsibility: Extract explicitly stated text from cleaned resume content.
Does NOT perform unit conversion, semantic interpretation, or cross-field inference.

Extracted fields (every field is a plain string, "" when not found):
first_name, middle_name, last_name, suffix, email, phone_number,
birth_date, age, gender, height, address_line, barangay, city, province, zip_code
(Normalization to the profile card shape — ISO dates, cm, education level — is in profile.py.)

Item 83 (Dec 16, 2026): Philippine resume layouts — labelled biodata tables, surname-first names, "Ma." and middle
initials, ALL-CAPS names, mobile and landline formats (never a government ID number), more date and height forms,
"Present Address" labels, wrapped addresses, ZIP codes and the barangay (decision 46). Only the personal fields
changed: nothing here is read by the matching.
"""

from __future__ import annotations

import re

from app.extractors.sections import _heading_name

# ==============================================================================
# REGEX PATTERNS
# ==============================================================================

_MONTHS_FULL = (
    r"January|February|March|April|May|June|July|August|September|October|November|December"
)
_MONTHS_ABBR = r"Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec"

# Full names are listed before abbreviations so "January" wins over "Jan".
_MONTH = r"(?:" + _MONTHS_FULL + r"|" + _MONTHS_ABBR + r")\.?"

# A day of the month, with an optional ordinal ending ("5th").
_DAY = r"\d{1,2}(?:st|nd|rd|th)?"

# A place name: starts with a Unicode letter, then letters/spaces/dots/hyphens/
# apostrophes. Stops at a comma, semicolon, colon, pipe, digit, or line break.
_PLACE = r"[^\W\d_][^\n\r,;:|\d]*"

EMAIL_PATTERN = r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"

# Philippine mobile number: +63 / 63 / 0, then 9 and nine more digits, with an optional space, hyphen, dot or bracket
# between digits ("+63 917 123 4567", "+63-918-222-3344", "(0917) 123 4567", "0917.123.4567", "0917 1234 567",
# Part B: "(+63) 917 123 4567"). It may not continue a longer number: no digit (or digit + hyphen / dot) right before
# it, no more digits after it.
MOBILE_PATTERN = (
    r"(?<![\d+])(?<!\d[.-])\(?(?:\+?63\)?[ \t.-]?\(?|0)9(?:[ \t.)-]{0,2}\d){9}(?![ \t.-]?\d)"
)

# Philippine landline: 0 + area code (1–3 digits, brackets allowed) + 7 or 8 digits, 9–10 digits in all
# ("(02) 8123-4567", "(044) 791-2345", "044 791 2345"). Mobile numbers (09...) are read by MOBILE_PATTERN.
LANDLINE_PATTERN = (
    r"(?<!\d)(?<!\d[ \t.-])\(?0\d{1,3}\)?[ \t.-]?\d{3,4}[ \t.-]?\d{4}(?![ \t.-]?\d)"
)

# Government ID numbers by their digit groups (owner, Dec 16): SSS 2-7-1, TIN 3-3-3(-3), PhilHealth 2-9-1,
# Pag-IBIG 4-4-4. A number written in one of these shapes is never a phone number.
ID_SHAPES = {(2, 7, 1), (3, 3, 3), (3, 3, 3, 3), (2, 9, 1), (4, 4, 4)}

# A government ID label right before a number: that number is the ID, not a phone.
ID_LABEL_PATTERN = (
    r"(?i)\b(?:sss|tin|phil-?\s?health|pag-?\s?ibig|hdmf|umid|gsis|crn|passport|driver'?s\s+licen[cs]e|id)"
    r"(?:\s*(?:no|number|#)\.?)?\s*[:#.-]?\s*$"
)

BIRTHDATE_PATTERN = (
    r"(?i)\b(?:date\s+of\s+birth|birth\s*date|birthday|dob|born(?:\s+on)?)\b"
    r"\s*(?:\([^)\n]*\))?\s*[:\-]?\s*("                      # "Date of Birth (mm/dd/yyyy):"
    # July 10, 2002 / July 10,2002 / July 10th 2002
    + _MONTH + r"\s+" + _DAY + r"[,.]?\s*\d{4}"
    # 10 July 2002 / 10th of July, 2002
    + r"|" + _DAY + r"\s+(?:of\s+)?" + _MONTH + r"[,.]?\s+\d{4}"
    # 10-Jul-2002
    + r"|\d{1,2}-" + _MONTH + r"-\d{4}"
    # 2002-07-10
    + r"|\d{4}-\d{1,2}-\d{1,2}"
    # 07/10/2002
    + r"|\d{1,2}[/-]\d{1,2}[/-]\d{4}"
    + r")\b"
)

# Only a labeled age ("Age: 24", "Age 24"). "manage 25" is excluded by \b.
AGE_PATTERN = r"(?i)\bage\b\s*[:\-]?\s*(\d{2})(?!\d)"

GENDER_PATTERN = (
    r"(?i)\b(?:gender|sex)\b\s*[:\-]?\s*"
    r"(Male|Female|M|F)\b"
)

HEIGHT_CM_PATTERN = (
    r"(?i)\bheight\s*[:\-]?\s*"
    r"(\d{2,3}(?:\.\d+)?\s*(?:cm|centimeters?))\b"
)

# Feet: ' ’ ′ or ft / feet; inches: " '' ” ″ or in / inches (5'8", 5'9'', 5’3”, 5 ft 9 in).
HEIGHT_IMPERIAL_PATTERN = (
    r"(?i)\bheight\s*[:\-]?\s*(\d{1,2}\s*(?:['’′]|ft\.?|feet|foot)"
    r"(?:[ \t]*\d{1,2}(?:[ \t]*(?:''|\"|”|″|in(?:ches|\.)?\b))?)?)"
)

# Jr/Sr/PhD are case-insensitive; roman numerals, MD and Esq. must be as written,
# so a name like "Md" or "Ivy" is never mistaken for a suffix.
SUFFIX_PATTERN = (
    r"\b((?i:jr|sr)\.?|III|II|IV|(?i:ph\.?d)\.?|MD|Esq\.?)(?=[\s,]|$)"
)

# Labeled fields only ("City: Manila"). A colon is required so that text like
# "Quezon City - Metro Manila" is not misread as a label.
CITY_PATTERN = r"(?i)\b(?:city|municipality)[ \t]*:[ \t]*(" + _PLACE + r")"

PROVINCE_PATTERN = r"(?i)\bprovince[ \t]*:[ \t]*(" + _PLACE + r")"

ZIP_PATTERN = r"(?i)\b(?:zip|postal)(?:\s*code)?\s*[:\-]?\s*(\d{4})\b"

# Section headings that end the personal/contact header. Must be a heading on its
# own line, so "Experience in sales ..." inside a summary doesn't cut the header.
HEADER_STOP_PATTERN = (
    r"(?i)^(?:work\s+experience|professional\s+experience|experience|employment"
    r"(?:\s+history)?|work\s+certificate|education(?:al\s+background)?"
    r"|(?:technical\s+)?skills|trainings?|seminars?|projects?"
    r"|(?:character\s+)?references?)\s*:?\s*$"
)

REFERENCES_PATTERN = r"(?i)^(?:character\s+)?references?\s*:?\s*$"

_ADDRESS_KIND = r"(?:(?:current|present|permanent|home|residential|mailing|complete|provincial)\s+)?"

ADDRESS_LABEL_PATTERN = r"(?i)^" + _ADDRESS_KIND + r"(?:address|location|residence)\s*:\s*"

# The label alone on its line (a table cell): the address is on the next line.
ADDRESS_LABEL_ALONE_PATTERN = r"(?i)^" + _ADDRESS_KIND + r"(?:address|location|residence)\s*:?\s*$"

# A second address (the family home); the present / current one is preferred.
SECONDARY_ADDRESS_PATTERN = r"(?i)^(?:permanent|provincial)\b"

# Segment that is a street/barangay part, not a city.
NON_CITY_START_PATTERN = (
    r"(?i)^(?:\d|(?:brgy|barangay|purok|blk|block|lot|unit|phase|sitio|zone|street|st)\b)"
)

BARANGAY_PREFIX_PATTERN = r"(?i)^(?:brgy|bgy|barangay)\b\.?\s*"

# A segment that only an address has (used to keep address lines out of the name).
ADDRESS_PART_PATTERN = r"(?i)^(?:brgy|bgy|barangay|purok|blk|block|lot|sitio)\b"

# Splits an address on commas or spaced dashes/pipes ("Quezon City - Metro Manila").
ADDRESS_SPLIT_PATTERN = r"\s*(?:,|\s[-–—|]\s)\s*"

CITY_SUFFIX_PATTERN = r"(?i)(?:\bcity$|^city\s+of\b|\bmunicipality$)"

# Contact details written on the same line after an address ("..., Bulacan  Mobile: 0917 ...").
CONTACT_CUT_PATTERN = (
    r"(?i)(?<=\S)\s*[|•·;,]?\s*\b(?:mobile|cell(?:phone)?|phone|tel(?:ephone)?|contact|e-?mail)\b.*$"
)

# Lines at the top of a resume that are titles, not names. Part B: + the sidebar and greeting headings of online
# templates and JobStreet ("About me", "Hello!", "Contact me", "Get in touch", "Personal summary", "Career history").
NAME_SKIP_LINE_PATTERN = (
    r"(?i)^(?:r[eé]sum[eé]|curriculum\s+vitae|cv|profile|summary|objective"
    r"|personal\s+(?:information|details|data)|personal\s+data\s+sheet|bio-?\s?data"
    r"|contact(?:\s+(?:information|details|me))?|about(?:\s+me)?|hello|hi|get\s+in\s+touch"
    r"|(?:personal|career|profile)\s+(?:summary|history|objective))\s*[:!.]?$"
)

# Labelled name parts (biodata forms and tables).
FULL_NAME_LABEL = r"(?:(?:full|complete|applicant'?s)\s+)?name"
LAST_NAME_LABEL = r"(?:last\s+name|surname|family\s+name)"
FIRST_NAME_LABEL = r"(?:first\s+name|given\s+names?)"
MIDDLE_NAME_LABEL = r"middle\s+name"
SUFFIX_LABEL = r"(?:suffix|name\s+extension|extension\s+name)"

# Any label a biodata table puts in its own cell; the cell after it is its value, never another label.
KNOWN_LABEL_PATTERN = (
    r"(?i)^(?:" + FULL_NAME_LABEL + "|" + LAST_NAME_LABEL + "|" + FIRST_NAME_LABEL + "|" + MIDDLE_NAME_LABEL
    + "|" + SUFFIX_LABEL + r"|(?:date|place)\s+of\s+birth|birth\s*date|birthday|age|sex|gender|civil\s+status"
    r"|height|weight|religion|nationality|citizenship|" + _ADDRESS_KIND + r"address|zip(?:\s*code)?|postal\s+code"
    r"|(?:mobile|contact|cell(?:phone)?|tel(?:ephone)?|phone)(?:\s+(?:no|number))?\.?|e-?mail(?:\s+address)?)\s*:?$"
)

# Unicode letters, with internal hyphens/apostrophes ("Anne-Marie", "O'Brien") and a trailing dot ("Ma.", "P.").
NAME_TOKEN_PATTERN = r"[^\W\d_]+(?:[-'’][^\W\d_]+)*\.?"

# A middle initial: one letter, with or without its dot.
INITIAL_PATTERN = r"^[^\W\d_]\.?$"

# Lowercase particles that belong to the surname that follows them
# ("Dela Cruz", "de la Cruz", "San Jose", ...).
SURNAME_PARTICLES = {
    "de", "del", "dela", "delos", "la", "las", "los",
    "san", "santa", "sta", "sto", "van", "von", "da", "di",
}

# Titles before a name, with or without the dot, any case ("Engr. Juan", "ATTY. MARIA", "Dr Ana"); dropped.
TITLE_PATTERN = r"(?i)^(?:engr|atty|dr|arch|prof|mr|mrs|ms|hon)(?:\.\s*|\s+)"

# Post-nominal letters written after the name and a comma ("Maria Santos, RN", "Ana Reyes, RN, MAN"); dropped.
# A fixed list, so a surname-first name ("SANTOS, ANA") is never mistaken for one.
POST_NOMINALS = {"RN", "LPT", "CPA", "RMT", "RPH", "RSW", "RND", "REE", "RME", "MBA", "MAED", "MAN", "MSC"}

# Words of a job title or role. A line holding one is never joined to a one-word name above it ("RAMON" + "CASHIER"),
# and is never the large-font name of a layout hint (Part B, layout.py).
JOB_WORDS = {
    "cashier", "associate", "sales", "crew", "clerk", "staff", "assistant", "helper", "officer", "manager",
    "supervisor", "driver", "agent", "representative", "attendant", "operator", "technician", "encoder",
    "merchandiser", "guard", "cook", "server", "barista", "nurse", "teacher", "accountant", "engineer",
    "developer", "analyst", "specialist", "coordinator",
    # Part B: more roles of the agency's vacancies
    "waiter", "waitress", "bagger", "promodiser", "housekeeper", "utility", "janitor", "messenger", "receptionist",
    "secretary", "bookkeeper", "welder", "electrician", "mechanic", "carpenter", "baker", "checker", "packer",
    "picker", "rider", "courier", "dispatcher",
}

_COUNTRY_ONLY = {"philippines", "ph"}

_PROVINCES = {
    "abra", "agusan del norte", "agusan del sur", "aklan", "albay", "antique",
    "apayao", "aurora", "basilan", "bataan", "batanes", "batangas", "benguet",
    "biliran", "bohol", "bukidnon", "bulacan", "cagayan", "camarines norte",
    "camarines sur", "camiguin", "capiz", "catanduanes", "cavite", "cebu",
    "cotabato", "davao de oro", "davao del norte", "davao del sur",
    "davao occidental", "davao oriental", "dinagat islands", "eastern samar",
    "guimaras", "ifugao", "ilocos norte", "ilocos sur", "iloilo", "isabela",
    "kalinga", "la union", "laguna", "lanao del norte", "lanao del sur",
    "leyte", "maguindanao del norte", "maguindanao del sur", "marinduque",
    "masbate", "misamis occidental", "misamis oriental", "mountain province",
    "negros occidental", "negros oriental", "northern samar", "nueva ecija",
    "nueva vizcaya", "occidental mindoro", "oriental mindoro", "palawan",
    "pampanga", "pangasinan", "quezon", "quirino", "rizal", "romblon", "samar",
    "sarangani", "siquijor", "sorsogon", "south cotabato", "southern leyte",
    "sultan kudarat", "sulu", "surigao del norte", "surigao del sur", "tarlac",
    "tawi-tawi", "zambales", "zamboanga del norte", "zamboanga del sur",
    "zamboanga sibugay",
    # National Capital Region
    "metro manila", "ncr", "national capital region",
}


# ==============================================================================
# HELPERS
# ==============================================================================

def _header_lines(text: str) -> list[str]:
    """Non-empty lines before the first section heading (Experience, Education, ...)."""
    lines: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if re.match(HEADER_STOP_PATTERN, line):
            break
        lines.append(line)
    return lines


def _personal_lines(text: str) -> list[str]:
    """The header lines, then the lines of a Personal Information / Details / Data section wherever it is
    (many resumes put it last), up to the next heading."""
    lines = _header_lines(text)
    inside = False
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        heading = _heading_name(line)
        if heading:
            inside = heading == "personal"
            continue
        if inside:
            lines.append(line)
    return lines


def _before_references(text: str) -> str:
    """Text up to (not including) a References heading."""
    lines: list[str] = []
    for raw in text.splitlines():
        if re.match(REFERENCES_PATTERN, raw.strip()):
            break
        lines.append(raw)
    return "\n".join(lines)


def _first_contact_match(text: str, pattern: str) -> str:
    """
    First match of `pattern` in the personal header. If the header has none
    (contact info placed elsewhere), fall back to the first match before a
    References section. Returns "" when nothing is found.
    """
    match = re.search(pattern, "\n".join(_header_lines(text)))
    if match:
        return match.group(0).strip()

    match = re.search(pattern, _before_references(text))
    return match.group(0).strip() if match else ""


def _is_label(line: str) -> bool:
    return bool(re.match(KNOWN_LABEL_PATTERN, line.strip()))


def _labeled_value(lines: list[str], label: str) -> str:
    """The value of a labelled field: "Label: value" on one line, or the label alone on its line (a table cell)
    and the value on the next line. "" when the label is not there (or its next line is another label)."""
    same_line = re.compile(r"(?i)^" + label + r"\s*[:\-]\s*(\S.*)$")
    alone = re.compile(r"(?i)^" + label + r"\s*:?\s*$")
    for i, line in enumerate(lines):
        if match := same_line.match(line):
            return match.group(1).strip()
        if alone.match(line) and i + 1 < len(lines) and not _is_label(lines[i + 1]):
            return lines[i + 1].strip()
    return ""


# ==============================================================================
# FIELD EXTRACTORS  (every extractor returns a string, "" when not found)
# ==============================================================================

def extract_email(text: str) -> str:
    """Extract the applicant's email from the header (ignores employer/reference emails)."""
    return _first_contact_match(text, EMAIL_PATTERN)


def _is_id_number(number: str, before: str) -> bool:
    """A government ID: written in an ID's digit groups, or right after an ID label on its line."""
    groups = tuple(len(group) for group in re.findall(r"\d+", number))
    return groups in ID_SHAPES or bool(re.search(ID_LABEL_PATTERN, before))


def _first_phone(text: str, pattern: str) -> str:
    """The first number matching `pattern` that is not a government ID, as written (dots become hyphens: the form
    takes digits, spaces, brackets, + and -)."""
    for line in text.splitlines():
        for match in re.finditer(pattern, line):
            number = match.group(0).strip()
            if _is_id_number(number, line[: match.start()]):
                continue
            digits = re.sub(r"\D", "", number)
            if pattern == LANDLINE_PATTERN and (digits.startswith("09") or not 9 <= len(digits) <= 10):
                continue
            return number.replace(".", "-")
    return ""


def extract_phone_number(text: str) -> str:
    """The applicant's Philippine phone number: a mobile in the header, else a landline in the header, else the same
    before a References section. A government ID number (SSS, TIN, PhilHealth, Pag-IBIG) is never taken."""
    for scope in ("\n".join(_header_lines(text)), _before_references(text)):
        for pattern in (MOBILE_PATTERN, LANDLINE_PATTERN):
            number = _first_phone(scope, pattern)
            if number:
                return number
    return ""


def _has_phone(text: str) -> bool:
    return bool(_first_phone(text, MOBILE_PATTERN) or _first_phone(text, LANDLINE_PATTERN))


def extract_birthdate(text: str) -> str:
    """Extract the birthdate when explicitly associated with a label."""
    match = re.search(BIRTHDATE_PATTERN, text)
    return match.group(1).strip() if match else ""


def extract_age(text: str) -> str:
    """Extract the age when explicitly labeled (e.g. "Age: 24"). Not computed from birthdate."""
    match = re.search(AGE_PATTERN, "\n".join(_header_lines(text)))
    return match.group(1) if match else ""


def extract_gender(text: str) -> str:
    """Extract gender when explicitly associated with a gender/sex label ("Male", "Female", "M", "F")."""
    match = re.search(GENDER_PATTERN, text)
    return match.group(1) if match else ""


def extract_height(text: str) -> str:
    """Extract height (cm or feet/inches) when associated with a height label."""
    cm_match = re.search(HEIGHT_CM_PATTERN, text)
    if cm_match:
        return cm_match.group(1).strip()

    imperial_match = re.search(HEIGHT_IMPERIAL_PATTERN, text)
    if imperial_match:
        return imperial_match.group(1).strip()

    return ""


def _name_result(
    first: str = "", middle: str = "", last: str = "", suffix: str = ""
) -> dict:
    return {
        "first_name": first,
        "middle_name": middle,
        "last_name": last,
        "suffix": suffix,
    }


def _tidy_word(word: str) -> str:
    """An ALL-CAPS word in Title Case ("DELA" -> "Dela", "MENDOZA-RAMOS" -> "Mendoza-Ramos", "O'BRIEN" -> "O'Brien");
    any other word, and an initial, as written."""
    if sum(ch.isalpha() for ch in word) < 2 or not word.isupper():
        return word
    return re.sub(r"[^\W\d_]+", lambda m: m.group(0)[0] + m.group(0)[1:].lower(), word)


def _tidy(name: str) -> str:
    return " ".join(_tidy_word(word) for word in name.split())


def _tidy_suffix(suffix: str) -> str:
    """"JR." -> "Jr."; roman numerals, MD and Esq. as written."""
    return _tidy_word(suffix) if re.match(r"(?i)^[js]r\.?$", suffix) else suffix


def _initial(token: str) -> str:
    return token[0].upper() + "."


def _is_initial(token: str) -> bool:
    return bool(re.match(INITIAL_PATTERN, token))


def _join_ma(tokens: list[str], minimum: int = 3) -> list[str]:
    """"Ma." (Maria) belongs to the given name after it: ["Ma.", "Cristina", ...] -> ["Ma. Cristina", ...].
    A whole name needs 3+ words for it ("Ma. Villanueva" keeps its surname); the given names after a surname
    and a comma need 2 ("Villanueva, Ma. Cristina")."""
    if len(tokens) >= minimum and tokens[0].lower().rstrip(".") == "ma":
        return [tokens[0].rstrip(".") + ". " + tokens[1], *tokens[2:]]
    return tokens


def _split_name_tokens(tokens: list[str]) -> tuple[str, str, str]:
    """Split name tokens into (first, middle, last), keeping surname particles together.
    A middle initial marks the split: the words before it are the first name, the words after it the surname."""
    tokens = _join_ma(tokens)
    if len(tokens) == 1:
        return tokens[0], "", ""

    for i in range(1, len(tokens) - 1):
        if _is_initial(tokens[i]):
            return " ".join(tokens[:i]), _initial(tokens[i]), " ".join(tokens[i + 1:])

    last_idx = len(tokens) - 1
    # Walk back over particles, but always leave at least one token for the first name.
    while last_idx > 1 and tokens[last_idx - 1].lower().rstrip(".") in SURNAME_PARTICLES:
        last_idx -= 1

    return (
        tokens[0],
        " ".join(tokens[1:last_idx]),
        " ".join(tokens[last_idx:]),
    )


def _split_given_names(tokens: list[str]) -> tuple[str, str]:
    """The part after the comma of "Surname, Given Middle" -> (first, middle): a middle initial ends the first name;
    else the first word is the first name and the rest the middle name."""
    tokens = _join_ma(tokens, minimum=2)
    for i in range(1, len(tokens)):
        if _is_initial(tokens[i]):
            return " ".join(tokens[:i]), _initial(tokens[i])
    return tokens[0], " ".join(tokens[1:])


def _segments(line: str) -> list[str]:
    parts = [re.sub(r"^[^\w]+", "", s.strip(" .;")) for s in re.split(ADDRESS_SPLIT_PATTERN, line)]
    return [s for s in parts if s]


def _is_address_like(line: str) -> bool:
    """An address, not a name: a Brgy. / Purok / Blk / Lot part, a "... City" / "City of ..." part, or a known
    province as the last part ("Angeles City, Pampanga", "Brgy. San Jose, Angeles City", "Pampanga 2009")."""
    segments = _segments(line)
    if not segments:
        return False
    last = re.sub(r"\s+\d{4}$", "", segments[-1])
    return (
        any(re.match(ADDRESS_PART_PATTERN, s) or re.search(CITY_SUFFIX_PATTERN, s) for s in segments)
        or bool(_normalize_province(last))
    )


def _name_tokens(line: str) -> tuple[list[str], str]:
    """(name tokens, suffix) of a line."""
    suffix = ""
    match = re.search(SUFFIX_PATTERN, line)
    if match:
        suffix = match.group(1).strip()
        line = line[:match.start()] + line[match.end():]
    return re.findall(NAME_TOKEN_PATTERN, line), suffix


def _is_name_candidate(line: str) -> bool:
    """Could this top line be the applicant's name? Not a title or heading, no contact detail, digit or label (also a
    label alone, without its colon: "Birthday", "Sex"; Part B), not an address, 1–6 words."""
    if re.search(r"@|http|www|\d|:", line, re.IGNORECASE):
        return False
    if re.match(NAME_SKIP_LINE_PATTERN, line) or _heading_name(line) or _is_label(line):
        return False
    if _is_address_like(line):
        return False
    tokens, _ = _name_tokens(line)
    return 1 <= len(tokens) <= 6


def _continues_name(line: str, next_line: str) -> bool:
    """A name printed on two lines ("RAMON" / "DE GUZMAN III"): a one-word line followed by a short name-like line
    in the same case, which is not a heading or a job title ("RAMON" / "CASHIER" stays one word)."""
    tokens, suffix = _name_tokens(line)
    if len(tokens) != 1 or suffix or not next_line or not _is_name_candidate(next_line):
        return False
    next_tokens, _ = _name_tokens(next_line)
    if not 1 <= len(next_tokens) <= 3 or line.isupper() != next_line.isupper():
        return False
    if len(next_tokens) == 3 and next_tokens[0].lower().rstrip(".") not in SURNAME_PARTICLES:
        return False  # a whole name ("Juan Dela Cruz") is not the rest of a one-word line; "DE LOS SANTOS" is
    return not any(token.lower().rstrip(".") in JOB_WORDS for token in next_tokens)


def _without_titles(line: str) -> str:
    """The name without leading titles ("Engr.", "ATTY.", "Dr") and without trailing post-nominal letters after a
    comma ("Maria Santos, RN", "Ana Reyes, RN, MAN"). Neither is stored."""
    while match := re.match(TITLE_PATTERN, line):
        line = line[match.end():]
    parts = line.split(",")
    while len(parts) > 1 and _is_post_nominal(parts[-1]):
        parts.pop()
    return ",".join(parts)


def _is_post_nominal(part: str) -> bool:
    words = re.findall(r"[^\W\d_]+(?:\.[^\W\d_]+)*\.?", part)
    return bool(words) and all(word.replace(".", "").upper() in POST_NOMINALS for word in words)


def _parse_name(line: str) -> dict:
    """One name line -> first, middle, last, suffix ("Juan P. Dela Cruz Jr.", "SANTOS, Pedro Jose B.")."""
    line = _without_titles(line)
    tokens, suffix = _name_tokens(line)
    if not tokens:
        return _name_result(suffix=_tidy_suffix(suffix))

    # "Surname, Given Middle": 1–3 words before the comma, never an address line.
    before, _, after = re.sub(SUFFIX_PATTERN, "", line).partition(",")
    surname = re.findall(NAME_TOKEN_PATTERN, before)
    given = re.findall(NAME_TOKEN_PATTERN, after)
    if 1 <= len(surname) <= 3 and given and not _is_address_like(line):
        first, middle = _split_given_names(given)
        return _name_result(_tidy(first), _tidy(middle), _tidy(" ".join(surname)), _tidy_suffix(suffix))

    first, middle, last = _split_name_tokens(tokens)
    return _name_result(_tidy(first), _tidy(middle), _tidy(last), _tidy_suffix(suffix))


def _labeled_name(lines: list[str]) -> dict | None:
    """Name parts written as labelled fields (a biodata table: Last Name / First Name / Middle Name), or None."""
    last = _labeled_value(lines, LAST_NAME_LABEL)
    first = _labeled_value(lines, FIRST_NAME_LABEL)
    if not (last and first):
        return None
    first_tokens, first_suffix = _name_tokens(first)
    last_tokens, last_suffix = _name_tokens(last)
    middle = _labeled_value(lines, MIDDLE_NAME_LABEL)
    middle = _initial(middle) if _is_initial(middle) else middle
    suffix = _labeled_value(lines, SUFFIX_LABEL) or last_suffix or first_suffix
    return _name_result(_tidy(" ".join(_join_ma(first_tokens))), _tidy(middle), _tidy(" ".join(last_tokens)),
                        _tidy_suffix(suffix))


def extract_name(text: str) -> dict:
    """
    Extract first_name, middle_name, last_name, and suffix.

    Labelled fields win (Last Name / First Name / Middle Name, or "Name: ..."). Otherwise the first name-like line
    among the top 8 lines is used (titles, headings, contact lines, labels and address lines are skipped); a one-word
    line continued on the next line is joined. ALL-CAPS words are written in Title Case.
    """
    personal = _personal_lines(text)
    labeled = _labeled_name(personal)
    if labeled:
        return labeled
    full_name = _labeled_value(personal, FULL_NAME_LABEL)
    if full_name:
        return _parse_name(full_name)

    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for i, line in enumerate(lines[:8]):
        if not _is_name_candidate(line):
            continue
        next_line = lines[i + 1] if i + 1 < len(lines) else ""
        return _parse_name(line + " " + next_line if _continues_name(line, next_line) else line)

    return _name_result()


def extract_city(text: str) -> str:
    """Extract city/municipality name when explicitly labeled (e.g. "City: Manila")."""
    match = re.search(CITY_PATTERN, text)
    return match.group(1).strip() if match else ""


def extract_province(text: str) -> str:
    """Extract province name when explicitly labeled (e.g. "Province: Pampanga")."""
    match = re.search(PROVINCE_PATTERN, text)
    return match.group(1).strip() if match else ""


def _normalize_province(segment: str) -> str:
    """Return the province name if the segment is a known province, else ''."""
    cleaned = re.sub(
        r"(?i)^province\s+of\s+|\s+province$|\s*\(ncr\)$", "", segment.strip()
    ).strip(" .")
    return cleaned if cleaned.lower() in _PROVINCES else ""


def _address(street: list[str], city: str, province: str, zip_code: str) -> dict:
    """Split the barangay ("Brgy. San Jose") out of the street parts (decision 46: its own dropdown)."""
    barangay = ""
    for i, segment in enumerate(street):
        if re.match(BARANGAY_PREFIX_PATTERN, segment):
            barangay = re.sub(BARANGAY_PREFIX_PATTERN, "", segment).strip()
            street = street[:i] + street[i + 1:]
            break
    return {"address_line": ", ".join(street), "barangay": barangay, "city": city, "province": province,
            "zip_code": zip_code}


def _parse_address_line(line: str, labeled: bool = False) -> dict | None:
    """Pull the address parts out of one address-like line, or None if it isn't one.
    address_line is the house no. / street / purok part: the segments before the city, without the barangay."""
    line = re.sub(CONTACT_CUT_PATTERN, "", line)
    if "@" in line or _has_phone(line):
        return None

    labeled = labeled or bool(re.match(ADDRESS_LABEL_PATTERN, line))
    line = re.sub(ADDRESS_LABEL_PATTERN, "", line)
    segments = _segments(line)

    # Drop a trailing country, and take the ZIP code (its own segment or after the province: "Pampanga 2009").
    zip_code = ""
    while segments:
        last = segments[-1]
        if last.lower() in _COUNTRY_ONLY:
            segments.pop()
        elif re.fullmatch(r"\d{4}", last):
            zip_code = zip_code or segments.pop()
        elif match := re.fullmatch(r"(.*\D)\s+(\d{4})", last):
            segments[-1], zip_code = match.group(1).strip(), zip_code or match.group(2)
        else:
            break
    if not segments:
        return None

    # The province is the last segment that is a known province; the city is
    # the segment right before it (street/barangay parts are not cities).
    for i in range(len(segments) - 1, -1, -1):
        province = _normalize_province(segments[i])
        if not province:
            continue
        if i == 0 and not labeled:
            return None  # a bare province name on its own line isn't an address
        city = segments[i - 1] if i > 0 else ""
        street_end = i - 1
        if re.match(NON_CITY_START_PATTERN, city):
            city = ""
            street_end = i
        return _address(segments[:max(street_end, 0)], city, province, zip_code)

    # No known province: accept a trailing "... City" / "City of ..." on a labelled address, or on a short unlabelled
    # line ("Quezon City"; a sentence such as "Seeking a job in Angeles City" is not an address).
    if re.search(CITY_SUFFIX_PATTERN, segments[-1]) and (labeled or all(len(s.split()) <= 4 for s in segments)):
        return _address(segments[:-1], segments[-1], "", zip_code)

    return None


def _address_candidates(lines: list[str]) -> list[tuple[str, bool, bool]]:
    """(address text, labelled, secondary) for every possible address line, in order. A label alone takes the next
    line; a line ending with a comma continues on the next line."""
    candidates = []
    i = 0
    while i < len(lines):
        line, labeled = lines[i], False
        if re.match(ADDRESS_LABEL_ALONE_PATTERN, line) and i + 1 < len(lines):
            label, labeled = line, True
            i += 1
            line = lines[i]
        elif re.match(ADDRESS_LABEL_PATTERN, line):
            label, labeled = line, True
        else:
            label = ""
        while line.rstrip().endswith(",") and i + 1 < len(lines) and not _is_label(lines[i + 1]):
            i += 1
            line = line.rstrip() + " " + lines[i]
        secondary = bool(re.match(SECONDARY_ADDRESS_PATTERN, label))
        if labeled or ":" not in line:  # an unlabelled "Place of Birth: ..." is not the address
            candidates.append((line, labeled, secondary))
        i += 1
    return candidates


def extract_location(text: str) -> dict:
    """
    Extract the candidate's address parts from the header and the Personal section only,
    so company/school locations in later sections are never used.

    Labeled fields ("City: ...", "Province: ...", "ZIP Code: ...") win. Otherwise a labelled address (present /
    current before permanent / provincial), else the first unlabelled address line, is parsed and validated against a
    list of Philippine provinces.
    """
    lines = _personal_lines(text)
    personal_text = "\n".join(lines)

    city = extract_city(personal_text)
    province = extract_province(personal_text)
    zip_match = re.search(ZIP_PATTERN, personal_text)
    found = {"address_line": "", "barangay": "", "city": "", "province": "", "zip_code": ""}

    parsed = [(labeled, secondary, _parse_address_line(line, labeled))
              for line, labeled, secondary in _address_candidates(lines)]
    for wanted in ((True, False), (True, True), (False, False)):
        match = next((address for labeled, secondary, address in parsed if address and (labeled, secondary) == wanted), None)
        if match:
            found = match
            break

    return {
        "address_line": found["address_line"],
        "barangay": found["barangay"],
        "city": city or found["city"],
        "province": province or found["province"],
        "zip_code": (zip_match.group(1) if zip_match else "") or found["zip_code"],
    }


# ==============================================================================
# MAIN REGEX AGGREGATOR
# ==============================================================================

# VERA-ALGO[EXT-04] BEGIN Profile entity extraction for the auto-filled card
# Rule-based extraction of name, contact, birthdate, gender, height, address line, barangay, city, province and ZIP code (never used in scoring).   Ref: docs/ALGORITHM.md §4 EXT-04
def extract_regex_entities(text: str) -> dict:
    """Combine all extractions into one flat payload. Missing values are ""."""
    name = extract_name(text)
    location = extract_location(text)

    return {
        "first_name": name["first_name"],
        "middle_name": name["middle_name"],
        "last_name": name["last_name"],
        "suffix": name["suffix"],
        "email": extract_email(text),
        "phone_number": extract_phone_number(text),
        "birth_date": extract_birthdate(text),
        "age": extract_age(text),
        "gender": extract_gender(text),
        "height": extract_height(text),
        "address_line": location["address_line"],
        "barangay": location["barangay"],
        "city": location["city"],
        "province": location["province"],
        "zip_code": location["zip_code"],
    }
# VERA-ALGO[EXT-04] END
