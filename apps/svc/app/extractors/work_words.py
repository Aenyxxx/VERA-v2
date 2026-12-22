"""Item 90 (owner rules, Dec 22, 2026): the words that decide what counts as work experience, kept in one place so the
owner can change them later. EXT-03 (sections), EXT-07 (work history) and EXT-08 (canonical sections) build their
patterns from these lists.

* INTERNSHIP_WORDS: an internship / OJT / practicum counts as work experience, wherever it is listed (owner).
* NOT_WORK_WORDS: work immersion (senior high) is not work experience (owner). A line naming it is never an internship
  line, even when it also names OJT ("Work Immersion / OJT").
* SKILL_LABELS: generic category labels in a Skills section ("Computer Skills: MS Excel, MS Word") that name no skill
  and are dropped; any other label is a skill and stays ("Microsoft Office: Excel, Word" -> Microsoft Office, Excel,
  Word).
* COMPANY_WORDS: words that mark a line as an employer's name (evidence for EXT-07's header lines; never a guess).
  Stop 2b (owner): a company word is evidence only when the line looks like a name (looks_like_name): it does not
  start with a duty verb and its main words are capitalised or all caps ("United Supermarket" yes; "Maintained store
  cleanliness", "Restocked store shelves", "Cleaned food area", "Managed bank deposits" never).
* DUTY_VERBS: verbs that start a duty line, with their -s / -ed / -ing forms (DUTY_FORMS); a line starting with one
  is never a company, and never a title or an internship entry when it starts with a past form (DUTY_PAST).
  A dated line starting with one ("Promoted in March 2021 - June 2021 as team leader") starts no job (fix diff).
* TITLE_WORDS: EXT-07's own job-title words, on top of regex.JOB_WORDS (unchanged, so the profiles stay the same).
* COMPANY_ENDINGS: "Inc.", "Corp.", "Co.", "Ltd.", "Company." end a company's name, not a sentence.
"""
from __future__ import annotations

import re

INTERNSHIP_WORDS = ("internship", "intern", "ojt", "on-the-job training", "on the job training", "practicum")
NOT_WORK_WORDS = ("work immersion",)
# Stop 2b (owner): + tools, software, ...; a label made only of these words (and "skills", "and", "&") is dropped
SKILL_LABELS = ("computer", "technical", "soft", "hard", "language", "languages", "personal", "other", "key",
                "tools", "software", "applications", "programs", "professional", "interpersonal", "basic", "special",
                "general")
SKILL_LEADS = ("proficient in", "knowledgeable in", "familiar with")   # dropped before the skills they introduce
DUTY_VERBS = (
    "assist", "maintain", "manage", "handle", "clean", "restock", "prepare", "serve", "process", "organize",
    "organise", "monitor", "ensure", "operate", "perform", "provide", "support", "coordinate", "supervise", "train",
    "help", "check", "count", "arrange", "record", "deliver", "receive", "greet", "answer", "pack", "sort", "sell",
    "balance", "update", "inspect", "encode", "conduct", "attend", "collect", "follow", "issue", "oversee", "lead",
    "keep", "work", "accommodate", "resolve", "create", "develop", "implement", "schedule", "track", "wash", "load",
    "unload", "replenish", "facilitate", "reconcile", "audit", "compute", "use", "teach", "achieve",
    "promote", "award", "complete", "participate",                 # owner (fix diff): a promotion is a duty, no job
)
# past forms the -ed rule cannot make, and duty openers that are no verb
DUTY_PAST_EXTRA = ("led", "kept", "sold", "oversaw", "taught", "carried", "verified", "stocked", "responsible",
                   "tasked", "assigned", "transferred")
DUTY_OTHER_EXTRA = ("carry", "carries", "carrying", "verify", "verifies", "verifying", "stocking", "teaches",
                    "transfer", "transfers", "transferring")
# EXT-07's own title words (owner, fix diff), on top of regex.JOB_WORDS, which the profile reads and which stays as it
# is: a line holding one is a job title, also when it holds a company word too ("Bank Teller", "Store Keeper").
TITLE_WORDS = (
    "attendant", "teller", "receptionist", "keeper", "teacher", "vendor", "aide", "coordinator", "handler", "head",
    "leader", "officer", "technician", "mechanic", "electrician", "carpenter", "welder", "plumber", "guard", "nurse",
    "caregiver", "cook", "chef", "baker", "waitress", "housekeeper", "cleaner", "rider", "courier", "secretary",
    "accountant", "bookkeeper", "engineer", "programmer", "agent", "representative", "specialist", "analyst", "trainer",
    "tutor", "packer", "picker", "checker", "dispatcher", "stockman", "salesman", "saleslady", "laborer", "utility",
)
# the endings of a company's name ("Puregold Price Club, Inc.", "ABC Trading Corp."): no sentence, no separator
COMPANY_ENDINGS = ("inc", "corp", "corporation", "co", "ltd", "llc", "company")


