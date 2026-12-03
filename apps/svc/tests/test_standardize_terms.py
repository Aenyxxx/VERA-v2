"""Decision 50 Part B: svc EXT-02 and @vera/shared standardizeText (MAT-06 normalization) give the same text. The same
fixture is checked by apps/api/tests/skillMapping.test.js."""
import json
from pathlib import Path

import pytest

from app.standardizers.resume import standardize_text

CASES = json.loads((Path(__file__).parent / "fixtures" / "standardize_terms.json").read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("case", CASES, ids=[repr(c["text"]) for c in CASES])
def test_ext02_matches_the_shared_fixture(case):
    assert standardize_text(case["text"]) == case["out"]
