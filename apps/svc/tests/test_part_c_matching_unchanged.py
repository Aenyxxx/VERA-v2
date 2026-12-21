"""Item 83 Part C, phase 1: NORMALIZE feeds the personal fields of the profile only.

Everything else /extract returns is pinned by SHA-256, captured on Dec 21, 2026 at the commit before Part C (code
9353775, docs b0a5d03; extractorVersion 1.4.0), for every fake fixture: F1–F7, G1–G9 and H1–H10 (tests/resume_fixtures.py).

* match hash = the whole response except `profile` and `extractorVersion` (pageCount, source, ocr, rawText,
  standardizedText, sections, skillsText, experienceText, yearsExperience, workHistory, warnings), plus the MAT-01 output
  prepare_resume(sections) (skill_lines, exp_lines, years, warnings); JSON with sorted keys, ensure_ascii=False and
  (",", ":") separators, UTF-8.
* rawText hash = the reader's text, UTF-8.
* One fixed today (2026-12-21) for every hash: the only place on the /extract path that reads today's date is
  rules.total_years (a "Present" range). The same hashes come out when the date is moved to 2027-06-30.
"""
import datetime as dt
import hashlib
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.matchers.algorithm import prepare_resume
from tests.conftest import TEST_INTERNAL_KEY
from tests.resume_fixtures import EVERY_FIXTURE, FIXED_TODAY, fixed_today, text_pdf
from tests.test_ocr import needs_tesseract

client = TestClient(app)
HEADERS = {"X-Internal-Key": TEST_INTERNAL_KEY}
MOVED_TODAY = dt.date(2027, 6, 30)

RESPONSE_KEYS = {"pageCount", "source", "ocr", "rawText", "standardizedText", "sections", "skillsText", "experienceText",
                 "yearsExperience", "profile", "workHistory", "warnings", "extractorVersion"}
NOT_HASHED = {"profile", "extractorVersion"}

MATCH_SHA = {
    "F1": "43f3830d5c8c87995b1b08ad7790833bf555850e14aeb878d993b71b7c65eb56",  # pdf_text
    "F2": "c296c6781d038ac00299b7d0a086745851359c243adec31ebc561f9fdff819de",  # docx
    "F3": "0724ca9a8c4c2b871b45971a947659ac952a2873331dd3fd97de99a46265d460",  # ocr
    "F4": "95f8ea5fc509ca7e13aed6862925660ee1ed066fc76743fd0a909180986d49d4",  # pdf_text
    "F5": "154faf2f34bc28f50dfc47464d2ab82311482d10d10d3c5cd5ed2c158b251f7c",  # pdf_text
    "F6": "ba1ae0f8cb8c14986cba1584d6d37cdd6c0e1d9df0ba991c929e056cab8889da",  # docx
    "F7": "e737dfb59def47db183370f5c4feba290678766b46659db8535bb181f55fece0",  # ocr
    "G1": "caaadce5ac777dbbff8b3f23fd13cab74411c4759a7771aa2a44a012f87a2cb6",  # pdf_text
    "G2": "28e82bb2c423d59faa643013111d7860de71c3113d9674d616eb82c542f1b6a7",  # pdf_text
    "G3": "ac0c820a2af82c985754b14feb084275147f83ca8cdec1b3ead8b63142a434d0",  # pdf_text
    "G4": "e4f660aa17318055d0414ff759809f23908f458972d630953cd9e644dbd4acf9",  # docx
    "G5": "4c9c7bc718b4a3956ff16e5e50ab704f2649b503ae5716975d7067e4a564599f",  # ocr
    "G6": "a159e909a4780485f958065095d1fbcddf5dc8de03a29574c99a0a81055c8f26",  # pdf_text
    "G7": "1e76585c85ace8e483f02c1b3ed7e0bb68a803a4fa560e53b34fbeb37855dbd0",  # pdf_text
    "G8": "28d3c8c93d34c55a6e977df0f79194a6a5f754c2e55ed99dc4d1ca6911f9f900",  # ocr
    "G9": "c203d048228a2e1a9e28238d91eda8d420f0d27c781f58b5af0f3d41bba18124",  # pdf_text
    "H1": "95f8c7078708dceab6d47953154fa3b5aad03d0d4c208ee575c3439e2dd84716",  # pdf_text
    "H2": "d2a9b4062ae482df07d4ad77271f418023b4da0686adf1ddb0b256d4d6bad08b",  # pdf_text
    "H3": "3c9b428bf693e396370275af41255e3d59bdf2efae9fb386e05e63c9947b482a",  # pdf_text
    "H4": "4d631fa78a165990ae13c44592c1bb068810db88381eb69aed33f07fc4e28bb9",  # pdf_text
    "H5": "81d0268a6d4790f31f0762c0d16864d744ebddfe33423fa977348cda8960a9c5",  # pdf_text
    "H6": "e052d6ceffa03da3b2287fe6d45ff9bc8902d54641a022f4cb4690e31f58a104",  # pdf_text
    "H7": "4463b5f07e860c6459792110114ffd3ac9266ee36f3950621a1801463d05e5d2",  # pdf_text
    "H8": "15199e189a66aa79eb2bceb2e232bb705f18541482a6d17024ab2718753dc84e",  # pdf_text
    "H9": "9e45d3de3148baf6cb59082fd446fdee104e96b413f50baf7e84746ceb8cbb3e",  # docx
    "H10": "d88224491d07ff050ac61acc762a01aef27d873534ae09d0b404e899007b7832",  # ocr
}

