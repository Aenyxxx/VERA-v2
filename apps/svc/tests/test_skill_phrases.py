"""Decision 44: svc MAT-01 splits a Skills section into the same phrases as @vera/shared skillPhrases (the chips the
applicant reviews). The same fixture is checked by apps/api/tests/matchInput.test.js."""
import json
from pathlib import Path

import pytest

from app.matchers.algorithm import _lines

CASES = json.loads((Path(__file__).parent / "fixtures" / "skill_phrases.json").read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("case", CASES, ids=[repr(c["text"][:30]) for c in CASES])
def test_mat01_skill_phrases_match_the_shared_fixture(case):
    assert _lines(case["text"], split_commas=True) == case["phrases"]
