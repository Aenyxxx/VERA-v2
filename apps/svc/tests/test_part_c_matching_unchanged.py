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

Item 90 (Part C Phase 2, extractorVersion 1.6.0, approved by the owner on Dec 22, 2026): the matching sections come
from the canonical text (EXT-08). MATCH_SHA stays as the record of 1.5.0; the 15 fixtures that change on purpose (G9
since Stop 2b) are pinned again in ITEM90_SHA (and asserted to differ from 1.5.0); their new sections, jobs and scores
are written out in tests/test_canonical_sections.py. The 11 others keep their 1.5.0 hash. RAW_TEXT_SHA never changes. J1–J16 are pinned in
J_MATCH_SHA / J_RAW_TEXT_SHA. With EXT-08's blocks switched off, every 1.5.0 hash comes back except G6, H8 and H2, which
only the skill step changes (G6 / H8: "·" between skills; H2: a trailing comma on a junk sidebar line in its skills).
"""
import datetime as dt
import hashlib
import json

import pytest
from fastapi.testclient import TestClient

import app.api.extract as extract_api
from app.main import app
from app.matchers.algorithm import prepare_resume
from tests.conftest import TEST_INTERNAL_KEY
from tests.resume_fixtures import EVERY_FIXTURE, FIXED_TODAY, J_FIXTURES, fixed_today, text_pdf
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

# Item 90 (1.6.0): the 15 fixtures whose match hash changes on purpose (old value: MATCH_SHA above; G9 since Stop 2b).
ITEM90_SHA = {
    "F4": "7a90885f9c7acc8f9bfb9e91d8c15982c6fdd1b5098312e57ea398dc731e56d1",   # header -> personal (CONTACT)
    "G1": "093130169ed488eb299e23cf122c056307a4087b9476f6045b5c0c649a6b7166",   # 2 junk skill chips gone
    "G2": "0e9c9a5f0088395add046181e9e9ffdac45e2c9d5b330bf2c7f13e6845806d88",   # header: letter-spaced name joined
    "G3": "54060cf0bb62b03f74f1f3d4873e5dcc05793dc3a624ddb8009064fc9b0bdeaf",   # personal: label / value by row
    "G4": "1bba44a20b794c702e01dd783bd671de705e1fa55e567ef40802d81d431eb43f",   # header icons; personal rows
    "G6": "dc4f737a03e9f08d92458b9c1f2ef1d484712cdb26a508ba1a4fa11a42762c7b",   # Career history; "·" skills
    "G7": "555c01881b68d9e524d4049927eb677c1c5957ebeeeaac057be0dd6b57750db5",   # header: "·" -> " | "
    "G8": "81e4afd593655279802f36b73f15a8d6d66a4ccd81b95120ab62aa8497ae458a",   # personal: label / value by row
    "G9": "99688557a9688d491c4f29c435c3c3ecbab2a3a32c8b3213ed5013fe7a2a4a46",   # Stop 2b: references by row
    "H1": "f2474279eea29e27e861308ff54b78eb20419a0cf6738144fd11a7ade990fc96",   # sidebar apart from the jobs
    "H2": "5fa35a020153cc7e0c29b3acc9e677522d86f1efed0c809d15dab2bd8fb59eb0",   # 12 sidebar lines out of skills
    "H3": "dc02ebcce2295d53a7bf46e9ad4e7d57fc5fae5516eeefd2771c26e01f8e98e6",   # personal: label | : | value rows
    "H4": "ca52dd2550e24a79c7aa87db0d412d5c4805be4c74d73c5ac8734ba8ee629eb6",   # Career History found
    "H8": "d7820b28089f89f687db888c81ef191d3b0926c21f49d9ed68a610ea45ae53bf",   # Career history; job rows; skills
    "H10": "eaea00be8535448ef41afa21e072e593e9a7aa7ec1cb7bd2770496e0eb319146",  # scan read by columns (one OCR line split)
}
EXT08_OFF_CHANGED = ["G6", "H2", "H8"]   # with EXT-08's blocks off, only the skill step moves these 1.5.0 hashes

# Item 90: the J fixtures (skills and work history layouts), pinned at 1.6.0.
J_MATCH_SHA = {
    "J1": "ee13cc3eb33dac317579d28ac43d44ea027c1359110d4f940cfc6f7d3ece6849",
    "J2": "b8e9ed913ec87051b121833dbcee226859ee338550d34c9675f7856fde8ef5c2",
    "J3": "0f57026d7a08be32c30414b7234ecaa2a5db542211f5404a8795a8080faca2f6",
    "J4": "cf1c32b77908cf8118978941421a2f8be8d1c873390b99455368d833725f74f2",
    "J5": "50372dacaf6ea14a0f83920f5b5ee539c2a1c5e851d6099744d7aae308edeca1",
    "J6": "31c14f9d269e374b6663b2c31513d841f75c94f04a0f8a53c6236d321b575fc6",
    "J7": "dcce143460b453b9f7b7ce0410f29e06918beea494f71fd6845938088cc968ff",
    "J8": "f94a0838ebf118ca34b8a362fba65dc189bb0bcc2c9162e39e048e171d01bccc",
    "J9": "2f4951be3df505df8cc2ab18ac3447ab190a57a93b65bb23665501d0480a4e20",
    "J10": "d4b67316911ff7b05f42230e2121a2169f2d44180da25737d422d64ca5f36af4",
    "J11": "3750b021735ce1b83bb78bb299ab2996efaa716c56b3c74e4ab94f3edaa4270a",
    "J12": "d4a6c8e062818625369a47b5cb48231a5c128c8b621360c9b645baed9484c7ad",
    "J13": "76ec40562c57663ece836fa30c1d49b38983ea60d411f6ad3c332fc9446140c4",
    "J14": "950bfd26c5d4f49d979d89ce132937a6c5de56c15ab57a3b2b635f7658121b06",
    "J15": "85a46a84315446cc2ce4f430c3dc241d4ee19a40fa757a745db3b4bccea177bb",
    "J16": "188ecc92de239e75fc11feae51188a0355384f2eba45a7e122e9664534b2af0c",
}

J_RAW_TEXT_SHA = {
    "J1": "3cbbc11298dddd8c717ed8cff7a2c2e430fa5564a724c81e0af9bddf42283ef2",
    "J2": "1e96117333658b9394afb23fab6b6f9ace61bf4af4eb93454692b825a119ad3c",
    "J3": "46e102fc28775957e56618d495e1c72b7499b8141622281710cd29e00919ffa5",
    "J4": "984622f2694d91eb310c102d3549e1aea56277af387f68f6b5bee76b79590e69",
    "J5": "25def09ee5624b2408b3525beffbe4ce101a8c01ee6383416d71fbafa1d9aabf",
    "J6": "839c37ded76320d6665f99d7b2458b5a5b55ecd1f15a5f1799419e2ae79301fb",
    "J7": "ed4b9269bb829f811a4445613fc97b9c481e4254dceb671a521ef49c8d43ef48",
    "J8": "eda9c6b5c0437253bf4245f6299a01b4fac4127d9d4a120a288f192d0fa4e08c",
    "J9": "0521f285f4c4fccca41f8ef68b9a4c1acef6414f654d95a7fadd97cb364e5ec7",
    "J10": "1f5b743f0c7c59b43ca16ab066435900ea3e383c23f1fa67122404421b47c3ce",
    "J11": "95b605c0232eb0170eada69911c8877574b4f3f5a0b43691b910723a11775a4d",
    "J12": "97bdd4344ca0bc85a291f6430aad3f6815d5f6832ae6c31812c1e2c0a0faaa78",
    "J13": "33bd54d3829cb8b96992c0d8c6242bbae9cd8ad90a19d62c7b4203a1f63dd569",
    "J14": "afa30c2853aa9a2f0e12bd8a2e1b5fd87e8410c981baffd7e9795593b6509f55",
    "J15": "dbd1e3ce6ef6bc3130dea74ad8602604aa86fcc2e99f02d18711eb2ddac0d46e",
    "J16": "3a4533e64594c26d58d9ef1233e223ed455771b70d39345ac9ea6ba1550199de",
}


def pinned_match_sha(key: str) -> str:
    return J_MATCH_SHA.get(key) or ITEM90_SHA.get(key) or MATCH_SHA[key]


def pinned_raw_text_sha(key: str) -> str:
    return J_RAW_TEXT_SHA.get(key) or RAW_TEXT_SHA[key]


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
    assert list(MATCH_SHA) == list(RAW_TEXT_SHA) == [key for key in EVERY_FIXTURE if key not in J_FIXTURES]
    assert len(MATCH_SHA) == 26
    assert list(J_MATCH_SHA) == list(J_RAW_TEXT_SHA) == list(J_FIXTURES)
    assert len(EVERY_FIXTURE) == 42
    assert set(ITEM90_SHA) < set(MATCH_SHA) and len(ITEM90_SHA) == 15
    assert all(ITEM90_SHA[key] != MATCH_SHA[key] for key in ITEM90_SHA)     # each one changes on purpose


@pytest.mark.parametrize("key", KEYS)
def test_the_matching_input_is_byte_identical(key):
    """1.5.0's hash for the 11 fixtures item 90 leaves alone; the approved 1.6.0 hash for the 15 it changes and for J."""
    body = body_of(key)
    assert set(body) == RESPONSE_KEYS          # a new key fails here until it is added to the hash
    assert match_sha(body) == pinned_match_sha(key)
    if key in ITEM90_SHA:
        assert match_sha(body) != MATCH_SHA[key]