RAW_TEXT_SHA = {
    "F1": "6fdd9e436137d9ce82694a470b46281eb3558336424177cdaa73f9d7a9b74dcf",
    "F2": "33d1925f1630d54c0d5cc96aa600b787ae86f4748c9638daf379f06ca2e49d65",
    "F3": "aca8d2d76a99ed105472b1a6a7aeedd61839baec0234ca3b86de6dd16be81bba",
    "F4": "3d0da84031e0a1d1445c8d428f887084f7727e62049a6ce606320a6abbe2e180",
    "F5": "2e35afcec6111201b7abb64e3d3430bcd55ba42b084fee05399db5cd85e5a2a9",
    "F6": "a686177e8296176e3fe90210a690fc32e7e7a6f29b118e741e282e051717639d",
    "F7": "92670255e95c3ab592826399833e4aaae5ee7acee8142def421d6a7193097855",
    "G1": "77ce4cb313b278faf08fdf13eae2e5efec9ede85f05ce232ca615416052af4a1",
    "G2": "851541089583f9023dff3008d01c2df07bd314a26f2d45f3547eed8555fce526",
    "G3": "3b9b475b98b13d0264ccbce47d3ff355ebf3f9b368bdb86c2cfc029893038dfd",
    "G4": "30a229d8d5c8cc26b06ba2d97254226586797fa54d856ffa07c1bf5880b40c3f",
    "G5": "b3229a607b6eceace9e0841009c2bc90e2ad51ea6cc7e97aa3a6280ad202f55b",
    "G6": "e76ec7745efb0627c9ad941bf37f585202ddf6583dc21783d578f5dca5d3160a",
    "G7": "44be66663f10d70ebe94b0d6d719ee3b1045c73f78a2f00068b090bb60696864",
    "G8": "9453e2406529892765052819945bc8c10ec1efca1afe8c454f803c5aaa6a078d",
    "G9": "cbad2dfb00e90432d12e0c34ce0c7e6fb000fb7199cfb1630b262813083545ed",
    "H1": "7f23513e99531e9968772e84ad984752b78cc895e9b2dcd15587e297383f9704",
    "H2": "16f2ccc76909f03e2948a0c27dbe13ef2360f033aa9d59ad4aa25ac562e5614a",
    "H3": "32804decc6fcc8550885ee289dd7a11f960506cac1b5bfd55ef16406c0d753c8",
    "H4": "01a70a0bd3b414bf9e5344769ce753121d1912e8882a550a3eb2ce78e545a2ce",
    "H5": "b375ba11a13448af7f112a96279891de5924093ad59976dc7bf08f9715725014",
    "H6": "efb44098ed9127b8b182fd7d0dd3f2fa5920264ddc4bf74d62f46a26ae803d62",
    "H7": "f0714514145ef45e8d02fa7f636ad058d7091d01228296f04ce54fe24fac05b1",
    "H8": "8cdef1e86595d29e9ef4a482e9c730f0d590645bcd4f37df0d66fc5e018e58db",
    "H9": "c9b21de367334d18a45e50950d1a579deadbcac1e7985d53c3c6f9c512cf1638",
    "H10": "a902a871861a4d3b1dd99b2f6563065f36f2b9c25bca4b3979a47376076fbd9f",
}