def _forms(verb: str) -> tuple[str, str, str, str]:
    """(base, -s, -ed, -ing): 'manage' -> manages, managed, managing; 'pack' -> packs, packed, packing."""
    if verb.endswith("e") and not verb.endswith("ee"):
        return verb, verb + "s", verb + "d", verb[:-1] + "ing"
    if verb.endswith(("s", "sh", "ch", "x")):
        return verb, verb + "es", verb + "ed", verb + "ing"
    return verb, verb + "s", verb + "ed", verb + "ing"


DUTY_PAST = frozenset({_forms(verb)[2] for verb in DUTY_VERBS if not verb.endswith("ee")} | set(DUTY_PAST_EXTRA))
DUTY_FORMS = frozenset({form for verb in DUTY_VERBS for form in _forms(verb)} | DUTY_PAST | set(DUTY_OTHER_EXTRA))
# small words a name may hold in lower case ("Bank of the Philippine Islands", "Tindahan ni Aling Nena")
_SMALL_WORDS = frozenset(("of", "and", "the", "&", "de", "del", "dela", "ng", "sa", "ni", "at", "in", "for", "y",
                          "la", "los", "las", "van", "von", "da", "di", "du", "on"))
COMPANY_WORDS = (
    "inc", "corp", "corporation", "co", "company", "ltd", "llc", "mart", "store", "stores", "supermarket", "hypermarket",
    "mall", "market", "grocery", "restaurant", "cafe", "bakery", "foods", "food", "trading", "enterprises",
    "enterprise", "services", "hardware", "bank", "hotel", "resort", "hospital", "clinic", "pharmacy", "drugstore",
    "logistics", "couriers", "courier", "industries", "group", "shop", "center", "centre", "department", "motors",
    "distribution", "manufacturing", "school", "university", "college",
    "sm city",                                        # a mall ("SM City Marilao"), not a place (owner, fix diff)
)

# Heading text (a line alone) for the two kinds; the internship headings are work experience headings.
INTERNSHIP_HEADINGS = (r"internships?(?:\s+experiences?)?|ojt(?:\s+experiences?)?|on[\s-]the[\s-]job\s+trainings?"
                       r"|practicum(?:\s+experiences?)?")
IMMERSION_HEADINGS = r"work\s+immersion(?:\s+experiences?)?"


def _any_word(words) -> re.Pattern:
    parts = [r"[\s-]+".join(re.escape(token) for token in re.split(r"[\s-]+", word)) for word in words]
    return re.compile(r"(?i)\b(?:" + "|".join(parts) + r")\b")


INTERNSHIP_RE = _any_word(INTERNSHIP_WORDS)
NOT_WORK_RE = _any_word(NOT_WORK_WORDS)
COMPANY_RE = _any_word(COMPANY_WORDS)


def names_internship(line: str) -> bool:
    """The line names an internship word and no work immersion word."""
    return bool(INTERNSHIP_RE.search(line)) and not NOT_WORK_RE.search(line)


def names_immersion(line: str) -> bool:
    return bool(NOT_WORK_RE.search(line))


def _first_words(line: str) -> list[str]:
    return [word.lower() for word in re.findall(r"[^\W\d_]+", line)[:2]]


def starts_with_duty(line: str, past_only: bool = False) -> bool:
    """The line starts with a duty verb ("Maintained store cleanliness", "Managing the stockroom", "Responsible for
    ..."); past_only: only a past form or "Responsible" ("Receiving Clerk" and "Cleaning Staff" stay titles)."""
    words = _first_words(line)
    if not words:
        return False
    forms = DUTY_PAST if past_only else DUTY_FORMS
    return words[0] in forms or (not past_only and " ".join(words) == "in charge")


def looks_like_name(line: str) -> bool:
    """A company's name, not a sentence: no duty verb first, and every main word (letters first; small words like "of"
    aside) starts with a capital letter or is all caps."""
    words = [word for word in re.findall(r"[^\W\d_][\w'’.&-]*", line) if word.lower() not in _SMALL_WORDS]
    return bool(words) and all(word[0].isupper() for word in words) and not starts_with_duty(line)


def names_company(line: str) -> bool:
    """A company word on a line that looks like a name (Stop 2b, owner): the only company evidence EXT-07 takes."""
    return bool(COMPANY_RE.search(line)) and looks_like_name(line)