@pytest.mark.parametrize("key", KEYS)
def test_raw_text_is_byte_identical(key):
    assert raw_text_sha(body_of(key)) == pinned_raw_text_sha(key)


PRESENT_JOBS = {"J2", "J3", "J6", "J10", "J13"}   # a "Present" job: the total years grow with today (6 months here)


@pytest.mark.parametrize("key", KEYS)
def test_hashes_do_not_move_with_the_date(key):
    body = body_of(key, MOVED_TODAY)
    if key in PRESENT_JOBS:
        # only the years move, by the 6 months from 2026-12 to 2027-06; everything else hashes as pinned
        assert body["yearsExperience"] == round(body_of(key)["yearsExperience"] + 0.5, 1)
        body = {**body, "yearsExperience": body_of(key)["yearsExperience"]}
    assert match_sha(body) == pinned_match_sha(key)
    assert raw_text_sha(body) == pinned_raw_text_sha(key)


@pytest.mark.parametrize("key", [fixture_param(key) for key in MATCH_SHA])
def test_without_ext08_blocks_the_1_5_0_reading_comes_back(key, monkeypatch):
    """EXT-08 switched off (no blocks): the reader's sections, as 1.5.0 read them; only the skill step (one skill per
    chip) moves G6, H8 and H2."""
    monkeypatch.setattr(extract_api, "pdf_blocks", lambda *_args: None)
    monkeypatch.setattr(extract_api, "docx_section_blocks", lambda *_args: None)
    _, filename, build, _, _ = EVERY_FIXTURE[key]
    with fixed_today(FIXED_TODAY):
        body = client.post("/extract", files={"file": (filename, build(), "application/octet-stream")},
                           headers=HEADERS).json()
    assert (match_sha(body) == MATCH_SHA[key]) == (key not in EXT08_OFF_CHANGED)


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