_bodies: dict = {}


def body_of(key: str, today: dt.date = FIXED_TODAY) -> dict:
    """The /extract response of a fixture with `today` as the date (each fixture is read once per date)."""
    if (key, today) not in _bodies:
        _, filename, build, _, _ = EVERY_FIXTURE[key]
        with fixed_today(today):
            response = client.post("/extract", files={"file": (filename, build(), "application/octet-stream")},
                                   headers=HEADERS)
        assert response.status_code == 200, response.status_code
        _bodies[(key, today)] = response.json()
    return _bodies[(key, today)]


def match_sha(body: dict) -> str:
    payload = {key: value for key, value in body.items() if key not in NOT_HASHED}
    payload["mat01"] = prepare_resume(body["sections"], today=FIXED_TODAY)
    text = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def raw_text_sha(body: dict) -> str:
    return hashlib.sha256(body["rawText"].encode("utf-8")).hexdigest()


def fixture_param(key: str):
    return pytest.param(key, marks=needs_tesseract) if EVERY_FIXTURE[key][3] else key


KEYS = [fixture_param(key) for key in EVERY_FIXTURE]


def test_every_fixture_is_pinned_once():
    assert list(MATCH_SHA) == list(RAW_TEXT_SHA) == list(EVERY_FIXTURE)
    assert len(EVERY_FIXTURE) == 26


@pytest.mark.parametrize("key", KEYS)
def test_the_matching_input_is_byte_identical(key):
    body = body_of(key)
    assert set(body) == RESPONSE_KEYS          # a new key fails here until it is added to the hash
    assert match_sha(body) == MATCH_SHA[key]


@pytest.mark.parametrize("key", KEYS)
def test_raw_text_is_byte_identical(key):
    assert raw_text_sha(body_of(key)) == RAW_TEXT_SHA[key]


@pytest.mark.parametrize("key", KEYS)
def test_hashes_do_not_move_with_the_date(key):
    body = body_of(key, MOVED_TODAY)
    assert match_sha(body) == MATCH_SHA[key]
    assert raw_text_sha(body) == RAW_TEXT_SHA[key]


def test_the_clock_patch_reaches_the_only_place_that_reads_today():
    """Control: a "Present" range counts up to the patched today, so the fixed date above is really in force."""
    data = text_pdf(["ANA B. CRUZ", "WORK EXPERIENCE", "Cashier - Kabayan Mart", "January 2025 - Present",
                     "SKILLS", "Cash handling"])
    years = {}
    for today in (FIXED_TODAY, MOVED_TODAY):
        with fixed_today(today):
            response = client.post("/extract", files={"file": ("resume.pdf", data, "application/pdf")}, headers=HEADERS)
        years[today] = response.json()["yearsExperience"]
    assert years == {FIXED_TODAY: 2.0, MOVED_TODAY: 2.5}  # Jan 2025 – Dec 2026 = 24 months; – Jun 2027 = 30 months
